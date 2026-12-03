/* ============ НАСТРОЙКА ============ */
const API = '../api/';   // когда подключим хостинг: поставь OFFLINE = false
const OFFLINE = true;    // ← false = прогресс уходит на твой PHP/MySQL хостинг
const MAX_LVL = 10;

const PARTS = ['Винтик','Шестерня','Вал','Мотор','Двигатель','Турбина','Реактор','Ядро','Матрица','Звезда'];
const PART_COLORS = ['#9aa7b5','#7fb069','#4a90d9','#b06ab3','#e07a4a','#e0b84a','#e05252','#54c0ff','#ffd54a','#ff8ad4'];

const FACTORY_TIME = lvl => Math.max(1.2, 6 / lvl);
const FACTORY_COST = lvl => 200 * lvl;
const SELL_PRICE   = l => 5 * 2 ** (l - 1);
const XP_NEED      = lvl => 100 * lvl;
const DAILY_REWARD = streak => 50 * Math.min(streak, 14);

/* ============ ХРАНИЛИЩЕ ============
   OFFLINE=true  → эмуляция API через localStorage (телефон)
   OFFLINE=false → реальный fetch к PHP на хостинге                        */
function lsDb() { return JSON.parse(localStorage.getItem('mz_db') || '{}'); }
function lsSaveDb(db) { localStorage.setItem('mz_db', JSON.stringify(db)); }

async function api(file, params = {}, body = null) {
  if (!OFFLINE) {
    const q = new URLSearchParams(params).toString();
    const opt = body ? { method:'POST', body: JSON.stringify(body) } : {};
    const r = await fetch(API + file + (q ? '?' + q : ''), opt);
    return r.json();
  }
  // --- офлайн-эмуляция тех же самых PHP-эндпоинтов ---
  const db = lsDb();
  const login = params.login, pass = params.pass;
  const fail = (error, code) => { const e = new Error(error); e.code = code; throw e; };

  if (file === 'register.php') {
    if (!/^[a-zA-Z0-9_]{3,32}$/.test(login)) fail('Логин: 3-32 символа, латиница/цифры/подчёркивание');
    if ((pass || '').length < 4) fail('Пароль минимум 4 символа');
    if (db[login]) fail('Такой логин уже занят');
    db[login] = { pass_hash: hash(pass), coins: 100, xp: 0, level: 1,
      grid: starterGrid(), factory_level: 1, orders: null,
      last_daily: null, daily_streak: 0 };
    lsSaveDb(db);
    return { ok: true, msg: 'Аккаунт создан, входи!' };
  }
  if (!db[login] || db[login].pass_hash !== hash(pass)) fail('Неверный логин или пароль');
  const p = db[login];

  if (file === 'login.php' || file === 'load.php')
    return { ok: true, player: { login, coins: p.coins, xp: p.xp, level: p.level,
      grid: p.grid, factory_level: p.factory_level, orders: p.orders,
      last_daily: p.last_daily, daily_streak: p.daily_streak } };

  if (file === 'save.php') {
    p.coins = body.coins; p.xp = body.xp; p.level = body.level; p.grid = body.grid;
    p.factory_level = body.factory_level; p.orders = body.orders;
    p.last_daily = body.last_daily; p.daily_streak = body.daily_streak;
    lsSaveDb(db);
    return { ok: true, saved: new Date().toLocaleTimeString('ru-RU') };
  }
  return { ok: false, error: 'Неизвестный запрос' };
}
function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; } return 'h' + h; }
function starterGrid() { const g = Array(36).fill(null); g[17] = 1; g[18] = 1; return g; }

/* ============ СОСТОЯНИЕ ============ */
let S = null;
let selected = null;

function newState(login, data) {
  return {
    login, pass: data.pass,
    coins: data.coins ?? 100, xp: data.xp ?? 0, level: data.level ?? 1,
    grid: Array.isArray(data.grid) && data.grid.length === 36 ? data.grid : Array(36).fill(null),
    factoryLevel: data.factory_level ?? 1,
    orders: Array.isArray(data.orders) && data.orders.length ? data.orders : genOrders(1),
    lastDaily: data.last_daily || null, dailyStreak: data.daily_streak ?? 0,
    factoryReadyAt: Date.now() + 3000,
  };
}
const today = () => new Date().toISOString().slice(0, 10);

