document.addEventListener('DOMContentLoaded', () => {
    // UI Elements
    const screens = {
        home: document.getElementById('screen-home'),
        lobby: document.getElementById('screen-lobby')
    };
    
    // Home Screen
    const nameInput = document.getElementById('player-name-input');
    const nameError = document.getElementById('name-error');
    const btnCreateLobby = document.getElementById('btn-create-lobby');
    const btnJoinLobby = document.getElementById('btn-join-lobby');
    const roomCodeInput = document.getElementById('room-code-input');
    const joinError = document.getElementById('join-error');
    
    // Lobby Screen
    const lobbyCodeDisplay = document.getElementById('lobby-code-display');
    const playersList = document.getElementById('players-list');
    const playerCount = document.getElementById('player-count');
    const btnLeaveLobby = document.getElementById('btn-leave-lobby');
    
    // Game Selection Elements
    const hostGameSelection = document.getElementById('host-game-selection');
    const playerGameSelection = document.getElementById('player-game-selection');
    const gameOptions = document.querySelectorAll('.game-option');
    const btnStartGame = document.getElementById('btn-start-game');
    const playerStatusMsg = document.getElementById('player-status-msg');

    // State
    let playerName = '';
    let currentRoomCode = '';
    let isHost = false;
    let selectedGame = null;
    let socket = null;

    // --- Navigation ---
    function showScreen(screenName) {
        Object.values(screens).forEach(s => s.classList.remove('active'));
        screens[screenName].classList.add('active');
    }

    // --- Init Socket ---
    function initSocket() {
        if (socket) return;
        try {
            socket = io({
                transports: ['websocket'],
                extraHeaders: {
                    "Bypass-Tunnel-Reminder": "true"
                }
            });
        } catch (e) {
            alert(" Connection Error!\n\nIt looks like the server is not running.\nMake sure you have installed Node.js and run 'node server.js' in your terminal, then open http://localhost:3000 in your browser.");
            throw e; 
        }

        socket.on('player_joined', (player) => {
            addPlayerToList(player);
            updatePlayerCount();
        });

        socket.on('player_left', (playerId) => {
            const playerElement = document.getElementById(`player-${playerId}`);
            if (playerElement) {
                playerElement.remove();
                updatePlayerCount();
            }
        });

        socket.on('host_changed', (newHost) => {
            if (newHost.id === socket.id) {
                isHost = true;
                setupGameSelectionUI();
            }
            const hostBadge = document.createElement('span');
            hostBadge.className = 'player-host-badge';
            hostBadge.textContent = 'HOST';
            
            const li = document.getElementById(`player-${newHost.id}`);
            if(li) {
                li.appendChild(hostBadge);
            }
        });

        socket.on('game_selected', (gameId) => {
            if (!isHost) {
                const gameName = getGameName(gameId);
                playerStatusMsg.innerHTML = `Host selected <strong>${gameName}</strong>.<br>Waiting to start!`;
            }
        });

        socket.on('navigate_to_game', (gameId) => {
            // Save state for the next page to read
            sessionStorage.setItem('playerName', playerName);
            sessionStorage.setItem('roomCode', currentRoomCode);
            sessionStorage.setItem('isHost', isHost);
            
            // Redirect to the game folder
            window.location.href = `/games/${gameId}/game.html`;
        });
    }

    function getGameName(id) {
        if (id === 'spin-the-bottle') return 'Spin the Bottle';
        if (id === 'most-likely-to') return 'Most Likely To';
        if (id === 'trivia') return 'Trivia';
        return 'a game';
    }

    // --- Helper: Validate Name ---
    function validateName() {
        const name = nameInput.value.trim();
        if (name.length === 0) {
            nameError.textContent = 'Please enter a nickname first!';
            nameInput.style.animation = 'none';
            nameInput.offsetHeight; /* trigger reflow */
            nameInput.style.animation = 'shake 0.5s';
            return false;
        }
        nameError.textContent = '';
        playerName = name;
        return true;
    }

    // --- Events ---
    
    // 1. Create Lobby
    btnCreateLobby.addEventListener('click', () => {
        if (!validateName()) return;
        
        initSocket();
        btnCreateLobby.disabled = true;
        btnCreateLobby.textContent = 'Creating...';
        
        socket.emit('create_lobby', { playerName }, (response) => {
            btnCreateLobby.disabled = false;
            btnCreateLobby.textContent = 'Host Game';
            
            if (response.success) {
                currentRoomCode = response.roomCode;
                isHost = true;
                setupLobbyUI(response.roomCode, response.players);
            }
        });
    });

    // 2. Join Lobby
    btnJoinLobby.addEventListener('click', () => {
        if (!validateName()) return;

        const code = roomCodeInput.value.trim().toUpperCase();
        if (code.length !== 4) {
            joinError.textContent = 'Code must be 4 letters';
            return;
        }
        
        joinError.textContent = '';
        initSocket();
        
        btnJoinLobby.disabled = true;
        btnJoinLobby.textContent = 'Joining...';
        
        socket.emit('join_lobby', { roomCode: code, playerName }, (response) => {
            btnJoinLobby.disabled = false;
            btnJoinLobby.textContent = 'Join Game';
            
            if (response.success) {
                currentRoomCode = response.roomCode;
                isHost = false;
                setupLobbyUI(response.roomCode, response.players);
            } else {
                joinError.textContent = response.message || 'Failed to join lobby';
            }
        });
    });

    roomCodeInput.addEventListener('input', (e) => {
        e.target.value = e.target.value.toUpperCase();
        joinError.textContent = '';
    });
    
    roomCodeInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') btnJoinLobby.click();
    });

    // 3. Leave Lobby
    btnLeaveLobby.addEventListener('click', () => {
        window.location.reload();
    });

    // 4. Game Selection (Host only)
    gameOptions.forEach(option => {
        option.addEventListener('click', () => {
            if (!isHost) return;
            
            // Remove active class from all
            gameOptions.forEach(opt => opt.classList.remove('active'));
            // Add to clicked
            option.classList.add('active');
            
            selectedGame = option.dataset.game;
            
            // Enable start button
            btnStartGame.disabled = false;
            btnStartGame.textContent = `Start ${getGameName(selectedGame)}`;
            
            // Broadcast selection to players
            socket.emit('select_game', { roomCode: currentRoomCode, gameId: selectedGame });
        });
    });

    // 5. Start Game
    btnStartGame.addEventListener('click', () => {
        if (selectedGame) {
            socket.emit('start_game', { roomCode: currentRoomCode, gameId: selectedGame });
        }
    });


    // --- UI Helpers ---
    function setupLobbyUI(code, players) {
        lobbyCodeDisplay.textContent = code;
        playersList.innerHTML = '';
        
        players.forEach(p => addPlayerToList(p));
        updatePlayerCount();
        setupGameSelectionUI();
        
        showScreen('lobby');
    }
    
    function setupGameSelectionUI() {
        if (isHost) {
            hostGameSelection.style.display = 'block';
            playerGameSelection.style.display = 'none';
        } else {
            hostGameSelection.style.display = 'none';
            playerGameSelection.style.display = 'flex';
        }
    }

    function addPlayerToList(player) {
        const li = document.createElement('li');
        li.className = 'player-item';
        li.id = `player-${player.id}`;
        
        const nameSpan = document.createElement('span');
        nameSpan.className = 'player-name';
        nameSpan.textContent = player.name;
        
        const badges = document.createElement('div');
        
        if (player.id === socket?.id) {
            const meBadge = document.createElement('span');
            meBadge.className = 'player-me-badge';
            meBadge.textContent = '(You) ';
            badges.appendChild(meBadge);
        }
        
        if (player.isHost) {
            const hostBadge = document.createElement('span');
            hostBadge.className = 'player-host-badge';
            hostBadge.textContent = 'HOST';
            badges.appendChild(hostBadge);
        }
        
        li.appendChild(nameSpan);
        li.appendChild(badges);
        playersList.appendChild(li);
    }

    function updatePlayerCount() {
        const count = playersList.children.length;
        playerCount.textContent = count;
    }
});

const style = document.createElement('style');
style.textContent = `
@keyframes shake {
    0%, 100% { transform: translateX(0); }
    25% { transform: translateX(-5px); }
    75% { transform: translateX(5px); }
}`;
document.head.appendChild(style);
