// npm run waves [-- <oiseaux> <initiateurs> <tirage> <vitesse d'onde de l'inertie, 0 = sans>]
// Vitesse des ondes. Deux vols identiques (même tirage) : dans l'un, quelques oiseaux d'un bord
// tournent de 90°. Tout écart de cap entre les jumeaux vient donc de la propagation du virage.
// Observé (Attanasi 2014) : 10 à 20 m/s, avec très peu d'atténuation.
import { Flock } from '../src/sim.js';
import { PARAMS } from '../src/config.js';

const n = Number(process.argv[2] || 2000);
const leaders = Number(process.argv[3] || 10);
const seed = Number(process.argv[4] || 1);
const waveSpeed = Number(process.argv[5] || 0);
const dt = 1 / 60;
const WARMUP = 10, WATCH = 5, TURN = 0.5;

const make = () => {
  const f = new Flock(n, { ...PARAMS, waveSpeed }, seed);
  for (let s = 0; s < WARMUP / dt; s++) f.step(dt);
  return f;
};

// les oiseaux les plus à un bord (perpendiculaire au cap), et la distance de chacun à eux
function edge(flock) {
  const [mx, , mz] = flock.meanVelocity();
  const l = Math.hypot(mx, mz), px = -mz / l, pz = mx / l;
  const lead = Array.from({ length: n }, (_, i) => i)
    .sort((a, b) => (flock.pos[b * 3] - flock.pos[a * 3]) * px + (flock.pos[b * 3 + 2] - flock.pos[a * 3 + 2]) * pz)
    .slice(0, leaders);
  const o = [0, 1, 2].map((k) => lead.reduce((s, i) => s + flock.pos[i * 3 + k], 0) / leaders);
  const dist = Float64Array.from({ length: n }, (_, i) =>
    Math.hypot(flock.pos[i * 3] - o[0], flock.pos[i * 3 + 1] - o[1], flock.pos[i * 3 + 2] - o[2]));
  return { lead, dist };
}

// vitesse du front : droite ajustée sur le temps médian d'arrivée par tranche de distance
function front(arrival, dist, skip) {
  const bins = new Map();
  for (let i = 0; i < n; i++) {
    if (skip.has(i) || !(arrival[i] >= 0)) continue;
    const b = Math.floor(dist[i] / 4);
    if (!bins.has(b)) bins.set(b, []);
    bins.get(b).push(arrival[i]);
  }
  const pts = [...bins].filter(([, t]) => t.length >= 10)
    .map(([b, t]) => [b * 4 + 2, t.sort((a, c) => a - c)[t.length >> 1]])
    .sort((a, b) => a[0] - b[0]);
  if (pts.length < 3) return 'trop peu de points';
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  let sxx = 0, sxy = 0, syy = 0;
  for (const [x, y] of pts) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); syy += (y - my) ** 2; }
  const slope = sxy / sxx, r2 = (sxy * sxy) / (sxx * syy || 1);
  return `${(1 / slope).toFixed(1)} m/s (r²=${r2.toFixed(2)}, jusqu'à ${pts.at(-1)[0]} m)`;
}

// virage
{
  const control = make(), turned = make();
  const { lead, dist } = edge(turned);
  const skip = new Set(lead);
  const start = lead.map((i) => Math.atan2(turned.vel[i * 3 + 2], turned.vel[i * 3]));
  const thresholds = [5, 30];
  const arrival = thresholds.map(() => new Float64Array(n).fill(-1));
  const peak = new Float64Array(n);
  for (let s = 1; s <= WATCH / dt; s++) {
    control.step(dt);
    turned.step(dt);
    const angle = (Math.PI / 2) * Math.min(1, (s * dt) / TURN);
    lead.forEach((i, k) => {
      const v = Math.hypot(turned.vel[i * 3], turned.vel[i * 3 + 2]);
      turned.vel[i * 3] = Math.cos(start[k] + angle) * v;
      turned.vel[i * 3 + 2] = Math.sin(start[k] + angle) * v;
    });
    for (let i = 0; i < n; i++) {
      let d = Math.atan2(turned.vel[i * 3 + 2], turned.vel[i * 3]) - Math.atan2(control.vel[i * 3 + 2], control.vel[i * 3]);
      d = Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180 / Math.PI;
      peak[i] = Math.max(peak[i], d);
      thresholds.forEach((th, k) => { if (arrival[k][i] < 0 && d > th) arrival[k][i] = s * dt; });
    }
  }
  console.log(`virage : ${n} oiseaux, ${leaders} initiateurs, tirage ${seed}`);
  thresholds.forEach((th, k) => {
    let reached = 0;
    for (let i = 0; i < n; i++) if (!skip.has(i) && arrival[k][i] >= 0) reached++;
    console.log(`  écart > ${th}° : ${Math.round((100 * reached) / (n - leaders))} % des oiseaux, front ${front(arrival[k], dist, skip)}`);
  });
  const far = [...peak.keys()].filter((i) => !skip.has(i)).sort((a, b) => dist[a] - dist[b]);
  const median = (ids) => ids.map((i) => peak[i]).sort((a, b) => a - b)[ids.length >> 1].toFixed(0);
  const q = far.length >> 2;
  // portée : distance sous laquelle se trouvent 90 % des oiseaux touchés, comparée à l'étendue du vol
  const p90 = (ids) => (ids.length ? ids.map((i) => dist[i]).sort((a, b) => a - b)[Math.floor(ids.length * 0.9)].toFixed(0) : '0');
  console.log(`  portée (écart > 5°) : ${p90(far.filter((i) => arrival[0][i] >= 0))} m sur un vol de ${p90(far)} m`);
  const end = far.map((i) => {
    const d = Math.atan2(turned.vel[i * 3 + 2], turned.vel[i * 3]) - Math.atan2(control.vel[i * 3 + 2], control.vel[i * 3]);
    return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180 / Math.PI;
  }).sort((a, b) => a - b);
  console.log(`  cap à la fin (consigne 90°) : médiane ${end[end.length >> 1].toFixed(0)}°`);
  console.log(`  écart maximal médian : quart le plus proche ${median(far.slice(0, q))}°, quart le plus loin ${median(far.slice(-q))}°`);
}

// alarme (onde de fuite)
{
  const flock = make();
  const { lead, dist } = edge(flock);
  for (const i of lead) { flock.alarm[i] = 0.9; flock.alarmSide[i] = 1; }
  const arrival = new Float64Array(n).fill(-1);
  for (let s = 1; s <= WATCH / dt; s++) {
    flock.step(dt);
    for (let i = 0; i < n; i++) if (arrival[i] < 0 && flock.alarm[i] > 0) arrival[i] = s * dt;
  }
  const reached = arrival.reduce((s, t, i) => s + (t >= 0 && !lead.includes(i) ? 1 : 0), 0);
  console.log(`alarme : ${Math.round((100 * reached) / (n - leaders))} % des oiseaux, front ${front(arrival, dist, new Set(lead))}`);
}
