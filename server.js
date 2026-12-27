const express = require('express');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const PROVIDERS = {
  xazna: { name: 'XaznaDemo', feePct: 0 },
  pay: { name: 'PayDemo', feePct: 0.5 },
  click: { name: 'ClickDemo', feePct: 1.0 }
};

function cleanDigits(v) {
  return String(v || '').replace(/\D/g, '');
}

function cleanPhone(p) {
  return cleanDigits(p).slice(-9);
}

function formatCardNumber(digits) {
  const d = cleanDigits(digits).slice(0, 16);
  return d.replace(/(.{4})/g, '$1 ').trim();
}

function generateCardPan(prefix, phone) {
  const last4 = cleanPhone(phone).slice(-4).padStart(4, '0');
  const mid = String(Math.floor(10000000 + Math.random() * 89999999));
  return `${prefix}${mid}${last4}`.slice(0, 16);
}

function nowTime() {
  return new Date().toLocaleString('uz-UZ');
}

const db = {
  users: {
    '990832696': {
      phone: '990832696',
      name: 'Azamat Muhammadjonov',
      balance: 0,
      cards: [
        {
          id: 'CARD-AZ-1',
          type: 'Xazna Demo',
          pan: '8600490011222696',
          masked: '8600 4900 •••• 2696',
          holder: 'AZAMAT MUHAMMADJONOV',
          exp: '12/29',
          balance: 0
        }
      ],
      txs: []
    },
    '901234567': {
      phone: '901234567',
      name: 'Sarvar (Demo)',
      balance: 150000,
      cards: [
        {
          id: 'CARD-SR-1',
          type: 'Humo Demo',
          pan: '9860120033444567',
          masked: '9860 1200 •••• 4567',
          holder: 'SARVAR DEMO',
          exp: '09/28',
          balance: 150000
        }
      ],
      txs: []
    },
    '998887766': {
      phone: '998887766',
      name: 'Bekobod Taxi Park',
      balance: 750000,
      cards: [
        {
          id: 'CARD-TX-1',
          type: 'Uzcard Demo',
          pan: '8600770055667766',
          masked: '8600 7700 •••• 7766',
          holder: 'BEKOBOD TAXI PARK',
          exp: '05/30',
          balance: 750000
        }
      ],
      txs: []
    }
  }
};

function recalcUserBalance(user) {
  user.balance = (user.cards || []).reduce((sum, c) => sum + Number(c.balance || 0), 0);
}

function findCardOwner(query) {
  const digits = cleanDigits(query);
  if (digits.length === 16) {
    for (const user of Object.values(db.users)) {
      const card = (user.cards || []).find((c) => c.pan === digits);
      if (card) return { user, card, by: 'card' };
    }
    return null;
  }
  const phone = digits.slice(-9);
  if (phone.length === 9 && db.users[phone]) {
    const user = db.users[phone];
    const card = (user.cards || [])[0] || null;
    return { user, card, by: 'phone' };
  }
  return null;
}

app.get('/api/users', (req, res) => {
  const list = Object.values(db.users).map((u) => ({
    phone: u.phone,
    name: u.name,
    primaryCard: u.cards?.[0]?.pan || '',
    maskedCard: u.cards?.[0]?.masked || ''
  }));
  res.json(list);
});

app.post('/api/auth', (req, res) => {
  const phone = cleanPhone(req.body.phone);
  const name = String(req.body.name || 'Foydalanuvchi').trim();
  if (phone.length < 9) {
    return res.status(400).json({ error: 'Telefon raqam kamida 9 ta raqam bo‘lsin' });
  }
  if (!db.users[phone]) {
    const pan = generateCardPan('8600', phone);
    db.users[phone] = {
      phone,
      name,
      balance: 0,
      cards: [
        {
          id: 'CARD-' + Date.now(),
          type: 'Xazna Demo',
          pan,
          masked: `${pan.slice(0, 4)} ${pan.slice(4, 8)} •••• ${pan.slice(-4)}`,
          holder: name.toUpperCase(),
          exp: '12/30',
          balance: 0
        }
      ],
      txs: []
    };
  }
  recalcUserBalance(db.users[phone]);
  res.json(db.users[phone]);
});

