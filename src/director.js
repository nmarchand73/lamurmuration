// Mise en scène : où se tient la caméra, ce qu'elle vise, et comment elle passe d'un plan à l'autre.
// « Oiseau » est à part (ride.js).
import * as THREE from 'three';
import { groundAt } from './terrain.js';
import { createMontage } from './cinema.js';

const BLEND = 1.6; // s, passage d'une vue à l'autre
const SHORE_LIMIT = 100; // l'observateur au sol reste sur l'eau du lac, hors des roseaux

const clamp = THREE.MathUtils.clamp;
const ease = (t) => t * t * (3 - 2 * t);
const rate = (dt, k) => 1 - Math.exp(-dt * k); // lissage indépendant de la cadence d'images

export function createDirector(camera, controls, { still = false } = {}) {
  let view = 'sol';
  let taken = false; // l'utilisateur a pris la main : on suit sans recadrer
  let blend = 1;
  let heading = 0, spread = 30, fov = 48;
  const montage = createMontage({ still });
  let dark = 0; // 1 → 0 : ouverture au noir de la séquence
  let chasing = false;

  const focus = new THREE.Vector3(), speed = new THREE.Vector3(), previous = new THREE.Vector3();
  const stand = new THREE.Vector3(), standGoal = new THREE.Vector3();
  const offset = new THREE.Vector3(), wanted = new THREE.Vector3();
  const goal = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 48 };
  const from = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 48 };
  const samples = [];

  controls.addEventListener('start', () => { taken = true; blend = 1; });

  // suivi sans à-coups : ressort amorti vers le point visé, un peu en avant du vol
  function follow(dt, state) {
    const [x, y, z] = state.centroid;
    const [vx, , vz] = state.meanVelocity;
    previous.copy(focus);
    const k = 1.8;
    speed.x += ((x + vx * 0.8 - focus.x) * k * k - 2 * k * speed.x) * dt;
    speed.y += ((y - focus.y) * k * k - 2 * k * speed.y) * dt;
    speed.z += ((z + vz * 0.8 - focus.z) * k * k - 2 * k * speed.z) * dt;
    focus.addScaledVector(speed, dt);
    if (Math.hypot(vx, vz) > 1) {
      const turn = Math.atan2(vz, vx) - heading;
      heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * rate(dt, 0.3);
    }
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

  const fit = (distance, margin = 1.15) => clamp(2 * THREE.MathUtils.radToDeg(Math.atan((spread * margin) / distance)), 30, 62);
  const polar = (angle, radius, height, out) => out.set(focus.x + Math.cos(angle) * radius, focus.y + height, focus.z + Math.sin(angle) * radius);
  const onGround = (point, height) => { point.y = groundAt(point.x, point.z) + height; return point; };

  function keepOnLake(point) {
    const r = Math.hypot(point.x, point.z);
    if (Math.hypot(focus.x, focus.z) <= 160 && r > SHORE_LIMIT) {
      point.x *= SHORE_LIMIT / r;
      point.z *= SHORE_LIMIT / r;
    }
    return point;
  }

  // l'observateur au sol : il ne bouge pas tant que le vol reste à portée, il se retourne et zoome
  function groundShot(dt) {
    const dx = standGoal.x - focus.x, dz = standGoal.z - focus.z;
    const d = Math.hypot(dx, dz);
    if (d > 220 || d < 60) {
      // loin du lac rien ne retient l'observateur : il s'approche davantage
      const reach = Math.hypot(focus.x, focus.z) > 160 ? 85 : 130;
      const k = reach / (d || 1);
      keepOnLake(standGoal.set(focus.x + (d ? dx * k : reach), 0, focus.z + dz * k));
    }
    stand.lerp(standGoal, rate(dt, 0.7));
    onGround(goal.pos.copy(stand), 3.2);
    goal.target.copy(focus);
    // vol haut : il reste au tiers supérieur et la berge dans le cadre
    goal.target.y -= Math.min(30, Math.max(0, focus.y - goal.pos.y) * 0.5);
    goal.fov = Math.max(48, fit(goal.pos.distanceTo(focus), 1.8));
  }

  function falconShot(dt, falcon) {
    const v = falcon.vel, s = Math.hypot(...v) || 1;
    // en piqué la caméra passe au-dessus
    wanted.set(v[0], 0, v[2]).normalize().multiplyScalar(-24);
    wanted.y = 10 - (v[1] / s) * 8;
    // seul le décalage est lissé : le faucon reste au centre de l'image
    if (chasing) offset.lerp(wanted, rate(dt, 2.4));
    else offset.copy(wanted);
    goal.target.fromArray(falcon.pos);
    goal.pos.copy(goal.target).add(offset);
    goal.fov = 48 + clamp((s - 20) * 0.6, 0, 14); // le champ s'ouvre avec la vitesse
  }

  // vues que l'on peut tourner à la souris : la caméra se cadre seule tant qu'on n'y touche pas
  function freeShot(dt) {
    if (view === 'dessus') {
      const h = clamp(spread * 2.4 + 24, 60, 230);
      wanted.set(0, h, h * 0.14);
    } else {
      // de trois quarts arrière : l'angle suit lentement le cap du vol
      const a = heading + 2.2, r = clamp(spread * 0.9 + 16, 28, 90);
      wanted.set(Math.cos(a) * r, 2 + r * 0.1, Math.sin(a) * r);
    }
    goal.target.copy(focus);
    goal.fov = 48;
    if (taken) {
      goal.pos.copy(camera.position).add(focus).sub(previous);
    } else {
      offset.lerp(wanted, rate(dt, 1.2));
      goal.pos.copy(focus).add(offset);
    }
  }

  return {
    focus,
    get shot() { return view === 'cinema' ? montage.shot : view; },
    get fade() { return 1 - dark; },
    reset(point) {
      focus.fromArray(point);
      previous.copy(focus);
      speed.set(0, 0, 0);
      stand.set(focus.x + 96, 3.2, focus.z + 54);
      standGoal.copy(stand);
    },
    setView(next) {
      from.pos.copy(camera.position);
      from.target.copy(controls.target);
      from.fov = camera.fov;
      // la vue subjective coupe net, les autres glissent
      // le Cinéma s'ouvre au noir, la vue subjective coupe net, les autres glissent
      blend = next === 'oiseau' || next === 'cinema' || view === 'oiseau' || still ? 1 : 0;
      dark = next === 'cinema' && !still ? 1 : 0;
      view = next;
      taken = false;
      chasing = false;
      montage.reset();
      offset.copy(camera.position).sub(focus);
      controls.enabled = view !== 'oiseau';
      camera.near = view === 'oiseau' ? 0.15 : 0.4;
      if (view === 'oiseau') camera.fov = 78;
      camera.updateProjectionMatrix();
    },
    update(dt, state, { tracking, paused }) {
      dt = Math.min(dt, 0.05);
      dark = Math.max(0, dark - dt / 1.6);
      if (tracking) {
        follow(dt, state);
        measureSpread(dt, state);
      }
      if (view === 'oiseau') return;
      const falcon = view === 'faucon' && state.falcon.active;
      if (chasing && !falcon) { blend = 0; from.pos.copy(camera.position); from.target.copy(controls.target); from.fov = camera.fov; offset.copy(camera.position).sub(focus); }
      if (falcon) falconShot(dt, state.falcon);
      else if (view === 'cinema') {
        if (montage.update(paused ? 0 : dt, { state, focus, spread }, goal)) {
          fov = goal.fov; // une coupe est franche
          taken = false;
        }
      }
      else if (view === 'sol') groundShot(dt);
      else freeShot(dt);
      chasing = falcon;

      // à la main, on garde la position choisie
      if (taken && !falcon && (view === 'sol' || view === 'cinema')) goal.pos.copy(camera.position);
      blend = Math.min(1, blend + dt / BLEND);
      const k = ease(blend);
      camera.position.lerpVectors(from.pos, goal.pos, k);
      // la caméra ne passe pas sous les collines
      camera.position.y = Math.max(camera.position.y, groundAt(camera.position.x, camera.position.z) + 2.5);
      controls.target.lerpVectors(from.target, goal.target, k);
      fov += (goal.fov - fov) * rate(dt, view === 'cinema' ? 4 : 1.5);
      camera.fov = from.fov + (fov - from.fov) * k;
      camera.updateProjectionMatrix();
    },
  };
}
