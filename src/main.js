import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createFalcon } from './falcon.js';
import { groundAt } from './terrain.js';
import { createRide } from './ride.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Flock } from './sim.js';
import { measure } from './metrics.js';
import { PARAMS, INERTIA_WAVE_SPEED } from './config.js';
import {
  bindFlockAttributes,
  createBirdGeometry,
  createBirdMaterial,
  makeSeeds,
} from './birds.js';
import { createWorld, FOG_COLOR, FOG_DENSITY, SUN_DIR } from './world.js';
import { createSoundscape } from './audio.js';
import './style.css';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sound = createSoundscape();

const ui = {
  birds: 16000,
  pause: false,
  follow: true,
  view: 'sol',
  showMetrics: false,
  spectacle: false,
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
controls.maxPolarAngle = Math.PI * 0.72;
controls.minDistance = 8;
controls.maxDistance = 320;

const world = await createWorld(scene);

const birdGeometry = createBirdGeometry();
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
    uniform float uGrain;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec2 uv = vUv - 0.5;
      float vig = smoothstep(0.95, 0.28, dot(uv, uv) * (1.0 + uVignette));
      float grain = (hash(vUv * vec2(1920.0, 1080.0) + uTime) - 0.5) * uGrain;
      // la nuit tombe à mesure que les oiseaux se posent
      vec3 night = mix(vec3(1.0), vec3(0.32, 0.36, 0.58), uDusk);
      gl_FragColor = vec4(texel.rgb * night * vig + grain, texel.a);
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
  metrics: null,
  roost: { on: false, flying: 0, landed: 0 },
};

let flock = null;
let worker = null;
let birds, attrs;
let workerBusy = false;
let pendingTime = 0; // temps simulé pas encore envoyé au calcul
let measureDue = false; // les mesures coûtent cher : une fois par seconde
// au-delà, la simulation ralentit plutôt que de devenir instable
const MAX_STEP = 1 / 30; // à 50 ms, inertie de virage activée, le vol se disloque
const follow = new THREE.Vector3();
const identity = new THREE.Matrix4();
const lead = new THREE.Vector3();

function applyState(state) {
  renderState.n = state.n;
  renderState.pos = state.pos;
  renderState.vel = state.vel;
  renderState.roll = state.roll;
  renderState.agit = state.agit;
  renderState.falcon = state.falcon;
  renderState.roost = state.roost;
  showDay(state.day);
  renderState.centroid = state.centroid;
  renderState.meanVelocity = state.meanVelocity;
  if (state.metrics) renderState.metrics = state.metrics;
  if (attrs && attrs.iPos.array.length === state.pos.length) {
    attrs.iPos.array.set(state.pos);
    attrs.iVel.array.set(state.vel);
    attrs.iRoll.array.set(state.roll);
    attrs.iWave.array.set(state.agit);
  }
}

function startWorker() {
  if (worker) worker.terminate();
  worker = new Worker(new URL('./sim-worker.js', import.meta.url), { type: 'module' });
  workerBusy = false;
  pendingTime = 0;
  worker.onmessage = (event) => {
    if (event.data.type !== 'state') return;
    applyState(event.data);
    workerBusy = false;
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
    scene.remove(birds);
    birds.geometry.dispose();
  }
  renderState.pos = new Float32Array(ui.birds * 3);
  renderState.vel = new Float32Array(ui.birds * 3);
  renderState.roll = new Float32Array(ui.birds);
  renderState.agit = new Float32Array(ui.birds);
  renderState.n = ui.birds;
  renderState.roost = { on: false, flying: ui.birds, landed: 0 };
  // appelé avant la déclaration des boutons : on les retrouve par leur identifiant
  document.getElementById('roost').textContent = 'Coucher';
  document.getElementById('falcon').disabled = false;
  const geometry = birdGeometry.clone();
  const seeds = makeSeeds(ui.birds);
  attrs = bindFlockAttributes(geometry, renderState.pos, renderState.vel, renderState.roll, seeds, renderState.agit);
  birds = new THREE.InstancedMesh(geometry, birdMaterial, ui.birds);
  for (let i = 0; i < ui.birds; i++) birds.setMatrixAt(i, identity);
  birds.instanceMatrix.needsUpdate = true;
  birds.frustumCulled = false;
  scene.add(birds);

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
      roost: { on: flock.roost !== null, flying: flock.flying, landed: flock.landed },
      meanVelocity: flock.meanVelocity(),
      metrics: null,
    });
  }
  follow.set(0, PARAMS.roostHeight, -40);
  setView();
}

let wingPhase = 0;
const ride = createRide(camera);
const look = new THREE.Vector2();

