// Mesures à comparer aux observations (01-comportement.md).

// Valeurs propres d'une matrice symétrique 3×3 (Jacobi), triées croissantes.
function eigenvalues(m) {
  const a = m.map((r) => r.slice());
  for (let sweep = 0; sweep < 12; sweep++) {
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(a[p][q]) < 1e-12) continue;
      const th = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
      const c = Math.cos(th), s = Math.sin(th);
      for (let k = 0; k < 3; k++) {
        const akp = a[k][p], akq = a[k][q];
        a[k][p] = c * akp - s * akq;
        a[k][q] = s * akp + c * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p][k], aqk = a[q][k];
        a[p][k] = c * apk - s * aqk;
        a[q][k] = s * apk + c * aqk;
      }
    }
  }
  return [a[0][0], a[1][1], a[2][2]].sort((x, y) => x - y);
}

// Nombre et taille des groupes : deux oiseaux liés s'ils sont voisins à moins de 5 m.
function largestGroup(flock) {
  const { n, nb, nbCount, pos } = flock;
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let i = 0; i < n; i++) {
    for (let m = 0; m < nbCount[i]; m++) {
      const j = nb[i * 16 + m];
      const d = Math.hypot(pos[i * 3] - pos[j * 3], pos[i * 3 + 1] - pos[j * 3 + 1], pos[i * 3 + 2] - pos[j * 3 + 2]);
      if (d < 5) parent[find(i)] = find(j);
    }
  }
  const size = new Int32Array(n);
  let best = 0;
  for (let i = 0; i < n; i++) best = Math.max(best, ++size[find(i)]);
  return best / n;
}

export function measure(flock) {
  const { n, pos, vel } = flock;
  const c = flock.centroid();
  const cov = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  let speed = 0, px = 0, py = 0, pz = 0, nnd = 0, nndN = 0;
  for (let i = 0; i < n; i++) {
    if (flock.state[i] !== 0) continue;
    const d = [pos[i * 3] - c[0], pos[i * 3 + 1] - c[1], pos[i * 3 + 2] - c[2]];
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) cov[a][b] += (d[a] * d[b]) / n;
    const s = Math.hypot(vel[i * 3], vel[i * 3 + 1], vel[i * 3 + 2]);
    speed += s;
    px += vel[i * 3] / s;
    py += vel[i * 3 + 1] / s;
    pz += vel[i * 3 + 2] / s;
    if (flock.nbCount[i]) {
      // nb[0] est le plus proche voisin visible
      const j = flock.nb[i * 16];
      nnd += Math.hypot(pos[i * 3] - pos[j * 3], pos[i * 3 + 1] - pos[j * 3 + 1], pos[i * 3 + 2] - pos[j * 3 + 2]);
      nndN++;
    }
  }
  const [l1, l2, l3] = eigenvalues(cov).map((v) => Math.sqrt(Math.max(v, 1e-9)));
  return {
    nnd: nnd / (nndN || 1),
    ratio2: l2 / l1,
    ratio3: l3 / l1,
    speed: speed / n,
    polarisation: Math.hypot(px, py, pz) / n,
    largest: largestGroup(flock),
    altitude: c[1],
    distance: Math.hypot(c[0], c[2]),
  };
}

// Cordon (Storms et al. 2019) : deux grandes parties du vol reliées par un mince fil d'oiseaux.
// On découpe l'espace en cases : les cases bien remplies forment les « parties ».
const CELL = 4; // m
const CORE = 4; // oiseaux par case pour compter dans une partie
const THIN = 9; // cases au plus dans la section du fil (≈ 12 m de large)

const near = (cells, seen, key, keep) => {
  seen.add(key);
  const part = [cells.get(key)];
  for (let k = 0; k < part.length; k++) {
    const { x, y, z } = part[k];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const next = `${x + dx},${y + dy},${z + dz}`;
      const other = cells.get(next);
      if (other && !seen.has(next) && keep(other)) { seen.add(next); part.push(other); }
    }
  }
  return part;
};

// Les deux plus grandes parties distinctes du vol, et les cases par lesquelles elles se font face.
export function twoParts(flock) {
  const { n, pos, state } = flock;
  const cells = new Map();
  let flying = 0;
  for (let i = 0; i < n; i++) {
    if (state[i] !== 0) continue;
    flying++;
    const x = Math.floor(pos[i * 3] / CELL), y = Math.floor(pos[i * 3 + 1] / CELL), z = Math.floor(pos[i * 3 + 2] / CELL);
    const key = `${x},${y},${z}`;
    const cell = cells.get(key);
    if (cell) cell.count++;
    else cells.set(key, { x, y, z, count: 1, bird: i });
  }
  const weight = (part) => part.reduce((sum, c) => sum + c.count, 0);
  const seen = new Set(), parts = [];
  for (const [key, cell] of cells) {
    if (seen.has(key) || cell.count < CORE) continue;
    const part = near(cells, seen, key, (c) => c.count >= CORE);
    if (weight(part) >= flying * 0.1) parts.push(part);
  }
  if (parts.length < 2) return null;
  const [one, two] = parts.sort((p, q) => weight(q) - weight(p));
  let gap = Infinity, from, to;
  for (const u of one) {
    for (const v of two) {
      const d = Math.hypot(u.x - v.x, u.y - v.y, u.z - v.z) * CELL;
      if (d < gap) { gap = d; from = u; to = v; }
    }
  }
  return { gap, from, to, cells, sizes: [weight(one) / flying, weight(two) / flying] };
}

// Il y a cordon quand ces deux parties, distantes, se touchent encore par un lien étroit.
export function cordon(flock) {
  const parts = twoParts(flock);
  if (!parts || parts.gap < 12) return null;
  const { from, to, cells } = parts;
  const whole = near(cells, new Set(), `${from.x},${from.y},${from.z}`, () => true);
  if (!whole.includes(to)) return null;
  // la section à mi-chemin : elle doit être étroite
  const axis = ['x', 'y', 'z'].map((k) => to[k] - from[k]), length = Math.hypot(...axis);
  const along = (c) => ((c.x - from.x) * axis[0] + (c.y - from.y) * axis[1] + (c.z - from.z) * axis[2]) / length;
  const section = whole.filter((c) => Math.abs(along(c) - length / 2) <= 0.5).length;
  return section <= THIN ? { gap: parts.gap, sizes: parts.sizes } : null;
}
