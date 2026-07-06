const surpriseCards = [
    { text: "تقدم إلى البداية واحصل على 200$", action: "moveToStart" },
    { text: "ادفع 50$ ضريبة مفاجئة", action: "pay", amount: 50 },
    { text: "🎁 مبروك! ورثت 200$", action: "receive", amount: 200 },
    { text: "🚔 اذهب إلى السجن مباشرة!", action: "goToJail" },
    { text: "تقدم 3 خطوات للأمام", action: "moveForward", steps: 3 },
    { text: "💰 مكافأة بنكية 150$", action: "receive", amount: 150 },
    { text: "ادفع 100$ للطبيب", action: "pay", amount: 100 }
];

if (typeof module !== 'undefined') module.exports = surpriseCards;