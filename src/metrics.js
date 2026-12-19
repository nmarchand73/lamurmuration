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
