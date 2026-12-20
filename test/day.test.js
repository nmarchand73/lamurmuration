import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Flock } from '../src/sim.js';
import { groundAt, FIELDS } from '../src/terrain.js';
import { PARAMS } from '../src/config.js';

test('une journée : départ par vagues, champs, retour, coucher', (t) => {
  const flock = new Flock(1000, { ...PARAMS }, 1);
  flock.startDay();
  const left = [], fed = new Set(), seen = [];
  let margin = Infinity, asleepAt = 0, grazing = 0;
  for (let step = 1; step <= 700 * 30 && !asleepAt; step++) {
    flock.step(1 / 30);
    if (step % 30 !== 0) continue;
    const phase = flock.dayPhase();
    if (phase && seen.at(-1) !== phase) seen.push(phase);
    flock.day?.bands.forEach((band, g) => {
      if (band.phase !== 'dort' && left[g] === undefined) left[g] = step / 30;
    });
    for (let i = 0; i < flock.n; i++) {
      const x = flock.pos[i * 3], y = flock.pos[i * 3 + 1], z = flock.pos[i * 3 + 2];
      if (flock.state[i] === 2) continue;
      const ground = groundAt(x, z);
      if (flock.state[i] === 3) {
        if (FIELDS.some(([fx, fz], g) => Math.hypot(x - fx, z - fz) < 90 && fed.add(g))) {
          if (y - ground < 0.5) grazing++;
        }
      } else if (ground > 2) margin = Math.min(margin, y - ground);
    }
    if (flock.roost && flock.landed === flock.n) asleepAt = step / 30;
  }
  t.diagnostic(`départs=${left.join(' ')}s champs=${fed.size} au sol=${grazing} marge=${margin.toFixed(1)}m `
    + `étapes=${seen.join('>')} couchés à ${asleepAt}s (perdus ${flock.lost})`);
  assert.equal(left.length, PARAMS.dayWaves);
  assert.ok(left.every((s, g) => g === 0 || s - left[g - 1] >= 8), 'vagues trop rapprochées');
  assert.equal(fed.size, PARAMS.dayWaves, 'tous les champs sont visités');
  assert.ok(margin > 0, `dans le sol : ${margin.toFixed(1)} m`);
  assert.ok(seen.includes('retour') && seen.includes('soir'), seen.join('>'));
  assert.ok(asleepAt > 0, 'pas couchés');
  assert.ok(flock.lost < flock.n * 0.05, `perdus : ${flock.lost}`);
});

test('après le coucher, une nouvelle journée repart', () => {
  const flock = new Flock(500, { ...PARAMS }, 2);
  const run = (seconds, done) => {
    for (let step = 0; step < seconds * 30 && !done(); step++) flock.step(1 / 30);
    assert.ok(done(), 'étape jamais atteinte');
  };
  const asleep = () => !flock.day && flock.roost !== null && flock.landed === flock.n;
  flock.startDay();
  run(700, asleep);
  flock.startDay();
  run(120, () => flock.dayPhase() === 'champs');
  run(600, asleep);
});

test('le faucon vient à toute heure de la journée', () => {
  const flock = new Flock(500, { ...PARAMS }, 3);
  const run = (seconds, done = () => false) => {
    for (let step = 0; step < seconds * 30 && !done(); step++) flock.step(1 / 30);
  };
  const hunt = (moment) => {
    flock.attack();
    assert.ok(flock.falcon.active, `pas de faucon : ${moment}`);
    run(5);
    assert.ok(flock.falcon.pos.every(Number.isFinite) && flock.pos.every(Number.isFinite), moment);
  };
  flock.startDay();
  hunt('avant le premier départ');
  run(300, () => flock.dayPhase() === 'champs');
  run(20);
  hunt('au champ');
  run(700, () => !flock.day && flock.landed === flock.n);
  hunt('de nuit');
});
