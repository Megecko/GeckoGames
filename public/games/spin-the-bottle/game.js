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
    
    const btnSpin = document.getElementById('btn-spin');
    const btnLeave = document.getElementById('btn-leave');
    const actionPrompt = document.getElementById('action-prompt');
    const bottle = document.getElementById('bottle');

    if (isHost) {
        btnSpin.style.display = 'block';
        actionPrompt.textContent = "You are the host! Spin to pick a player.";
    }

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
                btnSpin.style.display = 'block';
                actionPrompt.textContent = "You are the host! Spin to pick a player.";
            }
        }
    });

    socket.on('host_changed', (newHost) => {
        if (newHost.name === playerName) {
            sessionStorage.setItem('isHost', 'true');
            btnSpin.style.display = 'block';
            actionPrompt.textContent = "You are the host! Spin to pick a player.";
        }
    });

    // 4. Game Events
    btnLeave.addEventListener('click', () => {
        window.location.href = '/';
    });

    let currentRotation = 0;

    btnSpin.addEventListener('click', () => {
        if (!isHost) return;
        
        btnSpin.disabled = true;
        // Generate random rotation (multiple spins + random stop)
        const randomSpins = 3 + Math.floor(Math.random() * 5); // 3 to 7 spins
        const extraDegrees = Math.floor(Math.random() * 360);
        const totalDegrees = (randomSpins * 360) + extraDegrees;
        
        // Let server know we spun
        socket.emit('spin_action', { roomCode, rotation: totalDegrees });
    });

    // We can handle the broadcasted spin
    socket.on('spin_action', (rotation) => {
        currentRotation += rotation;
        bottle.style.transform = `rotate(${currentRotation}deg)`;
        actionPrompt.textContent = "Spinning...";
        
        // Wait for animation to finish
        setTimeout(() => {
            actionPrompt.textContent = "Truth or Dare time! (Prompt logic here)";
            if (isHost) btnSpin.disabled = false;
        }, 3000); // 3 seconds matches CSS transition
    });
});
