import test from 'node:test';
import assert from 'node:assert/strict';
import { createGaits, beatFrequency, FLAP, GLIDE, BOUND, TUCK } from '../src/flight.js';

// 500 oiseaux pendant 20 s : part du temps et durée moyenne de chaque posture
function fly(speed, { climb = 0, roll = 0 } = {}) {
  const n = 500, dt = 1 / 60, gaits = createGaits(n);
  const time = [0, 0, 0, 0], bouts = [0, 0, 0, 0], last = new Array(n).fill(-1);
  for (let s = 0; s < 1200; s++) {
    for (let i = 0; i < n; i++) {
      gaits.step(i, dt, speed, climb, roll, 0);
      time[gaits.mode[i]] += dt;
      if (gaits.mode[i] !== last[i]) { bouts[gaits.mode[i]]++; last[i] = gaits.mode[i]; }
    }
  }
  const total = time.reduce((a, b) => a + b);
  return { share: time.map((t) => t / total), length: time.map((t, m) => t / (bouts[m] || 1)) };
}

test('battements et pauses alternent comme chez l\'étourneau', (t) => {
  const slow = fly(8), quick = fly(16);
  t.diagnostic(`bat ${Math.round(slow.share[FLAP] * 100)} % à 8 m/s, ${Math.round(quick.share[FLAP] * 100)} % à 16 m/s`);
  assert.ok(slow.share[FLAP] > quick.share[FLAP] + 0.1, 'on bat plus à faible vitesse');
  for (const r of [slow, quick]) {
    assert.ok(r.share[GLIDE] > r.share[TUCK] && r.share[GLIDE] > r.share[BOUND], 'le plané domine les pauses');
    assert.ok(r.length[GLIDE] > r.length[TUCK] && r.length[GLIDE] > r.length[BOUND], 'et il dure le plus');
  }
  const bounds = (r) => r.share[BOUND] / (1 - r.share[FLAP]);
  assert.ok(bounds(quick) > bounds(slow) * 1.5, 'les bonds augmentent avec la vitesse');
  assert.ok(Math.abs(beatFrequency(12) - 13.3) < 0.01 && beatFrequency(16) > beatFrequency(8));
});

test('monter ou virer sec fait battre sans pause, plonger fait fermer les ailes', () => {
  assert.ok(fly(10, { climb: 3 }).share[FLAP] > 0.99);
  assert.ok(fly(10, { roll: 0.9 }).share[FLAP] > 0.99);
  assert.ok(fly(20, { climb: -9 }).share[BOUND] > 0.99);
});
