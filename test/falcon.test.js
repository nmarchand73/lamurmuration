import test from 'node:test';
import assert from 'node:assert/strict';
import { Flock } from '../src/sim.js';
import { measure } from '../src/metrics.js';
import { PARAMS } from '../src/config.js';

// Les oiseaux fuient dès 30 m : le faucon approche moins souvent, le vol peut se scinder (son centre
// tombe alors entre les groupes), et à 2 000 un groupe détaché met jusqu'à 4 minutes à rentrer.
test('le faucon chasse les oiseaux et le vol se reforme', (t) => {
  const flock = new Flock(2000, { ...PARAMS }, 1);
  const dt = 1 / 60;
  for (let s = 0; s < 600; s++) flock.step(dt);
  flock.attack();
  let far = 0, slow = Infinity, fast = 0, step = 0;
  while (flock.falcon.active) {
    flock.step(dt);
    const v = Math.hypot(...flock.falcon.vel);
    slow = Math.min(slow, v);
    fast = Math.max(fast, v);
    if (++step % 15) continue;
    const [x, y, z] = flock.falcon.pos;
    let near = Infinity;
    for (let i = 0; i < flock.n; i++) {
      near = Math.min(near, Math.hypot(flock.pos[i * 3] - x, flock.pos[i * 3 + 1] - y, flock.pos[i * 3 + 2] - z));
    }
    far = Math.max(far, near);
  }
  const { passes } = flock.falcon;
  for (let s = 0; s < 250 * 30; s++) flock.step(1 / 30);
  const m = measure(flock);
  t.diagnostic(`passes=${passes} jamais à plus de ${far.toFixed(0)}m d'un oiseau ; vitesse ${slow.toFixed(0)}–${fast.toFixed(0)} m/s ; 250 s après : alignement=${m.polarisation.toFixed(2)} groupe=${Math.round(m.largest * 100)}%`);
  assert.ok(passes >= 1, 'aucune passe à moins de 3 m d\'un oiseau');
  assert.ok(fast > 30 && slow < 22, `vitesse ${slow.toFixed(0)}–${fast.toFixed(0)} m/s : pas de piqué`);
  assert.ok(far < 120, `le faucon s'est trouvé à ${far.toFixed(0)} m de tout oiseau`);
  assert.ok(m.polarisation >= 0.75 && m.largest >= 0.9, 'le vol ne s\'est pas reformé');
});
