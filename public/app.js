const ROUTES = {
  'chorsu-qoyliq': {
    label: 'Chorsu → Qo‘yliq',
    km: 14,
    pay: 12000,
    coords: [[41.3267, 69.2381], [41.2950, 69.2750], [41.2450, 69.3340]]
  },
  'chirchiq-toshkent': {
    label: 'Chirchiq → Toshkent',
    km: 38,
    pay: 22000,
    coords: [[41.4689, 69.5822], [41.3900, 69.4200], [41.3111, 69.2797]]
  },
  'bekobod-toshkent': {
    label: 'Bekobod → Toshkent',
    km: 142,
    pay: 40000,
    coords: [[40.2167, 69.2667], [40.7500, 69.1800], [41.3111, 69.2797]]
  }
};

let currentUser = null;
let selectedCardId = null;
let allUsers = [];
let map = null;
let routeLine = null;
let markers = [];
let dispatchStep = 0;
let currentPayService = '';
let transferMode = 'card';
let selectedProv = 'xazna';
let selectedFeePct = 0;
let txFilter = 'all';
let lookupTimer = null;

const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n || 0).toLocaleString('uz-UZ') + ' so‘m';

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.style.display = 'block';
  setTimeout(() => (el.style.display = 'none'), 2400);
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  $(id).classList.add('active');
}

function initMap() {
  if (map || typeof L === 'undefined') return;
  map = L.map('map').setView([41.3111, 69.2797], 8);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OSM' }).addTo(map);
  drawRoute('chorsu-qoyliq');
}

function drawRoute(key) {
  const r = ROUTES[key] || ROUTES['chorsu-qoyliq'];
  $('lbl-pay').textContent = r.pay.toLocaleString('uz-UZ');
  resetDispatch(r);
  if (!map) return;
  if (routeLine) map.removeLayer(routeLine);
  markers.forEach((m) => map.removeLayer(m));
  markers = [];
  routeLine = L.polyline(r.coords, { color: '#facc15', weight: 4, dashArray: '8 6' }).addTo(map);
  r.coords.forEach((pt, idx) => {
    const label = idx === 0 ? 'Boshlanish' : idx === r.coords.length - 1 ? 'Manzil' : 'Oraliq';
    const m = L.circleMarker(pt, { radius: 7, color: '#fff', fillColor: '#10b981', fillOpacity: 1 })
      .addTo(map)
      .bindPopup(label);
    markers.push(m);
  });
  map.fitBounds(routeLine.getBounds(), { padding: [24, 24] });
}

function resetDispatch(r) {
  dispatchStep = 0;
  $('st-1').className = 'step active';
  $('st-2').className = 'step';
  $('st-3').className = 'step';
  $('btn-step1').disabled = false;
  $('btn-step2').disabled = true;
  $('btn-earn').disabled = true;
  $('chat-box').innerHTML = `<div class="msg sys">Marshrut: <b>${r.label}</b> (${r.km} km). 1-bosqichni bosing.</div>`;
}

function switchTab(tab) {
  document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
  $(`t-${tab}`).classList.add('active');
  document.querySelectorAll('.nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  if (tab === 'work') {
    initMap();
    setTimeout(() => map && map.invalidateSize(), 120);
  }
  if (tab === 'transfer') {
    lookupRecipient();
  }
}

function updateFeePreview() {
  const amt = Math.max(0, Number($('tr-amt').value || 0));
  const fee = Math.round((amt * selectedFeePct) / 100);
  $('lbl-fee').textContent = fmt(fee);
  $('lbl-total').textContent = fmt(amt + fee);
}

function openReceipt(tx) {
  $('rc-cat').textContent = tx.category || 'Chek';
  $('rc-id').textContent = tx.id;
  $('rc-amt').textContent = (tx.type === 'in' ? '+' : '-') + fmt(tx.amount);
  $('rc-title').textContent = tx.title;
  $('rc-meta').textContent = tx.meta || '';
  $('rc-prov').textContent = tx.provider || 'XaznaDemo';
  $('rc-time').textContent = tx.time || '';
  $('rc-modal').classList.add('open');
}