app.get('/api/user/:phone', (req, res) => {
  const phone = cleanPhone(req.params.phone);
  const user = db.users[phone];
  if (!user) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });
  recalcUserBalance(user);
  res.json(user);
});

// Foydalanuvchi o'ziga yangi karta yaratishi (0 so'm)
app.post('/api/cards/create', (req, res) => {
  const phone = cleanPhone(req.body.phone);
  const cardType = String(req.body.type || 'Xazna Demo');
  const customPan = cleanDigits(req.body.pan || '');
  const user = db.users[phone];
  if (!user) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });

  let pan = customPan;
  if (pan && pan.length !== 16) {
    return res.status(400).json({ error: 'Karta raqami 16 ta raqamdan iborat bo‘lishi kerak' });
  }
  if (!pan) {
    const prefix = cardType.toLowerCase().includes('humo') ? '9860' : '8600';
    pan = generateCardPan(prefix, phone);
  }
  if (findCardOwner(pan)) {
    return res.status(400).json({ error: 'Bu karta raqami allaqachon mavjud' });
  }

  const newCard = {
    id: 'CARD-' + Date.now(),
    type: cardType,
    pan,
    masked: `${pan.slice(0, 4)} ${pan.slice(4, 8)} •••• ${pan.slice(-4)}`,
    holder: user.name.toUpperCase(),
    exp: '12/31',
    balance: 0
  };
  user.cards.unshift(newCard);
  recalcUserBalance(user);
  res.json({ user, card: newCard });
});

// Karta raqami yoki telefon bo'yicha egasini tekshirish
app.get('/api/cards/lookup', (req, res) => {
  const q = String(req.query.q || '');
  const found = findCardOwner(q);
  if (!found) {
    return res.status(404).json({ error: 'Bunday karta yoki raqam mavjud emas' });
  }
  res.json({
    name: found.user.name,
    phone: found.user.phone,
    cardPan: found.card ? found.card.pan : '',
    cardMasked: found.card ? found.card.masked : '',
    cardType: found.card ? found.card.type : 'Demo',
    by: found.by
  });
});

// Ishlash (Taxi dispatch -> asosiy kartaga 5 000 - 40 000 so'm)
app.post('/api/earn', (req, res) => {
  const phone = cleanPhone(req.body.phone);
  const amount = Math.round(Number(req.body.amount || 0));
  const route = String(req.body.route || 'Chorsu → Qo‘yliq');
  const km = Number(req.body.km || 14);
  const driver = String(req.body.driver || 'Bekobod Taxi Park');
  const user = db.users[phone];
  if (!user) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });
  if (amount < 5000 || amount > 40000) {
    return res.status(400).json({ error: 'Ish haqi 5 000 – 40 000 so‘m oralig‘ida bo‘lishi kerak' });
  }

  if (!user.cards || !user.cards.length) {
    return res.status(400).json({ error: 'Avval karta yarating' });
  }
  const targetCard = user.cards[0];
  targetCard.balance = Number(targetCard.balance || 0) + amount;
  recalcUserBalance(user);

  const tx = {
    id: 'JOB-' + Date.now(),
    type: 'in',
    category: 'Taxi Dispatch',
    provider: driver,
    title: `${route} (${targetCard.masked})`,
    meta: `${km} km • Tasdiqlangan buyurtma`,
    amount,
    fee: 0,
    total: amount,
    time: nowTime()
  };
  user.txs.unshift(tx);
  res.json({ user, tx });
});

