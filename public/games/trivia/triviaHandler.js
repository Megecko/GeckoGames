const triviaQuestions = require('./questions.json');

function registerTriviaHandlers(socket, io, lobbies, getUpperCode) {
    socket.on('trivia_start', (data) => handleTriviaStart(socket, io, lobbies, getUpperCode(data.roomCode)));
    socket.on('trivia_next_question', (data) => handleTriviaNextQuestion(socket, io, lobbies, getUpperCode(data.roomCode)));
    socket.on('trivia_submit_answer', (data) => handleTriviaSubmitAnswer(socket, io, lobbies, getUpperCode(data.roomCode), data.answerIndex, data.timeTakenMs));
}

function handleTriviaStart(socket, io, lobbies, roomCode) {
    const room = lobbies[roomCode];
    if (!room) return;

    // Reset scores & trivia state
    const scores = {};
    room.players.forEach(p => scores[p.name] = 0);

    room.triviaState = {
        currentQuestionIndex: 0,
        scores,
        answers: {},
        questionStartTime: 0,
        roundTimer: null,
        duration: 15
    };

    sendTriviaQuestion(io, lobbies, roomCode);
}

function handleTriviaNextQuestion(socket, io, lobbies, roomCode) {
    const room = lobbies[roomCode];
    if (!room || !room.triviaState) return;

    room.triviaState.currentQuestionIndex++;
    if (room.triviaState.currentQuestionIndex < triviaQuestions.length) {
        sendTriviaQuestion(io, lobbies, roomCode);
    } else {
        // Game Over! Send final podium leaderboard
        const finalLeaderboard = getLeaderboard(room);
        io.to(roomCode).emit('trivia_game_over', {
            leaderboard: finalLeaderboard,
            winner: finalLeaderboard[0]
        });
    }
}

function sendTriviaQuestion(io, lobbies, roomCode) {
    const room = lobbies[roomCode];
    if (!room || !room.triviaState) return;

    if (room.triviaState.roundTimer) {
        clearTimeout(room.triviaState.roundTimer);
    }

    const state = room.triviaState;
    state.answers = {};
    state.questionStartTime = Date.now();

    const q = triviaQuestions[state.currentQuestionIndex];
    const publicQuestion = {
        question: q.question,
        options: q.options,
        index: state.currentQuestionIndex + 1,
        total: triviaQuestions.length,
        duration: state.duration
    };

    io.to(roomCode).emit('trivia_question_start', publicQuestion);

    // Set 15.5-second timer on server to auto-close round if players take full time
    state.roundTimer = setTimeout(() => {
        endTriviaRound(io, lobbies, roomCode);
    }, (state.duration + 0.5) * 1000);
}

function handleTriviaSubmitAnswer(socket, io, lobbies, roomCode, answerIndex, timeTakenMs) {
    const room = lobbies[roomCode];
    if (!room || !room.triviaState) return;

    const state = room.triviaState;
    const player = room.players.find(p => p.id === socket.id);
    if (!player || state.answers[socket.id]) return; // ignore duplicate submissions

    const q = triviaQuestions[state.currentQuestionIndex];
    const isCorrect = (answerIndex === q.answer);

    // Calculate speed bonus score (Max 1000 pts per question)
    let points = 0;
    const durationMs = state.duration * 1000;
    const validTimeTaken = Math.min(durationMs, Math.max(0, timeTakenMs || (Date.now() - state.questionStartTime)));
    const timeRemaining = durationMs - validTimeTaken;

    if (isCorrect) {
        // Speed formula: faster response yields closer to 1000 points (minimum 100 points for correct answer)
        points = Math.max(100, Math.round(1000 * (timeRemaining / durationMs)));
    }

    state.answers[socket.id] = {
        playerName: player.name,
        answerIndex,
        isCorrect,
        pointsEarned: points,
        timeTakenMs: validTimeTaken
    };

    state.scores[player.name] = (state.scores[player.name] || 0) + points;

    const answeredCount = Object.keys(state.answers).length;
    const totalPlayers = room.players.length;

    // Broadcast answer progress update
    io.to(roomCode).emit('trivia_player_answered', {
        answeredCount,
        totalPlayers
    });

    // If everyone in the room has answered, end the round early!
    if (answeredCount >= totalPlayers) {
        if (state.roundTimer) {
            clearTimeout(state.roundTimer);
            state.roundTimer = null;
        }
        endTriviaRound(io, lobbies, roomCode);
    }
}

function getLeaderboard(room) {
    if (!room || !room.triviaState) return [];
    const state = room.triviaState;
    return room.players.map(p => {
        const playerAnswer = state.answers[p.id];
        return {
            id: p.id,
            name: p.name,
            score: state.scores[p.name] || 0,
            roundPoints: playerAnswer ? playerAnswer.pointsEarned : 0,
            isCorrect: playerAnswer ? playerAnswer.isCorrect : false,
            timeTakenMs: playerAnswer ? playerAnswer.timeTakenMs : null,
            hasAnswered: !!playerAnswer
        };
    }).sort((a, b) => b.score - a.score);
}

function endTriviaRound(io, lobbies, roomCode) {
    const room = lobbies[roomCode];
    if (!room || !room.triviaState) return;

    const state = room.triviaState;
    const q = triviaQuestions[state.currentQuestionIndex];
    const leaderboard = getLeaderboard(room);
    const isLastQuestion = (state.currentQuestionIndex >= triviaQuestions.length - 1);

    io.to(roomCode).emit('trivia_round_results', {
        correctAnswer: q.answer,
        correctAnswerText: q.options[q.answer],
        answers: state.answers,
        leaderboard,
        isLastQuestion
    });
}

module.exports = {
    registerTriviaHandlers
};
