// npm run metrics [-- <oiseaux> <secondes>]
import { Flock } from '../src/sim.js';
import { measure } from '../src/metrics.js';
import { PARAMS } from '../src/config.js';

const n = Number(process.argv[2] || 2000);
const seconds = Number(process.argv[3] || 60);
const overrides = JSON.parse(process.argv[4] || '{}');
const flock = new Flock(n, { ...PARAMS, ...overrides });
const dt = 1 / 60;
const fmt = (m) => Object.entries(m).map(([k, v]) => `${k}=${v.toFixed(2)}`).join(' ');

const t0 = performance.now();
for (let s = 1; s <= seconds * 60; s++) {
  flock.step(dt);
  if (s % 600 === 0) console.log(`t=${s / 60}s ${fmt(measure(flock))}`);
}
console.log(`coût : ${((performance.now() - t0) / (seconds * 60)).toFixed(2)} ms par pas (${n} oiseaux)`);

flock.attack();
let peak = 0;
for (let s = 0; s < 6 * 60; s++) {
  flock.step(dt);
  let a = 0;
  for (let i = 0; i < n; i++) if (flock.alarm[i] > 0) a++;
  peak = Math.max(peak, a / n);
}
console.log(`attaque : pic d'alarme ${(peak * 100).toFixed(0)} % ; après : ${fmt(measure(flock))}`);
