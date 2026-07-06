const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

const rooms = {}; // { roomId: { players, currentTurn, board, settings, ... } }

function generateRoomId() {
    return Math.random().toString(36).substring(2, 8);
}

function createRoom(isPrivate = true) {
    const id = generateRoomId();
    rooms[id] = {
        id,
        isPrivate,
        players: [],
        currentTurn: 0,
        started: false,
        properties: {}, // { cellIndex: { ownerId, houses, mortgaged } }
        hostId: null,
        chat: [],
        settings: {
            startingCash: 1500,
            x2rent: false,
            vacationCash: false,
            auction: false,
            noRentInPrison: false,
            mortgage: true,
            evenBuild: true,
            randomOrder: true,
            maxPlayers: 6
        },
        log: []
    };
    return id;
}

io.on('connection', (socket) => {
    console.log('اتصال جديد:', socket.id);

    // إنشاء غرفة
    socket.on('createRoom', ({ playerName, isPrivate }, cb) => {
        const roomId = createRoom(isPrivate);
        const room = rooms[roomId];
        const player = {
            id: socket.id,
            name: playerName,
            color: getColor(0),
            money: room.settings.startingCash,
            position: 0,
            properties: [],
            inJail: false,
            jailTurns: 0,
            isHost: true,
            connected: true
        };
        room.players.push(player);
        room.hostId = socket.id;
        socket.join(roomId);
        cb({ success: true, roomId, room });
    });

    // الانضمام لغرفة
    socket.on('joinRoom', ({ roomId, playerName }, cb) => {
        const room = rooms[roomId];
        if (!room) return cb({ success: false, error: 'الغرفة غير موجودة' });
        if (room.started) return cb({ success: false, error: 'اللعبة بدأت بالفعل' });
        if (room.players.length >= room.settings.maxPlayers) 
            return cb({ success: false, error: 'الغرفة ممتلئة' });

        const player = {
            id: socket.id,
            name: playerName,
            color: getColor(room.players.length),
            money: room.settings.startingCash,
            position: 0,
            properties: [],
            inJail: false,
            jailTurns: 0,
            isHost: false,
            connected: true
        };
        room.players.push(player);
        socket.join(roomId);
        cb({ success: true, roomId, room });
        io.to(roomId).emit('roomUpdate', room);
    });

    // انضمام عشوائي
    socket.on('joinRandom', ({ playerName }, cb) => {
        const publicRoom = Object.values(rooms).find(r => 
            !r.isPrivate && !r.started && r.players.length < r.settings.maxPlayers
        );
        if (publicRoom) {
            socket.emit('joinRoom', { roomId: publicRoom.id, playerName });
            cb({ success: true, roomId: publicRoom.id });
        } else {
            const roomId = createRoom(false);
            const room = rooms[roomId];
            room.players.push({
                id: socket.id, name: playerName, color: getColor(0),
                money: room.settings.startingCash, position: 0, properties: [],
                inJail: false, jailTurns: 0, isHost: true, connected: true
            });
            room.hostId = socket.id;
            socket.join(roomId);
            cb({ success: true, roomId, room });
        }
    });

    // تحديث الإعدادات (Host فقط)
    socket.on('updateSettings', ({ roomId, settings }) => {
        const room = rooms[roomId];
        if (!room || room.hostId !== socket.id) return;
        room.settings = { ...room.settings, ...settings };
        // تحديث أموال اللاعبين إذا تغيرت
        room.players.forEach(p => p.money = room.settings.startingCash);
        io.to(roomId).emit('roomUpdate', room);
    });

    // بدء اللعبة
    socket.on('startGame', ({ roomId }) => {
        const room = rooms[roomId];
        if (!room || room.hostId !== socket.id) return;
        if (room.players.length < 2) return;
        
        if (room.settings.randomOrder) {
            room.players.sort(() => Math.random() - 0.5);
        }
        room.started = true;
        room.currentTurn = 0;
        addLog(room, `🎮 اللعبة بدأت! دور ${room.players[0].name}`);
        io.to(roomId).emit('gameStarted', room);
    });

    // رمي النرد
    socket.on('rollDice', ({ roomId }) => {
        const room = rooms[roomId];
        if (!room || !room.started) return;
        const player = room.players[room.currentTurn];
        if (player.id !== socket.id) return;

        const d1 = Math.floor(Math.random() * 6) + 1;
        const d2 = Math.floor(Math.random() * 6) + 1;
        const total = d1 + d2;

        if (player.inJail) {
            if (d1 === d2) {
                player.inJail = false;
                player.jailTurns = 0;
                addLog(room, `🔓 ${player.name} خرج من السجن!`);
            } else {
                player.jailTurns++;
                if (player.jailTurns >= 3) {
                    player.money -= 50;
                    player.inJail = false;
                    player.jailTurns = 0;
                    addLog(room, `${player.name} دفع 50$ وخرج من السجن`);
                } else {
                    io.to(roomId).emit('diceRolled', { d1, d2, playerId: player.id });
                    addLog(room, `${player.name} فشل في الخروج من السجن`);
                    nextTurn(room);
                    io.to(roomId).emit('roomUpdate', room);
                    return;
                }
            }
        }

        const oldPos = player.position;
        player.position = (player.position + total) % 40;
        if (player.position < oldPos) {
            player.money += 200;
            addLog(room, `💰 ${player.name} مرّ بالبداية وحصل على 200$`);
        }

        io.to(roomId).emit('diceRolled', { d1, d2, playerId: player.id, newPos: player.position });
        handleLanding(room, player);
        io.to(roomId).emit('roomUpdate', room);
    });

    // شراء عقار
    socket.on('buyProperty', ({ roomId, cellIndex }) => {
        const room = rooms[roomId];
        const player = room.players[room.currentTurn];
        if (player.id !== socket.id) return;
        const cell = boardData[cellIndex];
        if (room.properties[cellIndex] || player.money < cell.price) return;
        
        player.money -= cell.price;
        player.properties.push(cellIndex);
        room.properties[cellIndex] = { ownerId: player.id, houses: 0, mortgaged: false };
        addLog(room, `🏠 ${player.name} اشترى ${cell.name}`);
        io.to(roomId).emit('roomUpdate', room);
    });

    // بناء بيت
    socket.on('buildHouse', ({ roomId, cellIndex }) => {
        const room = rooms[roomId];
        const player = room.players.find(p => p.id === socket.id);
        const prop = room.properties[cellIndex];
        if (!prop || prop.ownerId !== player.id || prop.houses >= 5) return;
        const cost = 50;
        if (player.money < cost) return;
        player.money -= cost;
        prop.houses++;
        addLog(room, `🏗️ ${player.name} بنى بيت في ${boardData[cellIndex].name}`);
        io.to(roomId).emit('roomUpdate', room);
    });

    // رهن عقار
    socket.on('mortgage', ({ roomId, cellIndex }) => {
        const room = rooms[roomId];
        const player = room.players.find(p => p.id === socket.id);
        const prop = room.properties[cellIndex];
        if (!prop || prop.ownerId !== player.id) return;
        const cell = boardData[cellIndex];
        if (prop.mortgaged) {
            const cost = Math.floor(cell.price * 0.55);
            if (player.money < cost) return;
            player.money -= cost;
            prop.mortgaged = false;
            addLog(room, `${player.name} فك رهن ${cell.name}`);
        } else {
            player.money += Math.floor(cell.price * 0.5);
            prop.mortgaged = true;
            addLog(room, `📄 ${player.name} رهن ${cell.name}`);
        }
        io.to(roomId).emit('roomUpdate', room);
    });

    // إنهاء الدور
    socket.on('endTurn', ({ roomId }) => {
        const room = rooms[roomId];
        if (!room) return;
        if (room.players[room.currentTurn].id !== socket.id) return;
        nextTurn(room);
        io.to(roomId).emit('roomUpdate', room);
    });

    // إفلاس
    socket.on('bankrupt', ({ roomId }) => {
        const room = rooms[roomId];
        const player = room.players.find(p => p.id === socket.id);
        if (!player) return;
        // تحرير ممتلكاته
        player.properties.forEach(i => delete room.properties[i]);
        player.properties = [];
        player.money = 0;
        player.bankrupt = true;
        addLog(room, `💀 ${player.name} أفلس!`);
        
        const alive = room.players.filter(p => !p.bankrupt);
        if (alive.length === 1) {
            addLog(room, `🏆 ${alive[0].name} فاز باللعبة!`);
            io.to(roomId).emit('gameOver', { winner: alive[0] });
        } else {
            nextTurn(room);
        }
        io.to(roomId).emit('roomUpdate', room);
    });

    // الدردشة
    socket.on('chat', ({ roomId, message }) => {
        const room = rooms[roomId];
        if (!room) return;
        const player = room.players.find(p => p.id === socket.id);
        if (!player) return;
        const msg = { name: player.name, color: player.color, text: message, time: Date.now() };
        room.chat.push(msg);
        io.to(roomId).emit('chatMessage', msg);
    });

    // قطع الاتصال
    socket.on('disconnect', () => {
        for (const roomId in rooms) {
            const room = rooms[roomId];
            const player = room.players.find(p => p.id === socket.id);
            if (player) {
                player.connected = false;
                if (!room.started) {
                    room.players = room.players.filter(p => p.id !== socket.id);
                    if (room.hostId === socket.id && room.players.length > 0) {
                        room.hostId = room.players[0].id;
                        room.players[0].isHost = true;
                    }
                }
                if (room.players.length === 0 || room.players.every(p => !p.connected)) {
                    delete rooms[roomId];
                } else {
                    io.to(roomId).emit('roomUpdate', room);
                }
            }
        }
    });
});

