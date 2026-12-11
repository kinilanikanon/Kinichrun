const DB_HOST = "kinich-6628b-default-rtdb.europe-west1.firebasedatabase.app";
const FIREBASE_URL = "https://" + DB_HOST + "/scores";

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

const state = {
  running: false, paused: false, timeScale: 1, diffMult: 1.0,
  score: 0, speed: 6.2, groundY: 400,
  nextCoinScore: 300, lastHeroCheck: 0,
  particles: [], obstacles: [], coins: [],
  heroEvent: null, bossActive: false, bossDefeated: false, boss: null,
  qte: { active: false, phase: 'none', timer: 0, meteorX: 0, meteorY: 0, meteorR: 85 },
  nick: localStorage.getItem('natlan_nick') || ''
};

const player = {
  x: 75, y: 330, w: 40, h: 68,
  vy: 0, gravity: 0.72, jumpForce: -13.5,
  jumpsLeft: 2, maxJumps: 2, sliding: false, slideTimer: 0,
  shield: false, scoreMult: 1, magnet: false, invuln: 0,
  teleported: false, tx: 0, ty: 0
};

function resizeCanvas() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const baseH = 520;
  const aspect = rect.width / rect.height;
  canvas.height = baseH;
  canvas.width = Math.max(360, Math.round(baseH * aspect));
  state.groundY = canvas.height - 95;
  player.x = Math.min(120, Math.round(canvas.width * 0.16));
  if (!state.running) player.y = state.groundY - player.h;
  if (state.boss) state.boss.x = canvas.width - 175;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

document.getElementById('player-nick').value = state.nick;

