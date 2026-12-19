// Bornes tirées des observations (01-comportement.md). Les proportions sont affichées seulement.
import assert from 'node:assert/strict';
import { Flock } from '../src/sim.js';
import { measure } from '../src/metrics.js';
import { PARAMS } from '../src/config.js';

export function checkBehaviour(t, birds, { seconds = 30, seed = 1, params = {}, dt = 1 / 60 } = {}) {
  const flock = new Flock(birds, { ...PARAMS, ...params }, seed);
  const failures = [];
  for (let step = 1; step <= Math.round(seconds / dt); step++) {
    flock.step(dt);
    if (step % Math.round(5 / dt) !== 0) continue;
    const m = measure(flock);
    const time = Math.round(step * dt);
    t.diagnostic(`t=${time}s alignement=${m.polarisation.toFixed(2)} voisin=${m.nnd.toFixed(2)}m `
      + `vitesse=${m.speed.toFixed(1)} groupe=${Math.round(m.largest * 100)}% proportions=1:${m.ratio2.toFixed(1)}:${m.ratio3.toFixed(1)}`);
    if (m.polarisation < 0.75) failures.push(`t=${time}s alignement ${m.polarisation.toFixed(2)} < 0,75`);
    if (m.nnd < 0.7 || m.nnd > 1.5) failures.push(`t=${time}s plus proche voisin ${m.nnd.toFixed(2)} m`);
    if (m.speed < 7 || m.speed > 15) failures.push(`t=${time}s vitesse ${m.speed.toFixed(1)} m/s`);
    if (m.largest < 0.9) failures.push(`t=${time}s plus grand groupe ${Math.round(m.largest * 100)} %`);
  }
  assert.deepEqual(failures, []);
}
