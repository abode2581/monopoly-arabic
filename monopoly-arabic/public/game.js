const socket = io();
const params = new URLSearchParams(location.search);
const roomId = params.get('room') || sessionStorage.getItem('roomId');
const playerName = sessionStorage.getItem('playerName');
let currentRoom = null;
let myId = null;
let pendingBuy = null;

if (!roomId || !playerName) location.href = 'index.html';

// عرض رابط المشاركة
document.getElementById('shareLink').value = `${location.origin}/?room=${roomId}`;

socket.on('connect', () => {
    myId = socket.id;
    // إعادة الانضمام
    socket.emit('joinRoom', { roomId, playerName }, (res) => {
        if (!res.success) {
            alert(res.error);
            location.href = 'index.html';
        } else {
            currentRoom = res.room;
            buildBoard();
            renderAll();
        }
    });
});

socket.on('roomUpdate', (room) => {
    currentRoom = room;
    renderAll();
});

socket.on('gameStarted', (room) => {
    currentRoom = room;
    closeSettings();
    renderAll();
});

socket.on('diceRolled', ({ d1, d2, playerId, newPos }) => {
    document.getElementById('die1').textContent = d1;
    document.getElementById('die2').textContent = d2;
});

socket.on('canBuy', ({ cellIndex, cell }) => {
    pendingBuy = cellIndex;
    document.getElementById('buyTitle').textContent = `${cell.country || ''} ${cell.name}`;
    document.getElementById('buyInfo').innerHTML = `
        <p>💰 السعر: <strong>$${cell.price}</strong></p>
        <p>💵 الإيجار: <strong>$${cell.rent}</strong></p>
    `;
    document.getElementById('buyModal').classList.remove('hidden');
});

socket.on('chatMessage', (msg) => {
    addChatMessage(msg);
});

socket.on('gameOver', ({ winner }) => {
    alert(`🏆 ${winner.name} فاز باللعبة!`);
});

// بناء اللوحة
function buildBoard() {
    const board = document.getElementById('board');
    const positions = getBoardPositions();
    boardData.forEach((cell, i) => {
        const div = document.createElement('div');
        div.className = 'cell cell-' + (cell.color || cell.type);
        div.style.gridColumn = positions[i].col;
        div.style.gridRow = positions[i].row;
        div.innerHTML = `
            ${cell.color ? `<div class="color-bar bg-${cell.color}"></div>` : ''}
            <div class="cell-name">${cell.country || ''} ${cell.name}</div>
            ${cell.price ? `<div class="cell-price">$${cell.price}</div>` : ''}
            <div class="tokens" id="tokens-${i}"></div>
            <div class="houses" id="houses-${i}"></div>
        `;
        div.id = `cell-${i}`;
        div.onclick = () => showPropertyInfo(i);
        board.appendChild(div);
    });
}

function getBoardPositions() {
    const pos = [];
    for (let i = 0; i <= 10; i++) pos.push({ col: 11 - i, row: 11 });
    for (let i = 1; i <= 9; i++) pos.push({ col: 1, row: 11 - i });
    for (let i = 0; i <= 10; i++) pos.push({ col: 1 + i, row: 1 });
    for (let i = 1; i <= 9; i++) pos.push({ col: 11, row: 1 + i });
    return pos;
}

// عرض جميع البيانات
function renderAll() {
    if (!currentRoom) return;
    renderPlayers();
    renderTokens();
    renderProperties();
    renderMyProperties();
    renderLog();
    renderControls();
    renderHouses();
}

function renderPlayers() {
    const list = document.getElementById('playersList');
    list.innerHTML = currentRoom.players.map((p, i) => `
        <div class="player-card ${i === currentRoom.currentTurn ? 'active' : ''} ${p.bankrupt ? 'bankrupt' : ''}">
            <div class="player-color" style="background:${p.color}"></div>
            <div class="player-info">
                <div class="player-name">
                    ${p.name} ${p.isHost ? '👑' : ''} ${p.inJail ? '🔒' : ''}
                    ${!p.connected ? '⚠️' : ''}
                </div>
                <div class="player-money">💰 $${p.money}</div>
            </div>
        </div>
    `).join('');
}

