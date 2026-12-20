// Découpage : chaque vue a son scénario, avec son point de vue propre. Grammaire de documentaire
// animalier : contre-jour face au couchant, focales longues pour densifier le vol, grands angles
// pour y entrer, vol au tiers supérieur, coupes motivées (faucon, coucher, étapes de la journée).
import * as THREE from 'three';
import { groundAt, FIELDS } from './terrain.js';
import { shoreRadius } from './shore.js';
import { SUN_DIR } from './world.js';
import { canopyAt } from './vegetation.js';

const UP = new THREE.Vector3(0, 1, 0);
const clamp = THREE.MathUtils.clamp;
const smooth = (t) => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c); };
const deg = THREE.MathUtils.radToDeg, rad = THREE.MathUtils.degToRad;

// par vue puis par contexte : [plan, durée en secondes] ; un contexte absent reprend « calme »
const SCENARIOS = {
  // le montage complet : tout est permis
  cinema: {
    calme: [['ouverture', 13], ['longue', 12], ['travelling', 10], ['dedans', 9], ['zenith', 10], ['passage', 10], ['reflet', 11], ['spirale', 12]],
    faucon: [['traque', 6], ['attaque', 5], ['panique', 6], ['traque', 5]],
    coucher: [['coucher', 14], ['longue', 9], ['plongeon', 11]],
    aube: [['depart', 12], ['travelling', 9], ['longue', 10]],
    aller: [['travelling', 10], ['dedans', 8], ['survol', 11], ['passage', 10]],
    champs: [['pose', 20], ['herbe', 9], ['champ', 11], ['herbe', 8], ['survol', 9]],
    retour: [['envol', 12], ['travelling', 9], ['passage', 10], ['survol', 10], ['longue', 10]],
    soir: [['longue', 11], ['travelling', 9], ['ouverture', 12], ['zenith', 9], ['reflet', 11]],
  },
  // un observateur à pied : la caméra ne quitte jamais le sol
  sol: {
    calme: [['guet', 16], ['jumelles', 11], ['reflet', 12], ['zenith', 11], ['ouverture', 13]],
    faucon: [['guet', 7], ['jumelles', 6], ['zenith', 6]],
    coucher: [['coucher', 15], ['plongeon', 12], ['reflet', 10]],
    aube: [['depart', 14], ['guet', 12]],
    champs: [['pose', 20], ['herbe', 11], ['champ', 13]],
    retour: [['envol', 14], ['guet', 12], ['jumelles', 10]],
  },
  // parmi les oiseaux
  proche: {
    calme: [['arriere', 13], ['travelling', 11], ['face', 9], ['dedans', 9], ['dessous', 10]],
    faucon: [['arriere', 7], ['face', 5], ['dessous', 6]],
    coucher: [['arriere', 11], ['travelling', 9], ['plongeon', 11]],
    champs: [['pose', 20], ['herbe', 12], ['champ', 10]],
    retour: [['envol', 12], ['arriere', 9], ['travelling', 10], ['face', 9]],
  },
  // la forme du vol sur le paysage
  dessus: {
    calme: [['aplomb', 14], ['oblique', 12], ['remontee', 12], ['spirale', 13]],
    faucon: [['aplomb', 8], ['oblique', 7]],
    champs: [['aplomb', 12], ['champ', 10]],
  },
  // le prédateur ; sans chasse en cours, on suit sa proie
  faucon: {
    calme: [['arriere', 10], ['travelling', 9]],
    faucon: [['epaule', 8], ['traque', 5], ['epaule', 6], ['attaque', 4], ['serre', 5]],
  },
};
const FALCON_SHOTS = new Set(['epaule', 'traque', 'attaque', 'serre']);

export const contextOf = (state) => (state.falcon.active ? 'faucon' : state.roost.on ? 'coucher' : state.day || 'calme');

