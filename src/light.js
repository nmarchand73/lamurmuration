// Chef opérateur : la lumière dépend du moment (heure, chasse, coucher), du plan,
// et de l'angle de la caméra avec le soleil. Tout est réglé à l'étalonnage.
import * as THREE from 'three';
import { SUN_DIR } from './world.js';

// exposition, teinte des lumières, couleur ajoutée aux ombres, contraste, saturation,
// vignettage, voile du soleil, halo
const look = (exposure, tint, shadows, contrast, saturation, vignette, veil, bloom) =>
  [exposure, ...tint, ...shadows, contrast, saturation, vignette, veil, bloom];

const MOMENTS = {
  // heure dorée : hautes lumières ambrées, ombres tirant sur le bleu
  calme: look(1.0, [1.07, 0.99, 0.9], [0.0, 0.002, 0.008], 1.08, 1.06, 0.46, 0.1, 0.13),
  // chasse : froid, dur, couleurs retenues
  faucon: look(1.16, [0.94, 0.99, 1.08], [0.0, 0.003, 0.007], 1.18, 0.86, 0.56, 0.05, 0.1),
  // coucher : l'embrasement, puis l'heure bleue vient avec la nuit
  coucher: look(0.94, [1.18, 0.93, 0.78], [0.004, 0.0, 0.012], 1.12, 1.18, 0.55, 0.12, 0.14),
  // aube : rose et lavande, noirs levés par la brume
  aube: look(0.98, [1.05, 0.95, 1.06], [0.012, 0.008, 0.022], 0.96, 0.95, 0.44, 0.14, 0.2),
  // grand jour : neutre et net
  aller: look(1.07, [1.0, 1.01, 1.02], [0.0, 0.001, 0.003], 1.05, 1.08, 0.34, 0.04, 0.09),
  champs: look(1.32, [1.04, 1.02, 0.94], [0.002, 0.003, 0.0], 1.04, 1.12, 0.38, 0.05, 0.1),
  // retour : le soleil descend, tout devient miel
  retour: look(1.18, [1.12, 0.98, 0.84], [0.0, 0.001, 0.008], 1.09, 1.1, 0.45, 0.14, 0.16),
  soir: look(0.98, [1.15, 0.94, 0.8], [0.002, 0.0, 0.01], 1.1, 1.14, 0.5, 0.17, 0.18),
};

// retouches propres à un plan : [exposition, contraste, saturation, vignettage] ajoutés
const ACCENTS = {
  ouverture: [-0.05, 0.02, 0, 0.08],
  longue: [-0.04, 0.08, 0, 0.04],
  jumelles: [-0.02, 0.06, -0.04, 0.16],
  dedans: [0.05, 0.05, -0.05, 0.08],
  passage: [0.04, 0.06, 0, 0],
  zenith: [-0.06, 0.1, -0.08, 0.1],
  dessous: [-0.04, 0.1, -0.06, 0.08],
  reflet: [-0.03, 0.02, 0.08, 0],
  herbe: [0.02, 0, 0.04, 0.16],
  aplomb: [0.06, 0.06, 0.04, 0],
  attaque: [0.06, 0.04, 0, 0.06],
  serre: [0.04, 0.02, 0, 0.18],
  oiseau: [0.02, 0.02, 0.02, 0.14],
};

export function createLight(camera, uniforms, bloom) {
  const state = MOMENTS.calme.slice();
  const goal = MOMENTS.calme.slice();
  const forward = new THREE.Vector3(), sun = new THREE.Vector3();
  let previousShot = '';

  return {
    update(dt, context, shot) {
      const moment = MOMENTS[context] || MOMENTS.calme;
      for (let i = 0; i < goal.length; i++) goal[i] = moment[i];
      const accent = ACCENTS[shot];
      if (accent) {
        goal[0] += accent[0];
        goal[7] += accent[1];
        goal[8] += accent[2];
        goal[9] += accent[3];
      }

      camera.getWorldDirection(forward);
      sun.copy(SUN_DIR).normalize();
      const facing = (forward.x * sun.x + forward.z * sun.z)
        / (Math.hypot(forward.x, forward.z) * Math.hypot(sun.x, sun.z) || 1);
      const back = Math.max(0, facing), front = Math.max(0, -facing);
      // contre-jour : on expose pour le ciel, les silhouettes se découpent, le soleil bave
      goal[0] *= 1 - 0.2 * back;
      goal[7] += 0.08 * back;
      goal[10] *= 0.3 + 0.35 * back;
      goal[11] += 0.015 * back;
      // soleil dans le dos : couleurs pleines sur le paysage
      goal[8] += 0.12 * front;
      goal[1] += 0.03 * front;
      goal[3] -= 0.03 * front;

      // à la coupe la lumière change avec l'image, sinon elle glisse
      const k = shot !== previousShot ? 1 : 1 - Math.exp(-dt * 1.6);
      previousShot = shot;
      for (let i = 0; i < state.length; i++) state[i] += (goal[i] - state[i]) * k;

      uniforms.uExposure.value = state[0];
      uniforms.uTint.value.set(state[1], state[2], state[3]);
      uniforms.uShadows.value.set(state[4], state[5], state[6]);
      uniforms.uContrast.value = state[7];
      uniforms.uSaturation.value = state[8];
      uniforms.uVignette.value = state[9];
      bloom.strength = state[11];

      // place du soleil dans l'image, pour le voile et le reflet d'objectif
      sun.multiplyScalar(1000).add(camera.position);
      camera.updateMatrixWorld();
      sun.project(camera);
      const seen = facing > 0 && sun.z < 1;
      if (seen) uniforms.uSun.value.set(sun.x * 0.5 + 0.5, sun.y * 0.5 + 0.5);
      uniforms.uVeil.value = seen ? state[10] * Math.min(1, facing * 1.6) : 0;
      uniforms.uAspect.value = camera.aspect;
      // face au couchant, les hautes lumières sont retenues : le ciel garde sa matière
      uniforms.uRolloff.value = 0.25 + 2.2 * back;
    },
  };
}