function renderTokens() {
    document.querySelectorAll('.tokens').forEach(el => el.innerHTML = '');
    currentRoom.players.forEach(p => {
        if (p.bankrupt) return;
        const el = document.getElementById(`tokens-${p.position}`);
        if (el) {
            el.innerHTML += `<div class="token" style="background:${p.color}" title="${p.name}"></div>`;
        }
    });
}

function renderProperties() {
    Object.entries(currentRoom.properties).forEach(([idx, prop]) => {
        const cell = document.getElementById(`cell-${idx}`);
        const owner = currentRoom.players.find(p => p.id === prop.ownerId);
        if (owner && cell) {
            cell.style.borderTop = `4px solid ${owner.color}`;
            if (prop.mortgaged) cell.style.opacity = '0.5';
        }
    });
}

function renderHouses() {
    document.querySelectorAll('.houses').forEach(el => el.innerHTML = '');
    Object.entries(currentRoom.properties).forEach(([idx, prop]) => {
        const el = document.getElementById(`houses-${idx}`);
        if (el && prop.houses > 0) {
            if (prop.houses === 5) el.innerHTML = '🏨';
            else el.innerHTML = '🏠'.repeat(prop.houses);
        }
    });
}

function renderMyProperties() {
    const me = currentRoom.players.find(p => p.id === myId);
    if (!me) return;
    document.getElementById('propCount').textContent = me.properties.length;
    const div = document.getElementById('myProperties');
    div.innerHTML = me.properties.map(i => {
        const cell = boardData[i];
        const prop = currentRoom.properties[i];
        return `
            <div class="my-prop-item" onclick="showPropertyInfo(${i})">
                <div class="prop-color bg-${cell.color || 'gray'}"></div>
                <span>${cell.country || ''} ${cell.name}</span>
                <span>${prop.houses === 5 ? '🏨' : '🏠'.repeat(prop.houses)}</span>
            </div>
        `;
    }).join('');
}

function renderLog() {
    const log = document.getElementById('gameLog');
    log.innerHTML = currentRoom.log.slice(0, 15).map(l => 
        `<div class="log-item">▸ ${l.text}</div>`
    ).join('');
}

function renderControls() {
    const me = currentRoom.players.find(p => p.id === myId);
    const isMyTurn = currentRoom.started && currentRoom.players[currentRoom.currentTurn]?.id === myId;
    document.getElementById('rollBtn').style.display = isMyTurn ? 'block' : 'none';
    document.getElementById('endBtn').style.display = isMyTurn ? 'block' : 'none';
    
    // زر بدء اللعبة يظهر للهوست
    const startBtn = document.getElementById('startGameBtn');
    if (startBtn) {
        startBtn.style.display = (me?.isHost && !currentRoom.started) ? 'block' : 'none';
    }
}

// أفعال
function rollDice() {
    socket.emit('rollDice', { roomId });
}

function endTurn() {
    socket.emit('endTurn', { roomId });
}

function buyProp() {
    if (pendingBuy !== null) {
        socket.emit('buyProperty', { roomId, cellIndex: pendingBuy });
        closeBuy();
    }
}

function closeBuy() {
    document.getElementById('buyModal').classList.add('hidden');
    pendingBuy = null;
}

function declareBankrupt() {
    if (confirm('هل أنت متأكد من الإفلاس؟')) {
        socket.emit('bankrupt', { roomId });
    }
}

