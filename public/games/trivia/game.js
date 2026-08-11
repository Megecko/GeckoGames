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

    const playerScoreDisplay = document.getElementById('player-score-display');
    const qCounter = document.getElementById('q-counter');
    const answeredCounter = document.getElementById('answered-counter');
    const timerContainer = document.getElementById('timer-container');
    const timerBar = document.getElementById('timer-bar');
    const timerText = document.getElementById('timer-text');
    
    const questionDisplay = document.getElementById('question-display');
    const answersContainer = document.getElementById('answers-container');
    const scorePopup = document.getElementById('score-popup');
    
    const btnNext = document.getElementById('btn-next');
    const btnLeave = document.getElementById('btn-leave');
    const leaderboardList = document.getElementById('leaderboard-list');

    const podiumScreen = document.getElementById('podium-screen');
    const podiumRanks = document.getElementById('podium-ranks');
    const btnRestart = document.getElementById('btn-restart');

    let questionStartTime = 0;
    let timerInterval = null;
    let durationSec = 15;
    let hasSubmitted = false;
    let gameStarted = false;

    if (isHost) {
        btnNext.style.display = 'block';
        btnNext.textContent = 'Start Speed Trivia';
    }

    // 3. Connect Socket
    const socket = io();

    socket.emit('rejoin_game', { roomCode, playerName, isHost }, (response) => {
        if (!response.success) {
            alert(response.message);
            window.location.href = '/';
        }
    });

    // 4. Host Controls & Navigation
    btnLeave.addEventListener('click', () => {
        window.location.href = '/';
    });

    btnRestart.addEventListener('click', () => {
        window.location.href = '/';
    });

    btnNext.addEventListener('click', () => {
        if (!isHost) return;

        btnNext.style.display = 'none';

        if (!gameStarted) {
            gameStarted = true;
            socket.emit('trivia_start', { roomCode });
        } else {
            socket.emit('trivia_next_question', { roomCode });
        }
    });

    // 5. Socket Event Handlers

    // Question Start
    socket.on('trivia_question_start', (qData) => {
        gameStarted = true;
        hasSubmitted = false;
        questionStartTime = Date.now();
        durationSec = qData.duration || 15;

        // Reset UI
        qCounter.textContent = `Q ${qData.index}/${qData.total}`;
        answeredCounter.style.display = 'block';
        answeredCounter.textContent = `0 / 8 players answered`;
        
        scorePopup.style.display = 'none';
        scorePopup.className = 'score-popup';

        timerContainer.style.display = 'block';
        timerBar.style.width = '100%';
        timerText.textContent = `${durationSec}s`;

        questionDisplay.style.animation = 'none';
        questionDisplay.offsetHeight;
        questionDisplay.style.animation = 'popIn 0.3s ease';
        questionDisplay.textContent = qData.question;

        answersContainer.style.display = 'grid';
        answersContainer.innerHTML = '';

        qData.options.forEach((optText, index) => {
            const btn = document.createElement('button');
            btn.className = 'btn-answer';
            btn.textContent = optText;

            btn.onclick = () => {
                if (hasSubmitted) return;
                hasSubmitted = true;

                const timeTakenMs = Date.now() - questionStartTime;

                // Disable choices
                const allBtns = answersContainer.querySelectorAll('.btn-answer');
                allBtns.forEach(b => b.disabled = true);
                btn.style.borderColor = '#3b82f6';
                btn.style.background = 'rgba(59, 130, 246, 0.25)';

                // Emit answer to server
                socket.emit('trivia_submit_answer', {
                    roomCode,
                    answerIndex: index,
                    timeTakenMs
                });

                scorePopup.style.display = 'block';
                scorePopup.className = 'score-popup good';
                scorePopup.textContent = '🔒 Answer submitted! Calculating speed bonus...';
            };

            answersContainer.appendChild(btn);
        });

        startLocalTimer(durationSec);
    });

    // Player Answered Count Update
    socket.on('trivia_player_answered', (data) => {
        answeredCounter.textContent = `${data.answeredCount} / ${data.totalPlayers} players answered`;
    });

    // Round Results
    socket.on('trivia_round_results', (data) => {
        stopLocalTimer();

        // Reveal correct answer on buttons
        const allBtns = answersContainer.querySelectorAll('.btn-answer');
        allBtns.forEach((btn, index) => {
            btn.disabled = true;
            if (index === data.correctAnswer) {
                btn.classList.add('correct');
            } else if (btn.style.borderColor === 'rgb(59, 130, 246)') {
                btn.classList.add('wrong');
            }
        });

        // Determine client's score for this round
        const myAnswer = data.answers[socket.id];
        scorePopup.style.display = 'block';

        if (myAnswer) {
            if (myAnswer.isCorrect) {
                scorePopup.className = 'score-popup good';
                scorePopup.innerHTML = `🎉 Correct! <strong>+${myAnswer.pointsEarned} PTS</strong> (Speed Bonus: ${(myAnswer.timeTakenMs / 1000).toFixed(2)}s)`;
            } else {
                scorePopup.className = 'score-popup bad';
                scorePopup.innerHTML = `❌ Wrong answer! <strong>0 PTS</strong> (Correct: ${data.correctAnswerText})`;
            }
        } else {
            scorePopup.className = 'score-popup bad';
            scorePopup.innerHTML = `⏰ Time's Up! <strong>0 PTS</strong> (Correct: ${data.correctAnswerText})`;
        }

        // Render Leaderboard
        renderLeaderboard(data.leaderboard);

        // Host button control
        if (isHost) {
            btnNext.style.display = 'block';
            btnNext.textContent = data.isLastQuestion ? 'View Final Podium 🏆' : 'Next Question ➔';
        }
    });

    // Game Over Podium
    socket.on('trivia_game_over', (data) => {
        stopLocalTimer();
        renderPodium(data.leaderboard);
    });

    // Helper: Timer Animation
    function startLocalTimer(seconds) {
        stopLocalTimer();

        const totalMs = seconds * 1000;
        const startTime = Date.now();

        timerInterval = setInterval(() => {
            const elapsed = Date.now() - startTime;
            const remaining = Math.max(0, totalMs - elapsed);
            const percent = (remaining / totalMs) * 100;

            timerBar.style.width = `${percent}%`;
            timerText.textContent = `${Math.ceil(remaining / 1000)}s`;

            if (remaining <= 0) {
                stopLocalTimer();
                // Disable unanswered buttons
                if (!hasSubmitted) {
                    hasSubmitted = true;
                    const allBtns = answersContainer.querySelectorAll('.btn-answer');
                    allBtns.forEach(b => b.disabled = true);
                }
            }
        }, 50);
    }

    function stopLocalTimer() {
        if (timerInterval) {
            clearInterval(timerInterval);
            timerInterval = null;
        }
    }

    // Helper: Render Leaderboard
    function renderLeaderboard(leaderboard) {
        leaderboardList.innerHTML = '';

        leaderboard.forEach((player, index) => {
            const item = document.createElement('div');
            item.className = 'leader-item';

            const rankBadge = index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `${index + 1}.`;
            const isMe = (player.name === playerName);

            item.innerHTML = `
                <span class="leader-rank">${rankBadge}</span>
                <span class="leader-name">${player.name} ${isMe ? '<strong>(You)</strong>' : ''}</span>
                <div>
                    <span class="leader-score">${player.score} pts</span>
                    ${player.roundPoints > 0 ? `<span class="leader-round-pts">+${player.roundPoints}</span>` : ''}
                </div>
            `;

            if (isMe) {
                playerScoreDisplay.textContent = player.score;
            }

            leaderboardList.appendChild(item);
        });
    }

    // Helper: Render Podium
    function renderPodium(leaderboard) {
        podiumScreen.style.display = 'flex';
        podiumRanks.innerHTML = '';

        const top3 = [leaderboard[1], leaderboard[0], leaderboard[2]]; // 2nd, 1st, 3rd

        top3.forEach((p, idx) => {
            if (!p) return;
            const rankClass = idx === 1 ? 'podium-1' : idx === 0 ? 'podium-2' : 'podium-3';
            const medal = idx === 1 ? '🥇 1st' : idx === 0 ? '🥈 2nd' : '🥉 3rd';

            const stand = document.createElement('div');
            stand.className = 'podium-stand';

            stand.innerHTML = `
                <div class="podium-player">${p.name}</div>
                <div class="podium-pts">${p.score} pts</div>
                <div class="podium-bar ${rankClass}">${medal}</div>
            `;

            podiumRanks.appendChild(stand);
        });
    }
});
