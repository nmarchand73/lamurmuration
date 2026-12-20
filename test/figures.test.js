import test from 'node:test';
import assert from 'node:assert/strict';
import { Flock } from '../src/sim.js';
import { cordon, measure } from '../src/metrics.js';
import { PARAMS } from '../src/config.js';

// de combien grossit en 1 s le nuage des oiseaux proches du faucon quand il pique
function flashGrowth(force) {
  const n = 8000, all = [];
  for (const seed of [1, 2, 3]) {
    const flock = new Flock(n, { ...PARAMS, flashForce: force, cordonShare: 0 }, seed);
    const spread = (ids) => {
      const c = [0, 1, 2].map((a) => ids.reduce((t, i) => t + flock.pos[i * 3 + a], 0) / ids.length);
      return Math.sqrt(ids.reduce((t, i) => t + [0, 1, 2].reduce((u, a) => u + (flock.pos[i * 3 + a] - c[a]) ** 2, 0), 0) / ids.length);
    };
    for (let s = 0; s < 300; s++) flock.step(1 / 30);
    flock.attack();
    let event = null, quiet = 0;
    for (let s = 0; s < 900; s++) {
      flock.step(1 / 30);
      const f = flock.falcon, v = Math.hypot(...f.vel);
      if (f.active && f.phase === 'pique' && v > PARAMS.flashSpeed && f.vel[1] / v < -0.3 && s > quiet) {
        const ids = [];
        for (let i = 0; i < n; i++) if (Math.hypot(...f.pos.map((x, a) => flock.pos[i * 3 + a] - x)) < 25) ids.push(i);
        if (ids.length > 30) { event = { s, ids, before: spread(ids) }; quiet = s + 90; }
      }
      if (event && s === event.s + 30) all.push(spread(event.ids) / event.before);
    }
  }
  return all.reduce((a, b) => a + b, 0) / all.length;
}

test('explosion : un piqué rapide disperse les oiseaux proches', (t) => {
  const plain = flashGrowth(0), burst = flashGrowth(PARAMS.flashForce);
  t.diagnostic(`nuage ×${burst.toFixed(2)} en 1 s, ×${plain.toFixed(2)} avec la seule fuite`);
  assert.ok(burst > plain * 1.15, 'pas plus dispersé qu\'avec la fuite ordinaire');
});

// temps passé avec un cordon pendant des chasses, à 8 000
function hunt(cordonShare, seed, after) {
  const flock = new Flock(8000, { ...PARAMS, cordonShare }, seed);
  for (let s = 0; s < 300; s++) flock.step(1 / 30);
  flock.attack();
  let seen = 0;
  for (let s = 0; s < 1800; s++) {
    flock.step(1 / 30);
    if (s % 15 === 0 && cordon(flock)) seen++;
  }
  for (let s = 0; s < after * 30; s++) flock.step(1 / 30);
  return { seen: seen / 2, largest: measure(flock).largest };
}

test('cordon : après une scission, un mince fil relie les parties, puis le vol se reforme', (t) => {
  // regroupement contrôlé tard : après une chasse il varie beaucoup d'un tirage à l'autre, avec ou sans cordon
  const runs = [1, 2].map((seed) => [hunt(PARAMS.cordonShare, seed, 225), hunt(0, seed, 0)]);
  const total = (k) => runs.reduce((sum, r) => sum + r[k].seen, 0);
  t.diagnostic(`cordon vu ${total(0)} s sur 120 avec la consigne, ${total(1)} s sans ; 225 s après : groupes ${runs.map((r) => `${Math.round(r[0].largest * 100)} %`).join(', ')}`);
  assert.ok(total(0) > total(1), 'pas plus de cordon qu\'avec les seules règles');
  assert.ok(runs.every((r) => r[0].largest >= 0.9), 'le vol ne s\'est pas reformé');
});