function renderCards() {
  const cards = currentUser?.cards || [];
  if (!selectedCardId && cards[0]) selectedCardId = cards[0].id;
  const box = $('cards-list');
  box.innerHTML = cards
    .map(
      (c) => `
      <div class="bank-card ${c.id === selectedCardId ? 'selected' : ''}" data-card-id="${c.id}">
        <div class="row">
          <span class="muted" style="color:#a7f3d0;">${c.type}</span>
          <span style="font-size:11px; font-weight:800; color:var(--gold);">${c.exp}</span>
        </div>
        <div class="bal">${fmt(c.balance)}</div>
        <div class="row">
          <span class="card-num">${c.pan.replace(/(.{4})/g, '$1 ').trim()}</span>
          <span class="muted" style="color:#d1fae5; font-size:10px;">${c.holder}</span>
        </div>
      </div>`
    )
    .join('');

  box.querySelectorAll('[data-card-id]').forEach((el) => {
    el.onclick = () => {
      selectedCardId = el.dataset.cardId;
      renderCards();
      syncCardSelects();
    };
  });
  syncCardSelects();
}

function syncCardSelects() {
  const cards = currentUser?.cards || [];
  const opts = cards.map((c) => `<option value="${c.id}">${c.type} • ${c.masked} (${fmt(c.balance)})</option>`).join('');
  $('tr-from-card').innerHTML = opts;
  $('pm-card').innerHTML = opts;
  if (selectedCardId) {
    $('tr-from-card').value = selectedCardId;
    $('pm-card').value = selectedCardId;
  }
}

function renderTxs() {
  const list = $('tx-list');
  const txs = (currentUser?.txs || []).filter((t) => txFilter === 'all' || t.type === txFilter);
  if (!txs.length) {
    list.innerHTML = '<div class="muted" style="padding:12px;">Hozircha tranzaksiyalar yo‘q.</div>';
    return;
  }
  list.innerHTML = '';
  txs.forEach((t) => {
    const el = document.createElement('div');
    el.className = `tx ${t.type}`;
    el.innerHTML = `
      <div>
        <div style="font-size:13px; font-weight:700;">${t.title}</div>
        <div class="muted" style="font-size:11px;">${t.provider || ''} • ${t.time}</div>
      </div>
      <div class="amt" style="font-weight:800; font-size:13px;">${t.type === 'in' ? '+' : '-'}${fmt(t.amount)}</div>
    `;
    el.onclick = () => openReceipt(t);
    list.appendChild(el);
  });
}

function renderQuickUsers() {
  const others = allUsers.filter((u) => !currentUser || u.phone !== currentUser.phone);
  const qBox = $('quick-users');
  const tBox = $('tr-chips');
  if (qBox) {
    qBox.innerHTML = others
      .map((u) => `<button class="chip" data-pick-pan="${u.primaryCard}" data-pick-phone="${u.phone}">${u.name}</button>`)
      .join('');
    qBox.querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        if (transferMode === 'card' && b.dataset.pickPan) {
          $('tr-target').value = b.dataset.pickPan;
        } else {
          $('tr-target').value = b.dataset.pickPhone;
        }
        switchTab('transfer');
        lookupRecipient();
      };
    });
  }
  if (tBox) {
    tBox.innerHTML = others
      .map((u) => {
        const val = transferMode === 'card' ? u.primaryCard : u.phone;
        return `<button class="chip" data-val="${val}">${u.name}</button>`;
      })
      .join('');
    tBox.querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        $('tr-target').value = b.dataset.val;
        lookupRecipient();
      };
    });
  }
}

function renderUser(u) {
  currentUser = u;
  localStorage.setItem('xazna_phone', u.phone);
  $('u-name').textContent = u.name;
  $('u-total-bal').textContent = fmt(u.balance);
  renderCards();
  renderTxs();
  renderQuickUsers();
}