// Xizmat to'lovi (tanlangan kartadan)
app.post('/api/pay-service', (req, res) => {
  const phone = cleanPhone(req.body.phone);
  const cardId = String(req.body.cardId || '');
  const service = String(req.body.service || 'Xizmat to‘lovi');
  const account = String(req.body.account || '').trim();
  const amount = Math.round(Number(req.body.amount || 0));
  const user = db.users[phone];
  if (!user) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });
  const card = (user.cards || []).find((c) => c.id === cardId) || user.cards?.[0];
  if (!card) return res.status(400).json({ error: 'Karta topilmadi' });
  if (amount < 500) return res.status(400).json({ error: 'Minimal to‘lov 500 so‘m' });
  if (card.balance < amount) return res.status(400).json({ error: 'Tanlangan kartada mablag‘ yetarli emas' });

  card.balance -= amount;
  recalcUserBalance(user);

  const tx = {
    id: 'PAY-' + Date.now(),
    type: 'out',
    category: 'To‘lov',
    provider: 'XaznaDemo Pay',
    title: service,
    meta: `${card.masked} • ${account || 'Hisob'}`,
    amount,
    fee: 0,
    total: amount,
    time: nowTime()
  };
  user.txs.unshift(tx);
  res.json({ user, tx });
});

// P2P o'tkazma: KARTA RAQAMI (16 raqam) yoki TELEFON (9 raqam) bo'yicha
app.post('/api/transfer', (req, res) => {
  const fromPhone = cleanPhone(req.body.from);
  const fromCardId = String(req.body.fromCardId || '');
  const mode = req.body.mode === 'phone' ? 'phone' : 'card';
  const targetRaw = cleanDigits(req.body.target || req.body.to || '');
  const amount = Math.round(Number(req.body.amount || 0));
  const providerKey = PROVIDERS[req.body.provider] ? req.body.provider : 'xazna';
  const note = String(req.body.note || '').trim();
  const provider = PROVIDERS[providerKey];

  const sender = db.users[fromPhone];
  if (!sender) return res.status(404).json({ error: 'Yuboruvchi topilmadi' });
  const senderCard = (sender.cards || []).find((c) => c.id === fromCardId) || sender.cards?.[0];
  if (!senderCard) return res.status(400).json({ error: 'Yuboruvchi kartasi topilmadi' });

  if (mode === 'card' && targetRaw.length !== 16) {
    return res.status(400).json({ error: 'Karta raqami 16 ta raqam bo‘lishi kerak' });
  }
  if (mode === 'phone' && targetRaw.slice(-9).length !== 9) {
    return res.status(400).json({ error: 'Telefon raqam 9 ta raqam bo‘lishi kerak' });
  }

  const found = findCardOwner(targetRaw);
  if (!found || !found.card) {
    return res.status(404).json({ error: 'Bunday karta yoki raqam mavjud emas' });
  }

  const receiver = found.user;
  const receiverCard = found.card;

  if (senderCard.pan === receiverCard.pan) {
    return res.status(400).json({ error: 'O‘zingizning shu kartangizga o‘tkaza olmaysiz' });
  }
  if (amount < 1000) return res.status(400).json({ error: 'Minimal o‘tkazma 1 000 so‘m' });

  const fee = Math.round((amount * provider.feePct) / 100);
  const total = amount + fee;
  if (senderCard.balance < total) {
    return res.status(400).json({ error: `Kartada mablag‘ yetarli emas (Jami: ${total.toLocaleString('uz-UZ')} so‘m)` });
  }

  senderCard.balance -= total;
  receiverCard.balance += amount;
  recalcUserBalance(sender);
  recalcUserBalance(receiver);

  const t = nowTime();
  const txId = 'P2P-' + Date.now();
  const outTx = {
    id: txId,
    type: 'out',
    category: mode === 'card' ? 'Kartadan kartaga' : 'Telefon orqali',
    provider: provider.name,
    title: `${receiver.name} (${receiverCard.masked})`,
    meta: note || `${senderCard.masked} → ${receiverCard.masked}`,
    amount,
    fee,
    total,
    time: t
  };
  const inTx = {
    id: txId + 'R',
    type: 'in',
    category: 'Kirim (P2P)',
    provider: provider.name,
    title: `${sender.name} (${senderCard.masked})`,
    meta: note || `${senderCard.masked} → ${receiverCard.masked}`,
    amount,
    fee: 0,
    total: amount,
    time: t
  };

  sender.txs.unshift(outTx);
  receiver.txs.unshift(inTx);

  res.json({ user: sender, tx: outTx });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Xazna Demo v4 server running on port ${PORT}`));
