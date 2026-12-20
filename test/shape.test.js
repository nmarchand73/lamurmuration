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

// axe le plus court du vol (celui de son épaisseur), par itération sur la covariance inversée
function thinAxis(flock) {
  const c = flock.centroid(), m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < flock.n; i++) {
    const d = [0, 1, 2].map((k) => flock.pos[i * 3 + k] - c[k]);
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) m[a][b] += (d[a] * d[b]) / flock.n;
  }
  const trace = m[0][0] + m[1][1] + m[2][2];
  let v = [0, 1, 0];
  for (let k = 0; k < 200; k++) {
    const w = [0, 1, 2].map((a) => trace * v[a] - m[a][0] * v[0] - m[a][1] * v[1] - m[a][2] * v[2]);
    const l = Math.hypot(...w);
    v = w.map((x) => x / l);
  }
  return v[1] < 0 ? v.map((x) => -x) : v;
}

// En virage les oiseaux s'inclinent : le plan du vol doit pencher avec eux. Et comme dans les vols
// réels, les voisins sont plus proches à la surface qu'au cœur.
test('le plan du vol penche en virage, et son bord est plus dense que son cœur', (t) => {
  const flock = new Flock(2000, { ...PARAMS }, 1);
  const n = flock.n;
  let tilt = 0, bank = 0, core = 0, cores = 0, rim = 0, rims = 0;
  for (let s = 1; s <= 70 * 30; s++) {
    flock.step(1 / 30);
    if (s <= 15 * 30 || s % 150 !== 0) continue;
    const v = thinAxis(flock), [vx, , vz] = flock.meanVelocity(), speed = Math.hypot(vx, vz);
    tilt += Math.atan2((v[2] * vx - v[0] * vz) / speed, v[1]); // vers la droite
    for (let i = 0; i < n; i++) bank += flock.roll[i] / n;
    // profondeur d'un oiseau : sa distance au centre rapportée au bord dans la même direction
    const c = flock.centroid();
    const radius = [], dir = [];
    for (let i = 0; i < n; i++) {
      const d = [0, 1, 2].map((k) => flock.pos[i * 3 + k] - c[k]);
      radius.push(Math.hypot(...d));
      dir.push(d.map((x) => x / radius[i]));
    }
    for (let i = 0; i < n; i += 2) {
      let edge = 0, near = Infinity;
      for (let j = 0; j < n; j++) {
        if (dir[i][0] * dir[j][0] + dir[i][1] * dir[j][1] + dir[i][2] * dir[j][2] > 0.966) edge = Math.max(edge, radius[j]);
        if (j === i) continue;
        const d2 = (flock.pos[i * 3] - flock.pos[j * 3]) ** 2 + (flock.pos[i * 3 + 1] - flock.pos[j * 3 + 1]) ** 2
          + (flock.pos[i * 3 + 2] - flock.pos[j * 3 + 2]) ** 2;
        near = Math.min(near, d2);
      }
      const depth = radius[i] / edge;
      if (depth >= 0.8) { rim += Math.sqrt(near); rims++; } else if (depth < 0.6) { core += Math.sqrt(near); cores++; }
    }
  }
  const ratio = tilt / bank;
  t.diagnostic(`inclinaison / roulis = ${ratio.toFixed(2)} ; plus proche voisin au cœur ${(core / cores).toFixed(2)} m, au bord ${(rim / rims).toFixed(2)} m`);
  assert.ok(Math.abs(bank) > 0, 'aucun virage');
  assert.ok(ratio > 0.5 && ratio < 2, `le plan du vol ne suit pas le roulis : ${ratio.toFixed(2)}`);
  assert.ok(rim / rims < core / cores, 'le bord n’est pas plus dense');
});
