/* Маркер успешной загрузки + подтверждение boot (диагностика — в index.html) */
window.__boot = true;
try { const _h = document.querySelector('.hint'); if (_h) _h.textContent = '✅ Игра загружена'; } catch(_e) {}
/* ========= КЛИНОК И ЛЕГИОН — игровая логика ========= */
const OFFLINE = true; // false = подключить PHP/MySQL хостинг (см. api/ merge-проекта)
const API = '../api/';

const MONSTERS = ['👹','👺','👿','💀','🐗','🕷️','🦇','👻','🐺','🦂'];
const BOSS_EVERY = 5, KILLS_PER_STAGE = 10, BOSS_TIME = 30;
const HELPERS = [
  {id:'archer', name:'Лучник',  icon:'🏹', dps:1,    cost:50},
  {id:'knight', name:'Рыцарь',  icon:'⚔️', dps:5,    cost:400},
  {id:'mage',   name:'Маг',     icon:'🔮', dps:22,   cost:1800},
  {id:'druid',  name:'Друид',   icon:'🌿', dps:90,   cost:8000},
  {id:'dragon', name:'Дракон',  icon:'🐉', dps:400,  cost:40000},
  {id:'angel',  name:'Ангел',   icon:'👼', dps:1800, cost:200000},
];
const BUFFS = {
  rage:   {name:'Ярость',    icon:'🔥', desc:'Урон клика ×3',  dur:5*60,  cost:5},
  legion: {name:'Легион',    icon:'⚡', desc:'Урон помощников ×2', dur:10*60, cost:5},
  greed:  {name:'Жадность',  icon:'💰', desc:'Золото ×2',      dur:10*60, cost:5},
};
const ACH = [
  {id:'first',   icon:'🩸', name:'Первая кровь',   desc:'Убей 1 монстра',          dia:3,  chk:s=>s.stats.kills>=1},
  {id:'click100',icon:'👆', name:'Разминка',       desc:'Сделай 100 кликов',       dia:3,  chk:s=>s.stats.clicks>=100},
  {id:'click1k', icon:'⚡', name:'Машина',         desc:'Сделай 1000 кликов',      dia:8,  chk:s=>s.stats.clicks>=1000},
  {id:'kill100', icon:'💀', name:'Охотник',        desc:'Убей 100 монстров',       dia:5,  chk:s=>s.stats.kills>=100},
  {id:'kill1k',  icon:'☠️', name:'Гроза монстров', desc:'Убей 1000 монстров',      dia:12, chk:s=>s.stats.kills>=1000},
  {id:'boss1',   icon:'👑', name:'Королевоборец',  desc:'Убей 1 босса',            dia:10, chk:s=>s.stats.bosses>=1},
  {id:'boss10',  icon:'🏆', name:'Десять корон',   desc:'Убей 10 боссов',          dia:25, chk:s=>s.stats.bosses>=10},
  {id:'rich',    icon:'🪙', name:'Купец',          desc:'Заработай 50 000 золота', dia:8,  chk:s=>s.stats.goldEarned>=50000},
  {id:'army',    icon:'🛡️', name:'Командир',       desc:'Найми 20 помощников',     dia:10, chk:s=>helperCount(s)>=20},
  {id:'hero25',  icon:'🗡️', name:'Мастер клинка',  desc:'Доведи клинок до 25 ур.', dia:10, chk:s=>s.heroLvl>=25},
  {id:'pres1',   icon:'♻️', name:'Феникс',         desc:'Соверши престиж',         dia:15, chk:s=>s.prestigeCount>=1},
  {id:'day7',    icon:'📅', name:'Неделя верности',desc:'7 дней входа подряд',     dia:20, chk:s=>s.bestStreak>=7},
];

