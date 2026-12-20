import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatCensus } from '../src/clock.js';
import { createFlockMeshes } from '../src/birds.js';
import { Flock } from '../src/sim.js';
import { PARAMS } from '../src/config.js';

test('le compteur dit où sont les oiseaux au fil de la journée', () => {
  const flock = new Flock(500, { ...PARAMS }, 1);
  assert.deepEqual(flock.census(), { flying: 500, field: 0, roost: 0 });
  flock.startDay();
  assert.deepEqual(flock.census(), { flying: 0, field: 0, roost: 500 });
  for (let s = 0; s < 240; s++) flock.step(1 / 30);
  const { flying, field, roost } = flock.census();
  assert.ok(flying > 0 && roost > 0, `${flying} en vol, ${roost} au dortoir`);
  assert.equal(flying + field + roost, 500);
});

test('le texte du compteur ne cite que les lieux occupés', () => {
  assert.equal(formatCensus({ flying: 300, field: 200, roost: 0 }), '300 en vol · 200 au champ');
  assert.match(formatCensus({ flying: 30000, field: 0, roost: 0 }), /^30\s000 en vol$/);
});

test('de près l’oiseau complet, de loin la silhouette, les dormeurs ne sont pas dessinés', () => {
  const view = createFlockMeshes(3, undefined);
  view.update({
    pos: new Float32Array([0, 10, 5, 0, 10, 500, 0, -50, 0]),
    vel: new Float32Array(9),
    roll: new Float32Array(3),
    agit: new Float32Array(3),
  }, { x: 0, y: 10, z: 0 });
  assert.deepEqual(view.counts, [1, 1]);
  const [near, far] = view.meshes.map((mesh) => mesh.geometry);
  assert.equal(near.attributes.iPos.array[2], 5);
  assert.equal(far.attributes.iPos.array[2], 500);
  assert.ok(far.attributes.position.count * 3 < near.attributes.position.count);
});
