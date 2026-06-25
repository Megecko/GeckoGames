const socket = io();
const roomCode = sessionStorage.getItem('roomCode') || 'TEST';
const playerName = sessionStorage.getItem('playerName') || 'Player';
const isHost = sessionStorage.getItem('isHost') === 'true';

const questionText = document.getElementById('question-text');
const choicesContainer = document.getElementById('choices-container');
const scoreDisplay = document.getElementById('score-display');
let mySelection = null;

socket.emit('rejoin_game', { roomCode, playerName, isHost }, (response) => {
    if (!response.success) { questionText.textContent = "Error: Room connection failed."; }
});

socket.on('next_trivia_question', (data) => {
    mySelection = null;
    questionText.textContent = `Q${data.currentIndex + 1}/${data.totalQuestions}: ${data.question}`;
    choicesContainer.innerHTML = '';
    data.choices.forEach(choice => {
        const btn = document.createElement('button');
        btn.className = 'choice-btn';
        btn.textContent = choice;
        btn.onclick = () => {
            if (mySelection === null) {
                mySelection = choice;
                btn.classList.add('selected');
                disableAllButtons();
                socket.emit('submit_trivia_answer', { roomCode, selectedAnswer: choice });
            }
        };
        choicesContainer.appendChild(btn);
    });
});

socket.on('reveal_trivia_answer', (data) => {
    const buttons = choicesContainer.getElementsByTagName('button');
    for (let btn of buttons) {
        if (btn.textContent === data.correctAnswer) { btn.className = 'choice-btn correct'; }
        else if (btn.textContent === mySelection) { btn.className = 'choice-btn wrong'; }
    }
});

socket.on('trivia_game_over', (data) => {
    questionText.textContent = "Game Over! Final Scores:";
    choicesContainer.innerHTML = '';
    scoreDisplay.innerHTML = '';
    const sortedScores = Object.values(data.scores).sort((a, b) => b.score - a.score);
    sortedScores.forEach(p => {
        const row = document.createElement('div');
        row.style.margin = '10px 0'; row.style.fontSize = '1.2rem';
        row.textContent = `${p.name}: ${p.score} pts`;
        choicesContainer.appendChild(row);
    });
});

function disableAllButtons() {
    const buttons = choicesContainer.getElementsByTagName('button');
    for (let btn of buttons) { btn.disabled = true; }
}