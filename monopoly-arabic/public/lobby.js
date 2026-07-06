const socket = io();

function getName() {
    const name = document.getElementById('playerName').value.trim();
    if (!name) { alert('من فضلك أدخل اسمك'); return null; }
    localStorage.setItem('playerName', name);
    return name;
}

// دعم الدخول عبر الرابط ?room=XXXX
window.addEventListener('load', () => {
    const params = new URLSearchParams(location.search);
    const roomId = params.get('room');
    const savedName = localStorage.getItem('playerName');
    if (savedName) document.getElementById('playerName').value = savedName;
    if (roomId) {
        document.getElementById('roomCode').value = roomId;
    }
});

function createPrivate() {
    const name = getName(); if (!name) return;
    socket.emit('createRoom', { playerName: name, isPrivate: true }, (res) => {
        if (res.success) goToGame(res.roomId, name);
    });
}

function createPublic() {
    const name = getName(); if (!name) return;
    socket.emit('createRoom', { playerName: name, isPrivate: false }, (res) => {
        if (res.success) goToGame(res.roomId, name);
    });
}

function joinRandom() {
    const name = getName(); if (!name) return;
    socket.emit('joinRandom', { playerName: name }, (res) => {
        if (res.success) goToGame(res.roomId, name);
    });
}

function joinPrivate() {
    const name = getName(); if (!name) return;
    const roomId = document.getElementById('roomCode').value.trim();
    if (!roomId) return alert('أدخل رمز الغرفة');
    socket.emit('joinRoom', { roomId, playerName: name }, (res) => {
        if (res.success) goToGame(res.roomId, name);
        else alert(res.error);
    });
}

function goToGame(roomId, name) {
    sessionStorage.setItem('roomId', roomId);
    sessionStorage.setItem('playerName', name);
    location.href = `game.html?room=${roomId}`;
}