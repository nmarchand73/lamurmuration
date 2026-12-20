import test from 'node:test';
import assert from 'node:assert/strict';
import { Flock } from '../src/sim.js';
import { PARAMS } from '../src/config.js';

test('le soir, le vol se vide par paquets dans la roselière', (t) => {
  const flock = new Flock(2000, { ...PARAMS }, 1);
  const dt = 1 / 60;
  for (let s = 0; s < 600; s++) flock.step(dt);
  flock.startRoost();
  flock.attack();
  assert.equal(flock.falcon.active, true, 'le faucon vient aussi pendant le coucher');

  let elapsed = 0, early = 0;
  while (flock.landed < flock.n && elapsed < 120) {
    flock.step(dt);
    elapsed += dt;
    if (!early && elapsed >= 20) early = flock.landed;
  }
  t.diagnostic(`tous posés en ${elapsed.toFixed(0)} s ; ${early} posés à 20 s ; ${flock.lost} hors de leur place`);
  assert.equal(flock.landed, flock.n);
  assert.ok(early > 0 && early < flock.n * 0.7, `${early} posés à 20 s : pas de départ échelonné`);
  assert.ok(flock.lost < flock.n * 0.02, `${flock.lost} n'ont pas atteint les roseaux`);
  assert.ok(flock.pos.every((v) => Number.isFinite(v)));
});