/* ---------- утилиты ---------- */
const $ = id => document.getElementById(id);
const fmt = n => n>=1e9 ? (n/1e9).toFixed(1)+'B' : n>=1e6 ? (n/1e6).toFixed(1)+'M' : n>=1e3 ? (n/1e3).toFixed(1)+'K' : Math.floor(n);
const today = () => new Date().toISOString().slice(0,10);
function hash(s){let h=0;for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))|0;return 'h'+h;}
function helperCount(s){return HELPERS.reduce((a,h)=>a+(s.helpers[h.id]||0),0);}

/* ---------- формулы ---------- */
const isBossStage = st => st % BOSS_EVERY === 0;
const monsterHp = st => Math.round(15 * Math.pow(1.32, st-1) * (isBossStage(st)?10:1));
const goldDrop  = st => Math.round(6 * Math.pow(1.28, st-1));
const heroCost  = lvl => Math.round(15 * Math.pow(1.35, lvl));
const helperCost= (h, n) => Math.round(h.cost * Math.pow(1.22, n));
const clickDmgBase = s => (1 + s.heroLvl*3) * Math.pow(2, s.upClick||0) * (1 + 0.5*((s.pres&&s.pres.click)||0));
const critChance = s => Math.min(0.6, (s.upCrit||0)*0.05);
const goldMult  = s => Math.pow(1.25, s.upGold||0) * (1 + 0.25*((s.pres&&s.pres.gold)||0));
const dpsTotal  = s => HELPERS.reduce((a,h)=>a+(s.helpers[h.id]||0)*h.dps,0) * (buffActive(s,'legion')?2:1) * (1 + 0.5*((s.pres&&s.pres.dps)||0));
const buffActive = (s,id) => (s.buffs[id]||0) > Date.now();
const prestigeGain = s => Math.max(0, Math.floor(s.maxStage/5) + s.prestigeCount*2);
const ppGain = s => Math.max(0, Math.floor(s.maxStage/5));
const startStage = s => Math.min(1 + 5*((s.pres&&s.pres.start)||0), Math.max(1,(s.maxStage||1)-1));

/* ---------- хранилище (офлайн-эмуляция API) ---------- */
function lsDb(){return JSON.parse(localStorage.getItem('cl_db')||'{}');}
function lsSaveDb(db){localStorage.setItem('cl_db',JSON.stringify(db));}
function freshPlayer(){
  return { pass_hash:null, gold:0, dia:10, stage:1, kills:0, heroLvl:1,
    upClick:0, upCrit:0, upGold:0,
    helpers:{}, buffs:{}, ach:{}, lastDaily:null, dailyStreak:0, bestStreak:0,
    prestigeCount:0, maxStage:1, xp:0, pLvl:1, pPoints:0, pres:{click:0,dps:0,gold:0,start:0}, stats:{clicks:0,kills:0,bosses:0,goldEarned:0}, lastSeen:Date.now() };
}
async function api(file, params={}, body=null){
  if(!OFFLINE){
    const q=new URLSearchParams(params).toString();
    const r=await fetch(API+file+(q?'?'+q:''), body?{method:'POST',body:JSON.stringify(body)}:{});
    return r.json();
  }
  const db=lsDb(), login=params.login, pass=params.pass;
  const fail=e=>{throw new Error(e);};
  if(file==='register.php'){
    if(!/^[a-zA-Z0-9_]{3,32}$/.test(login)) fail('Логин: 3-32 символа, латиница/цифры');
    if((pass||'').length<4) fail('Пароль минимум 4 символа');
    if(db[login]) fail('Такой логин уже занят');
    const p=freshPlayer(); p.pass_hash=hash(pass); db[login]=p; lsSaveDb(db);
    return {ok:true,msg:'Аккаунт создан, входи!'};
  }
  if(!db[login]||db[login].pass_hash!==hash(pass)) fail('Неверный логин или пароль');
  if(file==='save.php'){ Object.assign(db[login], body); db[login].lastSeen=Date.now(); lsSaveDb(db);
    return {ok:true,saved:new Date().toLocaleTimeString('ru-RU')}; }
  return {ok:true,player:db[login]};
}