async function loadUsers() {
  const res = await fetch('/api/users');
  if (res.ok) {
    allUsers = await res.json();
    renderQuickUsers();
  }
}

async function refreshUser() {
  if (!currentUser) return;
  const res = await fetch(`/api/user/${currentUser.phone}`);
  if (res.ok) renderUser(await res.json());
}

async function lookupRecipient() {
  const box = $('lookup-box');
  const q = $('tr-target').value.trim();
  if (!q) {
    box.className = 'lookup-box err';
    box.textContent = 'Karta yoki telefon raqam kiriting';
    return;
  }
  const res = await fetch(`/api/cards/lookup?q=${encodeURIComponent(q)}`);
  const data = await res.json();
  if (!res.ok) {
    box.className = 'lookup-box err';
    box.textContent = data.error || 'Bunday karta yoki raqam mavjud emas';
    return;
  }
  box.className = 'lookup-box ok';
  box.textContent = `Qabul qiluvchi: ${data.name} • ${data.cardMasked || data.phone}`;
}

$('btn-start').onclick = () => showScreen('s-auth');
$('btn-back-splash').onclick = () => showScreen('s-splash');
$('btn-rc-close').onclick = () => $('rc-modal').classList.remove('open');
$('btn-pm-close').onclick = () => $('pay-modal').classList.remove('open');
$('btn-open-create-card').onclick = () => $('card-modal').classList.add('open');
$('btn-close-card').onclick = () => $('card-modal').classList.remove('open');

$('btn-logout').onclick = () => {
  localStorage.removeItem('xazna_phone');
  currentUser = null;
  showScreen('s-splash');
};

document.querySelectorAll('.nav button').forEach((b) => (b.onclick = () => switchTab(b.dataset.tab)));
document.querySelectorAll('[data-go-tab]').forEach((b) => (b.onclick = () => switchTab(b.dataset.goTab)));

$('btn-create-card').onclick = async () => {
  if (!currentUser) return;
  const type = $('nc-type').value;
  const pan = $('nc-pan').value.trim();
  const res = await fetch('/api/cards/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: currentUser.phone, type, pan })
  });
  const data = await res.json();
  if (!res.ok) return toast(data.error || 'Xatolik');
  selectedCardId = data.card.id;
  $('nc-pan').value = '';
  $('card-modal').classList.remove('open');
  renderUser(data.user);
  toast('Yangi demo karta ochildi (0 so‘m)!');
};

document.querySelectorAll('[data-pay-svc]').forEach((b) => {
  b.onclick = () => {
    currentPayService = b.dataset.paySvc;
    $('pm-title').textContent = currentPayService;
    $('pm-acc').value = currentUser?.phone || '';
    $('pay-modal').classList.add('open');
  };
});

$('btn-pm-send').onclick = async () => {
  if (!currentUser) return;
  const cardId = $('pm-card').value;
  const account = $('pm-acc').value.trim();
  const amount = Number($('pm-amt').value);
  const res = await fetch('/api/pay-service', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: currentUser.phone, cardId, service: currentPayService, account, amount })
  });
  const data = await res.json();
  if (!res.ok) return toast(data.error || 'Xatolik');
  $('pay-modal').classList.remove('open');
  renderUser(data.user);
  openReceipt(data.tx);
};

$('btn-login').onclick = async () => {
  const name = $('inp-name').value.trim();
  const phone = $('inp-phone').value.trim();
  const res = await fetch('/api/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, phone })
  });
  const data = await res.json();
  if (!res.ok) return toast(data.error || 'Xatolik');
  selectedCardId = data.cards?.[0]?.id || null;
  await loadUsers();
  renderUser(data);
  showScreen('s-main');
  toast('Demo karta ochildi!');
};

$('sel-route').onchange = (e) => drawRoute(e.target.value);

