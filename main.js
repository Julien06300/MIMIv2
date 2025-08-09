// Mimi Runner — build v49
// Changes vs v46:
// - Distance entre trous > largeur écran => le chat spawn toujours hors-écran (invisible au pop)
// - 1 chat par trou (queue si déjà un chat), spawn furtif à droite (jamais dans un trou)
// - Saut de Mimi légèrement réduit
// - Garde: timer 30s, tomb 1.5s, os doré 10% (+5), hitboxes serrées, fond Paris, reset propre

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const hud = document.getElementById('hud');
const timerEl = document.getElementById('timer');
const startOverlay = document.getElementById('startOverlay');
const startBtn = document.getElementById('startBtn');
const bigScoreEl = document.getElementById('bigScore');

function resize(){
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  baseGroundY = canvas.height - 96;
}
let baseGroundY = 0;
resize(); window.addEventListener('resize', resize);

// --- IMAGES (.PNG exact) ---
const bg        = new Image(); bg.src        = 'paris.PNG';
const mimi      = new Image(); mimi.src      = 'Mimi.PNG';
const boneI     = new Image(); boneI.src     = 'bone.PNG';
const goldBoneI = new Image(); goldBoneI.src = 'goldbone.PNG';
const catI      = new Image(); catI.src      = 'cat.PNG';
const tombI     = new Image(); tombI.src     = 'tomb.PNG';

// --- Joueur ---
const GRAV = 0.55;
const player = { x: 140, y: 0, w: 56, h: 56, vy: 0, onGround:false, speed: 4 };
player.y = baseGroundY - player.h;

// --- Monde & état de jeu ---
let camX = 0, moveL=false, moveR=false;
let score = 0;
let bones = [];            // {x,y,w,h,isGold,pts}
let holes = [];            // {x,w}
let nextHoleX = null;      // scheduled hole X (world)
let holeCount = 0;
let holesSinceLastCat = 0; // unused in v47 (cat every hole)
let cat = null;            // single cat object or null
let pendingCat = false;    // queue next cat when one exists
let lastDeath = null;      // {x,y}
let overlayTimeout = null;

let prevOverHole = false;
let requestCatSpawn = false;

// Trous
const HOLE_MIN_W = 60, HOLE_MAX_W = 120;
const HOLE_MIN_GAP_BASE = 240; // base, but real gap > écran
let lastHoleEnd = -1e9;

// Chats
const CAT_SPEED = -0.9;            // slow
const CAT_SAFE_MARGIN = 140;       // sol avant chat
const CAT_SPAWN_OFFSET_MIN = 320;  // chat spawn off-screen (plus loin)
const CAT_SPAWN_OFFSET_MAX = 420;

let gameActive = false;
let timeLeft = 30;
let lastTs = 0;

// ---------- Os ----------
function spawnBone(){
  if(!gameActive) return;
  const gap = 180 + Math.random()*120;
  const x = camX + canvas.width + gap;
  const y = baseGroundY - (40 + Math.floor(Math.random()*70));
  const isGold = Math.random() < 0.10; // 10%
  const w = 28, h = 22;
  const pts = isGold ? 5 : 1;
  bones.push({x,y,w,h,isGold,pts});
}
const MAX_BONES = 300;
setInterval(()=>{
  spawnBone();
  if (bones.length > MAX_BONES) bones.splice(0, bones.length - MAX_BONES);
}, 500);

// ---------- Trous ----------
function countVisibleHoles(){
  const L = camX, R = camX + canvas.width;
  let c = 0;
  for(const h of holes){
    const right = h.x + h.w, left = h.x;
    if (right >= L && left <= R) c++;
  }
  return c;
}

// Scheduler de trous : 0 ou 1 visible max, distance > écran pour cacher le spawn du chat
function scheduleHoleIfNeeded(){
  if (!gameActive) return;
  if (countVisibleHoles() === 0 && nextHoleX === null){
    // Trou suivant au-delà d'UNE largeur d'écran + marge
    const distance = canvas.width + 160;
    nextHoleX = Math.max(camX + canvas.width + distance, lastHoleEnd + Math.max(HOLE_MIN_GAP_BASE, canvas.width + 160));
  }
  if (nextHoleX !== null && (nextHoleX - camX) < canvas.width + 8){
    const w = Math.floor(HOLE_MIN_W + Math.random()*(HOLE_MAX_W - HOLE_MIN_W));
    holes.push({x: nextHoleX, w});
    lastHoleEnd = nextHoleX + w;
    holeCount++;
    nextHoleX = null;
    // v48: spawn cat on landing, not here
  }
}

