document.addEventListener('DOMContentLoaded', () => {
    // 1. Get Session Data
    const playerName = sessionStorage.getItem('playerName');
    const roomCode = sessionStorage.getItem('roomCode');
    const isHost = sessionStorage.getItem('isHost') === 'true';

    if (!playerName || !roomCode) {
        alert("Missing session data. Returning to main menu.");
        window.location.href = '/';
        return;
    }

    // 2. Setup UI Elements
    document.getElementById('room-code-display').textContent = roomCode;
    document.getElementById('player-name-display').textContent = playerName;

    const actionPrompt = document.getElementById('action-prompt');
    const voteStatus = document.getElementById('vote-status');
    const votedCountElem = document.getElementById('voted-count');
    const totalPlayersElem = document.getElementById('total-players');

    const votingContainer = document.getElementById('voting-container');
    const playerButtonsGrid = document.getElementById('player-buttons');

    const resultsContainer = document.getElementById('results-container');
    const winnerSpotlight = document.getElementById('winner-spotlight');
    const voteTallyList = document.getElementById('vote-tally-list');

    const btnDraw = document.getElementById('btn-draw');
    const btnReveal = document.getElementById('btn-reveal');
    const btnLeave = document.getElementById('btn-leave');

    let currentVote = null;

    if (isHost) {
        btnDraw.style.display = 'inline-block';
        btnDraw.textContent = 'Draw Card';
        actionPrompt.textContent = "You are the host! Draw a card to start voting.";
    } else {
        actionPrompt.textContent = "Waiting for host to draw a card...";
    }

    // 3. Connect Socket
    const socket = io();

    socket.emit('rejoin_game', { roomCode, playerName, isHost }, (response) => {
        if (!response.success) {
            alert(response.message);
            window.location.href = '/';
        }
    });

    // 4. User Event Listeners
    btnLeave.addEventListener('click', () => {
        window.location.href = '/';
    });

    if (isHost) {
        btnDraw.addEventListener('click', () => {
            btnReveal.style.display = 'inline-block';
            socket.emit('mlt_draw', { roomCode });
        });

        btnReveal.addEventListener('click', () => {
            socket.emit('mlt_reveal', { roomCode });
        });
    }

    // 5. Socket Listeners

    // Prompt started - reset voting UI
    socket.on('mlt_prompt_start', (data) => {
        currentVote = null;

        // Animate prompt text
        actionPrompt.style.animation = 'none';
        actionPrompt.offsetHeight;
        actionPrompt.style.animation = 'fadeIn 0.5s ease';
        actionPrompt.textContent = data.prompt;

        // Reset Vote Counter Badge
        votedCountElem.textContent = '0';
        totalPlayersElem.textContent = data.totalPlayers || data.players.length;
        voteStatus.style.display = 'inline-block';

        // Render Voting Grid
        playerButtonsGrid.innerHTML = '';
        data.players.forEach(pName => {
            const btn = document.createElement('button');
            btn.className = 'vote-btn';
            btn.textContent = pName;

            btn.addEventListener('click', () => {
                // Highlight selection
                const existingBtns = playerButtonsGrid.querySelectorAll('.vote-btn');
                existingBtns.forEach(b => b.classList.remove('selected'));

                btn.classList.add('selected');
                currentVote = pName;

                // Send vote to server
                socket.emit('mlt_vote', { roomCode, targetPlayerName: pName });
            });

            playerButtonsGrid.appendChild(btn);
        });

        votingContainer.style.display = 'block';
        resultsContainer.style.display = 'none';

        if (isHost) {
            btnDraw.textContent = 'Next Card';
            btnReveal.style.display = 'inline-block';
        }
    });

    // Live Vote Count Progress Update
    socket.on('mlt_vote_progress', (data) => {
        votedCountElem.textContent = data.votedCount;
        totalPlayersElem.textContent = data.totalPlayers;
    });

    // Round Results Revealed
    socket.on('mlt_results', (data) => {
        voteStatus.style.display = 'none';
        votingContainer.style.display = 'none';
        resultsContainer.style.display = 'block';

        // Render Winner Spotlight
        if (data.winners && data.winners.length > 0) {
            if (data.winners.length === 1) {
                winnerSpotlight.innerHTML = `<strong>${data.winners[0]}</strong> is Most Likely To! (${data.maxVotes} vote${data.maxVotes === 1 ? '' : 's'})`;
            } else {
                winnerSpotlight.innerHTML = `Tie between <strong>${data.winners.join(' & ')}</strong>! (${data.maxVotes} votes each)`;
            }
        } else {
            winnerSpotlight.innerHTML = `Nobody received any votes!`;
        }

        // Render Vote Tallies
        voteTallyList.innerHTML = '';
        Object.entries(data.tallies).sort((a, b) => b[1] - a[1]).forEach(([pName, count]) => {
            const isWinner = data.winners.includes(pName) && data.maxVotes > 0;
            const item = document.createElement('div');
            item.className = `tally-item ${isWinner ? 'is-winner' : ''}`;
            item.innerHTML = `
                <span class="tally-name">${pName}</span>
                <span class="tally-count">${count} vote${count === 1 ? '' : 's'}</span>
            `;
            voteTallyList.appendChild(item);
        });

        if (isHost) {
            btnReveal.style.display = 'none';
        }
    });

    // Legacy draw_action support (if trigger by old socket events)
    socket.on('draw_action', (promptText) => {
        actionPrompt.textContent = promptText;
    });
});
