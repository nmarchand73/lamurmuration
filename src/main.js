import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createFalcon } from './falcon.js';
import { createDirector } from './director.js';
import { createRide } from './ride.js';
import { createLight } from './light.js';
import { contextOf } from './cinema.js';
import { createAmbient } from './ambient.js';
import { createClock, formatCensus } from './clock.js';
import { createStory } from './story.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Flock } from './sim.js';
import { measure } from './metrics.js';
import { PARAMS, INERTIA_WAVE_SPEED } from './config.js';
import { createBirdMaterial, createFlockMeshes, LOD_DISTANCE } from './birds.js';
import { createWorld, FOG_COLOR, FOG_DENSITY, SUN_DIR } from './world.js';
import { createSoundscape } from './audio.js';
import './style.css';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sound = createSoundscape();

const ui = {
  birds: 30000,
  pause: false,
  follow: true,
  view: 'sol',
  showMetrics: false,
  sound: true,
};

const host = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.setAttribute('role', 'application');
renderer.domElement.setAttribute('aria-label', 'Scène de la murmuration');
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.4, 4000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.92; // l'observateur au sol regarde haut
controls.minDistance = 8;
controls.maxDistance = 420;

const world = await createWorld(scene);

const birdUniforms = {
  uTime: { value: 0 },
  uScale: { value: 1.55 },
  uFlap: { value: reducedMotion ? 0.25 : 1 },
  uSunDir: { value: SUN_DIR.clone() },
  uSunColor: { value: new THREE.Color(1.0, 0.62, 0.34) },
  uSkyColor: { value: new THREE.Color(0.42, 0.28, 0.4) },
  uGroundColor: { value: new THREE.Color(0.12, 0.07, 0.06) },
  uFogColor: { value: FOG_COLOR.clone() },
  uFogDensity: { value: FOG_DENSITY },
  uIridescence: { value: 1 },
};
const birdMaterial = createBirdMaterial(birdUniforms);

const falconMesh = createFalcon();
const prey = new THREE.Vector3();
scene.add(falconMesh);

