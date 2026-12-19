// Relief partagé par le décor et par les oiseaux. Sans three : testable avec Node.
import { shoreRadius } from './shore.js';

// collines autour du lac : [angle, distance du centre, hauteur, demi-largeur]
export const HILLS = [
  [1.2, 285, 50, 75], [2.0, 345, 74, 100], [2.8, 270, 40, 65],
  [3.55, 335, 64, 95], [4.35, 280, 48, 80], [5.15, 410, 80, 115],
];
const SUN_ANGLE = -0.19; // on garde l'horizon bas du côté du couchant

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function hash(x, z) {
  let n = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function noise2(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

// champs d'herbe rase où le vol va se nourrir, aplanis : [x, z]
export const FIELDS = [[0.7, 1100], [2.0, 1350], [3.2, 950], [4.4, 1250], [5.6, 1500]]
  .map(([a, r]) => [Math.cos(a) * r, Math.sin(a) * r]);
export const FIELD_RADIUS = 75;

export function terrainHeight(x, z) {
  for (const [fx, fz] of FIELDS) {
    const d = Math.hypot(x - fx, z - fz);
    if (d < FIELD_RADIUS * 3) {
      // un fond de vallée : les pâtures sont en bas
      const level = Math.min(16, relief(fx, fz));
      return level + (relief(x, z) - level) * smooth(FIELD_RADIUS, FIELD_RADIUS * 3, d);
    }
  }
  return relief(x, z);
}

function relief(x, z) {
  const dist = Math.hypot(x, z);
  const angle = Math.atan2(z, x);
  const inland = dist - shoreRadius(angle);
  if (inland <= 0) return 0.07;

  const rolling = noise2(x * 0.012, z * 0.012) * 3.4 + noise2(x * 0.035, z * 0.035) * 1.1;
  let bumps = 0;
  for (const [a, r, height, width] of HILLS) {
    const d2 = (x - Math.cos(a) * r) ** 2 + (z - Math.sin(a) * r) ** 2;
    bumps += height * Math.exp(-d2 / (width * width));
  }
  // crêtes et ravines : les buttes ne sont pas des cloches lisses
  bumps *= 0.72 + 0.38 * noise2(x * 0.018, z * 0.018) + 0.18 * noise2(x * 0.05, z * 0.05);

  const gap = 0.12 + 0.88 * smooth(0.25, 0.9, Math.abs(Math.atan2(Math.sin(angle - SUN_ANGLE), Math.cos(angle - SUN_ANGLE))));
  const ridge = noise2(x * 0.0045 + 7, z * 0.0045) * 100 + noise2(x * 0.013, z * 0.013) * 36;
  bumps += smooth(520, 900, dist) * (18 + ridge) * gap * (1 - 0.5 * smooth(950, 1300, dist));
  // arrière-pays traversé par le voyage : vallées larges et croupes
  bumps += smooth(950, 1300, dist) * Math.max(0, noise2(x * 0.0032 + 3, z * 0.0032) - 0.3) * 120;

  return 0.07 + Math.min(1, inland / 90) * (0.7 + rolling) + bumps * smooth(0, 70, inland);
}

// grille de hauteurs pour la simulation : des dizaines de milliers de lectures par pas
const CELL = 10, HALF = 2400, SIDE = (HALF * 2) / CELL + 1;
let grid = null;

export function groundAt(x, z) {
  if (!grid) {
    grid = new Float32Array(SIDE * SIDE);
    for (let j = 0; j < SIDE; j++) {
      for (let i = 0; i < SIDE; i++) grid[j * SIDE + i] = terrainHeight(i * CELL - HALF, j * CELL - HALF);
    }
  }
  const u = Math.max(0, Math.min(SIDE - 1.001, (x + HALF) / CELL));
  const v = Math.max(0, Math.min(SIDE - 1.001, (z + HALF) / CELL));
  const i = u | 0, j = v | 0, fx = u - i, fz = v - j, k = j * SIDE + i;
  const near = grid[k] + (grid[k + 1] - grid[k]) * fx;
  return near + (grid[k + SIDE] + (grid[k + SIDE + 1] - grid[k + SIDE]) * fx - near) * fz;
}
