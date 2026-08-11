const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// --- setting up the server ---
// serving all the frontend files from the public folder
app.use(express.static(path.join(__dirname, 'public')));
// use port 3000 by default (or environment PORT if specified)
const PORT = process.env.PORT || 3000;

// --- keeping track of games ---

const lobbies = {};

// --- helper functions ---
// makes a random 4-letter room code 
function generateCode(length = 4) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let code = '';
    for (let i = 0; i < length; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));
    return code;
}

// just a quick way to make sure room codes are always uppercase
function getUpperCode(code) {
    return (code || '').toUpperCase();
}

// --- what happens when someone connects ---
io.on('connection', (socket) => {
    console.log('someone connected! id:', socket.id);

    //creating and joining rooms
    socket.on('create_lobby', (data, callback) => handleCreateLobby(socket, data, callback));
    socket.on('join_lobby', (data, callback) => handleJoinLobby(socket, data, callback));
    
    // picking a game and moving everyone there
    socket.on('select_game', (data) => handleSelectGame(socket, data));
    socket.on('start_game', (data) => handleStartGame(data));
    // when players jump to the game page, they need to hook back into their room
    socket.on('rejoin_game', (data, callback) => handleRejoinGame(socket, data, callback));

    // passing game actions around (spinning the bottle, drawing cards)
    socket.on('spin_action', (data) => io.to(getUpperCode(data.roomCode)).emit('spin_action', data.rotation));
    socket.on('draw_action', (data) => io.to(getUpperCode(data.roomCode)).emit('draw_action', data.prompt));

    // Multiplayer Speed Trivia handlers
    socket.on('trivia_start', (data) => handleTriviaStart(socket, getUpperCode(data.roomCode)));
    socket.on('trivia_next_question', (data) => handleTriviaNextQuestion(socket, getUpperCode(data.roomCode)));
    socket.on('trivia_submit_answer', (data) => handleTriviaSubmitAnswer(socket, getUpperCode(data.roomCode), data.answerIndex, data.timeTakenMs));

    // when someone closes the tab or loses internet
    socket.on('disconnect', () => handleDisconnect(socket));
});

// logic for the events 

function handleCreateLobby(socket, { playerName }, callback) {
    let roomCode = generateCode();
    // keep guessing a new code if this one is already taken by a live game
    while (lobbies[roomCode]) roomCode = generateCode();

    // the person making the lobby is automatically the host
    const player = { id: socket.id, name: playerName || 'Host', isHost: true };
    lobbies[roomCode] = { code: roomCode, players: [player] };

    // put them in the socket.io room
    socket.join(roomCode);
    console.log(`lobby ${roomCode} was just created by ${player.name}`);
    

    callback({ success: true, roomCode, players: lobbies[roomCode].players });
}

function handleJoinLobby(socket, { roomCode, playerName }, callback) {
    const upperCode = getUpperCode(roomCode);

 
    if (!lobbies[upperCode]) {
        return callback({ success: false, message: 'Lobby not found' });
    }

  
    const player = { id: socket.id, name: playerName || 'Player', isHost: false };
    lobbies[upperCode].players.push(player);
    socket.join(upperCode);
    console.log(`${player.name} jumped into lobby ${upperCode}`);

    // let everyone else in the room know someone joined so they can update their screen
    socket.to(upperCode).emit('player_joined', player);
    

    callback({ success: true, roomCode: upperCode, players: lobbies[upperCode].players });
}

function handleSelectGame(socket, { roomCode, gameId }) {
    const upperCode = getUpperCode(roomCode);
    if (lobbies[upperCode]) {
        // the host picked a game, tell the other players in the room
        socket.to(upperCode).emit('game_selected', gameId);
    }
}

function handleStartGame({ roomCode, gameId }) {
    const upperCode = getUpperCode(roomCode);
    if (lobbies[upperCode]) {
        // host clicked start! tell EVERYONE in the room to switch pages
        io.to(upperCode).emit('navigate_to_game', gameId);
    }
}

