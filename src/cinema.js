// Montage de la vue Cinéma : une grammaire de documentaire animalier.
// Contre-jour face au couchant, focales longues pour densifier le vol, grands angles pour y entrer,
// horizon bas et vol au tiers supérieur, coupes motivées (faucon, coucher, étapes de la journée).
import * as THREE from 'three';
import { groundAt } from './terrain.js';
import { shoreRadius } from './shore.js';
import { SUN_DIR } from './world.js';

const UP = new THREE.Vector3(0, 1, 0);
const clamp = THREE.MathUtils.clamp;
const smooth = (t) => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c); };
const deg = THREE.MathUtils.radToDeg, rad = THREE.MathUtils.degToRad;

// chaque contexte a son découpage : [plan, durée en secondes]
const SEQUENCES = {
  calme: [['ouverture', 13], ['longue', 12], ['travelling', 10], ['dedans', 9], ['zenith', 10], ['passage', 10], ['reflet', 11], ['spirale', 12]],
  faucon: [['traque', 6], ['attaque', 5], ['panique', 6], ['traque', 5]],
  coucher: [['coucher', 14], ['longue', 9], ['plongeon', 11]],
  aube: [['depart', 12], ['travelling', 9], ['longue', 10]],
  aller: [['travelling', 10], ['dedans', 8], ['survol', 11], ['passage', 10]],
  champs: [['herbe', 9], ['champ', 11], ['herbe', 8], ['survol', 9]],
  retour: [['survol', 10], ['travelling', 9], ['passage', 10], ['longue', 10]],
  soir: [['longue', 11], ['travelling', 9], ['ouverture', 12], ['zenith', 9], ['reflet', 11]],
};

export function createMontage({ still = false } = {}) {
  let context = '', index = 0, age = 0, name = '', length = 10, side = 1, count = 0;
  const base = new THREE.Vector3(), aim = new THREE.Vector3(), velocity = new THREE.Vector3(1, 0, 0);
  const toSun = new THREE.Vector3(), across = new THREE.Vector3(), ahead = new THREE.Vector3();
  const look = new THREE.Vector3(), lookSpeed = new THREE.Vector3(), want = new THREE.Vector3();

  const contextOf = (state) => (state.falcon.active ? 'faucon' : state.roost.on ? 'coucher' : state.day || 'calme');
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
    const [next, duration] = SEQUENCES[context][index % SEQUENCES[context].length];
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
      above(goal.pos, 4);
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
    // au champ, à hauteur d'oiseau, longue focale
    herbe({ focus }, goal, t) {
      goal.pos.set(base.x + Math.cos(count) * 16 + t * side * 6, 0, base.z + Math.sin(count) * 16);
      goal.pos.y = groundAt(goal.pos.x, goal.pos.z) + 0.8;
      goal.fov = 24 - t * 3;
      goal.target.copy(focus);
      goal.target.y = groundAt(focus.x, focus.z) + 0.6;
    },
    // le champ entier, en lente élévation
    champ({ focus }, goal, t) {
      goal.pos.set(base.x + Math.cos(count * 2) * 55, 0, base.z + Math.sin(count * 2) * 55);
      goal.pos.y = groundAt(goal.pos.x, goal.pos.z) + 3 + smooth(t) * 14;
      goal.fov = 40;
      goal.target.copy(focus);
    },
    // faucon au téléobjectif, de trois quarts au-dessus pour voir ses ailes
    traque({ state }, goal, t) {
      const f = state.falcon;
      want.set(f.vel[0], 0, f.vel[2]).normalize();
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
      want.fromArray(f.vel).normalize();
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

  // ces plans suivent leur sujet à l'image près ; les autres avec un léger retard d'opérateur
  const TIGHT = new Set(['dedans', 'traque', 'attaque', 'ouverture', 'plongeon', 'survol']);

  return {
    get shot() { return name; },
    reset() { context = ''; name = ''; },
    // renvoie vrai à la première image d'un nouveau plan
    update(dt, ctx, goal) {
      const { state } = ctx;
      const [vx, , vz] = state.meanVelocity;
      if (Math.hypot(vx, vz) > 0.5) velocity.lerp(want.set(vx, 0, vz).normalize(), 1 - Math.exp(-dt * 0.8)).normalize();

      const next = contextOf(state);
      let fresh = false;
      // un nouveau contexte coupe vite, sauf pour laisser finir une image à peine posée
      if (!name || (next !== context && (age > 2.5 || next === 'faucon'))) {
        context = next;
        index = 0;
        cut(ctx);
        fresh = true;
      } else if (age >= length) {
        cut(ctx);
        fresh = true;
      }
      if (!still) age += dt;
      const t = clamp(age / length, 0, 1);
      // le faucon disparu avant la coupe : on reste sur le vol
      SHOTS[!state.falcon.active && (name === 'traque' || name === 'attaque') ? 'panique' : name](ctx, goal, t);

      if (!TIGHT.has(name)) {
        aim.copy(goal.target);
        if (fresh) look.copy(aim);
        const k = 3.2;
        lookSpeed.addScaledVector(want.copy(aim).sub(look).multiplyScalar(k * k).addScaledVector(lookSpeed, -2 * k), Math.min(dt, 0.05));
        look.addScaledVector(lookSpeed, Math.min(dt, 0.05));
        goal.target.copy(look);
        if (!['plongeon', 'herbe', 'champ'].includes(name)) clearSight(goal.pos, ctx.focus);
      }
      return fresh;
    },
  };
}