/* ============ АВТОРИЗАЦИЯ ============ */
const $ = id => document.getElementById(id);
$('btn-login').onclick = async () => {
  const login = $('auth-login').value.trim(), pass = $('auth-pass').value;
  const msg = $('auth-msg'); msg.className = 'msg'; msg.textContent = 'Подключаюсь…';
  try {
    const r = await api('login.php', { login, pass });
    if (!r.ok) throw new Error(r.error);
    S = newState(login, { ...r.player, pass });
    startGame();
  } catch (e) { msg.textContent = e.message; }
};
$('btn-register').onclick = async () => {
  const login = $('auth-login').value.trim(), pass = $('auth-pass').value;
  const msg = $('auth-msg'); msg.className = 'msg'; msg.textContent = 'Регистрирую…';
  try {
    const r = await api('register.php', { login, pass });
    if (!r.ok) throw new Error(r.error);
    msg.className = 'msg ok'; msg.textContent = r.msg;
  } catch (e) { msg.textContent = e.message; }
};

/* ============ ИГРА ============ */
function startGame() {
  $('auth-screen').classList.remove('active');
  $('game-screen').classList.add('active');
  buildGrid();
  checkDaily();
  render();
  setInterval(tick, 250);
  setInterval(save, 15000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
}

function buildGrid() {
  const g = $('grid'); g.innerHTML = '';
  for (let i = 0; i < 36; i++) {
    const c = document.createElement('div');
    c.className = 'cell'; c.dataset.i = i;
    c.onclick = () => onCell(i);
    g.appendChild(c);
  }
}

function onCell(i) {
  const v = S.grid[i];
  if (selected === null) {
    if (v !== null) { selected = i; render(); }
    return;
  }
  if (selected === i) { selected = null; render(); return; }
  const a = S.grid[selected];
  if (v === null) { S.grid[i] = a; S.grid[selected] = null; selected = i; }
  else if (v === a && a < MAX_LVL) {
    S.grid[i] = a + 1; S.grid[selected] = null;
    gainXp(5 * a); selected = i;
    floatText(i, 'Соединено!');
  }
  else { selected = v !== null ? i : selected; }
  render(); save();
}

function floatText(i, text) {
  const cell = document.querySelector(`.cell[data-i="${i}"]`);
  if (!cell) return;
  const d = document.createElement('div');
  d.textContent = text;
  d.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:9px;color:#7ee08a;font-weight:700;pointer-events:none;';
  cell.appendChild(d); setTimeout(() => d.remove(), 900);
}

/* ---- завод ---- */
function tick() {
  if (!S) return;
  const total = FACTORY_TIME(S.factoryLevel) * 1000;
  const left = Math.max(0, S.factoryReadyAt - Date.now());
  $('f-fill').style.width = (100 * (1 - left / total)) + '%';
  if (left <= 0) {
    const free = S.grid.indexOf(null);
    if (free >= 0) { S.grid[free] = 1; }
    S.factoryReadyAt = Date.now() + (free >= 0 ? total : 2000);
    render();
  }
}

$('btn-factory').onclick = () => {
  const cost = FACTORY_COST(S.factoryLevel);
  if (S.coins < cost || S.factoryLevel >= 10) return;
  S.coins -= cost; S.factoryLevel++;
  render(); save();
};

/* ---- продажа / заказы ---- */
$('btn-sell').onclick = () => {
  if (selected === null || S.grid[selected] === null) return;
  const l = S.grid[selected];
  S.coins += SELL_PRICE(l); S.grid[selected] = null;
  floatText(selected, '+' + SELL_PRICE(l) + '💰'); selected = null;
  render(); save();
};

function genOrders(level) {
  const maxL = Math.min(MAX_LVL, Math.max(3, level + 2));
  const mk = () => {
    const l = 2 + Math.floor(Math.random() * (maxL - 1));
    return { lvl: l, coins: 20 * 2 ** (l - 2), xp: 10 * l };
  };
  return [mk(), mk(), mk()];
}

function renderOrders() {
  const w = $('orders'); w.innerHTML = '';
  S.orders.forEach((o, idx) => {
    const d = document.createElement('div'); d.className = 'order';
    d.innerHTML = `<span class="o-part">🔩 ${PARTS[o.lvl - 1]} (${o.lvl} ур.)</span>
      <span class="o-reward">+${o.coins}💰 +${o.xp}⭐</span>`;
    const b = document.createElement('button'); b.className = 'btn small'; b.textContent = 'Отдать';
    b.onclick = () => {
      const cellIdx = S.grid.indexOf(o.lvl);
      if (cellIdx === -1) { d.classList.add('done'); setTimeout(()=>d.classList.remove('done'), 600); return; }
      S.grid[cellIdx] = null;
      S.coins += o.coins; gainXp(o.xp);
      S.orders[idx] = genOrders(S.level)[0];
      if (selected === cellIdx) selected = null;
      render(); save();
    };
    d.appendChild(b); w.appendChild(d);
  });
}

/* ---- прогресс ---- */
function gainXp(n) {
  S.xp += n;
  while (S.xp >= XP_NEED(S.level)) {
    S.xp -= XP_NEED(S.level); S.level++;
    S.coins += 50 * S.level;
    S.orders = genOrders(S.level);
    $('h-level').animate([{transform:'scale(1.8)'},{transform:'scale(1)'}],{duration:400});
  }
}

/* ---- ежедневная награда ---- */
function checkDaily() {
  const t = today();
  if (S.lastDaily === t) return;
  const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  S.dailyStreak = (S.lastDaily === y) ? S.dailyStreak + 1 : 1;
  $('d-streak').textContent = S.dailyStreak;
  $('d-reward').textContent = '+' + DAILY_REWARD(S.dailyStreak) + ' 💰';
  $('daily-modal').classList.add('active');
}
$('btn-daily').onclick = () => {
  S.coins += DAILY_REWARD(S.dailyStreak);
  S.lastDaily = today();
  $('daily-modal').classList.remove('active');
  render(); save();
};

/* ---- рендер ---- */
function render() {
  $('h-coins').textContent = S.coins;
  $('h-level').textContent = S.level;
  $('xpfill').style.width = Math.min(100, 100 * S.xp / XP_NEED(S.level)) + '%';
  $('xptext').textContent = S.xp + ' / ' + XP_NEED(S.level);
  $('f-lvl').textContent = S.factoryLevel + ' ур.';
  $('f-time').textContent = FACTORY_TIME(S.factoryLevel) + ' с';
  $('f-cost').textContent = FACTORY_COST(S.factoryLevel);
  $('btn-factory').disabled = S.coins < FACTORY_COST(S.factoryLevel) || S.factoryLevel >= 10;

  document.querySelectorAll('.cell').forEach((c, i) => {
    const v = S.grid[i];
    c.classList.toggle('selected', i === selected);
    c.innerHTML = '';
    if (v !== null) {
      const p = document.createElement('div'); p.className = 'part';
      p.style.background = PART_COLORS[v - 1];
      p.innerHTML = `<span class="pl">${v}</span><span class="pn">${PARTS[v - 1]}</span>`;
      c.appendChild(p);
    }
  });
  $('btn-sell').disabled = !(selected !== null && S.grid[selected] !== null);
  if (selected !== null && S.grid[selected] !== null)
    $('sel-info').textContent = PARTS[S.grid[selected]-1] + ' (' + S.grid[selected] + ' ур.) — продать за ' + SELL_PRICE(S.grid[selected]) + '💰 или соедини с такой же';
  else
    $('sel-info').textContent = 'Нажми на деталь, потом на клетку — переместить или соединить';
  renderOrders();
}

/* ---- сохранение ---- */
async function save() {
  if (!S) return;
  try {
    const r = await api('save.php', { login: S.login, pass: S.pass }, {
      coins: S.coins, xp: S.xp, level: S.level, grid: S.grid,
      factory_level: S.factoryLevel, orders: S.orders,
      last_daily: S.lastDaily, daily_streak: S.dailyStreak,
    });
    $('save-status').textContent = r.ok
      ? (OFFLINE ? '💾 сохранено локально' : 'Сохр. ' + r.saved)
      : ('Ошибка: ' + r.error);
  } catch (e) {
    $('save-status').textContent = 'Ошибка: ' + e.message;
  }
}

$('btn-logout').onclick = async () => { await save(); location.reload(); };