function showPropertyInfo(idx) {
    const cell = boardData[idx];
    if (!cell.price) return;
    const prop = currentRoom.properties[idx];
    const me = currentRoom.players.find(p => p.id === myId);
    const isMine = prop?.ownerId === myId;
    
    const content = document.getElementById('propModalContent');
    content.innerHTML = `
        <h2>${cell.country || ''} ${cell.name}</h2>
        <div class="prop-info">
            <p>💰 السعر: $${cell.price}</p>
            <p>💵 الإيجار: $${cell.rent}</p>
            ${cell.color ? `
                <p>🏠 مع بيت: $${cell.rent * 2}</p>
                <p>🏠🏠 مع بيتين: $${cell.rent * 3}</p>
                <p>🏠🏠🏠 مع 3 بيوت: $${cell.rent * 5}</p>
                <p>🏨 مع فندق: $${cell.rent * 10}</p>
            ` : ''}
            ${prop ? `<p>👤 المالك: ${currentRoom.players.find(p=>p.id===prop.ownerId)?.name}</p>` : ''}
        </div>
        ${isMine && cell.color ? `
            <button class="btn-primary" onclick="buildHouse(${idx})">🏗️ بناء بيت ($50)</button>
        ` : ''}
        ${isMine ? `
            <button class="btn-secondary" onclick="mortgageProperty(${idx})">
                ${prop.mortgaged ? '💰 فك الرهن' : '📄 رهن العقار'}
            </button>
        ` : ''}
        <button class="btn-cancel" onclick="closePropModal()">إغلاق</button>
    `;
    document.getElementById('propModal').classList.remove('hidden');
}

function buildHouse(idx) {
    socket.emit('buildHouse', { roomId, cellIndex: idx });
    closePropModal();
}

function mortgageProperty(idx) {
    socket.emit('mortgage', { roomId, cellIndex: idx });
    closePropModal();
}

function closePropModal() {
    document.getElementById('propModal').classList.add('hidden');
}

// الدردشة
function sendChat() {
    const input = document.getElementById('chatInput');
    if (input.value.trim()) {
        socket.emit('chat', { roomId, message: input.value.trim() });
        input.value = '';
    }
}

document.getElementById('chatInput').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') sendChat();
});

function addChatMessage(msg) {
    const div = document.getElementById('chatMessages');
    const time = new Date(msg.time).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' });
    div.innerHTML += `
        <div class="chat-msg">
            <strong style="color:${msg.color}">${msg.name}</strong>
            <span class="chat-time">${time}</span>
            <div>${msg.text}</div>
        </div>
    `;
    div.scrollTop = div.scrollHeight;
}

// نسخ الرابط
function copyLink() {
    const input = document.getElementById('shareLink');
    input.select();
    document.execCommand('copy');
    alert('✅ تم نسخ الرابط!');
}

// الإعدادات
function toggleSettings() {
    document.getElementById('settingsModal').classList.remove('hidden');
    if (currentRoom) {
        document.getElementById('startingCash').value = currentRoom.settings.startingCash;
        document.getElementById('maxPlayers').value = currentRoom.settings.maxPlayers;
        document.getElementById('x2rent').checked = currentRoom.settings.x2rent;
        document.getElementById('vacationCash').checked = currentRoom.settings.vacationCash;
        document.getElementById('auction').checked = currentRoom.settings.auction;
        document.getElementById('noRentInPrison').checked = currentRoom.settings.noRentInPrison;
        document.getElementById('randomOrder').checked = currentRoom.settings.randomOrder;
    }
}

function closeSettings() {
    document.getElementById('settingsModal').classList.add('hidden');
}

function saveSettings() {
    const settings = {
        startingCash: parseInt(document.getElementById('startingCash').value),
        maxPlayers: parseInt(document.getElementById('maxPlayers').value),
        x2rent: document.getElementById('x2rent').checked,
        vacationCash: document.getElementById('vacationCash').checked,
        auction: document.getElementById('auction').checked,
        noRentInPrison: document.getElementById('noRentInPrison').checked,
        randomOrder: document.getElementById('randomOrder').checked
    };
    socket.emit('updateSettings', { roomId, settings });
    alert('✅ تم حفظ الإعدادات');
}

function startGame() {
    if (currentRoom.players.length < 2) return alert('تحتاج لاعبين على الأقل!');
    socket.emit('startGame', { roomId });
}