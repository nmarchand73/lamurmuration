import * as THREE from 'three';

// Faucon pèlerin : x = droite, y = haut, z = bec. Proportions de l'espèce (ailes longues en
// faux, queue courte), grossies à ≈ 2,9 m d'envergure pour rester lisibles depuis la caméra.
const color = (hex) => new THREE.Color(hex);
const BACK = color(0x66748c), PRIMARY = color(0x2e3545), HOOD = color(0x141820);
const WHITE = color(0xeee6d6), BUFF = color(0xcfae86), BAR = color(0x4a3a30);
const YELLOW = color(0xe8b23a), BLACK = color(0x07080a);

const material = (side) => new THREE.MeshBasicMaterial({ vertexColors: true, side, fog: false });
const smooth = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);

// couleurs par sommet et ombrage cuit : la scène est trop peu éclairée pour un matériau lambertien
function paint(geometry, shade) {
  geometry.computeVertexNormals();
  const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal');
  const colors = [];
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    shade(c, p.getX(i), p.getY(i), p.getZ(i), i);
    const light = 0.82 + 0.22 * n.getY(i) + 0.08 * n.getX(i);
    colors.push(c.r * light, c.g * light, c.b * light);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

// corps fuselé, poitrine forte : [z, rayon, hauteur de l'axe]
const PROFILE = [
  [-0.34, 0.022, 0.012], [-0.24, 0.05, 0.008], [-0.1, 0.092, 0], [0.04, 0.122, -0.006],
  [0.15, 0.116, 0], [0.23, 0.078, 0.024], [0.3, 0.07, 0.045], [0.36, 0.066, 0.052],
  [0.41, 0.046, 0.05], [0.435, 0.022, 0.044],
];

function profile(z) {
  let k = 1;
  while (k < PROFILE.length - 1 && PROFILE[k][0] < z) k++;
  const [z0, r0, y0] = PROFILE[k - 1], [z1, r1, y1] = PROFILE[k];
  const t = THREE.MathUtils.clamp((z - z0) / (z1 - z0), 0, 1);
  return [r0 + (r1 - r0) * t, y0 + (y1 - y0) * t];
}

function createBody() {
  const rings = 64, segments = 32;
  const positions = [], index = [];
  for (let i = 0; i <= rings; i++) {
    const z = -0.34 + (0.775 * i) / rings;
    const [r, y] = profile(z);
    for (let j = 0; j <= segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      positions.push(Math.cos(a) * r, y + Math.sin(a) * r * 0.94, z);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segments; j++) {
      const a = i * (segments + 1) + j, b = a + segments + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  return new THREE.Mesh(paint(geometry, (c, x, y, z) => {
    const [r, axis] = profile(z);
    const up = (y - axis) / (r * 0.94); // −1 ventre, +1 dos
    // dos ardoise, ventre chamois barré, gorge et joues blanches
    c.copy(BUFF).lerp(WHITE, smooth(0.1, 0.24, z));
    c.lerp(BAR, smooth(0.35, 0.8, Math.sin(z * 150)) * (1 - smooth(0.06, 0.16, z)) * 0.8);
    c.lerp(BACK, smooth(-0.15, 0.3, up));
    // calotte sombre et moustache qui descend sous l'œil
    const hood = smooth(0.25, 0.3, z) * smooth(-0.05, 0.25, up);
    const stripe = smooth(0.315, 0.335, z) * (1 - smooth(0.375, 0.395, z)) * smooth(-0.8, -0.55, up);
    c.lerp(HOOD, Math.max(hood, stripe));
  }), material(THREE.FrontSide));
}

// aile en trois contours successifs : [envergure, bord d'attaque, bord de fuite]
const ARM = [[0, 0.17, -0.19], [0.2, 0.19, -0.15], [0.42, 0.15, -0.13]];
const HAND = [[0, 0.15, -0.13], [0.14, 0.095, -0.13], [0.28, 0.01, -0.15], [0.4, -0.09, -0.185], [0.52, -0.21, -0.222]];

function createWingHalf(outline, s, isHand) {
  const chords = 14;
  const positions = [], uv = [], index = [];
  const stations = [];
  for (let k = 0; k < outline.length - 1; k++) {
    for (let m = 0; m < 10; m++) stations.push(outline[k].map((v, q) => v + (outline[k + 1][q] - v) * (m / 10)));
  }
  stations.push(outline.at(-1));
  const span = outline.at(-1)[0];
  for (const [x, front, back] of stations) {
    for (let j = 0; j <= chords; j++) {
      const v = j / chords;
      // bombé du profil, nul aux deux bords
      positions.push(s * x, Math.sin(v * Math.PI) * 0.024 * (1 - (x / span) * (isHand ? 0.9 : 0.1)), front + (back - front) * v);
      uv.push(x / span, v);
    }
  }
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < chords; j++) {
      const a = i * (chords + 1) + j, b = a + chords + 1;
      // sens choisi pour que la face avant soit le dessus, des deux côtés
      if (s > 0) index.push(a, b, a + 1, a + 1, b, b + 1);
      else index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const face = (side, shade) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(index);
    return new THREE.Mesh(paint(geometry, shade), material(side));
  };
  const top = face(THREE.FrontSide, (c, x, y, z, i) => {
    const u = uv[i * 2], v = uv[i * 2 + 1];
    c.copy(BACK);
    // rémiges plus foncées vers la pointe et au bord de fuite
    c.lerp(PRIMARY, smooth(0.55, 1, v) * 0.6);
    if (isHand) c.lerp(PRIMARY, smooth(0.05, 0.6, u));
    c.lerp(HOOD, smooth(0.75, 1, v) * 0.45);
  });
  const under = face(THREE.BackSide, (c, x, y, z, i) => {
    const u = uv[i * 2], v = uv[i * 2 + 1];
    const along = isHand ? u + 1 : u;
    c.copy(BUFF).lerp(WHITE, 0.35 * (1 - v));
    c.lerp(BAR, smooth(0.1, 0.7, Math.sin(along * 38 + v * 3)) * 0.65);
    c.lerp(PRIMARY, isHand ? smooth(0.55, 0.95, u) : 0);
    c.lerp(PRIMARY, smooth(0.85, 1, v) * 0.6);
  });
  return new THREE.Group().add(top, under);
}

// queue en éventail court, barrée, bande sombre et liseré clair au bout
function createTail() {
  const columns = 10, rows = 24;
  const positions = [], index = [], along = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    for (let j = 0; j <= columns; j++) {
      const u = (j / columns) * 2 - 1;
      positions.push(u * (0.05 + 0.065 * t), 0.014 - 0.012 * u * u, -0.28 - t * (0.3 - 0.035 * u * u));
      along.push(t);
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < columns; j++) {
      const a = i * (columns + 1) + j, b = a + columns + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  return new THREE.Mesh(paint(geometry, (c, x, y, z, i) => {
    const t = along[i];
    c.copy(BACK).lerp(HOOD, smooth(0.2, 0.8, Math.sin(t * 34)) * 0.6);
    c.lerp(HOOD, smooth(0.74, 0.82, t));
    c.lerp(WHITE, smooth(0.93, 0.97, t));
  }), material(THREE.DoubleSide));
}

function solid(geometry, tint) {
  return new THREE.Mesh(paint(geometry, (c) => c.copy(tint)), material(THREE.FrontSide));
}

function createHeadDetails(bird) {
  const cere = solid(new THREE.SphereGeometry(0.026, 14, 10), YELLOW);
  cere.position.set(0, 0.046, 0.428);
  const beak = solid(new THREE.ConeGeometry(0.022, 0.058, 12).rotateX(Math.PI / 2), BACK);
  beak.position.set(0, 0.043, 0.465);
  const hook = solid(new THREE.ConeGeometry(0.01, 0.034, 8).rotateX(Math.PI * 0.85), BLACK);
  hook.position.set(0, 0.031, 0.492);
  bird.add(cere, beak, hook);
  for (const s of [-1, 1]) {
    const ring = solid(new THREE.SphereGeometry(0.018, 12, 8), YELLOW);
    ring.position.set(s * 0.052, 0.066, 0.373);
    const eye = solid(new THREE.SphereGeometry(0.0125, 12, 8), BLACK);
    eye.position.set(s * 0.063, 0.067, 0.376);
    // pattes jaunes repliées sous la queue
    const foot = solid(new THREE.CapsuleGeometry(0.014, 0.07, 3, 8).rotateX(Math.PI / 2), YELLOW);
    foot.position.set(s * 0.035, -0.055, -0.2);
    bird.add(ring, eye, foot);
  }
}

export function createFalcon() {
  const bird = new THREE.Group();
  bird.scale.setScalar(1.45);
  bird.add(createBody(), createTail());
  createHeadDetails(bird);

  const wings = [-1, 1].map((s) => {
    // le bras se raccourcit seul : étirer le pivot déformerait aussi la main
    const inner = new THREE.Group();
    const arm = createWingHalf(ARM, s, false);
    inner.add(arm);
    const outer = createWingHalf(HAND, s, true);
    inner.position.set(s * 0.07, 0.025, 0.04);
    outer.position.x = s * 0.42;
    inner.add(outer);
    bird.add(inner);
    return { s, arm, inner, outer };
  });

  // flap, fold dans [0, 1] ; phase du battement en radians
  bird.userData.pose = (phase, flap, fold) => {
    // battements rapides et peu amples, coupés de courtes glissades
    const beat = flap * (0.15 + 0.85 * smooth(-0.5, 0.1, Math.sin(phase * 0.11)));
    for (const { s, arm, inner, outer } of wings) {
      inner.rotation.z = s * (Math.sin(phase) * 0.55 * beat + 0.05);
      // la main suit avec retard et se rétracte un peu à la remontée
      outer.rotation.z = s * Math.sin(phase - 1.1) * 0.5 * beat;
      outer.rotation.y = s * (Math.max(0, Math.cos(phase)) * 0.25 * beat + fold * 0.8);
      // en piqué le poignet se plie et les pointes rejoignent la queue
      inner.rotation.y = s * fold * 0.75;
      arm.scale.x = 1 - fold * 0.5;
      outer.position.x = s * 0.42 * arm.scale.x;
      // ailes plus étroites une fois serrées contre le corps
      arm.scale.z = 1 - fold * 0.5;
      outer.scale.z = 1 - fold * 0.45;
    }
  };
  return bird;
}
