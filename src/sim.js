// Simulation CPU d'une murmuration. Aucun import de three : testable avec Node.
// Repère : y vers le haut, unités SI.
import { shoreRadius } from './shore.js';
import { groundAt, HILLS } from './terrain.js';

const G = 9.81;
const K = 16; // taille maximale d'une liste de voisins
const ALARM_TIME = 0.9; // durée de la manœuvre de fuite (s)
const REFRACTORY = 2.5; // délai avant de pouvoir être ré-alarmé (s)
// formes chorégraphiées, actives seulement en mode Spectacle (p.spectacle)
const SHAPE_MODES = ['drift', 'ribbon', 'void', 'split'];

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
    this.border = new Float32Array(n); // centralité 0..1 (1 = bord)
    this.alarm = new Float32Array(n); // >0 : en manœuvre ; <0 : réfractaire
    this.alarmSide = new Int8Array(n);
    this.clock = new Float32Array(n);
    this.spin = new Float32Array(n); // inertie de virage : taux de virage propre (rad/s)
    this.spinGain = new Float32Array(n);
    this.waveAge = new Float32Array(n).fill(99); // s depuis le début du coup de roulis
    this.agit = new Float32Array(n); // 0..1, ce que le dessin montre de l'onde
    this.nextWave = 3;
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
    this.time = 0;
    this.roostX = 0;
    this.roostZ = 0;
    this.excursion = null; // { start, angle } : sortie vers les collines en cours
    this.nextTour = params.tourDelay;
    this.tours = 0;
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
    this.head = new Int32Array(this.tableSize);
    this.next = new Int32Array(n);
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

  buildGrid() {
    const { pos, head, next, cell } = this;
    head.fill(-1);
    for (let i = 0; i < this.n; i++) {
      if (this.state[i] !== 0) continue; // le vol ignore ceux qui sont partis se coucher
      const h = this.hash(
        Math.floor(pos[i * 3] / cell),
        Math.floor(pos[i * 3 + 1] / cell),
        Math.floor(pos[i * 3 + 2] / cell),
      );
      next[i] = head[h];
      head[h] = i;
    }
  }

  // Les k plus proches voisins visibles (hors angle mort), par anneaux de cellules.
  findNeighbours(i) {
    const { pos, vel, head, next, cell, bestD, bestI } = this;
    const k = Math.min(this.p.neighbours, K);
    const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
    const vl = Math.hypot(vel[i * 3], vel[i * 3 + 1], vel[i * 3 + 2]) || 1;
    const fx = vel[i * 3] / vl, fy = vel[i * 3 + 1] / vl, fz = vel[i * 3 + 2] / vl;
    const blind = -Math.cos((this.p.blindAngle * Math.PI) / 180);
    const cx = Math.floor(px / cell), cy = Math.floor(py / cell), cz = Math.floor(pz / cell);
    let found = 0;

    for (let ring = 0; ring <= 6; ring++) {
      for (let dx = -ring; dx <= ring; dx++) {
        for (let dy = -ring; dy <= ring; dy++) {
          const onShell = Math.abs(dx) === ring || Math.abs(dy) === ring;
          const step = onShell || ring === 0 ? 1 : 2 * ring;
          for (let dz = -ring; dz <= ring; dz += step) {
            const x = cx + dx, y = cy + dy, z = cz + dz;
            for (let j = head[this.hash(x, y, z)]; j >= 0; j = next[j]) {
              if (j === i) continue;
              // ignore les collisions de hachage (sinon doublons)
              if (Math.floor(pos[j * 3] / cell) !== x || Math.floor(pos[j * 3 + 1] / cell) !== y ||
                  Math.floor(pos[j * 3 + 2] / cell) !== z) continue;
              const rx = pos[j * 3] - px, ry = pos[j * 3 + 1] - py, rz = pos[j * 3 + 2] - pz;
              const d2 = rx * rx + ry * ry + rz * rz;
              if (found === k && d2 >= bestD[k - 1]) continue;
              if (d2 > 0.04 && (rx * fx + ry * fy + rz * fz) / Math.sqrt(d2) < blind) continue;
              let m = found < k ? found++ : k - 1;
              while (m > 0 && bestD[m - 1] > d2) {
                bestD[m] = bestD[m - 1];
                bestI[m] = bestI[m - 1];
                m--;
              }
              bestD[m] = d2;
              bestI[m] = j;
            }
          }
        }
      }
      // tout ce qui reste est à plus de ring * cell
      if (found === k && bestD[k - 1] <= (ring * cell) ** 2) break;
    }

    for (let m = 0; m < found; m++) this.nb[i * K + m] = bestI[m];
    this.nbCount[i] = found;
  }

  react(i) {
    this.findNeighbours(i);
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
      const d = Math.hypot(rx, ry, rz) || 1e-3;
      if (d < p.separationRadius) {
        const e = d <= p.hardRadius ? 1 : Math.exp(-(((d - p.hardRadius) / p.sigma) ** 2));
        sx -= (rx / d) * e;
        sy -= (ry / d) * e;
        sz -= (rz / d) * e;
      }
      const s = Math.hypot(vel[j * 3], vel[j * 3 + 1], vel[j * 3 + 2]) || 1;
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

    const sep = p.separationWeight * p.separationGain;
    const noise = p.noiseWeight * p.noiseGain;
    let fx = 0, fy = 0, fz = 0;
    if (count > 0) {
      const inv = 1 / count;
      const centrality = Math.hypot(ux, uy, uz) * inv;
      this.border[i] = centrality;
      // moins de cohésion à l'intérieur du vol, pleine au bord
      const coh = centrality > p.criticalCentrality ? centrality : centrality * 0.28;
      const cl = Math.hypot(cx, cy, cz) || 1;
      const al = Math.hypot(ax, ay, az) || 1;
      fx = sep * sx * inv + p.cohesionWeight * coh * (cx / cl);
      fy = sep * sy * inv + p.cohesionWeight * coh * p.flatten * (cy / cl);
      fz = sep * sz * inv + p.cohesionWeight * coh * (cz / cl);
      const s = Math.hypot(vel[i * 3], vel[i * 3 + 1], vel[i * 3 + 2]) || 1;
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
    for (let i = 0; i < this.n; i++) {
      if (this.state[i] === 2) continue;
      x += this.pos[i * 3];
      y += this.pos[i * 3 + 1];
      z += this.pos[i * 3 + 2];
      count++;
    }
    if (count) return [x / count, y / count, z / count];
    const a = this.roost.angle, r = shoreRadius(a) - 12;
    return [Math.cos(a) * r, 20, Math.sin(a) * r]; // un peu haut : le ciel reste dans le cadre
  }

  // Le soir venu, le vol se vide par paquets vers un coin de la roselière, côté le plus proche.
  startRoost() {
    if (this.roost) return;
    const [x, , z] = this.centroid();
    this.roost = { angle: Math.hypot(x, z) > 5 ? Math.atan2(z, x) : -Math.PI / 2, next: 0, batches: 0 };
    this.falcon.active = false;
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

  // Excursion : le vol reçoit un cap commun vers une colline, la dépasse, puis rentre au lac.
  // Le même cap pour tous : un rappel propre à chaque oiseau couperait le vol en deux.
  startTour() {
    if (this.roost || this.excursion || !this.p.tourPeriod) return;
    // la première vers la colline la plus proche du vol, puis de proche en proche autour du lac
    if (!this.tours) {
      const [x, , z] = this.centroid();
      const here = Math.atan2(z, x);
      const gap = ([a]) => Math.abs(Math.atan2(Math.sin(a - here), Math.cos(a - here)));
      this.tourHill = HILLS.indexOf(HILLS.reduce((best, hill) => (gap(hill) < gap(best) ? hill : best)));
    } else {
      this.tourHill = (this.tourHill + 2) % HILLS.length;
    }
    this.tours++;
    const [angle, radius] = HILLS[this.tourHill];
    const reach = radius + this.p.tourBeyond; // viser au-delà de la crête pour la franchir
    this.excursion = { start: this.time, back: false, x: Math.cos(angle) * reach, z: Math.sin(angle) * reach };
    this.nextTour = this.time + this.p.tourPeriod;
  }

  // cap de l'excursion en cours, depuis le centre du vol ; null sinon
  steerTour(cx, cz) {
    if (this.time >= this.nextTour && !this.falcon.active) this.startTour();
    const trip = this.excursion;
    if (!trip) return null;
    const age = this.time - trip.start;
    if (!trip.back && (Math.hypot(trip.x - cx, trip.z - cz) < 60 || age > this.p.tourDuration * 0.55)) trip.back = true;
    const dx = (trip.back ? this.roostX : trip.x) - cx;
    const dz = (trip.back ? this.roostZ : trip.z) - cz;
    const d = Math.hypot(dx, dz) || 1;
    if (this.roost || (trip.back && (d < 60 || age > this.p.tourDuration))) {
      this.excursion = null;
      return null;
    }
    // le cap demandé ne s'écarte que peu de la route actuelle : le vol tourne d'un seul bloc
    const heading = Math.atan2(this.meanVz, this.meanVx);
    const want = Math.atan2(dz, dx);
    let turn = Math.atan2(Math.sin(want - heading), Math.cos(want - heading));
    if (Math.abs(turn) > 2.4) turn = Math.abs(turn); // demi-tour : tout le monde du même côté
    const course = heading + Math.max(-0.7, Math.min(0.7, turn));
    return [Math.cos(course), Math.sin(course)];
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
    if (this.roost) return; // à la tombée du soir, plus de chasse
    const c = this.centroid();
    const f = this.falcon;
    const a = this.rand() * Math.PI * 2;
    // il arrive déjà haut : le premier piqué suit aussitôt
    f.pos = [c[0] + Math.cos(a) * 40, c[1] + this.p.falconHeight + 5, c[2] + Math.sin(a) * 40];
    f.vel = [-Math.cos(a) * 20, 0, -Math.sin(a) * 20];
    f.t = this.p.huntTime;
    // le vol a besoin de se reformer autour du dortoir avant la prochaine excursion
    this.nextTour = Math.max(this.nextTour, this.time + this.p.huntTime + 90);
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
    for (let k = 0; k < 40; k++) {
      const i = Math.floor(this.rand() * this.n);
      const d = Math.hypot(this.pos[i * 3] - f.pos[0], this.pos[i * 3 + 1] - f.pos[1], this.pos[i * 3 + 2] - f.pos[2]);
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
    const to = [0, 1, 2].map((k) => this.pos[i * 3 + k] - f.pos[k]);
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
      want = to.map((v, k) => v + this.vel[i * 3 + k] * lead);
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
      const x = vel[i * 3], z = vel[i * 3 + 2], l = Math.hypot(x, z) || 1;
      for (let m = 0; m < this.nbCount[i]; m++) {
        const j = nb[i * K + m];
        const xj = vel[j * 3], zj = vel[j * 3 + 2];
        const sin = (x * zj - z * xj) / (l * (Math.hypot(xj, zj) || 1)); // sin(φj − φi)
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

  step(dt) {
    if (this.p.waveSpeed > 0) this.turnInertia(dt);
    else this.spin.fill(0);
    const { n, pos, vel, p, force, falcon } = this;
    this.time += dt;
    this.stepFalcon(dt);
    this.stepWaves(dt);
    this.stepRoost(dt);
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

    let cx = 0, cy = 0, cz = 0, mvx = 0, mvz = 0;
    const state = this.state;
    for (let i = 0; i < n; i++) {
      if (state[i] !== 0) continue;
      cx += pos[i * 3];
      cy += pos[i * 3 + 1];
      cz += pos[i * 3 + 2];
      mvx += vel[i * 3];
      mvz += vel[i * 3 + 2];
    }
    const count = this.flying || 1;
    cx /= count; cy /= count; cz /= count;
    this.meanVx = mvx / count;
    this.meanVz = mvz / count;
    const course = this.steerTour(cx, cz);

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
      const speed = Math.hypot(vx, vy, vz) || 1e-3;
      const fwx = vx / speed, fwy = vy / speed, fwz = vz / speed;

      let fx = force[i3], fy = force[i3 + 1], fz = force[i3 + 2];

      // retour à la vitesse de croisière
      const cruise = this.cruise[i] * speedScale;
      const sc = (p.mass / p.speedTau) * (cruise - speed);
      fx += sc * fwx; fy += sc * fwy; fz += sc * fwz;

      // vent : dérive lente, plus sensible en altitude
      const windGain = 0.55 + Math.min(1, y / 80) * 0.45;
      fx += wx * windGain;
      fz += wz * windGain;

      // dortoir mobile : hors du rayon, force latérale qui fait virer vers le centre
      const dx = x - this.roostX, dz = z - this.roostZ;
      const hr = Math.hypot(dx, dz);
      if (course) {
        const side = course[1] * fwx - course[0] * fwz; // >0 : le cap est à droite
        const ahead = course[0] * fwx + course[1] * fwz;
        const turn = p.tourForce * (ahead > 0 ? side : Math.sign(side) || 1) * 1.4;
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
      fy -= p.roostV * Math.max(-1, Math.min(1, (y - height) / 25));
      if (ground > 2 && y - ground < 22) fy += 0.6 * Math.min(1.3, 1 - (y - ground) / 22);
      fy -= vy * p.mass * 1.35; // vol quasi horizontal

      // enveloppe douce, plus lâche pour laisser rubans et scissions
      const bdx = x - cx, bdy = y - cy, bdz = z - cz;
      const bd = Math.hypot(bdx, bdy, bdz);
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
        const vd = Math.hypot(vdx, y - cy, vdz);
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
        const d = Math.hypot(rx, ry, rz);
        if (d < p.alarmRadius) {
          const w = (1 - d / p.alarmRadius) * 3;
          fx += (rx / d) * w; fy += (ry / d) * w; fz += (rz / d) * w;
          if (this.alarm[i] === 0) {
            this.alarm[i] = ALARM_TIME;
            // côté opposé au faucon
            this.alarmSide[i] = rx * -fwz + rz * fwx >= 0 ? 1 : -1;
          }
        }
      }

      // pointeur : les oiseaux s'écartent, comme une présence au sol
      if (pointer.active) {
        const rx = x - pointer.pos[0], ry = y - pointer.pos[1], rz = z - pointer.pos[2];
        const d = Math.hypot(rx, ry, rz) || 1e-3;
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
      const rl = Math.hypot(rx, rz) || 1;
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

      const ns = Math.hypot(vx, vy, vz) || 1e-3;
      const minS = 6 * speedScale, maxS = 16 * speedScale;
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
