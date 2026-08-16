const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { registerTriviaHandlers } = require('./public/games/trivia/triviaHandler');
const { registerMltHandlers } = require('./public/games/most-likely-to/mltHandler');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// --- setting up the server ---
// protect server-side game handler files in public/ from direct browser downloads
app.use(['/games/trivia/questions.json', '/games/trivia/triviaHandler.js', '/games/most-likely-to/mltHandler.js'], (req, res) => {
    res.status(403).send('Forbidden');
});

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

    // Game handlers
    registerTriviaHandlers(socket, io, lobbies, getUpperCode);
    registerMltHandlers(socket, io, lobbies, getUpperCode);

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



// --- turn it on! ---
server.listen(PORT, () => {
    console.log(`Server is up and running on port ${PORT}!`);
});