async function saveScoreToFirebase(nick, score) {
  const statusEl = document.getElementById('save-status');
  const cleanNick = (nick || 'Охотник').trim().slice(0, 15) || 'Охотник';
  const safeKey = cleanNick.toLowerCase().replace(/[.#$\[\]\/]/g, '_');
  const finalScore = Math.floor(score);
  try {
    statusEl.textContent = 'Сохранение рекорда в облако...';
    const res = await fetch(`${FIREBASE_URL}/${safeKey}.json`);
    const existing = await res.json();
    if (!existing || finalScore > existing.score) {
      await fetch(`${FIREBASE_URL}/${safeKey}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cleanNick, score: finalScore, date: Date.now() })
      });
      statusEl.textContent = `🏆 Новый личный рекорд (${finalScore}) записан!`;
    } else {
      statusEl.textContent = `Твой лучший рекорд: ${existing.score} очков`;
    }
  } catch (e) {
    statusEl.textContent = '⚠️ Ошибка связи с сервером рекордов';
  }
}

async function openLeaderboard() {
  const lbScreen = document.getElementById('lb-screen');
  const lbList = document.getElementById('lb-list');
  lbScreen.style.display = 'flex';
  lbList.innerHTML = '<p>Загрузка таблицы Натлана...</p>';
  try {
    const res = await fetch(`${FIREBASE_URL}.json`);
    const data = await res.json();
    if (!data) { lbList.innerHTML = '<p>Пока рекордов нет. Стань первым!</p>'; return; }
    const list = Object.values(data).sort((a, b) => b.score - a.score).slice(0, 15);
    lbList.innerHTML = list.map((item, idx) => `
      <div class="lb-row">
        <span class="lb-rank">#${idx + 1}</span>
        <span class="lb-name">${item.name}</span>
        <span class="lb-score">${item.score}</span>
      </div>
    `).join('');
  } catch (e) {
    lbList.innerHTML = '<p>Ошибка загрузки списка.</p>';
  }
}

function spawnParticles(x, y, color, count = 10, speed = 4) {
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = Math.random() * speed + 1;
    state.particles.push({
      x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 1,
      life: 24 + Math.random() * 18, maxLife: 42, color, size: 2.5 + Math.random() * 4
    });
  }
}

function drawBackground(frame) {
  const grad = ctx.createLinearGradient(0, 0, 0, state.groundY);
  grad.addColorStop(0, state.bossActive ? '#1b060a' : '#0f1826');
  grad.addColorStop(0.55, state.bossActive ? '#4a1115' : '#1e362f');
  grad.addColorStop(1, state.bossActive ? '#8c2318' : '#32543d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, state.groundY);

  for (let i = 0; i < 18; i++) {
    const sx = ((i * 97 + frame * 0.4) % canvas.width);
    const sy = ((i * 53 - frame * 0.5 + 400) % (state.groundY - 40));
    ctx.fillStyle = state.bossActive ? 'rgba(255,140,0,0.45)' : 'rgba(118,255,3,0.35)';
    ctx.fillRect(sx, sy, 3, 3);
  }

  ctx.fillStyle = state.bossActive ? '#26080b' : '#15241f';
  for (let i = 0; i < 8; i++) {
    const px = ((i * 190 - frame * 0.7) % (canvas.width + 190)) - 95;
    ctx.beginPath();
    ctx.moveTo(px, state.groundY);
    ctx.lineTo(px + 95, 165 + (i % 3) * 30);
    ctx.lineTo(px + 190, state.groundY);
    ctx.fill();
  }

  ctx.fillStyle = '#141118';
  ctx.fillRect(0, state.groundY, canvas.width, canvas.height - state.groundY);
  ctx.fillStyle = state.bossActive ? '#ff5722' : '#69f086';
  ctx.fillRect(0, state.groundY, canvas.width, 4);

  for (let i = 0; i < 18; i++) {
    const gx = ((i * 65 - frame * state.speed) % (canvas.width + 65));
    ctx.fillStyle = state.bossActive ? 'rgba(255,87,34,0.35)' : 'rgba(105,240,134,0.3)';
    ctx.fillRect(gx, state.groundY + 14, 30, 5);
  }
}

function drawPlayer(frame) {
  const px = player.teleported ? player.tx : player.x;
  const py = player.teleported ? player.ty : player.y;
  const h = player.sliding ? 36 : player.h;
  const drawY = player.sliding ? py + 32 : py;
  const runSwing = Math.sin(frame * 0.35) * 7;

  ctx.save();
  if (player.invuln > 0 && Math.floor(frame / 3) % 2 === 0) ctx.globalAlpha = 0.5;

  if (state.heroEvent && state.heroEvent.type === 'mualani') {
    ctx.fillStyle = '#00e5ff';
    ctx.beginPath();
    ctx.ellipse(px + 20, drawY + h + 4, 36, 11, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#111a16';
  if (!player.sliding) {
    ctx.fillRect(px + 10 + runSwing * 0.5, drawY + h - 18, 7, 18);
    ctx.fillRect(px + 22 - runSwing * 0.5, drawY + h - 18, 7, 18);
  }

  ctx.fillStyle = '#00e676';
  ctx.beginPath();
  ctx.moveTo(px + 10, drawY + 20);
  ctx.lineTo(px - 18, drawY + 22 + Math.sin(frame * 0.25) * 6);
  ctx.lineTo(px - 14, drawY + 32 + Math.cos(frame * 0.25) * 6);
  ctx.lineTo(px + 10, drawY + 30);
  ctx.fill();

  ctx.fillStyle = '#1b3b2b';
  ctx.fillRect(px + 7, drawY + 18, 26, h - 34);
  ctx.fillStyle = '#69f086';
  ctx.fillRect(px + 7, drawY + 18, 26, 6);
  ctx.fillStyle = '#ffea00';
  ctx.fillRect(px + 18, drawY + 26, 6, 6);

  ctx.fillStyle = '#ffe0bd';
  ctx.fillRect(px + 10, drawY + 2, 20, 17);
  ctx.fillStyle = '#76ff03';
  ctx.fillRect(px + 23, drawY + 9, 4, 4);
  ctx.fillStyle = '#0d261a';
  ctx.beginPath();
  ctx.moveTo(px + 6, drawY + 6);
  ctx.lineTo(px + 14, drawY - 5);
  ctx.lineTo(px + 26, drawY - 4);
  ctx.lineTo(px + 33, drawY + 7);
  ctx.lineTo(px + 10, drawY + 7);
  ctx.fill();
  ctx.fillStyle = '#ffea00';
  ctx.fillRect(px + 9, drawY + 3, 22, 4);

  if (player.shield) {
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(px + 20, drawY + h / 2, 42, 0, Math.PI * 2);
    ctx.stroke();
  }

  const ax = px - 24 + Math.cos(frame * 0.12) * 4;
  const ay = drawY - 22 + Math.sin(frame * 0.16) * 5;
  const wing = Math.sin(frame * 0.4) * 5;

  if (state.bossActive) {
    ctx.fillStyle = '#64dd17';
    ctx.beginPath();
    ctx.moveTo(ax, ay + 14);
    ctx.lineTo(ax + 34, ay + 2);
    ctx.lineTo(ax + 26, ay + 24);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#b2ff59';
    ctx.fillRect(ax + 4, ay + 2 - wing, 14, 6);
    ctx.fillStyle = '#ffea00';
    ctx.fillRect(ax + 20, ay + 8, 6, 5);
  } else {
    ctx.fillStyle = '#64dd17';
    ctx.fillRect(ax, ay, 22, 16);
    ctx.fillStyle = '#b2ff59';
    ctx.fillRect(ax - 5, ay + 4 - wing * 0.6, 7, 7);
    ctx.fillStyle = '#ffea00';
    ctx.fillRect(ax + 14, ay + 4, 5, 4);
    ctx.fillStyle = '#ff3d00';
    ctx.fillRect(ax + 4, ay - 4, 14, 4);
  }
  ctx.restore();
}
function drawBoss(frame) {
  if (!state.bossActive || !state.boss) return;
  const b = state.boss;
  const by = b.y + Math.sin(frame * 0.06) * 10;

  ctx.save();
  const aura = ctx.createRadialGradient(b.x + 70, by + 95, 15, b.x + 70, by + 95, 135);
  aura.addColorStop(0, 'rgba(255, 87, 34, 0.5)');
  aura.addColorStop(1, 'rgba(255, 87, 34, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(b.x + 70, by + 95, 135, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#26141a';
  ctx.strokeStyle = '#ff6d00';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(b.x + 85, by + 35);
  ctx.lineTo(b.x + 155, by - 10 + Math.sin(frame * 0.1) * 8);
  ctx.lineTo(b.x + 135, by + 95);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#141019';
  ctx.strokeStyle = '#ff3d00';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(b.x + 35, by + 18);
  ctx.lineTo(b.x + 115, by + 12);
  ctx.lineTo(b.x + 140, by + 100);
  ctx.lineTo(b.x + 105, by + 185);
  ctx.lineTo(b.x + 30, by + 175);
  ctx.lineTo(b.x + 8, by + 115);
  ctx.lineTo(b.x + 28, by + 88);
  ctx.lineTo(b.x + 6, by + 68);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ff5722';
  ctx.beginPath();
  ctx.moveTo(b.x + 48, by + 20);
  ctx.lineTo(b.x + 12, by - 28);
  ctx.lineTo(b.x + 75, by + 14);
  ctx.fill();

  ctx.fillStyle = '#ffea00';
  ctx.shadowColor = '#ff3d00';
  ctx.shadowBlur = 20;
  ctx.beginPath();
  ctx.moveTo(b.x + 65, by + 80);
  ctx.lineTo(b.x + 92, by + 110);
  ctx.lineTo(b.x + 65, by + 140);
  ctx.lineTo(b.x + 38, by + 110);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.fillStyle = '#00e5ff';
  ctx.shadowColor = '#00e5ff';
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.moveTo(b.x + 18, by + 44);
  ctx.lineTo(b.x + 54, by + 38);
  ctx.lineTo(b.x + 48, by + 50);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.restore();
}

function drawEntities(frame) {
  for (const c of state.coins) {
    ctx.save();
    ctx.fillStyle = '#ffea00';
    ctx.shadowColor = '#ffea00';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(c.x, c.y + Math.sin(frame * 0.1) * 5, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('★', c.x - 6, c.y + 5 + Math.sin(frame * 0.1) * 5);
    ctx.restore();
  }

  for (const o of state.obstacles) {
    ctx.save();
    if (o.type === 'saw') {
      ctx.translate(o.x + o.w / 2, o.y + o.h / 2);
      ctx.rotate(frame * 0.16);
      ctx.fillStyle = '#ff5722';
      ctx.fillRect(-o.w / 2, -o.h / 2, o.w, o.h);
      ctx.strokeStyle = '#ffea00';
      ctx.lineWidth = 2;
      ctx.strokeRect(-o.w / 2, -o.h / 2, o.w, o.h);
    } else if (o.type === 'meteor') {
      ctx.fillStyle = '#ff3d00';
      ctx.shadowColor = '#ff9100';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(o.x + o.w / 2, o.y + o.h / 2, o.w / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = o.high ? '#4a148c' : '#3e1414';
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.strokeStyle = o.high ? '#b388ff' : '#ff5722';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(o.x, o.y, o.w, o.h);
      ctx.fillStyle = '#ffea00';
      ctx.fillRect(o.x + 8, o.y + 10, o.w - 16, 6);
    }
    ctx.restore();
  }

  if (state.qte.active) {
    const q = state.qte;
    ctx.save();
    ctx.fillStyle = '#2b0905';
    ctx.strokeStyle = '#ff3d00';
    ctx.lineWidth = 5;
    ctx.shadowColor = '#ff6d00';
    ctx.shadowBlur = 32;
    ctx.beginPath();
    ctx.arc(q.meteorX, q.meteorY, q.meteorR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (q.phase === 'charge') {
      const r = 15 + (q.timer / 85) * 50;
      ctx.strokeStyle = '#69f086';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(player.tx + 20, player.ty + 25, r, 0, Math.PI * 2);
      ctx.stroke();
    } else if (q.phase === 'slash') {
      ctx.strokeStyle = '#b2ff59';
      ctx.shadowColor = '#00e676';
      ctx.shadowBlur = 25;
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(player.tx + 20, player.ty + 25);
      ctx.lineTo(state.boss.x + 60, state.boss.y + 90);
      ctx.stroke();
    }
    ctx.restore();
  }

  for (const p of state.particles) {
    ctx.fillStyle = p.color;
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillRect(p.x, p.y, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

function updateHUD() {
  document.getElementById('score-display').textContent = Math.floor(state.score);
  document.getElementById('shield-badge').style.display = player.shield ? 'inline' : 'none';
  document.getElementById('btn-jump').textContent = `⬆ ПРЫЖОК (x${player.maxJumps})`;
  const dots = document.querySelectorAll('#jump-dots .dot');
  dots.forEach((d, idx) => {
    d.style.display = idx < player.maxJumps ? 'block' : 'none';
    d.classList.toggle('empty', idx >= player.jumpsLeft);
  });
  if (state.bossActive && state.boss) {
    document.getElementById('boss-hp-fill').style.width = `${Math.max(0, (state.boss.hp / state.boss.maxHp) * 100)}%`;
    document.getElementById('phlogiston-fill').style.width = `${Math.min(100, state.boss.phlogiston)}%`;
  }
}

function showDialogue(speaker, text, duration = 2600) {
  const box = document.getElementById('dialogue-box');
  document.getElementById('dialogue-speaker').textContent = speaker;
  document.getElementById('dialogue-text').textContent = text;
  box.style.display = 'block';
  clearTimeout(box._t);
  box._t = setTimeout(() => { box.style.display = 'none'; }, duration);
}

function openBuffMenu(title) {
  state.paused = true;
  const screen = document.getElementById('buff-screen');
  const cards = document.getElementById('buff-cards');
  const timerEl = document.getElementById('buff-timer');
  document.getElementById('buff-title').textContent = title;
  screen.style.display = 'flex';

  const pool = [
    { name: '🦅 Крыло Юмказавра', desc: 'Открывает 3-й прыжок в воздухе!', apply: () => { player.maxJumps = 3; player.jumpsLeft = 3; } },
    { name: '🛡️ Дендро Щит', desc: 'Блокирует 1 любое столкновение', apply: () => { player.shield = true; } },
    { name: '✨ Печать Натлана', desc: 'Удваивает получаемые очки', apply: () => { player.scoreMult = 2; } }
  ];

  let locked = true;
  let sec = 20;
  cards.innerHTML = pool.map((b, i) => `
    <div class="buff-card" data-idx="${i}"><h3>${b.name}</h3><p>${b.desc}</p></div>
  `).join('');

  const pick = (idx) => {
    if (locked) return;
    clearInterval(iv);
    pool[idx].apply();
    screen.style.display = 'none';
    state.paused = false;
    updateHUD();
  };

  cards.querySelectorAll('.buff-card').forEach(el => {
    el.onclick = () => pick(Number(el.dataset.idx));
  });

  const iv = setInterval(() => {
    sec--;
    if (sec <= 17) locked = false;
    timerEl.textContent = locked ? `Разблокировка через ${sec - 17}с...` : `Выбери бафф (автовыбор: ${sec}с)`;
    if (sec <= 0) { locked = false; pick(0); }
  }, 1000);
}
function triggerHeroEvent() {
  const heroes = [
    { type: 'mualani', name: 'Муалани', line: 'Лови волну, Кинич! Моя акула провезёт тебя с ветерком!' },
    { type: 'chasca', name: 'Часка', line: 'Прикрываю с неба! Путь впереди расчищен!' },
    { type: 'ororon', name: 'Оророн', line: 'Тсс... Я замедлил поток времени вокруг тебя.' },
    { type: 'citlali', name: 'Ситлали', line: 'Не вздумай поцарапаться! Держи оберег и бонус!' }
  ];
  const h = heroes[Math.floor(Math.random() * heroes.length)];
  state.heroEvent = { type: h.type, timer: 240 };
  showDialogue(h.name, h.line, 3200);
  if (h.type === 'chasca') state.obstacles = [];
  if (h.type === 'citlali') { player.shield = true; state.score += 75; }
}

function startBossFight() {
  state.bossActive = true;
  state.obstacles = [];
  state.boss = { x: canvas.width - 175, y: state.groundY - 260, hp: 5, maxHp: 5, phlogiston: 0, attackTimer: 90 };
  document.getElementById('boss-hud').style.display = 'flex';
  showDialogue('Всемогущий Ахав', 'Ха! Жалкий булыжник! Накопи Флогистон, и я сожгу его дотла!', 3500);
}

function useBossSkill() {
  if (!state.bossActive || !state.boss || state.boss.phlogiston < 100) return;
  state.boss.phlogiston = 0;
  document.getElementById('btn-skill').style.display = 'none';

  if (state.boss.hp === 1) {
    state.qte = { active: true, phase: 'incoming', timer: 0, meteorX: state.boss.x, meteorY: state.groundY - 220, meteorR: 85 };
    state.timeScale = 0.18;
    document.getElementById('btn-dodge').style.display = 'block';
    showDialogue('Ахав', 'ОН ШВЫРЯЕТ ВУЛКАНИЧЕСКИЙ МЕТЕОРИТ! ЖМИ УВОРОТ!', 4000);
    return;
  }

  state.boss.hp--;
  spawnParticles(state.boss.x + 60, state.boss.y + 90, '#76ff03', 35, 7);
  showDialogue('Кинич', `Точное попадание! Осталось пробить брони: ${state.boss.hp}`, 2000);
  updateHUD();
}

function triggerQteDodge() {
  if (!state.qte.active || state.qte.phase !== 'incoming') return;
  document.getElementById('btn-dodge').style.display = 'none';
  state.qte.phase = 'charge';
  state.qte.timer = 0;
  player.teleported = true;
  player.tx = state.qte.meteorX - 20;
  player.ty = state.qte.meteorY - 25;
  spawnParticles(player.tx + 20, player.ty + 25, '#69f086', 30, 6);
  showDialogue('Кинич', 'Заряжаю пушку... ПОЛУЧАЙ!', 2200);
}

function endGame(victory) {
  state.running = false;
  document.getElementById('boss-hud').style.display = 'none';
  document.getElementById('btn-skill').style.display = 'none';
  document.getElementById('btn-dodge').style.display = 'none';
  const endScreen = document.getElementById('end-screen');
  document.getElementById('end-title').textContent = victory ? '🏆 КОЛОСС ПОВЕРЖЕН!' : 'ЗАБЕГ ОКОНЧЕН';
  document.getElementById('end-desc').textContent = `Итоговый счёт: ${Math.floor(state.score)}`;
  endScreen.style.display = 'flex';
  saveScoreToFirebase(state.nick, state.score);
}
let frame = 0;
function loop() {
  requestAnimationFrame(loop);
  if (!state.running || state.paused) return;
  frame++;

  const ts = (state.heroEvent && state.heroEvent.type === 'ororon') ? 0.65 : state.timeScale;

  if (!player.teleported) {
    player.vy += player.gravity * ts;
    player.y += player.vy * ts;
    if (player.y >= state.groundY - player.h) {
      player.y = state.groundY - player.h;
      player.vy = 0;
      player.jumpsLeft = player.maxJumps;
    }
    if (player.sliding) {
      player.slideTimer -= ts;
      if (player.slideTimer <= 0) player.sliding = false;
    }
  }
  if (player.invuln > 0) player.invuln -= ts;

  if (!state.qte.active) {
    state.score += 0.22 * player.scoreMult * ts;
    state.speed = (6.2 + Math.min(5, state.score / 450)) * state.diffMult;
  }

  if (state.score >= state.nextCoinScore && !state.bossActive) {
    state.coins.push({ x: canvas.width + 30, y: state.groundY - 110 });
    state.nextCoinScore += 300;
  }

  if (Math.floor(state.score) - state.lastHeroCheck >= 200 && !state.bossActive) {
    state.lastHeroCheck = Math.floor(state.score);
    if (Math.random() < 0.45) triggerHeroEvent();
  }

  if (state.heroEvent) {
    state.heroEvent.timer -= ts;
    if (state.heroEvent.timer <= 0) state.heroEvent = null;
  }

  if (state.score >= 1000 && !state.bossActive && !state.bossDefeated) startBossFight();

  if (!state.qte.active) {
    if (!state.bossActive && frame % Math.max(48, Math.floor(95 / state.diffMult)) === 0) {
      const high = Math.random() < 0.35;
      state.obstacles.push({
        x: canvas.width + 20, y: high ? state.groundY - 95 : state.groundY - 42,
        w: 36, h: high ? 52 : 42, high, type: 'block'
      });
    } else if (state.bossActive && state.boss) {
      state.boss.phlogiston = Math.min(100, state.boss.phlogiston + 0.14 * ts);
      if (state.boss.phlogiston >= 100) document.getElementById('btn-skill').style.display = 'block';

      state.boss.attackTimer -= ts;
      if (state.boss.attackTimer <= 0) {
        state.boss.attackTimer = 78;
        const isSaw = Math.random() < 0.5;
        state.obstacles.push({
          x: state.boss.x, y: isSaw ? state.groundY - 38 : state.groundY - 190 + Math.random() * 100,
          w: 36, h: 36, type: isSaw ? 'saw' : 'meteor', vy: isSaw ? 0 : 1.8
        });
      }
    }
  }

  for (let i = state.coins.length - 1; i >= 0; i--) {
    const c = state.coins[i];
    c.x -= state.speed * ts;
    if (player.magnet) { c.x += (player.x - c.x) * 0.08; c.y += (player.y - c.y) * 0.08; }
    if (Math.hypot(c.x - (player.x + 20), c.y - (player.y + 35)) < 48) {
      state.coins.splice(i, 1);
      openBuffMenu('МОНЕТА БЛАГОСЛОВЕНИЯ');
    } else if (c.x < -30) state.coins.splice(i, 1);
  }

  for (let i = state.obstacles.length - 1; i >= 0; i--) {
    const o = state.obstacles[i];
    o.x -= (state.speed + (o.type === 'meteor' ? 2.5 : 0)) * ts;
    if (o.vy) o.y += o.vy * ts;

    const ph = player.sliding ? 36 : player.h;
    const py = player.sliding ? player.y + 32 : player.y;
    const hit = player.x + 8 < o.x + o.w && player.x + player.w - 8 > o.x && py + 6 < o.y + o.h && py + ph > o.y;

    if (hit && player.invuln <= 0 && !(state.heroEvent && state.heroEvent.type === 'mualani')) {
      state.obstacles.splice(i, 1);
      if (player.shield) {
        player.shield = false; player.invuln = 45;
        spawnParticles(player.x + 20, player.y + 30, '#00e5ff', 20, 5);
      } else { endGame(false); return; }
    } else if (o.x < -60) state.obstacles.splice(i, 1);
  }

  if (state.qte.active) {
    const q = state.qte;
    if (q.phase === 'incoming') {
      q.meteorX -= 7.5 * state.timeScale; q.meteorY += 2.6 * state.timeScale;
      if (q.meteorX <= player.x + 25) {
        state.qte.active = false; state.timeScale = 1;
        document.getElementById('btn-dodge').style.display = 'none';
        endGame(false); return;
      }
    } else if (q.phase === 'charge') {
      q.timer++;
      if (q.timer >= 85) { q.phase = 'slash'; q.timer = 0; spawnParticles(q.meteorX, q.meteorY, '#ffea00', 45, 9); }
    } else if (q.phase === 'slash') {
      q.timer++;
      if (q.timer >= 38) {
        state.qte.active = false; state.timeScale = 1; player.teleported = false;
        state.bossActive = false; state.bossDefeated = true; state.score += 500;
        spawnParticles(state.boss.x + 60, state.boss.y + 90, '#ff3d00', 60, 10);
        endGame(true); return;
      }
    }
  }

  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.x += p.vx; p.y += p.vy; p.life--;
    if (p.life <= 0) state.particles.splice(i, 1);
  }

  drawBackground(frame); drawBoss(frame); drawEntities(frame); drawPlayer(frame); updateHUD();
}

function doJump() {
  if (!state.running || state.paused || state.qte.active) return;
  if (player.jumpsLeft > 0) {
    player.sliding = false; player.vy = player.jumpForce; player.jumpsLeft--;
    spawnParticles(player.x + 20, player.y + player.h, '#69f086', 8, 3); updateHUD();
  }
}

function doSlide() {
  if (!state.running || state.paused || state.qte.active) return;
  if (player.y < state.groundY - player.h) player.vy = 16;
  else { player.sliding = true; player.slideTimer = 34; }
}

function startGame() {
  state.nick = document.getElementById('player-nick').value.trim() || 'Охотник';
  localStorage.setItem('natlan_nick', state.nick);

  Object.assign(state, {
    running: true, paused: false, timeScale: 1, score: 0,
    nextCoinScore: 300, lastHeroCheck: 0, particles: [], obstacles: [], coins: [],
    heroEvent: null, bossActive: false, bossDefeated: false, boss: null,
    qte: { active: false, phase: 'none', timer: 0, meteorX: 0, meteorY: 0, meteorR: 85 }
  });
  Object.assign(player, {
    y: state.groundY - player.h, vy: 0, maxJumps: 2, jumpsLeft: 2, sliding: false, shield: false,
    scoreMult: 1, magnet: false, invuln: 0, teleported: false
  });

  document.getElementById('start-screen').style.display = 'none';
  document.getElementById('end-screen').style.display = 'none';
  document.getElementById('boss-hud').style.display = 'none';
  document.getElementById('btn-skill').style.display = 'none';
  document.getElementById('btn-dodge').style.display = 'none';
  updateHUD();
}

document.querySelectorAll('.diff-btn').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.diff-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active'); state.diffMult = Number(btn.dataset.diff);
  };
});

document.getElementById('btn-start').onclick = startGame;
document.getElementById('btn-restart').onclick = startGame;
document.getElementById('btn-jump').onclick = doJump;
document.getElementById('btn-slide').onclick = doSlide;
document.getElementById('btn-skill').onclick = useBossSkill;
document.getElementById('btn-dodge').onclick = triggerQteDodge;
document.getElementById('btn-open-lb').onclick = openLeaderboard;
document.getElementById('btn-end-lb').onclick = openLeaderboard;
document.getElementById('btn-close-lb').onclick = () => { document.getElementById('lb-screen').style.display = 'none'; };

window.addEventListener('keydown', e => {
  if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') doJump();
  if (e.code === 'ArrowDown' || e.code === 'KeyS') doSlide();
  if (e.code === 'KeyE') useBossSkill();
});

requestAnimationFrame(loop);