/* ---------- состояние ---------- */
let S=null, bossLeft=0, lastTick=Date.now();

function newState(login, pass, p){
  return { login, pass,
    gold:p.gold, dia:p.dia, stage:p.stage, kills:p.kills, heroLvl:p.heroLvl,
    upClick:p.upClick, upCrit:p.upCrit, upGold:p.upGold,
    helpers:p.helpers||{}, buffs:p.buffs||{}, ach:p.ach||{},
    lastDaily:p.lastDaily, dailyStreak:p.dailyStreak, bestStreak:p.bestStreak||0,
    prestigeCount:p.prestigeCount, maxStage:p.maxStage, xp:p.xp, pLvl:p.pLvl, pPoints:p.pPoints||0, pres:p.pres||{click:0,dps:0,gold:0,start:0},
    stats:p.stats, lastSeen:p.lastSeen||Date.now() };
}
function savePayload(){
  const {login,pass,...rest}=S; rest.lastSeen=Date.now(); return rest;
}

/* ---------- авторизация ---------- */
$('btn-login').onclick=async()=>{
  const login=$('auth-login').value.trim(), pass=$('auth-pass').value, m=$('auth-msg');
  m.className='msg'; m.textContent='Подключаюсь…';
  try{
    const r=await api('login.php',{login,pass});
    if(!r.ok) throw new Error(r.error);
    S=newState(login,pass,r.player);
    startGame();
  }catch(e){m.textContent=e.message;}
};
$('btn-register').onclick=async()=>{
  const login=$('auth-login').value.trim(), pass=$('auth-pass').value, m=$('auth-msg');
  m.className='msg'; m.textContent='Регистрирую…';
  try{ const r=await api('register.php',{login,pass});
    if(!r.ok) throw new Error(r.error);
    m.className='msg ok'; m.textContent=r.msg;
  }catch(e){m.textContent=e.message;}
};

/* ---------- старт ---------- */
function startGame(){
  $('auth-screen').classList.remove('active');
  $('game-screen').classList.add('active');
  spawnMonster();
  bossLeft = isBossStage(S.stage) ? BOSS_TIME : 0;
  offlineEarnings();
  checkDaily();
  checkAch();
  bindMonster();
  bindTabs();
  renderAll();
  setInterval(gameTick, 1000);
  setInterval(save, 15000);
  document.addEventListener('visibilitychange',()=>{ if(document.hidden) save(); });
}

function offlineEarnings(){
  const elapsed=Math.min(8*3600, Math.floor((Date.now()-S.lastSeen)/1000));
  const gain=Math.floor(dpsTotal(S)*elapsed*0.5);
  if(gain>10){
    S.gold+=gain; S.stats.goldEarned+=gain;
    $('off-reward').textContent='+'+fmt(gain)+' 🪙';
    $('offline-modal').classList.add('active');
  }
}
$('btn-offline').onclick=()=>{ $('offline-modal').classList.remove('active'); renderAll(); save(); };

/* ---------- босс ---------- */
function startBossTimer(){
  if(!isBossStage(S.stage)) { $('boss-timer-wrap').style.visibility='hidden'; return; }
  $('boss-timer-wrap').style.visibility='visible';
  bossLeft = bossLeft || BOSS_TIME;
}
function bossTick(){
  if(!isBossStage(S.stage)) return;
  bossLeft--;
  $('boss-timer').style.width=(100*bossLeft/BOSS_TIME)+'%';
  if(bossLeft<=0){
    S.stage=Math.max(1,S.stage-1); S.kills=0; bossLeft=0;
    spawnMonster(); renderAll(); save();
    $('boss-title').textContent='⏰ Босс ушёл…';
    $('boss-reward').textContent='Ты откатился на этаж '+S.stage;
    $('boss-modal').classList.add('active');
  }
}
$('btn-boss').onclick=()=>{ $('boss-modal').classList.remove('active'); };

