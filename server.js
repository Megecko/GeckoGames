const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Serve static files from the 'public' directory
app.use(express.static(path.join(__dirname, 'public')));

// Store active lobbies
const lobbies = {};

function generateCode(length = 4) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let code = '';
    for (let i = 0; i < length; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
}

io.on('connection', (socket) => {
    console.log('A user connected:', socket.id);

    // Create a new lobby
    socket.on('create_lobby', (data, callback) => {
        const { playerName } = data;
        let roomCode = generateCode();
        // Ensure unique code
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

        // Return success to the creator
        callback({ success: true, roomCode, players: lobbies[roomCode].players });
    });

    // Join an existing lobby
    socket.on('join_lobby', (data, callback) => {
        const { roomCode, playerName } = data;
        const upperCode = (roomCode || '').toUpperCase();

        if (lobbies[upperCode]) {
            const player = { id: socket.id, name: playerName || 'Player', isHost: false };
            lobbies[upperCode].players.push(player);

            socket.join(upperCode);
            console.log(`${player.name} joined lobby ${upperCode}`);

            // Notify others in the room
            socket.to(upperCode).emit('player_joined', player);

            // Return success to the joiner
            callback({ success: true, roomCode: upperCode, players: lobbies[upperCode].players });
        } else {
            callback({ success: false, message: 'Lobby not found' });
        }
    });

    // Handle game selection and start
    socket.on('select_game', (data) => {
        const { roomCode, gameId } = data;
        const upperCode = (roomCode || '').toUpperCase();
        if (lobbies[upperCode]) {
            // Forward selection to all players in the lobby except the host
            socket.to(upperCode).emit('game_selected', gameId);
        }
    });

    socket.on('start_game', (data) => {
        const { roomCode, gameId } = data;
        const upperCode = (roomCode || '').toUpperCase();
        if (lobbies[upperCode]) {
            // Tell everyone to navigate to the specific game URL
            io.to(upperCode).emit('navigate_to_game', gameId);
        }
    });

    // Handle players rejoining after navigating to a game page
    socket.on('rejoin_game', (data, callback) => {
        const { roomCode, playerName, isHost } = data;
        const upperCode = (roomCode || '').toUpperCase();

        if (lobbies[upperCode]) {
            // Check if player already exists to avoid duplicates on refresh
            const existingPlayerIndex = lobbies[upperCode].players.findIndex(p => p.name === playerName);

            if (existingPlayerIndex !== -1) {
                // Update their socket ID
                lobbies[upperCode].players[existingPlayerIndex].id = socket.id;
                lobbies[upperCode].players[existingPlayerIndex].disconnected = false;
            } else {
                // Technically they should exist, but just in case
                lobbies[upperCode].players.push({ id: socket.id, name: playerName, isHost: isHost });
            }

            socket.join(upperCode);
            console.log(`${playerName} rejoined lobby ${upperCode}`);
            callback({ success: true, players: lobbies[upperCode].players });
        } else {
            callback({ success: false, message: 'Lobby closed or not found' });
        }
    });

    // Game Specific Events
    socket.on('spin_action', (data) => {
        const { roomCode, rotation } = data;
        io.to((roomCode || '').toUpperCase()).emit('spin_action', rotation);
    });

    socket.on('draw_action', (data) => {
        const { roomCode, prompt } = data;
        io.to((roomCode || '').toUpperCase()).emit('draw_action', prompt);
    });

    // Handle disconnects
    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
        // Remove player from their lobbies
        for (const roomCode in lobbies) {
            const room = lobbies[roomCode];
            const player = room.players.find(p => p.id === socket.id);

            if (player) {
                player.disconnected = true;

                // Allow 10 seconds for page navigation before actually removing the player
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
