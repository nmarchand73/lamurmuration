// Mise en scène : chaque vue déroule son scénario (cinema.js) et l'on passe de l'une à l'autre
// par une coupe et un fondu depuis le noir : un glissement frôlait le sujet et fouettait l'image. Tourner à la souris reprend la main. « Oiseau » est à part (ride.js).
import * as THREE from 'three';
import { groundAt } from './terrain.js';
import { createMontage } from './cinema.js';

const FADE = 0.45; // s, fondu depuis le noir quand on change de vue
const OPENING = 1.6; // s, ouverture du Cinéma

const clamp = THREE.MathUtils.clamp;
const rate = (dt, k) => 1 - Math.exp(-dt * k); // lissage indépendant de la cadence d'images

export function createDirector(camera, controls, { still = false } = {}) {
  let view = 'sol';
  let taken = false; // l'utilisateur a pris la main : on suit sans recadrer
  let spread = 30, fov = 48;
  const montage = createMontage({ still });
  let dark = 0, fading = FADE; // dark : 1 → 0 pendant le fondu

  const focus = new THREE.Vector3(), speed = new THREE.Vector3(), previous = new THREE.Vector3();
  const subject = new THREE.Vector3(), followed = new THREE.Vector3();
  const goal = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 48 };
  const samples = [];

  controls.addEventListener('start', () => { taken = true; followed.copy(controls.target); });

  // suivi sans à-coups : ressort amorti vers le point visé, un peu en avant du vol
  function follow(dt, state) {
    const [x, y, z] = state.centroid;
    const [vx, , vz] = state.meanVelocity;
    previous.copy(focus);
    // le sujet a sauté (l'aube d'une nouvelle journée) : on ne traverse pas le paysage, on coupe
    if (Math.hypot(x - focus.x, z - focus.z) > 100) {
      focus.set(x, y, z);
      previous.copy(focus);
      speed.set(0, 0, 0);
      montage.reset(view);
    }
    const k = 1.8;
    speed.x += ((x + vx * 0.8 - focus.x) * k * k - 2 * k * speed.x) * dt;
    speed.y += ((y - focus.y) * k * k - 2 * k * speed.y) * dt;
    speed.z += ((z + vz * 0.8 - focus.z) * k * k - 2 * k * speed.z) * dt;
    focus.addScaledVector(speed, dt);
  }

  // étendue du vol, pour cadrer large quand il s'étale et serré quand il se ramasse
  function measureSpread(dt, state) {
    samples.length = 0;
    const step = Math.max(1, Math.floor(state.n / 240)) | 1;
    const [x, y, z] = state.centroid;
    for (let i = 0; i < state.n; i += step) {
      const py = state.pos[i * 3 + 1];
      if (py > -1) samples.push(Math.hypot(state.pos[i * 3] - x, py - y, state.pos[i * 3 + 2] - z));
    }
    if (!samples.length) return;
    samples.sort((a, b) => a - b);
    // au-delà des deux tiers ce sont souvent d'autres bandes : on ne les englobe pas
    spread += (clamp(samples[(samples.length * 0.66) | 0] * 1.4, 8, 80) - spread) * rate(dt, 0.6);
  }

  // à la main : on garde la position choisie et l'on suit le sujet (le guetteur, lui, reste en place)
  function held(dt, state) {
    const hunting = view === 'faucon' && state.falcon.active;
    if (hunting) subject.fromArray(state.falcon.pos);
    else subject.copy(focus);
    goal.target.copy(subject);
    goal.pos.copy(camera.position);
    if (view !== 'sol' && view !== 'cinema') goal.pos.add(subject).sub(followed);
    followed.copy(subject);
    goal.fov = 48;
  }

  return {
    focus,
    get shot() { return view === 'oiseau' || taken ? view : montage.shot; },
    next() { montage.skip(); },
    get fade() { return 1 - dark; },
    reset(point) {
      focus.fromArray(point);
      previous.copy(focus);
      speed.set(0, 0, 0);
    },
    setView(next) {
      // l'élan d'un tour de souris ne doit pas se poursuivre dans la vue suivante
      controls.enableDamping = false;
      controls.update();
      controls.enableDamping = true;
      fading = next === 'cinema' ? OPENING : FADE;
      dark = still ? 0 : 1;
      view = next;
      taken = false;
      montage.reset(view);
      controls.enabled = view !== 'oiseau';
      camera.near = view === 'oiseau' ? 0.15 : 0.4;
      if (view === 'oiseau') camera.fov = 78;
      camera.updateProjectionMatrix();
    },
    update(dt, state, { tracking, paused }) {
      dt = Math.min(dt, 0.05);
      dark = Math.max(0, dark - dt / fading);
      if (tracking) {
        follow(dt, state);
        measureSpread(dt, state);
      }
      if (view === 'oiseau') return;
      // le Cinéma reprend la main au plan suivant ; les autres vues attendent qu'on les rechoisisse
      if (view === 'cinema' || !taken) {
        if (montage.update(paused ? 0 : dt, { state, focus, spread }, goal)) {
          fov = goal.fov; // une coupe est franche
          taken = false;
        }
        if (taken) goal.pos.copy(camera.position);
      } else held(dt, state);
      camera.position.copy(goal.pos);
      // la caméra ne passe pas sous les collines
      camera.position.y = Math.max(camera.position.y, groundAt(camera.position.x, camera.position.z) + 2.5);
      controls.target.copy(goal.target);
      fov += (goal.fov - fov) * rate(dt, 4);
      camera.fov = fov;
      camera.updateProjectionMatrix();
    },
  };
}