/* ---------- монстр ---------- */
let M = {hp:0, max:0};
function spawnMonster(){
  M.max=monsterHp(S.stage); M.hp=M.max;
  $('monster').textContent = isBossStage(S.stage) ? '👑' : MONSTERS[S.stage % MONSTERS.length];
}
function bindMonster(){
  $('monster').addEventListener('pointerdown', e=>{
    S.stats.clicks++;
    let dmg=clickDmgBase(S)*(buffActive(S,'rage')?3:1);
    const crit=Math.random()<critChance(S);
    if(crit) dmg*=3;
    M.hp-=dmg;
    floatDmg(e, dmg, crit);
    $('monster').classList.add('hit');
    setTimeout(()=>$('monster').classList.remove('hit'),60);
    if(M.hp<=0) killMonster();
    renderBattle();
  });
}
function floatDmg(e, dmg, crit){
  const zone=$('monster-zone').getBoundingClientRect();
  const d=document.createElement('div');
  d.className='flt'+(crit?' crit':'');
  d.textContent=(crit?'КРИТ ':'-')+fmt(dmg);
  d.style.left=(e.clientX-zone.left-10)+'px';
  d.style.top=(e.clientY-zone.top-20)+'px';
  $('float-layer').appendChild(d);
  setTimeout(()=>d.remove(),800);
}
function killMonster(){
  const g=Math.round(goldDrop(S.stage)*goldMult(S)*(buffActive(S,'greed')?2:1));
  S.gold+=g; S.stats.goldEarned+=g; S.stats.kills++; S.xp++;
  checkAch(); checkLevel();
  if(isBossStage(S.stage)){
    S.stats.bosses++;
    const dia=1+Math.floor(S.stage/BOSS_EVERY);
    S.dia+=dia;
    S.stage++; S.kills=0; bossLeft=isBossStage(S.stage)?BOSS_TIME:0;
    spawnMonster();
    $('boss-title').textContent='👑 Босс повержен!';
    $('boss-reward').textContent='+'+dia+' 💎';
    $('boss-modal').classList.add('active');
  } else {
    S.kills++;
    if(S.kills>=KILLS_PER_STAGE){
      S.kills=0; S.stage++; S.maxStage=Math.max(S.maxStage,S.stage); bossLeft=isBossStage(S.stage)?BOSS_TIME:0;
      spawnMonster();
    } else spawnMonster();
  }
}

/* ---------- тики ---------- */
function gameTick(){
  if(!S) return;
  const dps=dpsTotal(S);
  if(dps>0){
    M.hp-=dps;
    if(M.hp<=0) killMonster();
  }
  if(isBossStage(S.stage)) bossTick();
  renderBattle();
  if(++tickN%5===0) save();
}
let tickN=0;

/* ---------- уровень игрока ---------- */
function checkLevel(){
  const need=l=>Math.round(50*Math.pow(1.4,l-1));
  while(S.xp>=need(S.pLvl)){ S.xp-=need(S.pLvl); S.pLvl++; S.dia+=2; }
}

/* ---------- ежедневка ---------- */
function checkDaily(){
  const t=today();
  if(S.lastDaily===t) return;
  const y=new Date(Date.now()-864e5).toISOString().slice(0,10);
  S.dailyStreak=(S.lastDaily===y)?S.dailyStreak+1:1;
  S.bestStreak=Math.max(S.bestStreak,S.dailyStreak);
  const reward=10+5*Math.min(S.dailyStreak-1,10);
  $('d-streak').textContent=S.dailyStreak;
  $('d-reward').textContent='+'+reward+' 💎';
  window._dailyReward=reward;
  $('daily-modal').classList.add('active');
}
$('btn-daily').onclick=()=>{
  S.dia+=window._dailyReward; S.lastDaily=today();
  $('daily-modal').classList.remove('active'); renderAll(); save();
};

