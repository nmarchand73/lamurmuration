import test from 'node:test';
import assert from 'node:assert/strict';
import { checkBehaviour } from './behaviour.js';
import { Flock } from '../src/sim.js';
import { PARAMS, INERTIA_WAVE_SPEED } from '../src/config.js';

const params = { waveSpeed: INERTIA_WAVE_SPEED };

test("avec l'inertie, le vol de 2000 oiseaux reste dans les bornes observées", (t) => checkBehaviour(t, 2000, { params }));

test("avec l'inertie, un virage lancé par 10 oiseaux fait tourner le vol", () => {
  const n = 500;
  const flock = new Flock(n, { ...PARAMS, ...params }, 1);
  const twin = new Flock(n, { ...PARAMS, ...params }, 1);
  const dt = 1 / 60;
  for (let s = 0; s < 600; s++) { flock.step(dt); twin.step(dt); }
  const heading = (f, i) => Math.atan2(f.vel[i * 3 + 2], f.vel[i * 3]);
  const start = Array.from({ length: 10 }, (_, i) => heading(flock, i));
  const peak = new Float64Array(n);
  for (let s = 1; s <= 300; s++) {
    flock.step(dt);
    twin.step(dt);
    start.forEach((h, i) => {
      const angle = h + (Math.PI / 2) * Math.min(1, s / 30);
      const v = Math.hypot(flock.vel[i * 3], flock.vel[i * 3 + 2]);
      flock.vel[i * 3] = Math.cos(angle) * v;
      flock.vel[i * 3 + 2] = Math.sin(angle) * v;
    });
    for (let i = 10; i < n; i++) {
      const d = heading(flock, i) - heading(twin, i);
      peak[i] = Math.max(peak[i], Math.abs(Math.atan2(Math.sin(d), Math.cos(d))));
    }
  }
  const turned = peak.filter((a) => a > Math.PI / 6).length / (n - 10);
  assert.ok(turned > 0.9, `seulement ${Math.round(turned * 100)} % des oiseaux ont tourné de plus de 30°`);
});

// le navigateur allonge le pas jusqu'à 1/30 s quand le calcul ne suit pas
test("avec l'inertie, le vol reste cohérent au plus grand pas de temps", (t) => checkBehaviour(t, 2000, { params, dt: 1 / 30 }));
