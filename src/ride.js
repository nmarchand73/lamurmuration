import * as THREE from 'three';
import { SUN_DIR } from './world.js';

// Vue « Être un oiseau » : la caméra est à la place des yeux d'un étourneau, s'incline
// avec lui, et la souris fait tourner la tête.
const EYE = 0.3; // m devant le centre de l'oiseau : son propre corps reste derrière
const UP = new THREE.Vector3(0, 1, 0);
// le regard suit un petit scénario : [durée, lacet, tangage] ; lacet null = vers le couchant
const GAZE = [[7, 0, 0], [4, 0.9, 0], [6, null, 0.06], [4, 0, -0.45], [4, -1.0, 0.15], [3, 0, 0]];

export function createRide(camera, { still = false } = {}) {
  let bird = -1;
  let beat = 0, age = 0;
  let roll = 0, yaw = 0, pitch = 0;
  const heading = new THREE.Vector3(), velocity = new THREE.Vector3(), position = new THREE.Vector3();

  // un oiseau près du centre du vol, pour être entouré ; jamais le même deux fois de suite
  function pick(state) {
    let best = Infinity, chosen = -1;
    for (let k = 1; k <= 200; k++) {
      const i = Math.floor(Math.random() * state.n);
      if (i === bird || state.pos[i * 3 + 1] < 0) continue;
      const d = Math.hypot(...state.centroid.map((c, a) => c - state.pos[i * 3 + a]));
      if (d < best) { best = d; chosen = i; }
    }
    return chosen;
  }

  return {
    get bird() { return bird; },
    // prochain appel à update : on change d'oiseau
    leave() { bird = -1; },
    swap(state) {
      const next = pick(state);
      if (next >= 0) bird = next;
      heading.set(0, 0, 0);
    },
    update(dt, state, look) { // look nul : la souris est au repos, le scénario reprend
      if (bird < 0 || bird >= state.n) {
        bird = -1;
        // juste après un redémarrage, les positions ne sont pas encore arrivées
        if (!state.pos.some((v) => v !== 0)) return;
        this.swap(state);
        if (bird < 0) return;
      }
      const i = bird * 3;
      // posé (caché sous l'eau) : on reste perché dans les roseaux, au dernier endroit vu
      if (state.pos[i + 1] > 0) {
        velocity.fromArray(state.vel, i).normalize();
        const first = heading.lengthSq() === 0;
        heading.lerp(velocity, first ? 1 : Math.min(1, dt * 6)).normalize();
        position.fromArray(state.pos, i).addScaledVector(heading, EYE);
        position.y += 0.08;
        const lean = state.roll[bird] * 0.55 + state.agit[bird] * 0.5;
        roll += (lean - roll) * Math.min(1, dt * 5);
      } else {
        position.y = Math.max(position.y, 2);
        roll *= 1 - Math.min(1, dt * 3);
      }
      if (!still) age += dt;
      if (age > GAZE[beat][0]) {
        age = 0;
        beat = (beat + 1) % GAZE.length;
        if (beat === 0) this.swap(state); // nouveau tour : on coupe vers un autre oiseau
      }
      let [, turn, tilt] = GAZE[beat];
      if (turn === null) {
        const sun = Math.atan2(-SUN_DIR.x, -SUN_DIR.z) - Math.atan2(-heading.x, -heading.z);
        turn = THREE.MathUtils.clamp(Math.atan2(Math.sin(sun), Math.cos(sun)), -1.8, 1.8);
      }
      if (look) { turn = -look.x * 1.5; tilt = look.y * 0.8; }
      const ease = Math.min(1, dt * (look ? 4 : 1.4));
      yaw += (turn - yaw) * ease;
      pitch += (tilt - pitch) * ease;
      camera.position.copy(position);
      camera.lookAt(velocity.copy(position).add(heading));
      camera.rotateOnWorldAxis(UP, yaw);
      camera.rotateX(pitch);
      camera.rotateZ(-roll);
    },
  };
}
