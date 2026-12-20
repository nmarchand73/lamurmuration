import { twoParts } from './metrics.js';
// Simulation CPU d'une murmuration. Aucun import de three : testable avec Node.
// Repère : y vers le haut, unités SI.
import { shoreRadius } from './shore.js';
import { groundAt, FIELDS, FIELD_RADIUS } from './terrain.js';

const G = 9.81;
const K = 16; // taille maximale d'une liste de voisins
const ALARM_TIME = 0.9; // durée de la manœuvre de fuite (s)
const BURST_TIME = 0.6; // s d'explosion : on s'écarte sans regarder ses voisins
const REFRACTORY = 2.5; // délai avant de pouvoir être ré-alarmé (s)
// formes chorégraphiées, actives seulement en mode Spectacle (p.spectacle)
const SHAPE_MODES = ['drift', 'ribbon', 'void', 'split'];

// cases à explorer autour d'un oiseau, anneau par anneau (cubes de plus en plus grands)
const RINGS = 6;
const OFFSETS = [];
const RING_END = [];
for (let ring = 0; ring <= RINGS; ring++) {
  for (let dx = -ring; dx <= ring; dx++) {
    for (let dy = -ring; dy <= ring; dy++) {
      const onShell = Math.abs(dx) === ring || Math.abs(dy) === ring;
      const step = onShell || ring === 0 ? 1 : 2 * ring;
      for (let dz = -ring; dz <= ring; dz += step) OFFSETS.push([dx, dy, dz]);
    }
  }
  RING_END.push(OFFSETS.length);
}
// Math.hypot coûte cher dans les boucles appelées des centaines de milliers de fois
const len = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
// numéro exact d'une case (10 bits par axe)
const cellKey = (x, y, z) => (x & 1023) | ((y & 1023) << 10) | ((z & 1023) << 20);

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Flock {
  constructor(n, params, seed = 1) {
    this.n = n;
    this.p = params;
    this.rand = mulberry32(seed);
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.roll = new Float32Array(n);
    this.bank = new Float32Array(n); // inclinaison affichée : roulis + virage porté par l'inertie
    this.cruise = new Float32Array(n);
    this.nb = new Int32Array(n * K);
    this.nbCount = new Uint8Array(n);
    this.off = new Float32Array(n * 3); // centre des voisins, vu depuis l'oiseau
    this.border = new Float32Array(n); // centralité 0..1 (1 = bord)
    this.alarm = new Float32Array(n); // >0 : en manœuvre ; <0 : réfractaire
    this.alarmSide = new Int8Array(n);
    this.burst = new Float32Array(n); // >0 : explosion en cours ; <0 : réfractaire
    this.link = null; // cordon en cours : { birds, ends, left }
    this.cordons = 0;
    this.hunted = 0; // s pendant lesquelles un cordon peut encore se former
    this.look = 0;
    this.clock = new Float32Array(n);
    this.spin = new Float32Array(n); // inertie de virage : taux de virage propre (rad/s)
    this.spinGain = new Float32Array(n);
    this.waveAge = new Float32Array(n).fill(99); // s depuis le début du coup de roulis
    this.agit = new Float32Array(n); // 0..1, ce que le dessin montre de l'onde
    this.nextWave = 3;
    this.turn = null; // virage en train d'être lancé : { birds, rate, left }
    this.nextTurn = 6;
    this.turnCount = 0;
    this.waveCount = 0;
    this.state = new Uint8Array(n); // 0 en vol, 1 plonge vers les roseaux, 2 posé
    this.perch = new Float32Array(n * 3);
    this.diveAge = new Float32Array(n);
    this.roost = null; // coucher en cours : { angle, next, batches }
    this.flying = n;
    this.landed = 0;
    this.lost = 0; // posés faute d'avoir atteint leur place à temps
    this.force = new Float32Array(n * 3); // force sociale, tenue entre deux réactions
    this.falcon = { active: false, pos: [0, 0, 0], vel: [0, 0, 0], t: 0 };
    this.pointer = { active: false, pos: [0, 0, 0] };
    this.external = false; // voisins fournis par des calculateurs auxiliaires
    this.time = 0;
    this.roostX = 0;
    this.roostZ = 0;
    this.day = null; // journée en cours : { time, bands, home }
    this.group = new Uint8Array(n); // bande à laquelle l'oiseau appartient
    this.windPhase = this.rand() * Math.PI * 2;
    this.shape = 'drift';
    this.shapeT = 0;
    this.nextShape = 4 + this.rand() * 3;
    this.voidAngle = this.rand() * Math.PI * 2;
    this.splitAxis = this.rand() * Math.PI * 2;
    this.splitGap = 0;
    this.meanVx = 1;
    this.meanVz = 0;

    // grille spatiale hachée
    this.cell = 2.5;
    let tableSize = 8192;
    while (tableSize < n * 4) tableSize *= 2;
    this.tableSize = tableSize;
    // oiseaux rangés case par case : positions et numéros de case contigus en mémoire
    this.bucketStart = new Int32Array(this.tableSize + 1);
    this.bucket = new Int32Array(n);
    this.sortedId = new Int32Array(n);
    this.sortedKey = new Int32Array(n);
    this.sortedPos = new Float32Array(n * 3);
    this.bestD = new Float64Array(K);
    this.bestI = new Int32Array(K);

    const side = Math.cbrt(n) * 1.2;
    for (let i = 0; i < n; i++) {
      this.pos[i * 3] = (this.rand() - 0.5) * side * 2.8;
      this.pos[i * 3 + 1] = params.roostHeight + (this.rand() - 0.5) * side * 0.85;
      this.pos[i * 3 + 2] = -40 + (this.rand() - 0.5) * side * 1.8;
      this.cruise[i] = params.cruiseSpeed * (1 + (this.rand() - 0.5) * params.cruiseSpread);
      this.vel[i * 3] = this.cruise[i] + (this.rand() - 0.5);
      this.vel[i * 3 + 1] = (this.rand() - 0.5) * 0.5;
      this.vel[i * 3 + 2] = (this.rand() - 0.5) * 2;
      this.clock[i] = this.rand() * params.reactionTime; // réactions décalées
    }
    this.buildGrid();
  }

  hash(x, y, z) {
    return (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (this.tableSize - 1);
  }

  // Tri par comptage : on compte les oiseaux de chaque case, puis on les range à la suite.
  buildGrid() {
    const { n, pos, cell, state, bucketStart, bucket, sortedId, sortedKey, sortedPos } = this;
    bucketStart.fill(0);
    for (let i = 0; i < n; i++) {
      if (state[i] !== 0) continue; // le vol ignore ceux qui sont partis se coucher
      const h = this.hash(
        Math.floor(pos[i * 3] / cell),
        Math.floor(pos[i * 3 + 1] / cell),
        Math.floor(pos[i * 3 + 2] / cell),
      );
      bucket[i] = h;
      bucketStart[h]++;
    }
    for (let h = 0, sum = 0; h <= this.tableSize; h++) {
      sum += bucketStart[h];
      bucketStart[h] = sum; // fin de la case ; le remplissage la ramène au début
    }
    for (let i = n - 1; i >= 0; i--) {
      if (state[i] !== 0) continue;
      const s = --bucketStart[bucket[i]];
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      sortedId[s] = i;
      sortedKey[s] = cellKey(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell));
      sortedPos[s * 3] = x;
      sortedPos[s * 3 + 1] = y;
      sortedPos[s * 3 + 2] = z;
    }
  }

  // Les k plus proches voisins visibles (hors angle mort), par anneaux de cases.
  findNeighbours(i) {
    const { pos, vel, cell, bestD, bestI, bucketStart, sortedId, sortedKey, sortedPos } = this;
    const k = Math.min(this.p.neighbours, K);
    const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
    const vl = len(vel[i * 3], vel[i * 3 + 1], vel[i * 3 + 2]) || 1;
    const fx = vel[i * 3] / vl, fy = vel[i * 3 + 1] / vl, fz = vel[i * 3 + 2] / vl;
    const blind = -Math.cos((this.p.blindAngle * Math.PI) / 180);
    const cx = Math.floor(px / cell), cy = Math.floor(py / cell), cz = Math.floor(pz / cell);
    // position dans sa propre case
    const ox = px - cx * cell, oy = py - cy * cell, oz = pz - cz * cell;
    let found = 0, worst = Infinity;

    for (let ring = 0, o = 0; ring <= RINGS; ring++) {
      for (; o < RING_END[ring]; o++) {
        const [dx, dy, dz] = OFFSETS[o];
        // une case entièrement plus loin que le k-ième voisin n'apporte rien
        const gx = dx > 0 ? dx * cell - ox : dx < 0 ? ox - (dx + 1) * cell : 0;
        const gy = dy > 0 ? dy * cell - oy : dy < 0 ? oy - (dy + 1) * cell : 0;
        const gz = dz > 0 ? dz * cell - oz : dz < 0 ? oz - (dz + 1) * cell : 0;
        if (gx * gx + gy * gy + gz * gz >= worst) continue;
        const x = cx + dx, y = cy + dy, z = cz + dz;
        const h = this.hash(x, y, z), key = cellKey(x, y, z);
        for (let s = bucketStart[h], end = bucketStart[h + 1]; s < end; s++) {
          if (sortedKey[s] !== key) continue; // autre case rangée au même endroit
          const rx = sortedPos[s * 3] - px, ry = sortedPos[s * 3 + 1] - py, rz = sortedPos[s * 3 + 2] - pz;
          const d2 = rx * rx + ry * ry + rz * rz;
          if (d2 >= worst) continue;
          const j = sortedId[s];
          if (j === i) continue;
          if (d2 > 0.04 && (rx * fx + ry * fy + rz * fz) / Math.sqrt(d2) < blind) continue;
          let m = found < k ? found++ : k - 1;
          while (m > 0 && bestD[m - 1] > d2) {
            bestD[m] = bestD[m - 1];
            bestI[m] = bestI[m - 1];
            m--;
          }
          bestD[m] = d2;
          bestI[m] = j;
          if (found === k) worst = bestD[k - 1];
        }
      }
      // tout ce qui reste est à plus de ring * cell
      if (worst <= (ring * cell) ** 2) break;
    }

    for (let m = 0; m < found; m++) this.nb[i * K + m] = bestI[m];
    this.nbCount[i] = found;
  }

  // Recherche des voisins confiée à d'autres cœurs : on leur envoie une photo du vol et les oiseaux
  // qui réagiront au pas suivant, répartis en `parts` lots. Leurs listes arrivent avec un pas de retard.
  neighbourJobs(dt, parts) {
    const due = Array.from({ length: parts }, () => []);
    for (let i = 0; i < this.n; i++) {
      if (this.state[i] === 0 && this.clock[i] <= dt) due[i % parts].push(i);
    }
    return due.map((ids) => ({
      ids: Int32Array.from(ids),
      pos: this.pos.slice(),
      vel: this.vel.slice(),
      state: this.state.slice(),
      neighbours: this.p.neighbours,
      blindAngle: this.p.blindAngle,
    }));
  }

  // côté calculateur : la photo reçue remplace son vol, puis il cherche
  solveNeighbours({ ids, pos, vel, state, neighbours, blindAngle }) {
    this.pos.set(pos);
    this.vel.set(vel);
    this.state.set(state);
    this.p.neighbours = neighbours;
    this.p.blindAngle = blindAngle;
    this.buildGrid();
    const nb = new Int32Array(ids.length * K);
    const count = new Uint8Array(ids.length);
    ids.forEach((i, k) => {
      this.findNeighbours(i);
      count[k] = this.nbCount[i];
      nb.set(this.nb.subarray(i * K, i * K + K), k * K);
    });
    return { ids, nb, count };
  }

  applyNeighbours({ ids, nb, count }) {
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k];
      if (this.state[i] !== 0) continue; // parti entre-temps
      this.nbCount[i] = count[k];
      this.nb.set(nb.subarray(k * K, k * K + K), i * K);
    }
  }

  react(i) {
    if (!this.external) this.findNeighbours(i);
    const { pos, vel, nb, p, force } = this;
    const count = this.nbCount[i];
    let sx = 0, sy = 0, sz = 0; // séparation
    let ax = 0, ay = 0, az = 0; // alignement
    let ux = 0, uy = 0, uz = 0; // somme des directions vers les voisins
    let cx = 0, cy = 0, cz = 0; // centre relatif

    for (let m = 0; m < count; m++) {
      const j = nb[i * K + m];
      const rx = pos[j * 3] - pos[i * 3];
      const ry = pos[j * 3 + 1] - pos[i * 3 + 1];
      const rz = pos[j * 3 + 2] - pos[i * 3 + 2];
      const d = len(rx, ry, rz) || 1e-3;
      if (d < p.separationRadius) {
        const e = d <= p.hardRadius ? 1 : Math.exp(-(((d - p.hardRadius) / p.sigma) ** 2));
        sx -= (rx / d) * e;
        sy -= (ry / d) * e;
        sz -= (rz / d) * e;
      }
      const s = len(vel[j * 3], vel[j * 3 + 1], vel[j * 3 + 2]) || 1;
      ax += vel[j * 3] / s;
      ay += vel[j * 3 + 1] / s;
      az += vel[j * 3 + 2] / s;
      ux += rx / d; uy += ry / d; uz += rz / d;
      cx += rx; cy += ry; cz += rz;

      // contagion de l'alarme : c'est ce qui crée l'onde
      if (this.alarm[i] === 0 && this.alarm[j] > 0 && this.alarm[j] < ALARM_TIME - p.reactionTime) {
        this.alarm[i] = ALARM_TIME;
        this.alarmSide[i] = this.alarmSide[j];
      }
    }

    let sep = p.separationWeight * p.separationGain;
    const noise = p.noiseWeight * p.noiseGain;
    let fx = 0, fy = 0, fz = 0;
    if (count > 0) {
      const inv = 1 / count;
      const centrality = len(ux, uy, uz) * inv;
      this.border[i] = centrality;
      // au bord, on se serre davantage : le vol est plus dense à sa surface qu'en son cœur
      if (centrality > p.criticalCentrality) sep *= p.edgeSeparation;
      this.off[i * 3] = cx * inv;
      this.off[i * 3 + 1] = cy * inv;
      this.off[i * 3 + 2] = cz * inv;
      // moins de cohésion à l'intérieur du vol, pleine au bord
      const coh = centrality > p.criticalCentrality ? centrality : centrality * 0.28;
      const cl = len(cx, cy, cz) || 1;
      const al = len(ax, ay, az) || 1;
      fx = sep * sx * inv + p.cohesionWeight * coh * (cx / cl);
      fy = sep * sy * inv + p.cohesionWeight * coh * p.flatten * (cy / cl);
      fz = sep * sz * inv + p.cohesionWeight * coh * (cz / cl);
      const s = len(vel[i * 3], vel[i * 3 + 1], vel[i * 3 + 2]) || 1;
      fx += p.alignWeight * (ax / al - vel[i * 3] / s);
      fy += p.alignWeight * (ay / al - vel[i * 3 + 1] / s);
      fz += p.alignWeight * (az / al - vel[i * 3 + 2] / s);
    }
    force[i * 3] = fx + noise * (this.rand() * 2 - 1);
    force[i * 3 + 1] = fy + noise * (this.rand() * 2 - 1);
    force[i * 3 + 2] = fz + noise * (this.rand() * 2 - 1);
  }

  // centre de ceux qui sont encore en l'air ; une fois tous posés, la roselière
  centroid() {
    let x = 0, y = 0, z = 0, count = 0;
    const lead = this.day && this.day.bands.some((b) => b.phase !== 'rentrée') ? 0 : -1;
    for (let i = 0; i < this.n; i++) {
      if (this.state[i] === 2 || (lead >= 0 && this.group[i] !== lead)) continue;
      x += this.pos[i * 3];
      y += this.pos[i * 3 + 1];
      z += this.pos[i * 3 + 2];
      count++;
    }
    if (count) return [x / count, y / count, z / count];
    if (this.day) return [this.perch[0], 8, this.perch[2]];
    const a = this.roost.angle, r = shoreRadius(a) - 12;
    return [Math.cos(a) * r, 20, Math.sin(a) * r]; // un peu haut : le ciel reste dans le cadre
  }

  // Le soir venu, le vol se vide par paquets vers un coin de la roselière, côté le plus proche.
  startRoost() {
    if (this.roost || this.day) return;
    const [x, , z] = this.centroid();
    this.roost = { angle: Math.hypot(x, z) > 5 ? Math.atan2(z, x) : -Math.PI / 2, next: 0, batches: 0 };
  }

  sendBatch() {
    const { n, pos, state, perch, roost } = this;
    // suites à pas irrationnels : le coucher ne consomme pas le hasard du vol
    const u = (k, step = 0.6180339887) => (k * step) % 1;
    const flyers = [];
    for (let i = 0; i < n; i++) if (state[i] === 0) flyers.push(i);
    if (!flyers.length) return;
    // le paquet part du côté de la roselière : l'oiseau le plus proche parmi quelques-uns, et ses voisins
    const r = shoreRadius(roost.angle) - 12;
    const sx = Math.cos(roost.angle) * r, sz = Math.sin(roost.angle) * r;
    let seed = flyers[0], best = Infinity;
    for (let k = 0; k < 8; k++) {
      const i = flyers[Math.floor(u(roost.batches * 8 + k + 1) * flyers.length)];
      const d = (pos[i * 3] - sx) ** 2 + (pos[i * 3 + 2] - sz) ** 2;
      if (d < best) { best = d; seed = i; }
    }
    const size = Math.min(flyers.length, Math.ceil(n * this.p.roostShare));
    const far = Float32Array.from(flyers, (i) => Math.hypot(
      pos[i * 3] - pos[seed * 3], pos[i * 3 + 1] - pos[seed * 3 + 1], pos[i * 3 + 2] - pos[seed * 3 + 2]));
    const limit = Float32Array.from(far).sort()[size - 1];
    let taken = 0;
    for (let k = 0; k < flyers.length && taken < size; k++) {
      if (far[k] > limit) continue;
      const i = flyers[k];
      const a = roost.angle + (u(i + 1) - 0.5) * 0.2;
      const radius = shoreRadius(a) - 5 - u(i + 1, 0.7548776662) * 14;
      perch[i * 3] = Math.cos(a) * radius;
      perch[i * 3 + 1] = 0.6 + u(i + 1, 0.5698402909) * 2.4;
      perch[i * 3 + 2] = Math.sin(a) * radius;
      state[i] = 1;
      this.diveAge[i] = 0;
      this.nbCount[i] = 0;
      this.spin[i] = 0;
      this.alarm[i] = 0;
      this.flying--;
      taken++;
    }
    roost.batches++;
  }

  // entonnoir : on vise au-dessus de sa place tant qu'on en est loin, puis on se laisse tomber
  stepRoost(dt) {
    const { n, pos, vel, state, perch, roost, p } = this;
    if (!roost) return;
    roost.next -= dt;
    if (roost.next <= 0 && this.flying > 0) {
      this.sendBatch();
      roost.next = p.roostInterval;
    }
    const ease = Math.min(1, dt * 2.5);
    for (let i = 0; i < n; i++) {
      if (state[i] !== 1) continue;
      const i3 = i * 3;
      const dx = perch[i3] - pos[i3], dy = perch[i3 + 1] - pos[i3 + 1], dz = perch[i3 + 2] - pos[i3 + 2];
      const flat = Math.hypot(dx, dz);
      // loin du lit, on reste au-dessus du relief
      const clear = flat > 40 ? Math.max(0, groundAt(pos[i3] + vel[i3] * 3, pos[i3 + 2] + vel[i3 + 2] * 3) + 18 - pos[i3 + 1]) : 0;
      const aim = dy + Math.min(28, Math.max(0, flat - 6) * 0.5) + clear * 4;
      const d = Math.hypot(dx, aim, dz) || 1e-3;
      const speed = Math.max(4, Math.min(p.roostSpeed, Math.hypot(flat, dy) * 0.7));
      vel[i3] += ((dx / d) * speed - vel[i3]) * ease;
      vel[i3 + 1] += ((aim / d) * speed - vel[i3 + 1]) * ease;
      vel[i3 + 2] += ((dz / d) * speed - vel[i3 + 2]) * ease;
      pos[i3] += vel[i3] * dt;
      pos[i3 + 2] += vel[i3 + 2] * dt;
      pos[i3 + 1] = Math.max(groundAt(pos[i3], pos[i3 + 2]) + 0.3, pos[i3 + 1] + vel[i3 + 1] * dt);
      this.bank[i] *= 1 - ease;
      this.diveAge[i] += dt;
      const arrived = Math.hypot(dx, dy, dz) < 2.5;
      if (arrived || this.diveAge[i] > 60) {
        if (!arrived) this.lost++;
        state[i] = 2;
        this.landed++;
        pos[i3 + 1] = -50; // caché sous l'eau
      }
    }
  }

  // Une journée : nuit dans les roseaux, départ à l'aube par vagues dans toutes les directions,
  // nourrissage dans les champs, retour, murmuration commune puis coucher.
  startDay() {
    const { n, p, group, state, pos, perch } = this;
    this.roost = null;
    this.falcon.active = false;
    const count = Math.min(p.dayWaves, FIELDS.length);
    const bands = Array.from({ length: count }, (_, g) => {
      const [fx, fz] = FIELDS[g];
      return { field: [fx, fz], angle: Math.atan2(fz, fx), leaves: 4 + g * p.dayWaveGap, phase: 'dort', since: 0, scroll: 0 };
    });
    // chaque bande dort dans la roselière du côté de son champ
    for (let i = 0; i < n; i++) {
      const g = i % count;
      const a = bands[g].angle + (this.rand() - 0.5) * 0.22;
      const r = shoreRadius(a) - 4 - this.rand() * 22;
      group[i] = g;
      perch[i * 3] = Math.cos(a) * r;
      perch[i * 3 + 1] = 1 + this.rand() * 5;
      perch[i * 3 + 2] = Math.sin(a) * r;
      state[i] = 2;
      pos.set([perch[i * 3], -50, perch[i * 3 + 2]], i * 3);
      this.alarm[i] = 0;
      this.roll[i] = 0;
      this.bank[i] = 0;
    }
    this.flying = 0;
    this.landed = n;
    this.day = { time: 0, bands, home: 0 };
  }

  // où sont les oiseaux, pour le compteur à l'écran
  census() {
    let field = 0, roost = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.state[i] === 3) field++;
      else if (this.state[i] === 2) roost++;
    }
    return { flying: this.n - field - roost, field, roost };
  }

  // l'étape racontée à l'écran
  dayPhase() {
    if (!this.day) return null;
    const phases = this.day.bands.map((b) => b.phase);
    if (phases.every((ph) => ph === 'rentrée')) return 'soir';
    if (phases.includes('retour')) return 'retour';
    if (phases.includes('dort') || phases.every((ph) => ph === 'dort' || ph === 'aller')) return 'aube';
    return phases.includes('champs') ? 'champs' : 'aller';
  }

  stepDay(dt) {
    const { day, n, p, group, state, pos, vel, perch } = this;
    if (!day) return;
    day.time += dt;
    const sums = day.bands.map(() => [0, 0, 0]);
    for (let i = 0; i < n; i++) {
      if (state[i] === 2) continue;
      const sum = sums[group[i]];
      sum[0] += pos[i * 3];
      sum[1] += pos[i * 3 + 2];
      sum[2]++;
    }

    day.bands.forEach((band, g) => {
      const [sx, sz, count] = sums[g];
      const age = day.time - band.since;
      const go = (phase) => { band.phase = phase; band.since = day.time; };
      if (band.phase === 'dort' && day.time >= band.leaves) {
        go('aller');
        for (let i = 0; i < n; i++) {
          if (group[i] !== g) continue;
          state[i] = 0;
          pos.set(perch.subarray(i * 3, i * 3 + 3), i * 3);
          vel.set([Math.cos(band.angle) * 10, 2 + this.rand() * 3, Math.sin(band.angle) * 10], i * 3);
        }
      } else if (band.phase === 'aller' && count
        && (Math.hypot(sx / count - band.field[0], sz / count - band.field[1]) < 110 || age > 200)) {
        go('champs');
        for (let i = 0; i < n; i++) {
          if (group[i] !== g) continue;
          const a = this.rand() * Math.PI * 2, r = Math.sqrt(this.rand()) * FIELD_RADIUS * 0.45;
          perch[i * 3] = band.field[0] + Math.cos(a) * r;
          perch[i * 3 + 2] = band.field[1] + Math.sin(a) * r;
          state[i] = 3;
          this.diveAge[i] = 0;
          this.nbCount[i] = 0;
          this.alarm[i] = 0;
        }
      } else if (band.phase === 'champs' && age > p.dayFeed) {
        go('retour');
        for (let i = 0; i < n; i++) {
          if (group[i] !== g) continue;
          state[i] = 0;
          const a = band.angle + Math.PI + (this.rand() - 0.5) * 0.6;
          vel.set([Math.cos(a) * 7, 3 + this.rand() * 3, Math.sin(a) * 7], i * 3);
        }
      } else if (band.phase === 'retour' && count && (Math.hypot(sx / count, sz / count) < 130 || age > 220)) {
        go('rentrée');
      }
      if (band.phase === 'champs') band.scroll += dt * 0.9;
    });

    let flying = 0, asleep = 0;
    for (let i = 0; i < n; i++) {
      if (state[i] === 3) this.stepGround(i, dt);
      if (state[i] === 0) flying++;
      else if (state[i] === 2) asleep++;
    }
    this.flying = flying;
    this.landed = asleep;

    if (day.bands.every((b) => b.phase === 'rentrée')) {
      day.home += dt;
      if (day.home > p.dayShow) {
        this.day = null;
        group.fill(0);
        this.startRoost();
      }
    }
  }

  // Au sol : on se pose, on fouille l'herbe en avançant, et ceux de l'arrière repassent devant.
  stepGround(i, dt) {
    const { pos, vel, perch } = this;
    const band = this.day.bands[this.group[i]];
    const i3 = i * 3;
    const hx = Math.cos(band.angle), hz = Math.sin(band.angle);
    // le front avance, puis revient, pour que la troupe reste dans le champ
    const front = 30 - Math.abs((band.scroll % 120) - 60);
    let dx = perch[i3] - pos[i3], dz = perch[i3 + 2] - pos[i3 + 2];
    let flat = Math.hypot(dx, dz);
    const floor = groundAt(pos[i3], pos[i3 + 2]) + 0.12;
    if (flat < 1.5 && pos[i3 + 1] - floor < 1) {
      const along = (pos[i3] - band.field[0]) * hx + (pos[i3 + 2] - band.field[1]) * hz;
      const rising = (band.scroll % 120) >= 60;
      if ((rising ? along < front - 24 : along > front + 24) && this.rand() < dt * 0.5) {
        const jump = (rising ? 1 : -1) * (30 + this.rand() * 16);
        perch[i3] += hx * jump;
        perch[i3 + 2] += hz * jump;
      } else if (this.rand() < dt * 0.6) {
        perch[i3] += (this.rand() - 0.5) * 2;
        perch[i3 + 2] += (this.rand() - 0.5) * 2;
      }
      // à pied : lent, l'oiseau garde son cap
      const heading = Math.atan2(vel[i3 + 2], vel[i3]) + (this.rand() - 0.5) * dt * 6;
      vel[i3] = Math.cos(heading) * 0.4;
      vel[i3 + 1] = 0;
      vel[i3 + 2] = Math.sin(heading) * 0.4;
      pos[i3] += dx * Math.min(1, dt);
      pos[i3 + 1] = floor;
      pos[i3 + 2] += dz * Math.min(1, dt);
      return;
    }
    const height = Math.min(30, flat * 0.3);
    const dy = floor + height - pos[i3 + 1];
    const d = Math.hypot(dx, dy, dz) || 1;
    const speed = Math.max(3, Math.min(13, Math.hypot(flat, pos[i3 + 1] - floor) * 0.8));
    const ease = Math.min(1, dt * 2.5);
    vel[i3] += ((dx / d) * speed - vel[i3]) * ease;
    vel[i3 + 1] += ((dy / d) * speed - vel[i3 + 1]) * ease;
    vel[i3 + 2] += ((dz / d) * speed - vel[i3 + 2]) * ease;
    pos[i3] += vel[i3] * dt;
    pos[i3 + 2] += vel[i3 + 2] * dt;
    pos[i3 + 1] = Math.max(groundAt(pos[i3], pos[i3 + 2]) + 0.12, pos[i3 + 1] + vel[i3 + 1] * dt);
    this.bank[i] *= 1 - ease;
  }

  meanVelocity() {
    return [this.meanVx, 0, this.meanVz];
  }

  setPointer(x, y, z, active) {
    this.pointer.active = active;
    this.pointer.pos[0] = x;
    this.pointer.pos[1] = y;
    this.pointer.pos[2] = z;
  }

  chooseShape() {
    const prev = this.shape;
    let next = SHAPE_MODES[Math.floor(this.rand() * SHAPE_MODES.length)];
    if (next === prev) next = SHAPE_MODES[(SHAPE_MODES.indexOf(next) + 1) % SHAPE_MODES.length];
    this.shape = next;
    this.shapeT = 0;
    this.nextShape = 5 + this.rand() * 5;
    this.splitAxis = this.rand() * Math.PI * 2;
    this.splitGap = 0;
  }

  // Chasse : le faucon pique sur un oiseau du bord, le dépasse, remonte puis recommence.
  // Stratégie choisie pour ce projet, sans observations à l'appui. Aucun oiseau n'est capturé.
  attack() {
    this.link = null;
    // il vient quand on l'appelle : en journée, au champ ou pendant le coucher
    const c = this.centroid();
    const f = this.falcon;
    const a = this.rand() * Math.PI * 2;
    // il arrive déjà haut : le premier piqué suit aussitôt
    f.pos = [c[0] + Math.cos(a) * 40, c[1] + this.p.falconHeight + 5, c[2] + Math.sin(a) * 40];
    f.vel = [-Math.cos(a) * 20, 0, -Math.sin(a) * 20];
    f.t = this.p.huntTime;
    f.active = true;
    f.passes = 0;
    f.bank = 0;
    f.fold = 0;
    f.flap = 1;
    this.setPhase('monte');
    this.chooseTarget();
  }

  setPhase(phase) {
    this.falcon.phase = phase;
    this.falcon.phaseTime = 0;
  }

  // parmi quelques oiseaux tirés au sort : le plus exposé (au bord) et le plus proche
  chooseTarget() {
    const f = this.falcon;
    let best = -Infinity;
    f.target = 0;
    for (let k = 0; k < 40; k++) {
      const i = Math.floor(this.rand() * this.n);
      // caché dans les roseaux : on vise son perchoir
      const at = this.state[i] === 2 ? this.perch : this.pos;
      const d = Math.hypot(at[i * 3] - f.pos[0], at[i * 3 + 1] - f.pos[1], at[i * 3 + 2] - f.pos[2]);
      const score = this.border[i] * 40 - d;
      if (score > best) { best = score; f.target = i; }
    }
  }

  // Cycle de chasse : monte (ailes battantes), pique (ailes repliées), ressource (remontée
  // sur l'élan). La vitesse vient de l'énergie : poussée, traînée et pente.
  stepFalcon(dt) {
    const f = this.falcon;
    if (!f.active) return;
    const p = this.p;
    const i = f.target;
    const gone = this.state[i] === 2;
    const at = gone ? this.perch : this.pos;
    const to = [0, 1, 2].map((k) => at[i * 3 + k] - f.pos[k]);
    const dist = Math.hypot(...to);
    let speed = Math.hypot(...f.vel) || 1;
    const u = f.vel.map((v) => v / speed);
    f.phaseTime += dt;

    let want, flap = 0, fold = 0;
    if (f.phase === 'monte') {
      // gagner de la hauteur en restant à distance d'attaque de la cible
      const h = Math.hypot(to[0], to[2]) || 1;
      const back = h < 15 ? -1 : 1;
      const rise = Math.max(-0.4, Math.min(0.7, (to[1] + p.falconHeight) / 20));
      want = [(to[0] / h) * back, rise, (to[2] / h) * back];
      flap = 1;
      if (-to[1] > p.falconHeight * 0.75 || f.phaseTime > 8) {
        this.chooseTarget();
        this.setPhase('pique');
      }
    } else if (f.phase === 'pique') {
      // interception : viser là où l'oiseau sera
      const lead = Math.min(1, dist / speed);
      want = to.map((v, k) => v + (gone ? 0 : this.vel[i * 3 + k] * lead));
      fold = 1;
      const ahead = to[0] * u[0] + to[1] * u[1] + to[2] * u[2];
      // distance au segment parcouru pendant ce pas : à 50 m/s on saute la cible
      const near = Math.max(0, Math.min(speed * dt, ahead));
      const miss = Math.hypot(...to.map((v, k) => v - u[k] * near));
      if (miss < 3) f.passes++;
      if (miss < 3 || (ahead < 0 && f.phaseTime > 0.5) || f.pos[1] < groundAt(f.pos[0], f.pos[2]) + 14 || f.phaseTime > 6) {
        this.setPhase('ressource');
      }
    } else {
      const h = Math.hypot(u[0], u[2]) || 1;
      want = [u[0] / h, 0.8, u[2] / h];
      if (f.phaseTime > 1.6) this.setPhase('monte');
    }

    // virage : la trajectoire ne tourne pas plus vite que l'accélération maximale ne le permet
    const l = Math.hypot(...want) || 1;
    const goal = want.map((v) => v / l);
    const cos = Math.max(-1, Math.min(1, u[0] * goal[0] + u[1] * goal[1] + u[2] * goal[2]));
    const angle = Math.acos(cos);
    const turn = Math.min(angle, (p.falconAccel / speed) * dt, angle * dt * 6);
    const side = goal.map((v, k) => v - u[k] * cos);
    const sl = Math.hypot(...side);
    const dir = sl > 1e-6 ? u.map((v, k) => v * Math.cos(turn) + (side[k] / sl) * Math.sin(turn)) : u;

    const drag = fold ? p.falconDiveDrag : p.falconDrag;
    speed += (p.falconThrust * flap - drag * speed * speed - G * dir[1]) * dt;
    speed = Math.max(12, Math.min(55, speed));
    for (let k = 0; k < 3; k++) {
      f.vel[k] = dir[k] * speed;
      f.pos[k] += f.vel[k] * dt;
    }
    f.pos[1] = Math.max(groundAt(f.pos[0], f.pos[2]) + 8, f.pos[1]);

    // pour le dessin : inclinaison dans le virage, ailes
    const yawRate = Math.atan2(u[2] * dir[0] - u[0] * dir[2], u[0] * dir[0] + u[2] * dir[2]) / dt;
    const bank = Math.max(-1.3, Math.min(1.3, Math.atan((yawRate * speed) / G)));
    const ease = Math.min(1, dt * 6);
    f.bank += (bank - f.bank) * ease;
    f.flap += (flap - f.flap) * ease;
    f.fold += (fold - f.fold) * ease;

    f.t -= dt;
    if (f.t <= 0) f.active = false;
  }

  // Inertie de virage, d'après Attanasi 2014 (éq. 6 à 8) : dφ/dt = s, et s varie sous l'action des
  // voisins. Adaptation à ce modèle : chaque échange est réciproque (ce qu'un oiseau reçoit, son
  // voisin le perd). Sans cela, les voisinages à sens unique pompent de l'énergie et le vol se disloque.
  turnInertia(dt) {
    const { n, vel, nb, spin, spinGain, p } = this;
    const stiffness = p.waveSpeed ** 2 * 6; // (c / a)² avec a ≈ 1 m, pour 6 voisins
    spinGain.fill(0);
    for (let i = 0; i < n; i++) {
      const x = vel[i * 3], z = vel[i * 3 + 2], l = len(x, 0, z) || 1;
      for (let m = 0; m < this.nbCount[i]; m++) {
        const j = nb[i * K + m];
        const xj = vel[j * 3], zj = vel[j * 3 + 2];
        const sin = (x * zj - z * xj) / (l * (len(xj, 0, zj) || 1)); // sin(φj − φi)
        const share = (stiffness * sin) / (2 * p.neighbours);
        spinGain[i] += share;
        spinGain[j] -= share;
      }
    }
    for (let i = 0; i < n; i++) {
      // un oiseau qui fuit suit sa manœuvre, pas la rotation de ses voisins
      const damping = this.alarm[i] !== 0 ? p.spinDampingAlarm : p.spinDamping;
      spin[i] += (spinGain[i] - damping * spin[i]) * dt;
      const a = spin[i] * dt, c = Math.cos(a), s = Math.sin(a);
      const x = vel[i * 3], z = vel[i * 3 + 2];
      vel[i * 3] = x * c - z * s;
      vel[i * 3 + 2] = x * s + z * c;
    }
  }

  startWave(i) {
    this.waveAge[i] = 0;
    this.waveCount++;
  }

  // Onde d'agitation : elle ne change que l'attitude des oiseaux, pas leur trajectoire.
  // Elle naît près du faucon, ou de temps en temps au bord du vol.
  stepWaves(dt) {
    const { n, p, waveAge, agit, nb, falcon } = this;
    for (let i = 0; i < n; i++) waveAge[i] = Math.min(99, waveAge[i] + dt);

    this.nextWave -= dt;
    if (this.nextWave <= 0) {
      if (falcon.active) {
        let near = -1, best = p.alarmRadius ** 2;
        for (let i = 0; i < n; i++) {
          const d = (this.pos[i * 3] - falcon.pos[0]) ** 2 + (this.pos[i * 3 + 1] - falcon.pos[1]) ** 2
            + (this.pos[i * 3 + 2] - falcon.pos[2]) ** 2;
          if (d < best) { best = d; near = i; }
        }
        if (near >= 0) this.startWave(near);
        this.nextWave = near >= 0 ? 1.2 : 0.2;
      } else if (p.waveCalm > 0) {
        // tirage à part (suite du nombre d'or) : les ondes ne perturbent pas le hasard du vol
        const u = (k) => (k * 0.6180339887) % 1;
        let pick = 0;
        for (let k = 1; k <= 40; k++) {
          const i = Math.floor(u(this.waveCount * 41 + k) * n);
          if (this.border[i] > this.border[pick]) pick = i;
        }
        if (this.state[pick] === 0) this.startWave(pick);
        this.nextWave = p.waveCalm * (0.6 + 0.8 * u(this.waveCount));
      }
    }

    // on désigne d'abord, on démarre ensuite : une onde n'avance que d'un voisin par pas
    const starting = [];
    for (let i = 0; i < n; i++) {
      if (waveAge[i] <= p.waveRefractory || this.state[i] !== 0) continue;
      for (let m = 0; m < this.nbCount[i]; m++) {
        const age = waveAge[nb[i * K + m]];
        if (age >= p.waveDelay && age < p.waveDuration) { starting.push(i); break; }
      }
    }
    for (const i of starting) waveAge[i] = 0;
    for (let i = 0; i < n; i++) {
      agit[i] = waveAge[i] < p.waveDuration ? Math.sin((Math.PI * waveAge[i]) / p.waveDuration) : 0;
    }
  }

  // Virages spontanés, d'après Attanasi 2015 : quelques oiseaux d'une extrémité changent de cap, et
  // le reste suit de voisin en voisin (turnInertia). Le programme ne fait que les désigner.
  stepTurns(dt) {
    const { n, p, state } = this;
    if (!p.turnEvery || !p.waveSpeed || this.day) return;
    if (this.falcon.active) {
      // pendant la chasse et le temps de se regrouper, le faucon mène seul la danse
      this.turn = null;
      this.nextTurn = 75;
      return;
    }
    if (this.turn) {
      for (const { birds, rate } of this.turn.groups) for (const i of birds) if (state[i] === 0) this.spin[i] = rate;
      this.turn.left -= dt;
      if (this.turn.left <= 0) this.turn = null;
      return;
    }
    this.nextTurn -= dt;
    if (this.nextTurn > 0) return;
    // suite du nombre d'or : ces tirages ne consomment pas le hasard du vol
    const u = (k) => ((this.turnCount * 41 + k) * 0.6180339887) % 1;
    this.turnCount++;
    this.nextTurn = p.turnEvery * (0.6 + 0.8 * u(1));
    // une extrémité : le plus éloigné d'un point parmi quelques oiseaux tirés au sort
    const [cx, , cz] = this.centroid();
    const tipFrom = (x, z, from) => {
      let tip = -1, far = -1;
      for (let k = from; k < from + 38; k++) {
        const i = Math.floor(u(k) * n);
        const d = (this.pos[i * 3] - x) ** 2 + (this.pos[i * 3 + 2] - z) ** 2;
        if (state[i] === 0 && d > far) { far = d; tip = i; }
      }
      return tip;
    };
    const size = Math.max(10, Math.round(this.flying * p.turnShare));
    const around = (tip) => {
      const birds = new Set([tip]);
      for (const i of birds) {
        for (let m = 0; m < this.nbCount[i] && birds.size < size; m++) birds.add(this.nb[i * K + m]);
        if (birds.size >= size) break;
      }
      return [...birds];
    };
    const tip = tipFrom(cx, cz, 2);
    if (tip < 0) return;
    // loin du dortoir on vire vers lui, sinon d'un côté ou de l'autre
    const dx = this.roostX - cx, dz = this.roostZ - cz;
    const home = Math.sign(this.meanVx * dz - this.meanVz * dx) || 1;
    const side = Math.hypot(dx, dz) > p.roostRadius * 0.5 || u(100) < 0.5 ? home : -home;
    const groups = [{ birds: around(tip), rate: side * p.turnRate }];
    // parfois l'autre bout part à l'opposé : le vol s'étire en ruban, se scinde, puis se rejoint
    if (u(101) < p.splitShare) {
      const other = tipFrom(this.pos[tip * 3], this.pos[tip * 3 + 2], 50);
      if (other >= 0) groups.push({ birds: around(other), rate: -side * p.turnRate });
    }
    this.turn = { groups, left: p.turnTime };
  }

  // Cordon : quand le faucon a coupé le vol en deux, quelques oiseaux se répartissent entre les
  // deux parties, chacun à sa place le long du segment. Consigne écrite, pas une règle entre voisins.
  stepCordon(dt) {
    const { p, n, state } = this;
    this.hunted = this.falcon.active ? 30 : Math.max(0, this.hunted - dt);
    if (this.hunted === 0 || this.day || this.roost || p.cordonShare === 0) { this.link = null; return; }
    if (this.link) {
      this.link.left -= dt;
      if (this.link.left <= 0) this.link = null;
      return;
    }
    this.look -= dt;
    if (this.look > 0) return;
    this.look = 1; // chercher la scission coûte : une fois par seconde
    const parts = twoParts(this);
    if (!parts || parts.gap < 12 || parts.gap > 80) return;
    const birds = new Map();
    const count = Math.round(this.flying * p.cordonShare);
    // tirages propres au cordon, pour ne pas décaler les autres
    this.cordons++;
    for (let k = 0; k < count; k++) {
      const i = Math.floor((((this.cordons * 53 + k) * 0.7548776662) % 1) * n);
      if (state[i] === 0) birds.set(i, (k + 0.5) / count);
    }
    this.link = { birds, ends: [parts.from.bird, parts.to.bird], left: p.cordonTime };
  }

  step(dt) {
    this.stepCordon(dt);
    this.stepTurns(dt);
    if (this.p.waveSpeed > 0) this.turnInertia(dt);
    else this.spin.fill(0);
    const { n, pos, vel, p, force, falcon } = this;
    this.time += dt;
    this.stepFalcon(dt);
    this.stepWaves(dt);
    this.stepRoost(dt);
    this.stepDay(dt);
    this.buildGrid();
    const maxRoll = (p.maxRoll * Math.PI) / 180;
    const wander = p.roostWander || 0;
    this.roostX = Math.sin(this.time * 0.067) * wander;
    this.roostZ = Math.cos(this.time * 0.051) * wander * 0.85;
    const wind = p.wind || 0;
    const wx = Math.sin(this.time * 0.13 + this.windPhase) * wind * 0.035;
    const wz = Math.cos(this.time * 0.09 + this.windPhase * 0.7) * wind * 0.028;
    const speedScale = p.speedScale || 1;
    const pointer = this.pointer;

    // centre et cap moyen, par bande (une seule hors journée)
    const state = this.state, group = this.group, day = this.day;
    const sums = Array.from({ length: day ? day.bands.length : 1 }, () => new Float64Array(6));
    for (let i = 0; i < n; i++) {
      if (state[i] !== 0) continue;
      const sum = sums[group[i]];
      sum[0] += pos[i * 3];
      sum[1] += pos[i * 3 + 1];
      sum[2] += pos[i * 3 + 2];
      sum[3] += vel[i * 3];
      sum[4] += vel[i * 3 + 2];
      sum[5]++;
    }
    const flocks = sums.map(([x, y, z, vx, vz, count], g) => {
      const c = count || 1;
      const band = day?.bands[g];
      const target = band?.phase === 'aller' ? band.field : band?.phase === 'retour' ? [this.roostX, this.roostZ] : null;
      const flock = { x: x / c, y: y / c, z: z / c, heading: Math.atan2(vz, vx), target, course: null };
      if (target) {
        // le cap demandé ne s'écarte que peu de la route actuelle : la bande tourne d'un bloc
        let turn = Math.atan2(target[1] - flock.z, target[0] - flock.x) - flock.heading;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        if (Math.abs(turn) > 2.4) turn = Math.abs(turn);
        const course = flock.heading + Math.max(-0.8, Math.min(0.8, turn));
        flock.course = [Math.cos(course), Math.sin(course)];
      }
      return flock;
    });
    let cx = flocks[0].x, cy = flocks[0].y, cz = flocks[0].z;
    this.meanVx = sums[0][3] / (sums[0][5] || 1);
    this.meanVz = sums[0][4] / (sums[0][5] || 1);

    if (p.spectacle) {
      this.shapeT += dt;
      if (this.shapeT >= this.nextShape) this.chooseShape();
    } else {
      this.shape = 'drift';
      this.shapeT = 0;
    }

    const bound = 24 + Math.cbrt(n) * 1.7;
    const heading = Math.atan2(this.meanVz, this.meanVx);
    const hx = Math.cos(heading), hz = Math.sin(heading);
    const px = -hz, pz = hx; // perpendiculaire au cap moyen
    this.voidAngle += dt * 0.55;
    const voidR = 10 + Math.cbrt(n) * 0.35;
    const voidX = cx + Math.cos(this.voidAngle) * voidR;
    const voidZ = cz + Math.sin(this.voidAngle) * voidR;
    if (this.shape === 'split') {
      const peak = 16 + Math.cbrt(n) * 0.4;
      this.splitGap = this.shapeT < this.nextShape * 0.55
        ? peak * (this.shapeT / (this.nextShape * 0.55))
        : peak * (1 - (this.shapeT - this.nextShape * 0.55) / (this.nextShape * 0.45));
    } else {
      this.splitGap *= Math.max(0, 1 - dt * 1.4);
    }
    const sax = Math.cos(this.splitAxis), saz = Math.sin(this.splitAxis);

    // au plus un tiers des oiseaux revoit ses voisins à chaque pas : un pas long ne coûte pas plus cher.
    // Au-delà de 1/60 s de pas, le temps de réaction dépasse donc les 50 ms de l'article.
    const reaction = Math.max(p.reactionTime, 3 * dt);

    // le faucon pique vite et d'en haut : la condition de l'explosion
    let strike = null;
    if (falcon.active && falcon.phase === 'pique' && p.flashRadius > 0) {
      const [ux, uy, uz] = falcon.vel, s = len(ux, uy, uz);
      if (s > p.flashSpeed && uy / s < -0.3) strike = [ux / s, uy / s, uz / s];
    }
    const link = this.link;

    for (let i = 0; i < n; i++) {
      if (state[i] !== 0) continue;
      this.clock[i] -= dt;
      if (this.clock[i] <= 0) {
        this.clock[i] += reaction;
        this.react(i);
      }

      const i3 = i * 3;
      const x = pos[i3], y = pos[i3 + 1], z = pos[i3 + 2];
      let vx = vel[i3], vy = vel[i3 + 1], vz = vel[i3 + 2];
      const speed = len(vx, vy, vz) || 1e-3;
      const fwx = vx / speed, fwy = vy / speed, fwz = vz / speed;

      let fx = force[i3], fy = force[i3 + 1], fz = force[i3 + 2];

      const band = flocks[group[i]];
      let course = band.course;
      // un traînard vise lui-même la destination
      if (course && (x - band.x) ** 2 + (z - band.z) ** 2 > 90 * 90) {
        const tx = band.target[0] - x, tz = band.target[1] - z, d = len(tx, 0, tz) || 1;
        course = [tx / d, tz / d];
      }

      // retour à la vitesse de croisière, plus vive en trajet
      const cruise = course ? this.cruise[i] * (p.travelSpeed / p.cruiseSpeed) : this.cruise[i] * speedScale;
      const sc = (p.mass / p.speedTau) * (cruise - speed);
      fx += sc * fwx; fy += sc * fwy; fz += sc * fwz;

      // vent : dérive lente, plus sensible en altitude
      const windGain = 0.55 + Math.min(1, y / 80) * 0.45;
      fx += wx * windGain;
      fz += wz * windGain;

      // dortoir mobile : hors du rayon, force latérale qui fait virer vers le centre
      const dx = x - this.roostX, dz = z - this.roostZ;
      const hr = len(dx, 0, dz);
      if (course) {
        const side = course[1] * fwx - course[0] * fwz; // >0 : le cap est à droite
        const ahead = course[0] * fwx + course[1] * fwz;
        const turn = p.travelForce * (ahead > 0 ? side : Math.sign(side) || 1);
        fx += turn * -fwz;
        fz += turn * fwx;
      } else if (hr > p.roostRadius) {
        const w = Math.min(p.roostH * (hr - p.roostRadius), 0.3);
        const inward = -(dx * -fwz + dz * fwx) / hr; // >0 : le centre est à droite
        const away = (dx * fwx + dz * fwz) / hr; // 1 : on s'éloigne
        const turn = w * (inward >= 0 ? 1 : -1) * (1 + away) * 0.5;
        fx += turn * -fwz;
        fz += turn * fwx;
      }
      // relief : on regarde le sol sous soi et devant, et on monte avant d'arriver sur la pente
      let ground = 0;
      if (x * x + z * z > 80 * 80) {
        ground = Math.max(groundAt(x, z), groundAt(x + vx * 2, z + vz * 2), groundAt(x + vx * 4, z + vz * 4));
      }
      const height = Math.max(p.roostHeight, ground + 30);
      // Rappel vers l'altitude du dortoir, partagé entre l'oiseau et le centre de son vol : appliqué à
      // chacun seul, il écrasait le vol en galette.
      const level = p.heightShare * y + (1 - p.heightShare) * flocks[group[i]].y;
      fy -= p.roostV * Math.max(-1, Math.min(1, (level - height) / 25));
      if (ground > 2 && y - ground < 22) fy += 0.6 * Math.min(1.3, 1 - (y - ground) / 22);
      fy -= vy * p.mass * p.verticalDamping; // vol quasi horizontal

      // Garder ses voisins dans le plan de ses ailes (hypothèse de Ballerini 2008) : quand le vol
      // s'incline pour virer, ce plan s'incline et la forme avec lui. Rien ne change en palier. Le
      // roulis est moyenné avec celui des voisins : pris seul, son bruit emballe le mécanisme.
      let tilt = this.bank[i];
      for (let m = 0; m < this.nbCount[i]; m++) tilt += this.bank[this.nb[i * K + m]];
      tilt /= this.nbCount[i] + 1;
      const cl = Math.cos(tilt), sl = Math.sin(tilt), flat = Math.sqrt(fwx * fwx + fwz * fwz) || 1;
      const ux = (-fwz / flat) * sl, uz = (fwx / flat) * sl; // « haut » de l'aile : (ux, cl, uz)
      const oy = this.off[i3 + 1];
      const h = this.off[i3] * ux + oy * cl + this.off[i3 + 2] * uz;
      fx += p.wingPlane * h * ux;
      fy += p.wingPlane * (h * cl - oy);
      fz += p.wingPlane * h * uz;

      // enveloppe douce, plus lâche pour laisser rubans et scissions
      cx = band.x; cy = band.y; cz = band.z;
      const bdx = x - cx, bdy = y - cy, bdz = z - cz;
      const bd = len(bdx, bdy, bdz);
      if (bd > bound) {
        const pull = Math.min(p.envelopeMax, (bd - bound) * p.envelopePull);
        fx -= (bdx / bd) * pull;
        fy -= (bdy / bd) * pull * 0.4;
        fz -= (bdz / bd) * pull;
      }

      // formes : ruban, vide, scission
      if (this.shape === 'ribbon') {
        const along = bdx * hx + bdz * hz;
        const side = bdx * px + bdz * pz;
        fx -= px * side * 0.018;
        fz -= pz * side * 0.018;
        fx += hx * Math.max(-8, Math.min(8, along)) * 0.004;
        fz += hz * Math.max(-8, Math.min(8, along)) * 0.004;
      } else if (this.shape === 'void') {
        const vdx = x - voidX, vdz = z - voidZ;
        const vd = len(vdx, y - cy, vdz);
        if (vd < 11) {
          const w = (1 - vd / 11) * 0.55;
          fx += (vdx / (vd || 1)) * w;
          fz += (vdz / (vd || 1)) * w;
        }
      } else if (this.shape === 'split' && this.splitGap > 0.4) {
        const side = (x - cx) * sax + (z - cz) * saz >= 0 ? 1 : -1;
        const tx = cx + sax * side * this.splitGap;
        const tz = cz + saz * side * this.splitGap;
        fx += (tx - x) * 0.012;
        fz += (tz - z) * 0.012;
      }

      // faucon
      if (falcon.active) {
        const rx = x - falcon.pos[0], ry = y - falcon.pos[1], rz = z - falcon.pos[2];
        const d = len(rx, ry, rz);
        if (d < p.alarmRadius) {
          const w = (1 - d / p.alarmRadius) * p.fleeForce;
          fx += (rx / d) * w; fy += (ry / d) * w; fz += (rz / d) * w;
          if (this.alarm[i] === 0) {
            this.alarm[i] = ALARM_TIME;
            // côté opposé au faucon
            this.alarmSide[i] = rx * -fwz + rz * fwx >= 0 ? 1 : -1;
          }
        }
      }

      // explosion : droit à l'écart de la trajectoire du faucon, sans s'occuper des voisins
      let burst = this.burst[i];
      if (strike && burst === 0) {
        const rx = x - falcon.pos[0], ry = y - falcon.pos[1], rz = z - falcon.pos[2];
        if (rx * rx + ry * ry + rz * rz < p.flashRadius ** 2) burst = BURST_TIME;
      }
      if (burst > 0) {
        const rx = x - falcon.pos[0], ry = y - falcon.pos[1], rz = z - falcon.pos[2];
        const [ux, uy, uz] = falcon.vel, s = len(ux, uy, uz) || 1;
        const along = (rx * ux + ry * uy + rz * uz) / s;
        const ox = rx - (along * ux) / s, oy = ry - (along * uy) / s, oz = rz - (along * uz) / s;
        const out = len(ox, oy, oz) || 1;
        fx += (ox / out) * p.flashForce - force[i3] * 0.8;
        fy += (oy / out) * p.flashForce - force[i3 + 1] * 0.8;
        fz += (oz / out) * p.flashForce - force[i3 + 2] * 0.8;
        this.burst[i] = burst - dt > 0 ? burst - dt : -REFRACTORY;
      } else if (burst < 0) {
        this.burst[i] = Math.min(0, burst + dt);
      }

      // cordon : rejoindre sa place entre les deux meneurs
      const share = link?.birds.get(i);
      if (share !== undefined) {
        const [a, b] = link.ends;
        const tx = pos[a * 3] + (pos[b * 3] - pos[a * 3]) * share - x;
        const ty = pos[a * 3 + 1] + (pos[b * 3 + 1] - pos[a * 3 + 1]) * share - y;
        const tz = pos[a * 3 + 2] + (pos[b * 3 + 2] - pos[a * 3 + 2]) * share - z;
        const d = len(tx, ty, tz) || 1;
        const w = Math.min(p.cordonForce, d * 0.05);
        fx += (tx / d) * w - force[i3] * 0.7;
        fy += (ty / d) * w - force[i3 + 1] * 0.7;
        fz += (tz / d) * w - force[i3 + 2] * 0.7;
      }

      // pointeur : les oiseaux s'écartent, comme une présence au sol
      if (pointer.active) {
        const rx = x - pointer.pos[0], ry = y - pointer.pos[1], rz = z - pointer.pos[2];
        const d = len(rx, ry, rz) || 1e-3;
        if (d < p.pointerRadius) {
          const w = (1 - d / p.pointerRadius) * p.pointerStrength;
          fx += (rx / d) * w;
          fy += (ry / d) * w * 0.35;
          fz += (rz / d) * w;
        }
      }

      // accélération, décomposée en : avant, latérale (droite), verticale
      let axx = fx / p.mass, ayy = fy / p.mass, azz = fz / p.mass;
      let rx = -fwz, rz = fwx; // droite = avant × haut
      const rl = len(rx, 0, rz) || 1;
      rx /= rl; rz /= rl;
      const lat = axx * rx + azz * rz;

      // le virage passe par le roulis : l'oiseau s'incline puis tourne
      let target = Math.atan2(lat, G);
      const al = this.alarm[i];
      if (al > 0) {
        // zigzag : d'un côté puis de l'autre
        const phase = 1 - al / ALARM_TIME;
        target += this.alarmSide[i] * (phase < 0.5 ? 1 : -1) * 1.1;
        this.alarm[i] = al - dt > 0 ? al - dt : -REFRACTORY;
      } else if (al < 0) {
        this.alarm[i] = Math.min(0, al + dt);
      }
      target = Math.max(-maxRoll, Math.min(maxRoll, target));
      const rate = Math.abs(target) > Math.abs(this.roll[i]) ? p.rollInRate : p.rollOutRate;
      this.roll[i] += (target - this.roll[i]) * Math.min(1, rate * dt);
      const latBank = G * Math.tan(this.roll[i]);

      axx += rx * (latBank - lat);
      azz += rz * (latBank - lat);
      vx += axx * dt;
      vy += ayy * dt;
      vz += azz * dt;

      const ns = len(vx, vy, vz) || 1e-3;
      const minS = 6 * speedScale, maxS = course ? p.travelSpeed + 4 : 16 * speedScale;
      const clamped = Math.max(minS, Math.min(maxS, ns));
      const k = clamped / ns;
      vel[i3] = vx * k;
      vel[i3 + 1] = vy * k;
      vel[i3 + 2] = vz * k;
      pos[i3] = x + vel[i3] * dt;
      pos[i3 + 1] = y + vel[i3 + 1] * dt;
      pos[i3 + 2] = z + vel[i3 + 2] * dt;
      if (ground > 2) {
        const floor = groundAt(pos[i3], pos[i3 + 2]) + 3;
        if (pos[i3 + 1] < floor) {
          pos[i3 + 1] = floor;
          vel[i3 + 1] = Math.max(0, vel[i3 + 1]);
        }
      }

      // Affichage seulement : l'inertie fait déjà tourner la vitesse, l'ajouter au roulis
      // physique ferait tourner l'oiseau deux fois.
      const lean = this.roll[i] + Math.atan((this.spin[i] * clamped) / G);
      this.bank[i] = Math.max(-maxRoll, Math.min(maxRoll, lean));
    }
  }
}