/* ---------- достижения ---------- */
function checkAch(){
  ACH.forEach(a=>{ if(!S.ach[a.id] && a.chk(S)) S.ach[a.id]='ready'; });
}
function renderAch(){
  const w=$('ach-list'); w.innerHTML='';
  ACH.forEach(a=>{
    const st=S.ach[a.id];
    const d=document.createElement('div');
    d.className='ach-row'+(st?'':' locked');
    d.innerHTML=`<span class="ach-ico">${st?a.icon:'🔒'}</span>
      <span class="ach-info"><div class="ach-name">${a.name}</div><div class="ach-desc">${a.desc}</div></span>`;
    if(st==='ready'){
      const b=document.createElement('button'); b.className='btn small primary'; b.textContent='+'+a.dia+'💎';
      b.onclick=()=>{ S.dia+=a.dia; S.ach[a.id]='done'; renderAll(); save(); };
      d.appendChild(b);
    }
    w.appendChild(d);
  });
}

/* ---------- прокачка ---------- */
function renderUpgrades(){
  const hero=[
    {ico:'🗡️', name:'Клинок', lvl:S.heroLvl, desc:'Урон клика: '+fmt(clickDmgBase(S)),
      cost:heroCost(S.heroLvl), fn:()=>{S.heroLvl++;}},
    {ico:'🔥', name:'Сила удара', lvl:S.upClick, desc:'Урон клика ×2 (итого ×'+Math.pow(2,S.upClick)+')',
      cost:Math.round(50*Math.pow(3,S.upClick)), fn:()=>{S.upClick++;}},
    {ico:'🎯', name:'Критический удар', lvl:S.upCrit, desc:'Шанс крита ×3 урона: '+Math.round(critChance(S)*100)+'%',
      cost:Math.round(100*Math.pow(3,S.upCrit)), max:12, fn:()=>{S.upCrit++;}},
    {ico:'💰', name:'Жадность', lvl:S.upGold, desc:'Золото с монстров ×'+goldMult(S).toFixed(2),
      cost:Math.round(80*Math.pow(2.5,S.upGold)), fn:()=>{S.upGold++;}},
  ];
  const w=$('up-hero'); w.innerHTML='';
  hero.forEach(u=>{
    const row=document.createElement('div'); row.className='up-row';
    row.innerHTML=`<span class="up-ico">${u.ico}</span>
      <span class="up-info"><div class="up-name">${u.name} <span class="up-lvl">ур. ${u.lvl}${u.max?'/'+u.max:''}</span></div>
      <div class="up-desc">${u.desc}</div></span>`;
    const b=document.createElement('button'); b.className='btn small';
    b.innerHTML=fmt(u.cost)+' 🪙';
    b.disabled=S.gold<u.cost||(u.max&&u.lvl>=u.max);
    b.onclick=()=>{ if(S.gold>=u.cost){S.gold-=u.cost; u.fn(); checkAch(); renderAll(); save();} };
    row.appendChild(b); w.appendChild(row);
  });
  const gloryDefs=[
    {key:'click', icon:'⚔️', name:'Клинок судьбы',  desc:'+50% урон клика навсегда',   mult:s=>'+50%×'+s.pres.click},
    {key:'dps',   icon:'🛡️', name:'Легион вечный',  desc:'+50% урон помощников навсегда', mult:s=>'+50%×'+s.pres.dps},
    {key:'gold',  icon:'💰', name:'Золотой жребий', desc:'+25% золота навсегда',      mult:s=>'+25%×'+s.pres.gold},
    {key:'start', icon:'🚀', name:'Стремительный старт', desc:'Начинай с этажа +5 (сейчас: '+startStage(S)+')', mult:s=>'старт '+(1+5*s.pres.start)},
  ];
  const gl=$('up-glory'); gl.innerHTML='';
  gloryDefs.forEach(u=>{
    const lvl=S.pres[u.key]||0, cost=lvl+1;
    const row=document.createElement('div'); row.className='up-row';
    row.innerHTML=`<span class="up-ico">${u.icon}</span>
      <span class="up-info"><div class="up-name">${u.name} <span class="up-lvl">ур. ${lvl}</span></div>
      <div class="up-desc">${u.desc}</div></span>`;
    const b=document.createElement('button'); b.className='btn small';
    b.innerHTML=cost+' ⭐';
    b.disabled=S.pPoints<cost;
    b.onclick=()=>{ if(S.pPoints>=cost){ S.pPoints-=cost; S.pres[u.key]=lvl+1; renderAll(); save(); } };
    row.appendChild(b); gl.appendChild(row);
  });
  const h=$('up-helpers'); h.innerHTML='';
  HELPERS.forEach(x=>{
    const n=S.helpers[x.id]||0;
    const cost=helperCost(x,n);
    const row=document.createElement('div'); row.className='up-row';
    row.innerHTML=`<span class="up-ico">${x.icon}</span>
      <span class="up-info"><div class="up-name">${x.name} <span class="up-lvl">×${n}</span></div>
      <div class="up-desc">${x.dps} урона/сек каждый</div></span>`;
    const b=document.createElement('button'); b.className='btn small';
    b.innerHTML=fmt(cost)+' 🪙';
    b.disabled=S.gold<cost;
    b.onclick=()=>{ if(S.gold>=cost){S.gold-=cost; S.helpers[x.id]=n+1; checkAch(); renderAll(); save();} };
    row.appendChild(b); h.appendChild(row);
  });
}