// vue Faucon : la caméra se tient derrière lui et un peu au-dessus.
// On impose position et visée à chaque image (le suivi du vol les déplace avant).
let chasing = false;
const chaseOffset = new THREE.Vector3(), chaseWanted = new THREE.Vector3();
function chaseFalcon(dt) {
  const f = renderState.falcon;
  if (ui.view !== 'faucon' || !f.active) {
    if (chasing && ui.view === 'faucon') setView(); // chasse finie : retour sur le vol
    chasing = false;
    return;
  }
  // en piqué la caméra passe au-dessus
  chaseWanted.set(f.vel[0], 0, f.vel[2]).normalize().multiplyScalar(-24);
  chaseWanted.y = 10 - (f.vel[1] / Math.hypot(...f.vel)) * 8;
  // seul le décalage est lissé : le faucon reste au centre de l'image
  chaseOffset.lerp(chaseWanted, chasing ? Math.min(1, dt * 3) : 1);
  controls.target.fromArray(f.pos);
  camera.position.copy(controls.target).add(chaseOffset);
  chasing = true;
}

// le vol a quitté le lac : la vue Sol le suit à terre, sans la contre-plongée du lac
const away = () => Math.hypot(follow.x, follow.z) > 160;
const lift = () => (ui.view === 'sol' && !away() ? 24 : 0);
// vue Sol : la caméra reste sur l'eau, sinon elle finit dans les roseaux de la rive
const SHORE_LIMIT = 100;
function keepOffShore() {
  // en voyage, la caméra accompagne le vol à terre
  if (ui.view !== 'sol' || away()) return;
  const r = Math.hypot(camera.position.x, camera.position.z);
  if (r > SHORE_LIMIT) {
    camera.position.x *= SHORE_LIMIT / r;
    camera.position.z *= SHORE_LIMIT / r;
  }
}
function setView() {
  controls.target.copy(follow);
  controls.target.y -= lift();
  // dans la peau d'un oiseau : champ plus large, plans très proches visibles, souris pour la tête
  const riding = ui.view === 'oiseau';
  controls.enabled = !riding;
  camera.fov = riding ? 78 : 48;
  camera.near = riding ? 0.15 : 0.4;
  camera.updateProjectionMatrix();
  if (!riding) ride.leave();
  switch (ui.view) {
    case 'sol':
      camera.position.set(follow.x + 48, 3.2, follow.z + 22);
      break;
    case 'proche':
      camera.position.set(follow.x + 22, follow.y + 4, follow.z + 28);
      break;
    case 'dessus':
      camera.position.set(follow.x, follow.y + 78, follow.z + 6);
      break;
    case 'cinema':
      camera.position.set(follow.x + 58, follow.y + 7, follow.z + 34);
      break;
    case 'oiseau': // ride place la caméra à chaque image
      break;
    case 'faucon': // pendant la chasse, chaseFalcon prend le relais
      camera.position.set(follow.x + 22, follow.y + 4, follow.z + 28);
      break;
    default: {
      const exhaustive = ui.view;
      throw new Error(`vue inconnue : ${exhaustive}`);
    }
  }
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
const spectacleBtn = document.getElementById('spectacle');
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
spectacleBtn.addEventListener('click', () => setSpectacle(!ui.spectacle));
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
const DAY_STEPS = {
  aube: 'À l’aube, le dortoir se vide par vagues',
  aller: 'Vers les champs',
  champs: 'Au champ : on fouille l’herbe, l’arrière passe devant',
  retour: 'Retour au dortoir',
  soir: 'Tous rentrés : la murmuration',
};
const subtitle = document.getElementById('subtitle');
const dayBtn = document.getElementById('day');
let dayStep = null;
function showDay(step) {
  if (step === dayStep) return;
  dayStep = step;
  subtitle.textContent = step ? DAY_STEPS[step] : 'Étourneaux au crépuscule';
  roostBtn.disabled = Boolean(step);
  falconBtn.disabled = Boolean(step) && step !== 'soir';
  if (!step && renderState.roost.on) {
    roostBtn.textContent = 'Nouvelle soirée';
    falconBtn.disabled = true;
  }
}
dayBtn.addEventListener('click', () => {
  roostBtn.textContent = 'Coucher';
  if (worker) worker.postMessage({ type: 'day' });
  else flock.startDay();
});
roostBtn.addEventListener('click', () => {
  if (renderState.roost.on || roostBtn.textContent !== 'Coucher') {
    rebuild(); // nouvelle soirée : tout le vol repart, de jour
    return;
  }
  roostBtn.textContent = 'Nouvelle soirée';
  falconBtn.disabled = true;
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
    ui.view = btn.dataset.view;
    for (const other of viewButtons) other.setAttribute('aria-pressed', String(other === btn));
    chasing = false;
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

function setSpectacle(value) {
  ui.spectacle = value;
  PARAMS.spectacle = value;
  spectacleBtn.setAttribute('aria-pressed', String(ui.spectacle));
  document.body.classList.toggle('ui-hidden', ui.spectacle);
  if (ui.spectacle) {
    ui.view = 'cinema';
    for (const btn of viewButtons) btn.setAttribute('aria-pressed', String(btn.dataset.view === 'cinema'));
    setView();
  }
}

addEventListener('keydown', (e) => {
  if (e.code === 'KeyF') {
    if (worker) worker.postMessage({ type: 'attack' });
    else flock.attack();
  }
  if (e.code === 'Space') {
    setPause(!ui.pause);
    e.preventDefault();
  }
  if (e.code === 'KeyH') {
    if (ui.spectacle) setSpectacle(false);
    else document.body.classList.toggle('ui-hidden');
  }
  if (e.code === 'KeyS') setSpectacle(!ui.spectacle);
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
let frames = 0, since = 0, cinemaAngle = 0;
const center = new THREE.Vector3(), delta = new THREE.Vector3();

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
        worker.postMessage({
          type: 'step',
          dt: pendingTime,
          params: { speedScale: PARAMS.speedScale, wind: PARAMS.wind, spectacle: PARAMS.spectacle, waveSpeed: PARAMS.waveSpeed },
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
        roost: { on: flock.roost !== null, flying: flock.flying, landed: flock.landed },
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

  if (attrs) {
    attrs.iPos.needsUpdate = true;
    attrs.iVel.needsUpdate = true;
    attrs.iRoll.needsUpdate = true;
    attrs.iWave.needsUpdate = true;
  }

  const f = renderState.falcon;
  falconMesh.visible = f.active;
  if (f.active) {
    falconMesh.position.fromArray(f.pos);
    // lookAt oriente l'axe +z (le bec) vers la cible
    falconMesh.lookAt(f.pos[0] + f.vel[0], f.pos[1] + f.vel[1], f.pos[2] + f.vel[2]);
    // signe négatif : l'aile intérieure au virage s'abaisse ; en piqué le roulis s'efface
    falconMesh.rotateZ(-(f.bank || 0) * (1 - (f.fold || 0) * 0.7));
    wingPhase += dt * 24; // ≈ 4 battements par seconde
    falconMesh.userData.pose(wingPhase, f.flap ?? 1, f.fold || 0);
  }

  pointerPlane.constant = -follow.y;
  const pointerFresh = performance.now() - pointerMovedAt < 450;
  if (pointerInside && !dragging && pointerFresh && ui.view !== 'oiseau') {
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

  if (ui.follow) {
    center.fromArray(renderState.centroid);
    const mv = renderState.meanVelocity;
    lead.set(mv[0], 0, mv[2]);
    if (lead.lengthSq() > 1e-4) lead.normalize().multiplyScalar(8);
    center.add(lead);
    delta.copy(center).sub(follow).multiplyScalar(Math.min(1, dt * 1.2));
    follow.add(delta);
    controls.target.copy(follow);
    controls.target.y -= lift();
    camera.position.x += delta.x;
    camera.position.z += delta.z;
    if (ui.view !== 'sol') camera.position.y += delta.y;
  }

  if ((ui.view === 'cinema' || ui.spectacle) && !ui.pause && !reducedMotion) {
    cinemaAngle += dt * 0.055;
    const radius = 72 + Math.sin(cinemaAngle * 0.6) * 8;
    camera.position.x = follow.x + Math.cos(cinemaAngle) * radius;
    camera.position.z = follow.z + Math.sin(cinemaAngle) * radius;
    camera.position.y = follow.y + 6 + Math.sin(cinemaAngle * 0.7) * 5;
  }

  chaseFalcon(dt);
  if (ui.view === 'sol' && away()) camera.position.y = 0; // au ras du sol, voir ci-dessous
  // la caméra ne passe pas sous les collines
  camera.position.y = Math.max(camera.position.y, groundAt(camera.position.x, camera.position.z) + 4);
  camera.lookAt(controls.target);
  // en journée il ne fait pas nuit noire : l'aube se lève à mesure que les vagues partent
  const dusk = (renderState.roost.landed / renderState.n || 0) * (dayStep ? 0.25 : 1);
  gradePass.uniforms.uDusk.value += (dusk - gradePass.uniforms.uDusk.value) * Math.min(1, dt * 0.8);
  if (ui.view === 'oiseau') {
    ride.update(dt, renderState, pointerInside ? pointerNdc : look.set(0, 0));
  } else {
    controls.update();
    keepOffShore();
  }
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
  get camera() {
    return { x: camera.position.x, y: camera.position.y, z: camera.position.z };
  },
  get target() {
    const t = controls.target;
    return { x: t.x, y: t.y, z: t.z };
  },
};
