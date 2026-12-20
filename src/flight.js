// Allure de vol de chaque oiseau : des salves de battements coupées de phases sans battre.
// D'après Tobalske 1995 (étourneau en soufflerie, résumé) : planés, demi-replis et bonds ailes
// fermées ; le plané est le plus fréquent et le plus long ; les bonds augmentent avec la vitesse ;
// à faible vitesse on bat plus longtemps ; la cadence monte avec la vitesse. 13,3 battements par
// seconde à 12 m/s (arXiv 1503.00166). Les durées en secondes sont des réglages du projet.

export const FLAP = 0, GLIDE = 1, TUCK = 2, BOUND = 3;
const FOLD = [0, 0, 0.5, 1]; // part de repli de l'aile dans chaque posture
const GLIDE_SHARE = 0.6; // des pauses

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const fast = (speed) => clamp((speed - 8) / 10, 0, 1); // 0 à 8 m/s, 1 à 18 m/s

export const beatFrequency = (speed) => clamp(13.3 + 0.3 * (speed - 12), 11, 16);
export const beatsPerBout = (speed) => mix(8, 4, fast(speed));
export const boundShare = (speed) => mix(0.08, 0.3, fast(speed));
export const PAUSE = [0, 0.28, 0.16, 0.11]; // s, durée moyenne : plané, demi-repli, bond

export function createGaits(n) {
  const mode = new Uint8Array(n), left = new Float32Array(n), draws = new Uint32Array(n);
  // ce que lit le shader : [phase du battement 0..1, ampleur 0..1, repli 0..1] par oiseau
  const gait = new Float32Array(n * 3);
  const draw = (i) => ((i * 0.6180339887 + ++draws[i] * 0.7548776662) % 1);

  for (let i = 0; i < n; i++) {
    gait[i * 3] = draw(i);
    gait[i * 3 + 1] = 1;
    left[i] = draw(i) * 0.5; // les salves ne commencent pas toutes ensemble
  }

  // effort : il monte, vire sec, fuit ou va très lentement, il bat sans s'arrêter.
  // plongeon : il tombe ailes fermées.
  function step(i, dt, speed, climb, roll, agit) {
    const g = i * 3;
    const dive = climb < -5;
    const effort = !dive && (climb > 1.5 || speed < 6 || Math.abs(roll) > 0.5 || agit > 0.15);
    left[i] -= dt;
    if (dive) { mode[i] = BOUND; left[i] = 0.1; } else if (effort) { mode[i] = FLAP; left[i] = Math.max(left[i], 0.15); }
    else if (left[i] <= 0) {
      const jitter = 0.6 + 0.8 * draw(i);
      if (mode[i] === FLAP) {
        const u = draw(i), bound = boundShare(speed);
        mode[i] = u < GLIDE_SHARE ? GLIDE : u < 1 - bound ? TUCK : BOUND;
        left[i] = PAUSE[mode[i]] * jitter;
      } else {
        mode[i] = FLAP;
        left[i] = (beatsPerBout(speed) / beatFrequency(speed)) * jitter;
      }
    }
    const ease = Math.min(1, dt * 18); // l'aile met une fraction de seconde à changer de posture
    gait[g + 1] += ((mode[i] === FLAP ? 1 : 0) - gait[g + 1]) * ease;
    gait[g + 2] += (FOLD[mode[i]] - gait[g + 2]) * ease;
    // la phase n'avance qu'en battant ; chaque oiseau a sa cadence à 5 % près
    if (mode[i] === FLAP) gait[g] = (gait[g] + dt * beatFrequency(speed) * (0.95 + 0.1 * ((i * 0.3819660113) % 1))) % 1;
  }

  return { gait, mode, step };
}
