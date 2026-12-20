import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClock, format } from '../src/clock.js';

test('l’heure estimée avance au fil des étapes et repart à l’aube', () => {
  assert.equal(format(8.26), '≈ 8 h 15');
  const clock = createClock();
  const after = (step, seconds) => {
    let text = '';
    for (let i = 0; i <= seconds * 30; i++) text = clock(1 / 30, step);
    return text;
  };
  assert.equal(after('calme', 1), '≈ 16 h 30');
  assert.equal(after('aube', 0), '≈ 8 h 00');
  assert.equal(after('aube', 60), '≈ 9 h 00');
  assert.equal(after('champs', 60), '≈ 15 h 30');
  assert.equal(after('retour', 150), '≈ 16 h 30');
  assert.equal(after('nuit', 5), '≈ 17 h 45');
});