/* ---------- магазин ---------- */
function renderShop(){
  const w=$('shop-list'); w.innerHTML='';
  Object.entries(BUFFS).forEach(([id,b])=>{
    const active=buffActive(S,id);
    const left=Math.max(0,Math.ceil(((S.buffs[id]||0)-Date.now())/1000));
    const row=document.createElement('div'); row.className='shop-row';
    row.innerHTML=`<span class="up-ico">${b.icon}</span>
      <span class="up-info"><div class="up-name">${b.name}</div>
      <div class="up-desc">${b.desc} • ${b.dur/60} мин</div></span>`;
    const btn=document.createElement('button'); btn.className='btn small';
    if(active){ btn.textContent=left+' сек'; btn.disabled=true; }
    else { btn.innerHTML=b.cost+' 💎'; btn.disabled=S.dia<b.cost;
      btn.onclick=()=>{ if(S.dia>=b.cost){S.dia-=b.cost; S.buffs[id]=Date.now()+b.dur*1000; renderAll(); save();} }; }
    row.appendChild(btn); w.appendChild(row);
  });
}

/* ---------- профиль ---------- */
function renderProfile(){
  $('p-name').textContent=S.login;
  $('p-level').textContent='Уровень '+S.pLvl+' • Опыт '+S.xp;
  const st=[
    ['🖱️ Кликов', S.stats.clicks],['💀 Убийств', S.stats.kills],
    ['👑 Боссов', S.stats.bosses],['🏔️ Макс. этаж', S.maxStage],
    ['🪙 Золота всего', fmt(S.stats.goldEarned)],['⭐ Очков славы', S.pPoints],['♻️ Престижей', S.prestigeCount],
  ];
  $('p-stats').innerHTML=st.map(([k,v])=>`<div class="stat-cell"><div class="v">${v}</div><div class="k">${k}</div></div>`).join('');
  const g=prestigeGain(S), pp=ppGain(S);
  const btn=$('btn-prestige');
  if(S.maxStage<10){ btn.disabled=true; $('prestige-info').textContent='Престиж откроется на 10 этаже'; }
  else {
    btn.disabled=false;
    $('prestige-info').textContent='Сбросишь прогресс → '+g+' 💎 + '+pp+' ⭐ славы • Старт с '+startStage(S)+' этажа';
  }
}
$('btn-prestige').onclick=()=>{
  const g=prestigeGain(S), pp=ppGain(S);
  if(pp<=0) return;
  if(!confirm('Престиж: всё начнётся заново, но ты получишь '+g+' 💎 и '+pp+' ⭐ очков славы. Точно?')) return;
  const keep={dia:S.dia+g, pPoints:S.pPoints+pp, pres:S.pres, ach:S.ach, stats:S.stats, prestigeCount:S.prestigeCount+1,
    bestStreak:S.bestStreak, pLvl:S.pLvl, xp:S.xp, lastDaily:S.lastDaily, dailyStreak:S.dailyStreak, buffs:S.buffs};
  const st=startStage(S), saved=S;
  Object.assign(S, freshPlayer(), keep);
  S.stage=st; S.maxStage=Math.max(st, saved.maxStage);
  S.dia=keep.dia; S.pPoints=keep.pPoints; S.pres=keep.pres; S.ach=keep.ach; S.stats=keep.stats;
  S.prestigeCount=keep.prestigeCount; S.bestStreak=keep.bestStreak; S.pLvl=keep.pLvl; S.xp=keep.xp;
  S.lastDaily=keep.lastDaily; S.dailyStreak=keep.dailyStreak; S.buffs=keep.buffs;
  S.login=saved.login; S.pass=saved.pass;
  spawnMonster(); bossLeft=isBossStage(S.stage)?BOSS_TIME:0;
  checkAch(); renderAll(); save();
};

