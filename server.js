const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const lobbies = {};

function generateCode(length = 4) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let code = '';
    for (let i = 0; i < length; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
}

const triviaQuestions = [
    {
        question: "In what year was the original Pokémon Red and Green released in Japan?",
        choices: ["1994", "1996", "1998", "1999"],
        correct: "1996"
    },
    {
        question: "Which celestial body is known as the Earth's only permanent natural satellite?",
        choices: ["Mars", "The Moon", "Venus", "Titan"],
        correct: "The Moon"
    }
];

io.on('connection', (socket) => {
    console.log('A user connected:', socket.id);

    socket.on('create_lobby', (data, callback) => {
        const { playerName } = data;
        let roomCode = generateCode();
        while (lobbies[roomCode]) {
            roomCode = generateCode();
        }

        const player = { id: socket.id, name: playerName || 'Host', isHost: true };

        lobbies[roomCode] = {
            code: roomCode,
            players: [player]
        };

        socket.join(roomCode);
        console.log(`Lobby ${roomCode} created by ${player.name}`);
        callback({ success: true, roomCode, players: lobbies[roomCode].players });
    });

    socket.on('join_lobby', (data, callback) => {
        const { roomCode, playerName } = data;
        const upperCode = (roomCode || '').toUpperCase();

        if (lobbies[upperCode]) {
            const player = { id: socket.id, name: playerName || 'Player', isHost: false };
            lobbies[upperCode].players.push(player);

            socket.join(upperCode);
            console.log(`${player.name} joined lobby ${upperCode}`);
            socket.to(upperCode).emit('player_joined', player);
            callback({ success: true, roomCode: upperCode, players: lobbies[upperCode].players });
        } else {
            callback({ success: false, message: 'Lobby not found' });
        }
    });

    socket.on('select_game', (data) => {
        const { roomCode, gameId } = data;
        const upperCode = (roomCode || '').toUpperCase();
        if (lobbies[upperCode]) {
            socket.to(upperCode).emit('game_selected', gameId);
        }
    });

    socket.on('start_game', (data) => {
        const { roomCode, gameId } = data;
        const upperCode = (roomCode || '').toUpperCase();
        if (lobbies[upperCode]) {
            if (gameId === 'trivia') {
                lobbies[upperCode].gameData = {
                    currentQuestionIndex: 0,
                    scores: {},
                    answersReceived: 0
                };
                lobbies[upperCode].players.forEach(player => {
                    lobbies[upperCode].gameData.scores[player.id] = { name: player.name, score: 0 };
                });
                io.to(upperCode).emit('navigate_to_game', 'games/trivia/game.html');
                setTimeout(() => {
                    sendTriviaQuestion(upperCode);
                }, 1500);
            } else {
                io.to(upperCode).emit('navigate_to_game', gameId);
            }
        }
    });

    socket.on('rejoin_game', (data, callback) => {
        const { roomCode, playerName, isHost } = data;
        const upperCode = (roomCode || '').toUpperCase();

        if (lobbies[upperCode]) {
            const existingPlayerIndex = lobbies[upperCode].players.findIndex(p => p.name === playerName);

            if (existingPlayerIndex !== -1) {
                lobbies[upperCode].players[existingPlayerIndex].id = socket.id;
                lobbies[upperCode].players[existingPlayerIndex].disconnected = false;
            } else {
                lobbies[upperCode].players.push({ id: socket.id, name: playerName, isHost: isHost });
            }

            socket.join(upperCode);
            console.log(`${playerName} rejoined lobby ${upperCode}`);
            callback({ success: true, players: lobbies[upperCode].players });
        } else {
            callback({ success: false, message: 'Lobby closed or not found' });
        }
    });

    function sendTriviaQuestion(roomCode) {
        const lobby = lobbies[roomCode];
        if (!lobby || !lobby.gameData) return;

        const index = lobby.gameData.currentQuestionIndex;

        if (index >= triviaQuestions.length) {
            io.to(roomCode).emit('trivia_game_over', { scores: lobby.gameData.scores });
            return;
        }

        const fullQuestion = triviaQuestions[index];
        const clientQuestion = {
            question: fullQuestion.question,
            choices: fullQuestion.choices,
            currentIndex: index,
            totalQuestions: triviaQuestions.length
        };

        lobby.gameData.answersReceived = 0;
        io.to(roomCode).emit('next_trivia_question', clientQuestion);
    }

    socket.on('submit_trivia_answer', (data) => {
        const { roomCode, selectedAnswer } = data;
        const upperCode = (roomCode || '').toUpperCase();
        const lobby = lobbies[upperCode];

        if (lobby && lobby.gameData) {
            const index = lobby.gameData.currentQuestionIndex;
            const correctAnswer = triviaQuestions[index].correct;

            if (selectedAnswer === correctAnswer) {
                if (lobby.gameData.scores[socket.id]) {
                    lobby.gameData.scores[socket.id].score += 100;
                }
            }

            lobby.gameData.answersReceived++;

            if (lobby.gameData.answersReceived >= lobby.players.length) {
                io.to(upperCode).emit('reveal_trivia_answer', { correctAnswer });

                setTimeout(() => {
                    lobby.gameData.currentQuestionIndex++;
                    sendTriviaQuestion(upperCode);
                }, 4000);
            }
        }
    });

    socket.on('spin_action', (data) => {
        const { roomCode, rotation } = data;
        io.to((roomCode || '').toUpperCase()).emit('spin_action', rotation);
    });

    socket.on('draw_action', (data) => {
        const { roomCode, prompt } = data;
        io.to((roomCode || '').toUpperCase()).emit('draw_action', prompt);
    });

    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
        for (const roomCode in lobbies) {
            const room = lobbies[roomCode];
            const player = room.players.find(p => p.id === socket.id);

            if (player) {
                player.disconnected = true;

                setTimeout(() => {
                    if (player.disconnected && lobbies[roomCode]) {
                        const index = room.players.indexOf(player);
                        if (index !== -1) {
                            room.players.splice(index, 1);

                            if (room.players.length === 0) {
                                delete lobbies[roomCode];
                                console.log(`Lobby ${roomCode} deleted (empty)`);
                            } else {
                                if (player.isHost) {
                                    room.players[0].isHost = true;
                                    io.to(roomCode).emit('host_changed', room.players[0]);
                                }
                                io.to(roomCode).emit('player_left', player.id);
                            }
                        }
                    }
                }, 10000);
            }
        }
    });
});

const PORT = process.env.PORT || 80;
server.listen(PORT, () => {
    console.log(`Server listening on port ${PORT}`);
});
