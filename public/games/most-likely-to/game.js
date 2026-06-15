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

    // 2. Setup UI
    document.getElementById('room-code-display').textContent = roomCode;
    document.getElementById('player-name-display').textContent = playerName;
    
    const btnDraw = document.getElementById('btn-draw');
    const btnLeave = document.getElementById('btn-leave');
    const actionPrompt = document.getElementById('action-prompt');

    if (isHost) {
        btnDraw.style.display = 'block';
        actionPrompt.textContent = "You are the host! Draw a card to start.";
    }

    // Prompts library
    const prompts = [
        "Most likely to forget their own birthday?",
        "Most likely to become a millionaire?",
        "Most likely to trip on flat ground?",
        "Most likely to survive a zombie apocalypse?",
        "Most likely to sleep through an alarm?",
        "Most likely to get lost in their own hometown?",
        "Most likely to eat something off the floor?",
        "Most likely to win a reality TV show?"
    ];

    // 3. Connect to Socket and Rejoin
    const socket = io({
        transports: ['websocket'],
        extraHeaders: {
            "Bypass-Tunnel-Reminder": "true"
        }
    });

    socket.emit('rejoin_game', { roomCode, playerName, isHost }, (response) => {
        if (!response.success) {
            alert(response.message);
            window.location.href = '/';
        } else {
            const me = response.players.find(p => p.name === playerName);
            if (me && me.isHost) {
                sessionStorage.setItem('isHost', 'true');
                btnDraw.style.display = 'block';
                actionPrompt.textContent = "You are the host! Draw a card to start.";
            }
        }
    });

    socket.on('host_changed', (newHost) => {
        if (newHost.name === playerName) {
            sessionStorage.setItem('isHost', 'true');
            btnDraw.style.display = 'block';
            actionPrompt.textContent = "You are the host! Draw a card to start.";
        }
    });

    // 4. Game Events
    btnLeave.addEventListener('click', () => {
        window.location.href = '/';
    });

    btnDraw.addEventListener('click', () => {
        if (!isHost) return;
        
        // Pick random prompt
        const randomPrompt = prompts[Math.floor(Math.random() * prompts.length)];
        
        // Broadcast it
        socket.emit('draw_action', { roomCode, prompt: randomPrompt });
    });

    // Handle broadcasted draw
    socket.on('draw_action', (promptText) => {
        // Re-trigger animation
        actionPrompt.style.animation = 'none';
        actionPrompt.offsetHeight; 
        actionPrompt.style.animation = 'fadeIn 0.5s ease';
        
        actionPrompt.textContent = promptText;
    });
});