// ---------- Chats ----------
function computeSafeCatSpawnX(){
  // Chat spawn hors-écran à droite
  let x = camX + canvas.width + (CAT_SPAWN_OFFSET_MIN + Math.random()*(CAT_SPAWN_OFFSET_MAX - CAT_SPAWN_OFFSET_MIN));
  // Après le dernier trou + marge
  if (lastHoleEnd > 0) x = Math.max(x, lastHoleEnd + CAT_SAFE_MARGIN);
  // Évite tout chevauchement de trous existants
  for (const h of holes){
    if (x > h.x - 20 && x < h.x + h.w + 20){
      x = h.x + h.w + CAT_SAFE_MARGIN;
    }
  }
  return x;
}



function trySpawnCatAfterLanding(){
  if (!requestCatSpawn) return;
  // If a cat exists, queue and try later
  if (cat){ pendingCat = true; requestCatSpawn = false; return; }
  // We need a known next hole to place the cat just before it
  if (typeof nextHoleX !== 'number' || nextHoleX === null){
    // No scheduled next hole yet; wait until scheduler computes it
    return;
  }
  // Compute spawn X: right edge of platform, just before the next hole
  const wCat = 64;
  let x = nextHoleX - wCat - 6; // a few px before the hole begins
  // Ensure this is off-screen so player doesn't see the pop
  if ((x - camX) <= canvas.width + 2){
    // Not safe yet: wait until camera advances (keeps it invisible)
    return;
  }
  // Also ensure we are not inside any hole by accident (paranoia)
  for (const h of holes){
    if (x > h.x - 4 && x < h.x + h.w + 4){
      x = h.x + h.w + CAT_SAFE_MARGIN;
    }
  }
  // Final spawn
  const h = 48;
  cat = {x, y: baseGroundY - h, w: wCat, h, vy:0, vx: CAT_SPEED};
  requestCatSpawn = false;
}
  // Compute off-screen candidate
  let x = camX + canvas.width + (CAT_SPAWN_OFFSET_MIN + Math.random()*(CAT_SPAWN_OFFSET_MAX - CAT_SPAWN_OFFSET_MIN));
  // Constrain to current platform [lastHoleEnd + margin, nextHoleX - margin]
  const leftBound  = Math.max(lastHoleEnd + CAT_SAFE_MARGIN, 0);
  let rightBound = Infinity;
  if (typeof nextHoleX === 'number' && nextHoleX !== null){ rightBound = nextHoleX - CAT_SAFE_MARGIN; }
  // ensure x within bounds and still off-screen
  if (x < leftBound) x = leftBound;
  if (x >= rightBound) {
    // not safe to spawn yet (too close to next hole) -> wait for a later frame
    return;
  }
  if (x - camX <= canvas.width + 4){
    // still visible -> push further if possible, otherwise wait
    const pushed = Math.min(rightBound - 1, camX + canvas.width + CAT_SPAWN_OFFSET_MAX);
    if (pushed - camX <= canvas.width + 4) return;
    x = pushed;
  }
  // spawn
  const w = 64, h = 48;
  cat = {x, y: baseGroundY - h, w, h, vy:0, vx: CAT_SPEED};
  requestCatSpawn = false;
}
function trySpawnCat(){
  // v47: 1 chat par trou. Si un chat existe déjà, on le met en file d'attente.
  if (!cat){
    const x = computeSafeCatSpawnX();
    const w = 64, h = 48;
    cat = {x, y: baseGroundY - h, w, h, vy:0, vx: CAT_SPEED};
  } else {
    pendingCat = true;
  }
}

// ---------- Contrôles ----------
document.addEventListener('keydown', e=>{
  if(e.code==='ArrowLeft')  moveL=true;
  if(e.code==='ArrowRight') moveR=true;
  if(e.code==='Space' || e.code==='ArrowUp') jump();
});
document.addEventListener('keyup', e=>{
  if(e.code==='ArrowLeft')  moveL=false;
  if(e.code==='ArrowRight') moveR=false;
});
const L=document.getElementById('left'),R=document.getElementById('right'),J=document.getElementById('jump');
['touchstart','mousedown'].forEach(ev=>{
  if (L) L.addEventListener(ev,e=>{e.preventDefault();moveL=true});
  if (R) R.addEventListener(ev,e=>{e.preventDefault();moveR=true});
  if (J) J.addEventListener(ev,e=>{e.preventDefault();jump()});
});
['touchend','touchcancel','mouseup','mouseleave'].forEach(ev=>{
  if (L) L.addEventListener(ev,()=>moveL=false);
  if (R) R.addEventListener(ev,()=>moveR=false);
});
// Saut un peu réduit
function jump(){ if(gameActive && player.onGround){ player.vy=-9.2; player.onGround=false; } }

