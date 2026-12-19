import * as THREE from 'three';

// Vue « Être un oiseau » : la caméra est à la place des yeux d'un étourneau, s'incline
// avec lui, et la souris fait tourner la tête.
const EYE = 0.3; // m devant le centre de l'oiseau : son propre corps reste derrière
const UP = new THREE.Vector3(0, 1, 0);

export function createRide(camera) {
  let bird = -1;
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
    update(dt, state, look) {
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
      yaw += (-look.x * 1.5 - yaw) * Math.min(1, dt * 4);
      pitch += (look.y * 0.8 - pitch) * Math.min(1, dt * 4);
      camera.position.copy(position);
      camera.lookAt(velocity.copy(position).add(heading));
      camera.rotateOnWorldAxis(UP, yaw);
      camera.rotateX(pitch);
      camera.rotateZ(-roll);
    },
  };
}