function handleRejoinGame(socket, { roomCode, playerName, isHost }, callback) {
    const upperCode = getUpperCode(roomCode);

    if (!lobbies[upperCode]) {
        return callback({ success: false, message: 'Lobby closed or not found' });
    }

    const room = lobbies[upperCode];
    // check if we already know this person (like if they just refreshed the page)
    const existingPlayer = room.players.find(p => p.name === playerName);

    if (existingPlayer) {
        // they're back! give them their new socket connection id
        existingPlayer.id = socket.id;
        existingPlayer.disconnected = false;
    } else {
        
        room.players.push({ id: socket.id, name: playerName, isHost });
    }

    socket.join(upperCode);
    console.log(`${playerName} reconnected to lobby ${upperCode}`);
    callback({ success: true, players: room.players });
}

function handleDisconnect(socket) {
    console.log('someone disconnected:', socket.id);
    
    // figure out which room they were in
    for (const roomCode in lobbies) {
        const room = lobbies[roomCode];
        const player = room.players.find(p => p.id === socket.id);

        if (!player) continue;

        // mark them as gone for now
        player.disconnected = true;

        // give them 10 seconds to come back (useful when navigating between lobby and game pages)
        setTimeout(() => {
            // if they reconnected in time, or the room died anyway, do nothing
            if (!player.disconnected || !lobbies[roomCode]) return;

          
            const index = room.players.indexOf(player);
            if (index !== -1) {
                room.players.splice(index, 1);

                if (room.players.length === 0) {
          
                    delete lobbies[roomCode];
                    console.log(`lobby ${roomCode} is empty so i deleted it`);
                } else {
                    // if the host left, we need to pick a new host
                    if (player.isHost) {
                        room.players[0].isHost = true;
                        io.to(roomCode).emit('host_changed', room.players[0]);
                    }
                    // tell everyone else they left
                    io.to(roomCode).emit('player_left', player.id);
                }
            }
        }, 10000);
    }
}

// --- Multiplayer Speed Trivia Engine ---

const triviaQuestions = [
    {
        question: "What is the capital of France?",
        options: ["London", "Berlin", "Paris", "Madrid"],
        answer: 2
    },
    {
        question: "Which planet is known as the Red Planet?",
        options: ["Venus", "Mars", "Jupiter", "Saturn"],
        answer: 1
    },
    {
        question: "Who painted the Mona Lisa?",
        options: ["Vincent van Gogh", "Pablo Picasso", "Leonardo da Vinci", "Michelangelo"],
        answer: 2
    },
    {
        question: "What is the largest ocean on Earth?",
        options: ["Atlantic Ocean", "Indian Ocean", "Arctic Ocean", "Pacific Ocean"],
        answer: 3
    },
    {
        question: "In what year did the Titanic sink?",
        options: ["1912", "1905", "1920", "1898"],
        answer: 0
    },
    {
        question: "What is the tallest mammal on Earth?",
        options: ["Elephant", "Giraffe", "Horse", "Kangaroo"],
        answer: 1
    },
    {
        question: "Which element has the chemical symbol 'O'?",
        options: ["Gold", "Oxygen", "Osmium", "Oganesson"],
        answer: 1
    },
    {
        question: "How many continents are there on Earth?",
        options: ["5", "6", "7", "8"],
        answer: 2
    }
];

function handleTriviaStart(socket, roomCode) {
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

    sendTriviaQuestion(roomCode);
}

function handleTriviaNextQuestion(socket, roomCode) {
    const room = lobbies[roomCode];
    if (!room || !room.triviaState) return;

    room.triviaState.currentQuestionIndex++;
    if (room.triviaState.currentQuestionIndex < triviaQuestions.length) {
        sendTriviaQuestion(roomCode);
    } else {
        // Game Over! Send final podium leaderboard
        const finalLeaderboard = getLeaderboard(room);
        io.to(roomCode).emit('trivia_game_over', {
            leaderboard: finalLeaderboard,
            winner: finalLeaderboard[0]
        });
    }
}

function sendTriviaQuestion(roomCode) {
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
        endTriviaRound(roomCode);
    }, (state.duration + 0.5) * 1000);
}

function handleTriviaSubmitAnswer(socket, roomCode, answerIndex, timeTakenMs) {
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
        endTriviaRound(roomCode);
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

function endTriviaRound(roomCode) {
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

// --- turn it on! ---
server.listen(PORT, () => {
    console.log(`Server is up and running on port ${PORT}!`);
});