// ---------- Cycle de vie ----------
function startGame(){
  if (overlayTimeout){ clearTimeout(overlayTimeout); overlayTimeout = null; }
  gameActive = false;
  moveL = moveR = false;
  score = 0; hud.textContent = 'Os: 0';
  timeLeft = 30; timerEl.textContent = '30s'; lastTs = 0;
  lastDeath = null;
  camX = 0;
  bones.length = 0;
  holes.length = 0;
  nextHoleX = null;
  holeCount = 0;
  holesSinceLastCat = 0;
  lastHoleEnd = -1e9;
  cat = null; pendingCat = false;

  player.x = 140; player.y = baseGroundY - player.h; player.vy = 0; player.onGround = true;

  for(let i=0;i<12;i++) spawnBone();
  scheduleHoleIfNeeded();

  bigScoreEl.style.display = 'none';
  gameActive = true;
  startOverlay.style.display = 'none';
}
if (startBtn){
  const fire = (e)=>{ e.preventDefault(); e.stopPropagation(); startGame(); };
  ['click','touchstart','pointerup'].forEach(ev=> startBtn.addEventListener(ev, fire, {passive:false}));
}

// ---------- Fin de partie ----------
function showEndWithScore(){
  bigScoreEl.textContent = `Score : ${score} os`;
  bigScoreEl.style.display = 'block';
  timerEl.textContent = '30s';
  startOverlay.style.display = 'flex';
}
function die(){
  lastDeath = { x: camX + player.x, y: player.y };
  gameActive = false;
  if (overlayTimeout){ clearTimeout(overlayTimeout); }
  overlayTimeout = setTimeout(showEndWithScore, 1500);
}
function endByTimer(){
  lastDeath = null;
  gameActive = false;
  showEndWithScore();
}

