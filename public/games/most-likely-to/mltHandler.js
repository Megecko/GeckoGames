const prompts = [
    "Most likely to forget their own birthday?",
    "Most likely to become a millionaire?",
    "Most likely to trip on flat ground?",
    "Most likely to survive a zombie apocalypse?",
    "Most likely to sleep through an alarm?",
    "Most likely to get lost in their own hometown?",
    "Most likely to eat something off the floor?",
    "Most likely to win a reality TV show?",
    "Most likely to escape from prison?",
    "Most likely to get away with murder?",
    "Most likely to create a scam?",
    "Most likely to order takeout every single night?",
    "Most likely to laugh at a funeral by mistake?",
    "Most likely to spend all their money on something stupid?",
    "Most likely to become a famous influencer?"
];

function registerMltHandlers(socket, io, lobbies, getUpperCode) {
    socket.on('mlt_draw', (data) => handleMltDraw(socket, io, lobbies, getUpperCode(data.roomCode)));
    socket.on('mlt_vote', (data) => handleMltVote(socket, io, lobbies, getUpperCode(data.roomCode), data.targetPlayerName));
    socket.on('mlt_reveal', (data) => handleMltReveal(socket, io, lobbies, getUpperCode(data.roomCode)));
}

function handleMltDraw(socket, io, lobbies, roomCode) {
    const room = lobbies[roomCode];
    if (!room) return;

    // Pick a random prompt
    const randomPrompt = prompts[Math.floor(Math.random() * prompts.length)];

    // Initialize round state
    room.mltState = {
        prompt: randomPrompt,
        votes: {}, // socket.id -> targetPlayerName
        revealed: false
    };

    const playerList = room.players.map(p => p.name);

    io.to(roomCode).emit('mlt_prompt_start', {
        prompt: randomPrompt,
        players: playerList,
        totalPlayers: room.players.length
    });
}

function handleMltVote(socket, io, lobbies, roomCode, targetPlayerName) {
    const room = lobbies[roomCode];
    if (!room || !room.mltState || room.mltState.revealed) return;

    const state = room.mltState;
    state.votes[socket.id] = targetPlayerName;

    const votedCount = Object.keys(state.votes).length;
    const totalPlayers = room.players.length;

    // Broadcast vote progress update to all clients in room
    io.to(roomCode).emit('mlt_vote_progress', {
        votedCount,
        totalPlayers
    });

    // If everyone in the room has voted, reveal automatically!
    if (votedCount >= totalPlayers && !state.revealed) {
        endMltRound(io, lobbies, roomCode);
    }
}

function handleMltReveal(socket, io, lobbies, roomCode) {
    const room = lobbies[roomCode];
    if (!room || !room.mltState || room.mltState.revealed) return;

    endMltRound(io, lobbies, roomCode);
}

function endMltRound(io, lobbies, roomCode) {
    const room = lobbies[roomCode];
    if (!room || !room.mltState) return;

    const state = room.mltState;
    state.revealed = true;

    // Tally votes for each player
    const tallies = {};
    room.players.forEach(p => tallies[p.name] = 0);

    Object.values(state.votes).forEach(targetName => {
        if (tallies[targetName] !== undefined) {
            tallies[targetName]++;
        } else {
            tallies[targetName] = 1;
        }
    });

    // Find highest vote count
    let maxVotes = -1;
    Object.values(tallies).forEach(count => {
        if (count > maxVotes) maxVotes = count;
    });

    // Find winner(s) with highest vote count
    const winners = [];
    if (maxVotes > 0) {
        Object.entries(tallies).forEach(([name, count]) => {
            if (count === maxVotes) winners.push(name);
        });
    }

    const totalVotes = Object.keys(state.votes).length;

    io.to(roomCode).emit('mlt_results', {
        tallies,
        winners,
        maxVotes,
        totalVotes
    });
}

module.exports = {
    registerMltHandlers
};