function nextTurn(room) {
    do {
        room.currentTurn = (room.currentTurn + 1) % room.players.length;
    } while (room.players[room.currentTurn].bankrupt);
    addLog(room, `▶️ دور ${room.players[room.currentTurn].name}`);
}

function handleLanding(room, player) {
    const cell = boardData[player.position];
    
    if (['property', 'airport', 'utility'].includes(cell.type)) {
        const prop = room.properties[player.position];
        if (!prop) {
            io.to(player.id).emit('canBuy', { cellIndex: player.position, cell });
        } else if (prop.ownerId !== player.id && !prop.mortgaged) {
            const owner = room.players.find(p => p.id === prop.ownerId);
            if (owner.inJail && room.settings.noRentInPrison) return;
            let rent = cell.rent + (prop.houses * cell.rent);
            // مضاعفة الإيجار إذا كامل المجموعة
            if (room.settings.x2rent && ownsFullSet(room, owner, cell)) rent *= 2;
            player.money -= rent;
            owner.money += rent;
            addLog(room, `💵 ${player.name} دفع ${rent}$ إيجار إلى ${owner.name}`);
        }
    } else if (cell.type === 'tax') {
        player.money -= cell.amount;
        addLog(room, `💸 ${player.name} دفع ضريبة ${cell.amount}$`);
    } else if (cell.type === 'goToJail') {
        player.position = 10;
        player.inJail = true;
        addLog(room, `🚔 ${player.name} ذهب إلى السجن!`);
    } else if (cell.type === 'vacation') {
        addLog(room, `🏖️ ${player.name} في إجازة`);
    } else if (cell.type === 'surprise') {
        const card = surpriseCards[Math.floor(Math.random() * surpriseCards.length)];
        addLog(room, `🎴 ${card.text}`);
        applyCard(card, player, room);
    }
}

function ownsFullSet(room, player, cell) {
    if (!cell.color) return false;
    const setCells = boardData.map((c, i) => c.color === cell.color ? i : null).filter(x => x !== null);
    return setCells.every(i => room.properties[i]?.ownerId === player.id);
}

function applyCard(card, player, room) {
    switch(card.action) {
        case 'moveToStart': player.position = 0; player.money += 200; break;
        case 'pay': player.money -= card.amount; break;
        case 'receive': player.money += card.amount; break;
        case 'goToJail': player.position = 10; player.inJail = true; break;
        case 'moveForward': player.position = (player.position + card.steps) % 40; break;
    }
}

function addLog(room, text) {
    room.log.unshift({ text, time: Date.now() });
    if (room.log.length > 50) room.log.pop();
}

const colors = ['#e94560', '#4CAF50', '#FFD700', '#00CED1', '#DA70D6', '#FF6347'];
function getColor(i) { return colors[i % colors.length]; }

// بيانات اللوحة (مبسطة هنا - راجع data.js في العميل)
const boardData = require('./public/boardData.js');
const surpriseCards = require('./public/surpriseCards.js');

server.listen(3000, () => console.log('🚀 الخادم يعمل على http://localhost:3000'));