// ---------- Boucle ----------
function loop(ts){
  if (gameActive){
    if (!lastTs) lastTs = ts;
    const dt = (ts - lastTs)/1000;
    timeLeft -= dt;
    lastTs = ts;
    if (timeLeft <= 0){
      timeLeft = 0; endByTimer();
    }
    timerEl.textContent = `${Math.ceil(timeLeft)}s`;
  } else {
    lastTs = ts;
  }

  if (gameActive){
    const worldX = camX + player.x;
    const overHole = holes.some(h => worldX + player.w*0.5 > h.x && worldX + player.w*0.5 < h.x + h.w);
    const groundY = overHole ? canvas.height + 1000 : baseGroundY;

    player.y += player.vy;
    if(player.y + player.h < groundY){ player.vy += GRAV; player.onGround=false; }
    else { player.vy = 0; player.y = groundY - player.h; player.onGround=true; }

    if(player.y > canvas.height) die();

    if(moveR) camX += player.speed;
    if(moveL) camX = Math.max(0, camX - player.speed);
  }

  // Nettoyage & fond
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle = '#87c7ff'; // ciel
  ctx.fillRect(0,0,canvas.width,canvas.height);

  // Scheduler trous + tentative de spawn chat (invisibles au pop)
  scheduleHoleIfNeeded();
  trySpawnCatAfterLanding();

  // housekeeping
  bones = bones.filter(b => (b.x - camX) > -300);
  holes = holes.filter(h => (h.x + h.w) > camX - 300);

  drawBackground();
  drawGround();
  drawMimi();
  drawBones();
  updateAndDrawCat();

  // Si un chat est en attente et qu'il n'y en a plus à l'écran, on le crée
  if (pendingCat && !cat) { pendingCat = false; trySpawnCat(); }

  // Tombe grande et centrée (attente 1.5s)
  if (!gameActive && lastDeath && tombI.complete){
    const tombW = Math.min(canvas.width*0.35, 200);
    const tombH = tombW;
    const cx = canvas.width/2, cy = canvas.height/2;
    ctx.drawImage(tombI, cx - tombW/2, cy - tombH/2, tombW, tombH);
  }

  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ---------- Dessins & gameplay ----------
function drawBackground(){
  if(!bg.complete) return;
  const w=bg.width,h=bg.height;
  const scale = Math.max(canvas.height/h, 1);
  const dw = w*scale, dh = h*scale;
  const shift = (camX*0.5) % dw;
  for(let x=-shift; x<canvas.width; x+=dw) ctx.drawImage(bg, x, 0, dw, dh);
}

// Sol dessiné par segments (aucun clearRect), les trous révèlent le fond
function drawGround(){
  const vis = holes
    .map(h => ({ sx: h.x - camX, ex: h.x - camX + h.w }))
    .filter(h => h.ex > 0 && h.sx < canvas.width)
    .sort((a,b) => a.sx - b.sx);

  const segments = [];
  let from = 0;
  for (const h of vis) {
    const a = Math.max(0, h.sx);
    const b = Math.min(canvas.width, h.ex);
    if (a > from) segments.push([from, a]);
    from = Math.max(from, b);
  }
  if (from < canvas.width) segments.push([from, canvas.width]);

  ctx.fillStyle = '#3b2a1d';
  for (const [a,b] of segments) {
    ctx.fillRect(a, baseGroundY, b - a, canvas.height - baseGroundY);
  }

  const tw=48, th=20;
  for (const [a,b] of segments) {
    let x = a - ((camX * 0.8) % tw);
    for (; x < b; x += tw) {
      const xx = Math.max(x, a);
      const w = Math.min(tw - 2, b - xx);
      if (w <= 0) continue;
      ctx.fillStyle = '#b8743b';
      ctx.fillRect(xx, baseGroundY - 20, w, th);
      ctx.strokeStyle = '#8b5a2b';
      ctx.strokeRect(xx + 0.5, baseGroundY - 20.5, w - 1, th - 1);
    }
  }
}

function drawMimi(){
  ctx.drawImage(mimi, player.x, player.y, player.w, player.h);
  ctx.font='16px system-ui,-apple-system'; ctx.fillStyle='#fff'; ctx.textAlign='center';
  ctx.fillText('Mimi', player.x+player.w/2, player.y-10);
}

function drawBones(){
  for(let i=bones.length-1;i>=0;i--){
    const b = bones[i];
    b.x -= (gameActive && moveR?player.speed:0);
    b.x += (gameActive && moveL?player.speed:0);
    const sx = b.x - camX;

    const img = b.isGold ? goldBoneI : boneI;
    ctx.drawImage(img, sx, b.y, b.w, b.h);

    // Hitbox précise (mêmes ratios que chats)
    const bPadX = b.w * 0.45;
    const bPadY = b.h * 0.50;
    const bx = sx + bPadX, by = b.y + bPadY;
    const bw = b.w - bPadX*2, bh = b.h - bPadY*2;

    if (gameActive && overlap(player.x,player.y,player.w,player.h, bx,by,bw,bh)){
      bones.splice(i,1);
      score += (b.pts || 1);
      hud.textContent = 'Os: ' + score;
    }
  }
}

function updateAndDrawCat(){
  if (!cat) return;
  if (gameActive){
    cat.x += cat.vx;
    cat.x -= (moveR?player.speed:0);
    cat.x += (moveL?player.speed:0);

    const cx = cat.x + cat.w*0.5;
    const overHole = holes.some(h => cx > h.x && cx < h.x + h.w);
    const gY = overHole ? canvas.height + 1000 : baseGroundY;
    if (cat.y + cat.h < gY){ cat.vy += GRAV; cat.y += cat.vy; } else { cat.vy = 0; cat.y = gY - cat.h; }

    if ((cat.x - camX) < -400 || cat.y > canvas.height){
      cat = null;
      return;
    }
  }
  if (!cat) return;
  const sx = cat.x - camX;
  if (catI.complete) ctx.drawImage(catI, sx, cat.y, cat.w, cat.h);

  const hitPadX = cat.w * 0.45;
  const hitPadY = cat.h * 0.50;
  const hx = sx + hitPadX;
  const hy = cat.y + hitPadY;
  const hw = cat.w - hitPadX * 2;
  const hh = cat.h - hitPadY * 2;

  if (gameActive && overlap(player.x,player.y,player.w,player.h, hx,hy,hw,hh)) die();
}

function overlap(ax,ay,aw,ah,bx,by,bw,bh){
  return ax < bx+bw && ax+aw > bx && ay < by+bh && ay+ah > by;
}
