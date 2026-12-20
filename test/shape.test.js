import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Flock } from '../src/sim.js';
import { measure } from '../src/metrics.js';
import { PARAMS } from '../src/config.js';

// Vols réels (Ballerini 2008, 450 à 2 600 oiseaux) : épaisseur, largeur, longueur ≈ 1 : 2,8 : 5,6.
// Le modèle reste un peu large ; les bornes l'empêchent de redevenir une galette (1 : 11 : 16).
test('la forme du vol reste proche des proportions observées', (t) => {
  const flock = new Flock(2000, { ...PARAMS }, 1);
  const samples = [];
  for (let s = 1; s <= 80 * 30; s++) {
    flock.step(1 / 30);
    if (s > 20 * 30 && s % 150 === 0) samples.push(measure(flock));
  }
  const median = (key) => samples.map((m) => m[key]).sort((a, b) => a - b)[samples.length >> 1];
  const width = median('ratio2'), length = median('ratio3');
  t.diagnostic(`proportions médianes 1 : ${width.toFixed(1)} : ${length.toFixed(1)}`);
  assert.ok(width >= 2 && width <= 4.5, `largeur / épaisseur ${width.toFixed(1)}`);
  assert.ok(length >= 4 && length <= 7, `longueur / épaisseur ${length.toFixed(1)}`);
});
