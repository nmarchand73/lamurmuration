import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Flock } from '../src/sim.js';
import { measure } from '../src/metrics.js';
import { groundAt } from '../src/terrain.js';
import { PARAMS } from '../src/config.js';

test('le vol franchit les collines d’un bloc et rentre au lac', (t) => {
  const flock = new Flock(2000, { ...PARAMS, tourDelay: 10 }, 1);
  let highest = 0, margin = Infinity, smallest = 1;
  for (let step = 1; step <= 130 * 30; step++) {
    flock.step(1 / 30);
    if (step % 150 !== 0) continue;
    smallest = Math.min(smallest, measure(flock).largest);
    for (let i = 0; i < flock.n; i++) {
      const ground = groundAt(flock.pos[i * 3], flock.pos[i * 3 + 2]);
      highest = Math.max(highest, ground);
      if (ground > 2) margin = Math.min(margin, flock.pos[i * 3 + 1] - ground);
    }
  }
  const [x, , z] = flock.centroid();
  t.diagnostic(`sol franchi=${highest.toFixed(0)}m marge=${margin.toFixed(0)}m groupe≥${Math.round(smallest * 100)}% retour à ${Math.hypot(x, z).toFixed(0)}m`);
  assert.ok(highest > 40, `colline atteinte : ${highest.toFixed(0)} m`);
  assert.ok(margin > 8, `trop près du sol : ${margin.toFixed(1)} m`);
  assert.ok(smallest >= 0.9, `vol coupé : ${Math.round(smallest * 100)} %`);
  assert.ok(Math.hypot(x, z) < 180, 'pas rentré au lac');
});