$('btn-step1').onclick = () => {
  const r = ROUTES[$('sel-route').value];
  dispatchStep = 1;
  $('st-1').className = 'step done';
  $('st-2').className = 'step active';
  $('btn-step1').disabled = true;
  $('btn-step2').disabled = false;
  $('chat-box').innerHTML += `<div class="msg client">Mijoz: <b>${r.label}</b> ga shoshilinch taxi kerak!</div>`;
  $('chat-box').scrollTop = $('chat-box').scrollHeight;
};

$('btn-step2').onclick = () => {
  const r = ROUTES[$('sel-route').value];
  dispatchStep = 2;
  $('st-2').className = 'step done';
  $('st-3').className = 'step active';
  $('btn-step2').disabled = true;
  $('btn-earn').disabled = false;
  $('chat-box').innerHTML += `<div class="msg taxi">Haydovchi: Buyurtmani oldim, <b>${fmt(r.pay)}</b> tayyor!</div>`;
  $('chat-box').scrollTop = $('chat-box').scrollHeight;
};

$('btn-earn').onclick = async () => {
  if (!currentUser || dispatchStep < 2) return;
  const r = ROUTES[$('sel-route').value];
  const res = await fetch('/api/earn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      phone: currentUser.phone,
      route: r.label,
      km: r.km,
      amount: r.pay,
      driver: 'Bekobod Taxi Park'
    })
  });
  const data = await res.json();
  if (!res.ok) return toast(data.error || 'Xatolik');
  renderUser(data.user);
  openReceipt(data.tx);
  resetDispatch(r);
};

document.querySelectorAll('.mode-btn').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('.mode-btn').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    transferMode = b.dataset.mode;
    if (transferMode === 'card') {
      $('lbl-target').textContent = 'Qabul qiluvchi karta raqami (16 ta raqam)';
      $('tr-target').placeholder = '8600770055667766';
      $('tr-target').value = allUsers.find((u) => u.phone !== currentUser?.phone)?.primaryCard || '';
    } else {
      $('lbl-target').textContent = 'Qabul qiluvchi telefon raqami (9 ta raqam)';
      $('tr-target').placeholder = '901234567';
      $('tr-target').value = allUsers.find((u) => u.phone !== currentUser?.phone)?.phone || '';
    }
    renderQuickUsers();
    lookupRecipient();
  };
});

$('tr-target').oninput = () => {
  clearTimeout(lookupTimer);
  lookupTimer = setTimeout(lookupRecipient, 200);
};

document.querySelectorAll('[data-prov]').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('[data-prov]').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    selectedProv = b.dataset.prov;
    selectedFeePct = Number(b.dataset.fee);
    updateFeePreview();
  };
});
$('tr-amt').oninput = updateFeePreview;

$('btn-transfer').onclick = async () => {
  if (!currentUser) return;
  const fromCardId = $('tr-from-card').value;
  const target = $('tr-target').value.trim();
  const amount = Number($('tr-amt').value);
  const note = $('tr-note').value.trim();
  const res = await fetch('/api/transfer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: currentUser.phone,
      fromCardId,
      mode: transferMode,
      target,
      amount,
      provider: selectedProv,
      note
    })
  });
  const data = await res.json();
  if (!res.ok) return toast(data.error || 'Bunday karta yoki raqam mavjud emas');
  await loadUsers();
  renderUser(data.user);
  openReceipt(data.tx);
};

document.querySelectorAll('[data-filter]').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('[data-filter]').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    txFilter = b.dataset.filter;
    renderTxs();
  };
});

$('btn-refresh').onclick = () => {
  refreshUser();
  loadUsers();
  toast('Yangilandi');
};

(async () => {
  updateFeePreview();
  await loadUsers();
  const savedPhone = localStorage.getItem('xazna_phone');
  if (savedPhone) {
    const res = await fetch(`/api/user/${savedPhone}`);
    if (res.ok) {
      const u = await res.json();
      selectedCardId = u.cards?.[0]?.id || null;
      renderUser(u);
      showScreen('s-main');
      lookupRecipient();
    }
  }
})();

setInterval(() => {
  if (currentUser) refreshUser();
}, 4000);