/* ---------- вкладки ---------- */
function bindTabs(){
  document.querySelectorAll('.tab-btn').forEach(b=>{
    b.onclick=()=>{
      document.querySelectorAll('.tab-btn').forEach(x=>x.classList.remove('active'));
      document.querySelectorAll('.tab').forEach(x=>x.classList.remove('active'));
      b.classList.add('active');
      $('tab-'+b.dataset.t).classList.add('active');
      renderAll();
    };
  });
  document.querySelectorAll('.seg-btn').forEach(b=>{
    b.onclick=()=>{
      document.querySelectorAll('.seg-btn').forEach(x=>x.classList.remove('active'));
      b.classList.add('active');
      ['hero','helpers','glory'].forEach(k=>{ $('up-'+k).style.display = b.dataset.u===k?'flex':'none'; });
    };
  });
}

/* ---------- рендер ---------- */
function renderBattle(){
  if(!S) return;
  $('h-gold').textContent=fmt(S.gold);
  $('h-dia').textContent=fmt(S.dia);
  $('stage-label').textContent = isBossStage(S.stage) ? '👑 БОСС — Этаж '+S.stage : 'Этаж '+S.stage;
  $('hpfill').style.width=Math.max(0,100*M.hp/M.max)+'%';
  $('hptext').textContent=fmt(Math.max(0,Math.ceil(M.hp)))+' / '+fmt(M.max);
  $('dps-info').textContent='DPS: '+fmt(dpsTotal(S));
  $('click-info').textContent='Клик: '+fmt(clickDmgBase(S)*(buffActive(S,'rage')?3:1));
  $('kill-info').textContent=isBossStage(S.stage)?'⚔️ БОСС ⚔️':S.kills+'/'+KILLS_PER_STAGE;
  const chips=[];
  Object.entries(BUFFS).forEach(([id,b])=>{
    if(buffActive(S,id)) chips.push(`<span class="buff-chip">${b.icon} ${b.name} ${Math.ceil((S.buffs[id]-Date.now())/1000)}с</span>`);
  });
  $('buffs-row').innerHTML=chips.join('');
  renderShop();
}
function renderAll(){
  renderBattle(); renderUpgrades(); renderProfile(); renderAch();
}

/* ---------- сохранение ---------- */
async function save(){
  if(!S) return;
  try{
    const r=await api('save.php',{login:S.login,pass:S.pass},savePayload());
    $('save-status').textContent=r.ok?(OFFLINE?'💾 локально':'Сохр. '+r.saved):('Ошибка: '+r.error);
  }catch(e){ $('save-status').textContent='Ошибка: '+e.message; }
}
$('btn-logout').onclick=async()=>{ await save(); location.reload(); };

/* ===== КОНЕЦ ФАЙЛА: если видишь эту строку в репозитории — файл загрузился целиком ===== */
