import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Flock } from '../src/sim.js';
import { measure } from '../src/metrics.js';
import { PARAMS } from '../src/config.js';

// Rejoue dans un seul processus ce que font les workers : les listes de voisins calculées sur la
// photo d'un pas ne servent qu'au pas suivant.
test('avec des voisins calculés à part, un pas en retard, le vol tient à 30000 oiseaux', (t) => {
  const flock = new Flock(30000, { ...PARAMS }, 1);
  const helper = new Flock(30000, { ...PARAMS }, 1);
  flock.external = true;
  const dt = 1 / 30;
  let jobs = [];
  for (let s = 0; s < 20 * 30; s++) {
    flock.step(dt);
    for (const job of jobs) flock.applyNeighbours(helper.solveNeighbours(job));
    jobs = flock.neighbourJobs(dt, 4);
  }
  const m = measure(flock);
  t.diagnostic(`alignement=${m.polarisation.toFixed(2)} voisin=${m.nnd.toFixed(2)}m vitesse=${m.speed.toFixed(1)} groupe=${Math.round(m.largest * 100)}%`);
  assert.ok(m.polarisation >= 0.76, 'alignement');
  assert.ok(m.nnd >= 0.7 && m.nnd <= 1.5, 'plus proche voisin');
  assert.ok(m.speed >= 7 && m.speed <= 15, 'vitesse');
  assert.ok(m.largest >= 0.9, 'le vol s’est disloqué');
});