// le post-traitement rend hors écran : sans ces échantillons, l'anti-crénelage serait perdu
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, {
  type: THREE.HalfFloatType,
  samples: 2, // 4 divisait les images par seconde par plus de deux
}));
composer.setSize(innerWidth, innerHeight);
composer.renderTarget1.samples = 0; // seul le tampon de la scène est lissé
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.12, 0.32, 0.94);
composer.addPass(bloom);
const gradePass = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.42 },
    uDusk: { value: 0 },
    uFade: { value: 1 },
    uExposure: { value: 1 },
    uTint: { value: new THREE.Vector3(1, 1, 1) },
    uShadows: { value: new THREE.Vector3() },
    uContrast: { value: 1 },
    uSaturation: { value: 1 },
    uSun: { value: new THREE.Vector2(0.5, 0.5) },
    uVeil: { value: 0 },
    uAspect: { value: 1 },
    uRolloff: { value: 0 },
    uGrain: { value: reducedMotion ? 0.012 : 0.028 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uDusk;
    uniform float uFade;
    uniform float uGrain;
    uniform float uExposure;
    uniform vec3 uTint;
    uniform vec3 uShadows;
    uniform float uContrast;
    uniform float uSaturation;
    uniform vec2 uSun;
    uniform float uVeil;
    uniform float uAspect;
    uniform float uRolloff;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec2 uv = vUv - 0.5;
      float vig = smoothstep(0.95, 0.28, dot(uv, uv) * (1.0 + uVignette));
      float grain = (hash(vUv * vec2(1920.0, 1080.0) + uTime) - 0.5) * uGrain;
      // la nuit tombe à mesure que les oiseaux se posent
      vec3 night = mix(vec3(1.0), vec3(0.32, 0.36, 0.58), uDusk);
      vec3 col = texel.rgb * uExposure * uTint;
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = max(mix(vec3(luma), col, uSaturation), 0.0);
      col = 0.18 * pow(col / 0.18, vec3(uContrast));
      col += uShadows * (1.0 - smoothstep(0.0, 0.3, luma));
      float bright = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float excess = max(bright - 0.4, 0.0);
      col *= (bright - excess + excess / (1.0 + uRolloff * excess)) / max(bright, 1e-4);
      // le soleil dans l'objectif : voile chaud et trait horizontal
      vec2 d = (vUv - uSun) * vec2(uAspect, 1.0);
      float flare = exp(-dot(d, d) * 3.5) + 0.35 * exp(-abs(d.x) * 2.2 - d.y * d.y * 1400.0);
      col += vec3(1.0, 0.52, 0.24) * flare * uVeil;
      gl_FragColor = vec4(col * night * vig * uFade + grain, texel.a);
    }
  `,
});
composer.addPass(gradePass);
composer.addPass(new OutputPass());

const renderState = {
  n: 0,
  pos: new Float32Array(0),
  vel: new Float32Array(0),
  roll: new Float32Array(0),
  agit: new Float32Array(0),
  falcon: { active: false, pos: [0, 0, 0], vel: [0, 0, 0], t: 0 },
  centroid: [0, PARAMS.roostHeight, 0],
  meanVelocity: [1, 0, 0],
  day: null,
  metrics: null,
  roost: { on: false, flying: 0, landed: 0 },
};

let flock = null;
let worker = null;
let birds;
let workerBusy = false;
let pendingTime = 0; // temps simulé pas encore envoyé au calcul
let measureDue = false; // les mesures coûtent cher : une fois par seconde
// au-delà, la simulation ralentit plutôt que de devenir instable
const MAX_STEP = 1 / 30; // à 50 ms, avec l'inertie de virage (par défaut), le vol se disloque

function showCensus(counts) {
  const el = document.getElementById('census');
  const text = formatCensus(counts);
  if (el.textContent !== text) el.textContent = text;
}

// Le calcul ne finit pas toujours dans le temps d'une image : entre deux résultats on prolonge
// les trajectoires, sinon les oiseaux (et la caméra qui les suit) se figent puis sautent.
let latest = null; // dernier résultat du worker
let sentTime = 0, stateTime = 0, shownTime = 0; // temps simulé : envoyé, reçu, affiché
let shownPos = new Float32Array(0);

function extrapolate(dt) {
  if (!latest) return;
  shownTime = Math.min(Math.max(shownTime + dt, stateTime), stateTime + 0.05);
  const lag = shownTime - stateTime;
  const { pos, vel, falcon, n } = latest;
  if (shownPos.length !== n * 3) shownPos = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i += 3) {
    const t = pos[i + 1] > 0 ? lag : 0; // les couchés restent où ils sont
    shownPos[i] = pos[i] + vel[i] * t;
    shownPos[i + 1] = pos[i + 1] + vel[i + 1] * t;
    shownPos[i + 2] = pos[i + 2] + vel[i + 2] * t;
  }
  renderState.pos = shownPos;
  renderState.falcon = { ...falcon, pos: falcon.pos.map((x, a) => x + falcon.vel[a] * (falcon.active ? lag : 0)) };
}

function applyState(state) {
  renderState.n = state.n;
  renderState.pos = state.pos;
  renderState.vel = state.vel;
  renderState.roll = state.roll;
  renderState.agit = state.agit;
  renderState.falcon = state.falcon;
  renderState.roost = state.roost;
  renderState.day = state.day;
  showDay(state.day);
  renderState.centroid = state.centroid;
  renderState.meanVelocity = state.meanVelocity;
  if (state.metrics) renderState.metrics = state.metrics;
  if (state.census) showCensus(state.census);
}

function startWorker() {
  if (worker) worker.terminate();
  worker = new Worker(new URL('./sim-worker.js', import.meta.url), { type: 'module' });
  workerBusy = false;
  pendingTime = 0;
  latest = null;
  sentTime = stateTime = shownTime = 0;
  worker.onmessage = (event) => {
    if (event.data.type !== 'state') return;
    applyState(event.data);
    latest = event.data;
    // les réponses aux boutons (faucon, coucher) ne font pas avancer le temps
    if (event.data.reply) {
      stateTime = sentTime;
      workerBusy = false;
    }
  };
  worker.postMessage({
    type: 'init',
    n: ui.birds,
    params: { ...PARAMS },
    seed: Math.floor(Math.random() * 1e9),
  });
}

function rebuild() {
  if (birds) {
    scene.remove(...birds.meshes);
    birds.dispose();
  }
  renderState.pos = new Float32Array(ui.birds * 3);
  renderState.vel = new Float32Array(ui.birds * 3);
  renderState.roll = new Float32Array(ui.birds);
  renderState.agit = new Float32Array(ui.birds);
  renderState.n = ui.birds;
  renderState.roost = { on: false, flying: ui.birds, landed: 0 };
  // appelé avant la déclaration des boutons : on les retrouve par leur identifiant
  document.getElementById('roost').textContent = 'Le coucher';
  birds = createFlockMeshes(ui.birds, birdMaterial);
  scene.add(...birds.meshes);
  showCensus({ flying: ui.birds, field: 0, roost: 0 });

  try {
    startWorker();
    flock = null;
  } catch {
    if (worker) worker.terminate();
    worker = null;
    flock = new Flock(ui.birds, PARAMS, Math.floor(Math.random() * 1e9));
    applyState({
      n: flock.n,
      pos: flock.pos,
      vel: flock.vel,
      roll: flock.bank,
      agit: flock.agit,
      falcon: flock.falcon,
      centroid: flock.centroid(),
      roost: { on: flock.roost !== null, angle: flock.roost?.angle, flying: flock.flying, landed: flock.landed },
      day: flock.dayPhase(),
      census: flock.census(),
      meanVelocity: flock.meanVelocity(),
      metrics: null,
    });
  }
  director.reset([0, PARAMS.roostHeight, -40]);
  setView();
}

let wingPhase = 0;
const ride = createRide(camera, { still: reducedMotion });
const light = createLight(camera, gradePass.uniforms, bloom);
const clock24 = createClock();
const clockEl = document.getElementById('hour');
const storyEl = document.getElementById('story');
const tell = createStory(storyEl);
document.getElementById('explain').addEventListener('change', (e) => { storyEl.hidden = !e.target.checked; });
const director = createDirector(camera, controls, { still: reducedMotion });

function setView() {
  if (ui.view !== 'oiseau') ride.leave();
  director.setView(ui.view);
  document.body.classList.toggle('cine', ui.view === 'cinema'); // format large
}

rebuild();

const birdsInput = document.getElementById('birds');
const birdsValue = document.getElementById('birdsValue');
const speedInput = document.getElementById('speed');
const windInput = document.getElementById('wind');
const followInput = document.getElementById('follow');
const falconBtn = document.getElementById('falcon');
const pauseBtn = document.getElementById('pause');
const metricsBtn = document.getElementById('metrics');
const soundBtn = document.getElementById('sound');
const roostBtn = document.getElementById('roost');
const hud = document.getElementById('hud');
const viewButtons = [...document.querySelectorAll('[data-view]')];

function unlockAudio() {
  sound.unlock();
}
addEventListener('pointerdown', unlockAudio, { once: true });
addEventListener('keydown', unlockAudio, { once: true });

birdsInput.addEventListener('change', () => {
  ui.birds = Number(birdsInput.value);
  birdsValue.textContent = String(ui.birds);
  rebuild();
});
birdsInput.addEventListener('input', () => {
  birdsValue.textContent = birdsInput.value;
});
speedInput.addEventListener('input', () => {
  PARAMS.speedScale = Number(speedInput.value);
});
windInput.addEventListener('input', () => {
  PARAMS.wind = Number(windInput.value);
});
document.getElementById('inertia').addEventListener('change', (e) => {
  PARAMS.waveSpeed = e.target.checked ? INERTIA_WAVE_SPEED : 0;
});
followInput.addEventListener('change', () => {
  ui.follow = followInput.checked;
});
falconBtn.addEventListener('click', () => {
  if (worker) worker.postMessage({ type: 'attack' });
  else flock.attack();
});
pauseBtn.addEventListener('click', () => setPause(!ui.pause));
metricsBtn.addEventListener('click', () => {
  ui.showMetrics = !ui.showMetrics;
  metricsBtn.setAttribute('aria-pressed', String(ui.showMetrics));
  hud.hidden = !ui.showMetrics;
  if (ui.showMetrics) hud.textContent = `${renderState.n} oiseaux`;
  renderState.metrics = null;
  measureDue = ui.showMetrics;
});
const musicBtn = document.getElementById('music');
const settingsBtn = document.getElementById('settings');
const panel = document.getElementById('panel');
function showSettings(open) {
  panel.hidden = !open;
  settingsBtn.setAttribute('aria-expanded', String(open));
}
settingsBtn.addEventListener('click', () => showSettings(panel.hidden));
addEventListener('keydown', (e) => { if (e.code === 'Escape') showSettings(false); });
// un clic dans la scène referme le panneau
renderer.domElement.addEventListener('pointerdown', () => showSettings(false));
const dayBtn = document.getElementById('day');
let dayStep = null;
function showDay(step) {
  if (step === dayStep) return;
  dayStep = step;
  roostBtn.disabled = Boolean(step);
  if (!step && renderState.roost.on) {
    roostBtn.textContent = 'Nouvelle soirée';
  }
}
function startDay() {
  roostBtn.textContent = 'Le coucher';
  if (worker) worker.postMessage({ type: 'day' });
  else flock.startDay();
}
dayBtn.addEventListener('click', startDay);
roostBtn.addEventListener('click', () => {
  if (renderState.roost.on || roostBtn.textContent !== 'Le coucher') {
    rebuild(); // nouvelle soirée : tout le vol repart, de jour
    return;
  }
  roostBtn.textContent = 'Nouvelle soirée';
  if (worker) worker.postMessage({ type: 'roost' });
  else flock.startRoost();
});
musicBtn.addEventListener('click', () => {
  const on = musicBtn.getAttribute('aria-pressed') !== 'true';
  sound.setMusic(on);
  musicBtn.setAttribute('aria-pressed', String(on));
});
soundBtn.addEventListener('click', () => {
  ui.sound = !ui.sound;
  sound.setEnabled(ui.sound);
  soundBtn.setAttribute('aria-pressed', String(ui.sound));
  soundBtn.textContent = ui.sound ? 'Son' : 'Muet';
});
for (const btn of viewButtons) {
  btn.addEventListener('click', () => {
    const again = ui.view === 'oiseau' && btn.dataset.view === 'oiseau';
    // le film commence à l'aube, sauf s'il y a déjà une journée ou un coucher en cours
    const night = renderState.roost.landed >= renderState.n;
    const opening = btn.dataset.view === 'cinema' && ui.view !== 'cinema'
      && !renderState.day && (!renderState.roost.on || night);
    ui.view = btn.dataset.view;
    if (opening) startDay();
    for (const other of viewButtons) other.setAttribute('aria-pressed', String(other === btn));
    setView();
    if (again) ride.swap(renderState); // second clic : un autre oiseau
    // rien à suivre sans faucon : on lance la chasse
    if (ui.view === 'faucon' && !renderState.falcon.active) falconBtn.click();
  });
}

function setPause(value) {
  ui.pause = value;
  pauseBtn.setAttribute('aria-pressed', String(ui.pause));
  pauseBtn.textContent = ui.pause ? 'Reprendre' : 'Pause';
}

const ambient = createAmbient({
  // la souris a fait paraître le bouton alors que l'interface était cachée
  exit() {
    document.body.classList.remove('ui-hidden');
  },
  onStart() {
    setPause(false);
    viewButtons.find((btn) => btn.dataset.view === 'cinema').click();
    controls.enabled = false; // un geste de la souris ne doit pas figer la caméra
    startDay();
  },
  onStop() {
    controls.enabled = ui.view !== 'oiseau';
  },
  dawn() {
    startDay();
    setView(); // l'aube s'ouvre au noir
    controls.enabled = false;
  },
});
document.getElementById('loop').addEventListener('click', () => ambient.start());

// au survol ou au clavier, une phrase dit ce que fait le bouton
const closeup = document.getElementById('closeup');
document.getElementById('portrait').addEventListener('click', () => closeup.showModal());
closeup.addEventListener('click', (e) => { if (e.target === closeup) closeup.close(); });
const dock = document.querySelector('.dock');
const hintEl = document.getElementById('hint');
// la barre passe sur deux ou trois lignes selon la largeur : le panneau se pose au-dessus
new ResizeObserver(() => document.body.style.setProperty('--dock-h', `${dock.offsetHeight}px`)).observe(dock);
const explain = (e) => { hintEl.textContent = e.target.closest?.('[data-hint]')?.dataset.hint || ''; };
dock.addEventListener('pointerover', explain);
dock.addEventListener('focusin', explain);
dock.addEventListener('pointerleave', () => { hintEl.textContent = ''; });
dock.addEventListener('focusout', () => { hintEl.textContent = ''; });

addEventListener('keydown', (e) => {
  if (ambient.looping && ['KeyH', 'Escape'].includes(e.code)) {
    ambient.stop();
    return;
  }
  if (e.code === 'KeyF') {
    if (worker) worker.postMessage({ type: 'attack' });
    else flock.attack();
  }
  if (e.code === 'Space') {
    setPause(!ui.pause);
    e.preventDefault();
  }
  if (e.code === 'KeyH') document.body.classList.toggle('ui-hidden');
  if (e.code === 'KeyM') metricsBtn.click();
  if (e.code === 'KeyV') {
    const view = ui.view === 'oiseau' ? 'sol' : 'oiseau';
    viewButtons.find((btn) => btn.dataset.view === view).click();
  }
});

let dragging = false;
controls.addEventListener('start', () => { dragging = true; });
controls.addEventListener('end', () => { dragging = false; });

const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();
const pointerPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -PARAMS.roostHeight);
const pointerHit = new THREE.Vector3();
let pointerInside = false;
let pointerMovedAt = 0;

renderer.domElement.addEventListener('pointermove', (e) => {
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  pointerInside = true;
  pointerMovedAt = performance.now();
});
renderer.domElement.addEventListener('pointerleave', () => {
  pointerInside = false;
  if (worker) worker.postMessage({ type: 'pointer', x: 0, y: 0, z: 0, active: false });
  else flock.setPointer(0, 0, 0, false);
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  bloom.setSize(innerWidth, innerHeight);
});

const clock = new THREE.Timer();
let frames = 0, since = 0;

renderer.setAnimationLoop((now) => {
  clock.update(now);
  const real = clock.getDelta();
  const dt = Math.min(real, 1 / 30);

  if (!ui.pause && dt > 0) {
    if (worker) {
      // les images passées pendant que le worker calcule ne sont pas perdues
      pendingTime = Math.min(pendingTime + real, MAX_STEP);
      if (!workerBusy) {
        workerBusy = true;
        sentTime += pendingTime;
        worker.postMessage({
          type: 'step',
          dt: pendingTime,
          params: { speedScale: PARAMS.speedScale, wind: PARAMS.wind, waveSpeed: PARAMS.waveSpeed },
          measure: measureDue,
        });
        pendingTime = 0;
        measureDue = false;
      }
    } else if (flock) {
      flock.step(dt);
      applyState({
        n: flock.n,
        pos: flock.pos,
        vel: flock.vel,
        roll: flock.bank,
        agit: flock.agit,
        falcon: flock.falcon,
        centroid: flock.centroid(),
        roost: { on: flock.roost !== null, angle: flock.roost?.angle, flying: flock.flying, landed: flock.landed },
        day: flock.dayPhase(),
        census: flock.census(),
        meanVelocity: flock.meanVelocity(),
        metrics: measureDue ? measure(flock) : null,
      });
      measureDue = false;
    }
    birdUniforms.uTime.value += dt;
  } else if (ui.pause && measureDue) {
    if (worker && !workerBusy) {
      workerBusy = true;
      worker.postMessage({ type: 'measure' });
      measureDue = false;
    } else if (flock) {
      renderState.metrics = measure(flock);
      measureDue = false;
    }
  }

  if (worker) extrapolate(ui.pause ? 0 : dt);
  const f = renderState.falcon;
  falconMesh.visible = f.active;
  if (f.active) {
    falconMesh.position.fromArray(f.pos);
    // lookAt oriente l'axe +z (le bec) vers la cible
    falconMesh.lookAt(f.pos[0] + f.vel[0], f.pos[1] + f.vel[1], f.pos[2] + f.vel[2]);
    // signe négatif : l'aile intérieure au virage s'abaisse ; en piqué le roulis s'efface
    const roll = -(f.bank || 0) * (1 - (f.fold || 0) * 0.7);
    falconMesh.rotateZ(roll);
    const step = ui.pause ? 0 : dt;
    wingPhase += step * 24; // ≈ 4 battements par seconde
    // la proie, vue depuis le faucon : il la fixe, et sort les serres quand elle est à portée
    let gaze = null, striking = false;
    if (f.target !== undefined && f.phase !== 'ressource' && renderState.pos[f.target * 3 + 1] > -1) {
      prey.fromArray(renderState.pos, f.target * 3);
      striking = f.phase === 'pique' && prey.distanceTo(falconMesh.position) < 22;
      falconMesh.updateMatrixWorld();
      gaze = falconMesh.worldToLocal(prey);
    }
    falconMesh.userData.pose(wingPhase, f.flap ?? 1, f.fold || 0,
      { dt: step, gaze, striking, bank: f.bank || 0, roll });
  }

  pointerPlane.constant = -director.focus.y;
  const pointerFresh = performance.now() - pointerMovedAt < 450;
  if (pointerInside && !dragging && pointerFresh && ui.view !== 'oiseau' && !ambient.looping) {
    raycaster.setFromCamera(pointerNdc, camera);
    if (raycaster.ray.intersectPlane(pointerPlane, pointerHit)) {
      if (worker) worker.postMessage({ type: 'pointer', x: pointerHit.x, y: pointerHit.y, z: pointerHit.z, active: true });
      else flock.setPointer(pointerHit.x, pointerHit.y, pointerHit.z, true);
    }
  } else if (worker) {
    worker.postMessage({ type: 'pointer', x: 0, y: 0, z: 0, active: false });
  } else if (flock) {
    flock.setPointer(0, 0, 0, false);
  }

  ambient.update(ui.pause ? 0 : real, renderState);
  director.update(real, renderState, { tracking: ui.follow, paused: ui.pause });
  // en journée il ne fait pas nuit noire : l'aube se lève à mesure que les vagues partent
  const dusk = (renderState.roost.landed / renderState.n || 0) * (dayStep ? 0.25 : 1);
  gradePass.uniforms.uDusk.value += (dusk - gradePass.uniforms.uDusk.value) * Math.min(1, dt * 0.8);
  gradePass.uniforms.uFade.value = director.fade;
  if (ui.view === 'oiseau') {
    const steering = pointerInside && performance.now() - pointerMovedAt < 2500;
    ride.update(dt, renderState, steering ? pointerNdc : null);
  } else {
    controls.update();
  }
  light.update(real, contextOf(renderState), director.shot);
  const { day, roost } = renderState;
  const moment = day || (!roost.on ? 'calme' : roost.landed >= renderState.n ? 'nuit' : 'coucher');
  const time = clock24(ui.pause ? 0 : real, moment);
  if (time !== clockEl.textContent) clockEl.textContent = time;
  tell(ui.pause ? 0 : real, moment, renderState.falcon.active, Boolean(day));
  // un objectif serré grossit les oiseaux : la silhouette simple commence alors plus loin
  const lens = Math.tan((48 * Math.PI) / 360) / Math.tan((camera.getEffectiveFOV() * Math.PI) / 360);
  birds.update(renderState, camera.position, LOD_DISTANCE * lens, ui.pause ? 0 : dt);
  world.update(camera, birdUniforms.uTime.value);
  gradePass.uniforms.uTime.value = birdUniforms.uTime.value;
  composer.render();

  sound.update({
    birds: renderState.n,
    wind: PARAMS.wind,
    paused: ui.pause,
    time: birdUniforms.uTime.value,
    roosting: renderState.roost.landed / renderState.n || 0,
    falcon: f.active ? {
      speed: Math.hypot(...f.vel),
      fold: f.fold || 0,
      distance: camera.position.distanceTo(falconMesh.position),
    } : null,
  });

  frames++;
  since += Math.min(real, 0.25);
  if (ui.showMetrics && since >= 1) {
    const s = renderState.metrics || (flock ? measure(flock) : null);
    hud.textContent = s
      ? [
        `${renderState.n} oiseaux   ${Math.round(frames / since)} images/s`,
        `plus proche voisin  ${s.nnd.toFixed(2)} m     (observé 0,7 à 1,5)`,
        `vitesse             ${s.speed.toFixed(1)} m/s   (observé 7 à 15)`,
        `proportions         1 : ${s.ratio2.toFixed(1)} : ${s.ratio3.toFixed(1)}  (observé 1 : 2,8 : 5,6)`,
        `alignement          ${s.polarisation.toFixed(2)}       (observé 0,76 à 0,96)`,
        `plus grand groupe   ${Math.round(s.largest * 100)} %`,
      ].join('\n')
      : `${renderState.n} oiseaux   ${Math.round(frames / since)} images/s`;
    frames = 0;
    since = 0;
    measureDue = true;
  } else if (!ui.showMetrics && since >= 1) {
    frames = 0;
    since = 0;
  }
});

window.murmuration = {
  get drawn() { return { near: birds.counts[0], far: birds.counts[1] }; },
  get flock() {
    return {
      n: renderState.n,
      falcon: renderState.falcon,
      agit: renderState.agit,
      pos: renderState.pos,
      vel: renderState.vel,
    };
  },
  measure: () => renderState.metrics,
  get ui() { return ui; },
  get music() { return sound.music; },
  get effects() { return sound.effects; },
  // distance entre la caméra et l'oiseau qu'on incarne (null hors de cette vue)
  get rider() {
    const i = ride.bird;
    if (ui.view !== 'oiseau' || i < 0) return null;
    const distance = Math.hypot(camera.position.x - renderState.pos[i * 3],
      camera.position.y - renderState.pos[i * 3 + 1], camera.position.z - renderState.pos[i * 3 + 2]);
    return { bird: i, distance };
  },
  get roost() { return { ...renderState.roost, dusk: gradePass.uniforms.uDusk.value }; },
  get shot() { return director.shot; },
  nextShot: () => director.next(),
  get camera() {
    return { x: camera.position.x, y: camera.position.y, z: camera.position.z };
  },
  get target() {
    const t = controls.target;
    return { x: t.x, y: t.y, z: t.z };
  },
};