export function createMontage({ still = false } = {}) {
  let view = 'cinema', context = '', index = 0, age = 0, name = '', length = 10, side = 1, count = 0;
  const base = new THREE.Vector3(), aim = new THREE.Vector3(), velocity = new THREE.Vector3(1, 0, 0);
  const toSun = new THREE.Vector3(), across = new THREE.Vector3(), ahead = new THREE.Vector3();
  const look = new THREE.Vector3(), lookSpeed = new THREE.Vector3(), want = new THREE.Vector3();

  const above = (point, height) => { point.y = Math.max(point.y, groundAt(point.x, point.z) + height); return point; };
  // point défini par rapport à l'axe du couchant : back = dos au soleil couchant, side = sur le côté
  const fromSun = (out, centre, back, lateral, y) => out.copy(centre)
    .addScaledVector(toSun, -back).addScaledVector(across, lateral).setY(y);

  // remonte la caméra juste assez pour qu'aucune colline ne cache le sujet (sans à-coups)
  function clearSight(pos, subject) {
    for (let k = 1; k < 9; k++) {
      const t = k / 10;
      const ground = groundAt(pos.x + (subject.x - pos.x) * t, pos.z + (subject.z - pos.z) * t) + 4;
      pos.y = Math.max(pos.y, (ground - subject.y * t) / (1 - t));
    }
  }

  // focale qui fait tenir un sujet de ce rayon sur cette part de la hauteur d'image
  const lens = (distance, radius, fill, min, max) => clamp(2 * deg(Math.atan(radius / (distance * fill))), min, max);
  // vise sous le sujet pour le placer au tiers supérieur
  const third = (target, pos, fov, amount = 1) => {
    target.y -= Math.tan(rad(fov) / 6) * pos.distanceTo(target) * amount;
    return target;
  };

  function cut(ctx) {
    const sequence = SCENARIOS[view][context] || SCENARIOS[view].calme;
    // l'envol n'a lieu qu'une fois : au tour suivant du découpage on le saute
    if (index >= sequence.length && sequence[index % sequence.length][0] === 'envol') index++;
    const [next, duration] = sequence[index % sequence.length];
    index++;
    count++;
    name = next;
    length = duration;
    age = 0;
    side = count % 2 ? 1 : -1;
    base.copy(ctx.focus);
    look.copy(ctx.focus);
    lookSpeed.set(0, 0, 0);
    ahead.copy(velocity);
    toSun.set(SUN_DIR.x, 0, SUN_DIR.z).normalize();
    across.crossVectors(toSun, UP).multiplyScalar(side);
  }

  // cap du faucon vu par la caméra : à vitesse de rotation limitée, sinon elle fouette autour
  // de lui quand il bascule au sommet d'un piqué
  let bearing = 0, slope = 0;
  function steer(dt, falcon, fresh) {
    const [x, y, z] = falcon.vel;
    const wanted = Math.atan2(z, x), climb = y / (Math.hypot(x, y, z) || 1);
    if (fresh) { bearing = wanted; slope = climb; return; }
    const off = Math.atan2(Math.sin(wanted - bearing), Math.cos(wanted - bearing));
    bearing += clamp(off, -1.5 * dt, 1.5 * dt); // rad/s
    slope += (climb - slope) * (1 - Math.exp(-dt * 3));
  }
  const heading = (out) => out.set(Math.cos(bearing), 0, Math.sin(bearing));

  const fieldNear = (p) => FIELDS.reduce((best, f) => (
    Math.hypot(p.x - f[0], p.z - f[1]) < Math.hypot(p.x - best[0], p.z - best[1]) ? f : best));

  // chaque plan écrit goal.pos, goal.target et goal.fov
  const SHOTS = {
    // grue : on part des roseaux et on s'élève, le vol apparaît au-dessus
    ouverture({ focus, spread }, goal, t) {
      fromSun(goal.pos, base, 135 - t * 22, 30, 1.4 + smooth(t) * 16);
      above(goal.pos, 1.4);
      goal.fov = 40 - t * 6;
      goal.target.copy(focus);
      goal.target.y = THREE.MathUtils.lerp(Math.max(3, focus.y * 0.22), focus.y - spread * 0.2, smooth(t * 1.25));
    },
    // téléobjectif lointain : le vol comprimé en une seule masse sur le couchant
    longue({ focus, spread }, goal, t) {
      fromSun(goal.pos, base, 290 - t * 25, -40 + t * 55, 5);
      above(goal.pos, 18); // au-dessus des arbres
      goal.fov = lens(goal.pos.distanceTo(focus), spread, 0.55, 13, 30);
      third(goal.target.copy(focus), goal.pos, goal.fov, 0.7);
    },
    // travelling parallèle, de l'arrière vers l'avant, avec de l'air devant le vol
    travelling({ focus, spread }, goal, t) {
      const angle = Math.atan2(velocity.z, velocity.x) + side * (2.15 - smooth(t) * 1.1);
      const r = spread * 1.5 + 28;
      goal.pos.set(focus.x + Math.cos(angle) * r, focus.y - 4 + t * 7, focus.z + Math.sin(angle) * r);
      above(goal.pos, 4);
      goal.fov = lens(r, spread, 0.8, 30, 46);
      goal.target.copy(focus).addScaledVector(velocity, spread * 0.3);
    },
    // à l'intérieur du vol, un peu plus lent que lui : les oiseaux nous doublent
    dedans({ focus, spread }, goal, t) {
      across.crossVectors(velocity, UP).normalize();
      goal.pos.copy(focus)
        .addScaledVector(velocity, spread * (0.45 - t * 0.8))
        .addScaledVector(across, side * spread * 0.22);
      goal.pos.y += -2 + t * 3;
      goal.fov = 74;
      goal.target.copy(goal.pos).addScaledVector(velocity, 30).addScaledVector(across, -side * 6 * t);
      goal.target.y += 2;
    },
    // à la verticale sous le vol, qui tourne lentement dans le cadre
    zenith({ focus, spread }, goal, t) {
      const angle = count + side * t * 0.9;
      goal.pos.set(focus.x + Math.cos(angle) * 14, 0, focus.z + Math.sin(angle) * 14);
      above(goal.pos, 2);
      goal.fov = lens(focus.y - goal.pos.y, spread, 0.75, 50, 76);
      goal.target.copy(focus);
    },
    // posée devant le vol : il arrive, emplit l'image, passe au-dessus
    passage({ focus }, goal, t) {
      goal.pos.copy(base).addScaledVector(ahead, 75);
      goal.pos.addScaledVector(across.crossVectors(ahead, UP).normalize(), side * 16);
      goal.pos.y = Math.max(groundAt(goal.pos.x, goal.pos.z) + 2.5, base.y - 30);
      goal.fov = 34 + smooth(t) * 30;
      goal.target.copy(focus);
    },
    // au ras de l'eau, grand angle : le ciel occupe presque tout
    reflet({ focus, spread }, goal, t) {
      fromSun(goal.pos, base, 95, 45 - t * 40, 0.9);
      above(goal.pos, 0.9);
      goal.fov = lens(goal.pos.distanceTo(focus), spread, 0.55, 46, 66);
      third(goal.target.copy(focus), goal.pos, goal.fov, 1.5);
    },
    // descente en spirale au-dessus du vol, vers sa hauteur
    spirale({ focus, spread }, goal, t) {
      const angle = count * 2 + side * t * 1.6;
      const r = spread * 1.2 + 45 - t * 20;
      goal.pos.set(focus.x + Math.cos(angle) * r, focus.y + 85 - smooth(t) * 65, focus.z + Math.sin(angle) * r);
      goal.fov = 42;
      goal.target.copy(focus);
    },
    // derrière et au-dessus : le paysage défile sous le vol
    survol({ focus, spread }, goal, t) {
      across.crossVectors(velocity, UP).normalize();
      goal.pos.copy(focus)
        .addScaledVector(velocity, -(spread + 55 - t * 25))
        .addScaledVector(across, side * 18);
      goal.pos.y += 34 - t * 16;
      above(goal.pos, 8);
      goal.fov = 52;
      goal.target.copy(focus).addScaledVector(velocity, 40);
      goal.target.y -= 10;
    },
    // l'aube : dans les roseaux, la vague jaillit au-dessus de nous
    depart({ focus, spread }, goal, t) {
      fromSun(goal.pos, base, 46, 20, 1.8);
      above(goal.pos, 1.8);
      goal.fov = lens(goal.pos.distanceTo(focus), spread, 0.6, 36, 66);
      third(goal.target.copy(focus), goal.pos, goal.fov, 1 - t * 0.5);
    },
    // la pose : depuis le fond du champ, on les voit arriver, descendre et toucher l'herbe
    pose({ focus, spread }, goal) {
      const [fx, fz] = fieldNear(focus);
      want.set(fx, 0, fz).normalize(); // le vol arrive du lac
      across.crossVectors(want, UP).multiplyScalar(side);
      goal.pos.set(fx, 0, fz).addScaledVector(want, 45).addScaledVector(across, 14);
      above(goal.pos, 3);
      const ground = groundAt(fx, fz);
      goal.target.copy(focus);
      goal.target.y = ground + Math.max(0, focus.y - ground) * 0.55; // le sol reste dans le cadre
      goal.fov = lens(goal.pos.distanceTo(focus), spread, 0.6, 34, 52);
    },
    // l'envol : au ras du champ côté lac, ils se lèvent et nous passent au-dessus
    envol({ focus, spread }, goal) {
      const [fx, fz] = fieldNear(base);
      want.set(fx, 0, fz).normalize(); // ils repartent vers le lac
      across.crossVectors(want, UP).multiplyScalar(side);
      goal.pos.set(fx, 0, fz).addScaledVector(want, -48).addScaledVector(across, 16);
      above(goal.pos, 1.5);
      const ground = groundAt(fx, fz);
      goal.target.copy(focus);
      goal.target.y = ground + Math.max(2, (focus.y - ground) * 0.8);
      goal.fov = lens(goal.pos.distanceTo(focus), spread, 0.6, 40, 62);
    },
    // au champ, à hauteur d'oiseau, longue focale
    herbe({ focus }, goal, t) {
      const [fx, fz] = fieldNear(focus);
      want.set(fx, 0, fz).normalize();
      across.crossVectors(want, UP).multiplyScalar(side);
      goal.pos.copy(base).addScaledVector(want, 18).addScaledVector(across, t * 6);
      goal.pos.y = groundAt(goal.pos.x, goal.pos.z) + 0.8;
      goal.fov = 24 - t * 3;
      goal.target.copy(focus);
      goal.target.y = groundAt(focus.x, focus.z) + 0.6;
    },
    // le champ entier, en lente élévation ; la pâture est sans arbres, on y reste
    champ({ focus }, goal, t) {
      const [fx, fz] = fieldNear(focus);
      goal.pos.set(fx + Math.cos(count * 2) * 55, 0, fz + Math.sin(count * 2) * 55);
      goal.pos.y = groundAt(goal.pos.x, goal.pos.z) + 3 + smooth(t) * 14;
      goal.fov = 40;
      goal.target.copy(focus);
    },
    // faucon au téléobjectif, de trois quarts au-dessus pour voir ses ailes
    traque({ state }, goal, t) {
      const f = state.falcon;
      heading(want);
      across.crossVectors(want, UP).multiplyScalar(side);
      goal.target.fromArray(f.pos);
      goal.pos.copy(goal.target).addScaledVector(across, 11).addScaledVector(want, -9 + t * 8);
      goal.pos.y += 8 - t * 3;
      above(goal.pos, 3);
      goal.fov = 27;
    },
    // il fonce vers la caméra
    attaque({ state }, goal, t) {
      const f = state.falcon;
      goal.target.fromArray(f.pos);
      heading(want).multiplyScalar(Math.sqrt(1 - slope * slope)).y = slope;
      across.crossVectors(want, UP).normalize();
      goal.pos.copy(goal.target).addScaledVector(want, 9 - t * 3).addScaledVector(across, side * (7 - t * 2));
      goal.pos.y += 3.5;
      above(goal.pos, 3);
      goal.fov = 28;
    },
    // plan large : le vol se déchire autour du prédateur
    panique({ focus, spread }, goal, t) {
      fromSun(goal.pos, base, 150 - t * 30, 55, 8);
      above(goal.pos, 20); // au-dessus des arbres
      goal.fov = lens(goal.pos.distanceTo(focus), spread, 0.65, 22, 46);
      third(goal.target.copy(focus), goal.pos, goal.fov, 0.6);
    },
    // le soir, depuis le large : le vol, l'eau, et la roselière où il va tomber
    coucher({ focus, spread, state }, goal, t) {
      const a = state.roost.angle ?? 0, r = shoreRadius(a) - 185 + t * 30;
      goal.pos.set(Math.cos(a + side * 0.12) * r, 2 + t * 3, Math.sin(a + side * 0.12) * r);
      goal.target.copy(focus);
      goal.target.y = Math.max(8, focus.y * 0.55);
      goal.fov = lens(goal.pos.distanceTo(focus), Math.max(spread, focus.y * 0.75), 0.75, 32, 66);
    },
    // le long de la berge : l'entonnoir qui se vide dans les roseaux
    plongeon({ state }, goal, t) {
      const a = state.roost.angle ?? 0, shore = shoreRadius(a);
      const off = a + side * (0.55 - t * 0.12);
      goal.pos.set(Math.cos(off) * (shore - 55), 6, Math.sin(off) * (shore - 55));
      goal.target.set(Math.cos(a) * (shore - 14), 16 - t * 8, Math.sin(a) * (shore - 14));
      goal.fov = 44;
    },
  };

  // le guetteur se tient sur l'eau peu profonde quand il le peut : aucun arbre devant lui
  const stand = (pos) => {
    const r = Math.hypot(pos.x, pos.z);
    if (Math.hypot(base.x, base.z) < 200 && r > 140) pos.multiplyScalar(140 / r);
    pos.y = Math.max(0, groundAt(pos.x, pos.z)) + 3.2;
    return pos;
  };

  Object.assign(SHOTS, {
    // le guetteur : debout sur la berge, dos à l'ombre, il suit le vol des yeux
    guet({ focus, spread }, goal) {
      fromSun(goal.pos, base, 110, 40, 0);
      stand(goal.pos);
      goal.fov = lens(goal.pos.distanceTo(focus), spread, 0.55, 36, 62);
      third(goal.target.copy(focus), goal.pos, goal.fov, 0.8);
    },
    // aux jumelles : une partie du vol, qu'on fouille lentement
    jumelles({ focus, spread }, goal, t) {
      fromSun(goal.pos, base, 130, -65, 0);
      stand(goal.pos);
      goal.fov = lens(goal.pos.distanceTo(focus), spread * 0.6, 0.8, 14, 30);
      goal.target.copy(focus).addScaledVector(velocity, spread * (0.5 - t));
    },
    // trois quarts arrière, on vole avec eux
    arriere({ focus, spread }, goal, t) {
      const angle = Math.atan2(velocity.z, velocity.x) + Math.PI - side * (0.75 - t * 0.3);
      const r = spread * 0.9 + 18;
      goal.pos.set(focus.x + Math.cos(angle) * r, focus.y + 3 + r * 0.1, focus.z + Math.sin(angle) * r);
      above(goal.pos, 4);
      goal.fov = 48;
      goal.target.copy(focus);
    },
    // devant eux, à reculons
    face({ focus, spread }, goal, t) {
      across.crossVectors(velocity, UP).normalize();
      goal.pos.copy(focus)
        .addScaledVector(velocity, spread * 1.3 + 36 - t * 14)
        .addScaledVector(across, side * 10);
      goal.pos.y -= 3;
      above(goal.pos, 3);
      goal.fov = lens(goal.pos.distanceTo(focus), spread, 0.75, 30, 55);
      goal.target.copy(focus);
    },
    // sous le vol, les silhouettes contre le ciel
    dessous({ focus, spread }, goal, t) {
      across.crossVectors(velocity, UP).normalize();
      goal.pos.copy(focus)
        .addScaledVector(across, side * (spread * 0.5 + 8))
        .addScaledVector(velocity, spread * (0.3 - t * 0.6));
      goal.pos.y -= spread * 0.8 + 12;
      above(goal.pos, 2);
      goal.fov = lens(goal.pos.distanceTo(focus), spread, 0.7, 42, 72);
      goal.target.copy(focus);
    },
    // à la verticale, le paysage tourne sous le vol
    aplomb({ focus, spread }, goal, t) {
      const h = clamp(spread * 2.4 + 34, 70, 220), angle = count + side * t * 0.6;
      goal.pos.set(focus.x + Math.cos(angle) * h * 0.14, focus.y + h, focus.z + Math.sin(angle) * h * 0.14);
      goal.fov = 44;
      goal.target.copy(focus);
    },
    // en oblique face au couchant : le lac renvoie la lumière sous les oiseaux
    oblique({ focus, spread }, goal, t) {
      fromSun(goal.pos, focus, spread * 2 + 85 - t * 20, side * (t - 0.5) * 30, focus.y + spread + 35);
      goal.fov = 42;
      goal.target.copy(focus);
    },
    // grue : on quitte la hauteur du vol, sa forme se révèle
    remontee({ focus, spread }, goal, t) {
      across.crossVectors(velocity, UP).normalize();
      goal.pos.copy(focus).addScaledVector(across, side * (spread * 1.4 + 32));
      goal.pos.y += 6 + smooth(t) * (spread * 2 + 70);
      above(goal.pos, 6);
      goal.fov = 46;
      goal.target.copy(focus);
    },
    // à l'épaule du faucon ; en piqué la caméra passe au-dessus, le champ s'ouvre avec la vitesse
    epaule({ state }, goal) {
      const s = Math.hypot(...state.falcon.vel);
      heading(want);
      across.crossVectors(want, UP).multiplyScalar(side);
      goal.target.fromArray(state.falcon.pos);
      // de trois quarts : dans l'axe de la queue il ne serait qu'un point
      goal.pos.copy(goal.target).addScaledVector(want, -8).addScaledVector(across, 6);
      goal.pos.y += 4 - slope * 4;
      above(goal.pos, 3);
      goal.fov = 32 + clamp((s - 20) * 0.5, 0, 10);
    },
    // téléobjectif de profil, à sa hauteur
    serre({ state }, goal, t) {
      const f = state.falcon;
      heading(want);
      across.crossVectors(want, UP).multiplyScalar(side);
      goal.target.fromArray(f.pos);
      goal.pos.copy(goal.target).addScaledVector(across, 20).addScaledVector(want, 6 - t * 12);
      goal.pos.y += 1;
      above(goal.pos, 3);
      goal.fov = 19;
    },
  });

  // ces plans suivent leur sujet à l'image près ; les autres avec un léger retard d'opérateur
  const TIGHT = new Set(['dedans', 'face', 'epaule', 'traque', 'attaque', 'serre', 'ouverture', 'plongeon', 'survol', 'pose', 'envol']);

  // plans tournés de loin ou d'en bas : à la coupe on cherche une trouée entre les arbres,
  // en tournant autour du sujet, et à défaut on monte juste au-dessus des cimes
  const FROM_AFAR = new Set(['guet', 'jumelles', 'reflet', 'ouverture', 'depart', 'longue', 'panique', 'zenith']);
  const probe = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 48 };
  let turn = 0, lift = 0;
  const swing = (goal, angle) => goal.pos.sub(goal.target).applyAxisAngle(UP, angle).add(goal.target);

  // de combien monter pour que ni la caméra ni son regard proche ne soient dans un feuillage
  function hidden(pos, target) {
    const length = pos.distanceTo(target);
    let need = 0;
    for (let d = 0; d < Math.min(70, length * 0.8); d += 2.5) {
      const f = d / length;
      const top = canopyAt(pos.x + (target.x - pos.x) * f, pos.z + (target.z - pos.z) * f);
      if (top) need = Math.max(need, (top + 1 - target.y * f) / (1 - f) - pos.y);
    }
    return need;
  }

  function findGap(ctx) {
    turn = 0;
    lift = 0;
    if (!FROM_AFAR.has(name)) return;
    let best = Infinity;
    for (const angle of [0, 0.15, -0.15, 0.35, -0.35, 0.6, -0.6, 0.9, -0.9]) {
      let need = 0;
      for (const t of [0, 0.5, 1]) {
        SHOTS[name](ctx, probe, t);
        swing(probe, angle);
        const edge = rad(probe.fov) * 0.5;
        for (const side of [0, edge, -edge]) {
          look.copy(probe.target).sub(probe.pos).applyAxisAngle(UP, side).add(probe.pos);
          need = Math.max(need, hidden(probe.pos, look));
        }
      }
      if (need < best) { best = need; turn = angle; lift = need; }
      if (need <= 0) break;
    }
  }

  return {
    get shot() { return name; },
    reset(next) { view = next; context = ''; name = ''; },
    // passe au plan suivant sans attendre
    skip() { age = length; },
    // renvoie vrai à la première image d'un nouveau plan
    update(dt, ctx, goal) {
      const { state } = ctx;
      const [vx, , vz] = state.meanVelocity;
      if (Math.hypot(vx, vz) > 0.5) velocity.lerp(want.set(vx, 0, vz).normalize(), 1 - Math.exp(-dt * 0.8)).normalize();

      const next = contextOf(state);
      let fresh = false;
      // un nouveau contexte coupe vite, sauf pour laisser finir une image à peine posée
      if (!name || (next !== context && (age > 2.5 || next === 'faucon' || next === 'aube'))) {
        context = next;
        index = 0;
        cut(ctx);
        fresh = true;
      } else if (age >= length || (!state.falcon.active && FALCON_SHOTS.has(name))) {
        cut(ctx);
        fresh = true;
      }
      if (!still) age += dt;
      steer(dt, state.falcon, fresh);
      const t = clamp(age / length, 0, 1);
      if (fresh) {
        findGap(ctx);
        look.copy(ctx.focus);
      }
      SHOTS[name](ctx, goal, t);
      if (turn) swing(goal, turn);
      goal.pos.y += lift;

      if (!TIGHT.has(name)) {
        aim.copy(goal.target);
        if (fresh) look.copy(aim);
        const k = 3.2;
        lookSpeed.addScaledVector(want.copy(aim).sub(look).multiplyScalar(k * k).addScaledVector(lookSpeed, -2 * k), Math.min(dt, 0.05));
        look.addScaledVector(lookSpeed, Math.min(dt, 0.05));
        goal.target.copy(look);
        if (!['herbe', 'champ'].includes(name)) clearSight(goal.pos, ctx.focus);
      }
      return fresh;
    },
  };
}
