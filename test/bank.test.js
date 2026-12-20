import test from 'node:test';
import assert from 'node:assert/strict';
import { Flock } from '../src/sim.js';
import { PARAMS, INERTIA_WAVE_SPEED } from '../src/config.js';

const run = (params) => {
  const flock = new Flock(200, { ...PARAMS, ...params }, 1);
  for (let s = 0; s < 120; s++) flock.step(1 / 60);
  return flock;
};

test("sans inertie, l'inclinaison affichée est le roulis de vol", () => {
  const flock = run({ waveSpeed: 0 });
  assert.deepEqual(flock.bank, flock.roll);
});

test("avec l'inertie, l'oiseau s'incline du côté où elle le fait tourner", () => {
  const flock = run({ waveSpeed: INERTIA_WAVE_SPEED });
  flock.spin[0] = 1; // rad/s, cap croissant : virage à droite (roulis positif)
  flock.p.waveSpeed = 1e-6; // l'inertie reste active sans apport notable des voisins
  flock.step(1 / 60);
  assert.ok(flock.bank[0] - flock.roll[0] > 0.5, `inclinaison ajoutée ${(flock.bank[0] - flock.roll[0]).toFixed(2)} rad`);
});
