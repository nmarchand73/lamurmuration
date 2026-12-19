import test from 'node:test';
import assert from 'node:assert/strict';
import { Flock } from '../src/sim.js';
import { PARAMS } from '../src/config.js';

const dt = 1 / 60;
const settled = (params) => {
  const flock = new Flock(2000, params, 1);
  for (let s = 0; s < 600; s++) flock.step(dt);
  return flock;
};

test('une onde sombre traverse le vol vers 13 m/s puis s\'éteint', (t) => {
  const flock = settled({ ...PARAMS, waveCalm: 0 });
  // départ à une extrémité, pour laisser à l'onde tout le vol à parcourir
  let source = 0;
  for (let i = 1; i < flock.n; i++) if (flock.pos[i * 3] > flock.pos[source * 3]) source = i;
  flock.startWave(source);

  const offset = (i) => [0, 1, 2].map((k) => flock.pos[i * 3 + k] - flock.pos[source * 3 + k]);
  const reached = new Set([source]);
  const front = [];
  for (let s = 1; s <= 8 * 60; s++) {
    flock.step(dt);
    for (let i = 0; i < flock.n; i++) {
      if (flock.waveAge[i] !== 0 || reached.has(i)) continue;
      reached.add(i);
      // distances prises à l'instant de l'arrivée : le vol entier avance pendant ce temps
      front.push([s * dt, Math.hypot(...offset(i))]);
    }
  }
  const far = front.reduce((a, b) => (b[1] > a[1] ? b : a));
  const speed = far[1] / far[0];
  t.diagnostic(`atteints ${Math.round((100 * reached.size) / flock.n)} %, jusqu'à ${far[1].toFixed(0)} m, ${speed.toFixed(1)} m/s`);
  assert.ok(reached.size > flock.n * 0.6, `${reached.size} oiseaux atteints`);
  assert.ok(speed > 9 && speed < 18, `${speed.toFixed(1)} m/s`);
  assert.equal(Math.max(...flock.agit), 0, 'l\'onde ne s\'est pas éteinte');
});

test('les ondes ne changent pas la trajectoire du vol', () => {
  const without = settled({ ...PARAMS, waveCalm: 0 });
  const withWaves = settled({ ...PARAMS, waveCalm: 1 });
  assert.ok(withWaves.waveCount > 0);
  assert.deepEqual(withWaves.pos, without.pos);
});
