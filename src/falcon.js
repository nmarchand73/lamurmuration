import * as THREE from 'three';

// Faucon pèlerin : x = droite, y = haut, z = bec. Proportions de l'espèce (ailes longues en
// faux, queue courte), grossies à ≈ 2,9 m d'envergure pour rester lisibles depuis la caméra.
const color = (hex) => new THREE.Color(hex);
// couleurs relevées sur des photos (voir README)
const BACK = color(0x5c677c), PRIMARY = color(0x2b303d), HOOD = color(0x12151c), EDGE = color(0x8b93a3);
const WHITE = color(0xf0ebe0), CREAM = color(0xdccdb6), GREY = color(0xa7a49f), BAR = color(0x302c2d);
const YELLOW = color(0xeeb422), BEAK = color(0x8793a6), BLACK = color(0x07080a);

const smooth = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
const wave = (x) => Math.sin(x * Math.PI * 2);
const material = (side, map = null) => new THREE.MeshBasicMaterial({ vertexColors: true, map, side, fog: false });

// plumage calculé pixel par pixel : les rayures sont trop fines pour des couleurs par sommet,
// et les mipmaps les fondent proprement avec la distance
function plumage(width, height, shade) {
  const data = new Uint8Array(width * height * 4);
  const c = new THREE.Color(), rgb = {};
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      shade(c, (i + 0.5) / width, (j + 0.5) / height);
      c.getRGB(rgb, THREE.SRGBColorSpace);
      data.set([rgb.r * 255, rgb.g * 255, rgb.b * 255, 255], (j * width + i) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, width, height);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

// rangées de petites plumes en quinconce : 1 sur le liseré clair de chacune
function scales(a, b, na, nb) {
  const row = Math.floor(b * nb);
  const x = (a * na + (row % 2) * 0.5) % 1, y = (b * nb) % 1;
  return smooth(0.55, 0.95, y + Math.abs(x - 0.5) * 0.7);
}

// ombrage cuit : la scène est trop peu éclairée pour un matériau lambertien
function paint(geometry, tint = null) {
  geometry.computeVertexNormals();
  const n = geometry.getAttribute('normal');
  const colors = [];
  for (let i = 0; i < n.count; i++) {
    const light = 0.82 + 0.22 * n.getY(i) + 0.08 * n.getX(i);
    colors.push((tint?.r ?? 1) * light, (tint?.g ?? 1) * light, (tint?.b ?? 1) * light);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

function surface(positions, uv, index) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return paint(geometry);
}

// u : tour du corps (0,25 = dos, 0,75 = ventre) ; v : de la queue au bec
const bodyMap = () => plumage(256, 384, (c, u, v) => {
  const z = -0.34 + 0.775 * v;
  const up = Math.sin(u * Math.PI * 2);
  // poitrine crème unie, ventre et flancs gris finement barrés, gouttes entre les deux
  c.copy(GREY).lerp(CREAM, smooth(0.02, 0.17, z)).lerp(WHITE, smooth(0.2, 0.29, z));
  const bars = smooth(0.15, 0.7, wave(z / 0.034 + 0.12 * wave(u * 14))) * (1 - smooth(0.05, 0.14, z));
  const drops = smooth(0.3, 0.8, wave(u * 22) * wave(z / 0.05)) * smooth(0.05, 0.1, z) * (1 - smooth(0.16, 0.22, z));
  c.lerp(BAR, Math.max(bars, drops) * 0.85);
  // dos ardoise aux plumes liserées, croupion plus clair
  const back = c.clone().copy(BACK).lerp(EDGE, scales(u, v, 26, 30) * 0.45);
  back.lerp(EDGE, (1 - smooth(-0.22, -0.08, z)) * 0.5);
  c.lerp(back, smooth(-0.2, 0.3, up));
  // capuchon qui englobe l'œil, large moustache ; la joue reste blanche derrière elle
  const nape = smooth(0.25, 0.3, z) * smooth(0.05, 0.3, up);
  const cap = smooth(0.3, 0.32, z) * smooth(-0.28, -0.12, up);
  const stripe = smooth(0.31, 0.328, z) * (1 - smooth(0.385, 0.405, z)) * smooth(-0.88, -0.72, up);
  c.lerp(HOOD, Math.max(nape, cap, stripe));
});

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
  const positions = [], uv = [], index = [];
  for (let i = 0; i <= rings; i++) {
    const z = -0.34 + (0.775 * i) / rings;
    const [r, y] = profile(z);
    for (let j = 0; j <= segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      positions.push(Math.cos(a) * r, y + Math.sin(a) * r * 0.94, z);
      uv.push(j / segments, i / rings);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segments; j++) {
      const a = i * (segments + 1) + j, b = a + segments + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  return new THREE.Mesh(surface(positions, uv, index), material(THREE.FrontSide, bodyMap()));
}

// aile en deux parties : [envergure, bord d'attaque, bord de fuite]
const ARM = [[0, 0.18, -0.22], [0.2, 0.215, -0.19], [0.42, 0.165, -0.16]];
const HAND = [[0, 0.165, -0.16], [0.14, 0.11, -0.16], [0.28, 0.025, -0.175], [0.42, -0.085, -0.2], [0.56, -0.23, -0.25]];
const ARM_SPAN = ARM.at(-1)[0], WING_SPAN = ARM_SPAN + HAND.at(-1)[0];

// u : de l'épaule à la pointe ; v : du bord d'attaque au bord de fuite
const wingTop = () => plumage(512, 192, (c, u, v) => {
  // couvertures liserées devant, rémiges sombres derrière, main presque noire au bout
  c.copy(BACK).lerp(EDGE, scales(u, v, 34, 11) * 0.5 * (1 - smooth(0.42, 0.55, v)));
  c.lerp(PRIMARY, smooth(0.42, 0.75, v) * 0.75);
  c.lerp(PRIMARY, smooth(0.45, 0.9, u));
  c.lerp(EDGE, smooth(0.6, 0.95, wave(v * 9)) * smooth(0.45, 0.6, v) * (1 - smooth(0.6, 0.85, u)) * 0.3);
  // séparation des plumes
  c.lerp(HOOD, smooth(0.8, 1, wave(u * 30 - v * 2.5)) * smooth(0.45, 0.65, v) * 0.6);
});

const wingUnder = () => plumage(512, 192, (c, u, v) => {
  // gris pâle quadrillé de sombre : petites couvertures serrées, puis rémiges barrées
  c.copy(CREAM).lerp(GREY, smooth(0.02, 0.3, v));
  const coverts = smooth(-0.1, 0.5, wave(u * 34 + 0.35 * wave(v * 6)) * wave(v * 8 + 0.5 * wave(u * 9)));
  const flight = smooth(-0.15, 0.45, wave(v * 8.5 + 0.2 * wave(u * 30))) * (0.75 + 0.25 * wave(u * 30));
  c.lerp(BAR, THREE.MathUtils.lerp(coverts, flight, smooth(0.45, 0.58, v)) * 0.92);
  c.lerp(WHITE, (1 - smooth(0.02, 0.09, v)) * 0.8);
  c.lerp(HOOD, Math.max(smooth(0.76, 0.9, u), smooth(0.9, 0.98, v) * 0.7));
});

function createWingHalf(outline, s, isHand, maps) {
  const chords = 14;
  const positions = [], uv = [], index = [];
  const stations = [];
  for (let k = 0; k < outline.length - 1; k++) {
    for (let m = 0; m < 10; m++) stations.push(outline[k].map((v, q) => v + (outline[k + 1][q] - v) * (m / 10)));
  }
  stations.push(outline.at(-1));
  const span = outline.at(-1)[0];
  for (const [x, front, back] of stations) {
    const u = (x + (isHand ? ARM_SPAN : 0)) / WING_SPAN;
    // bord de fuite dentelé par les bouts des rémiges
    const notch = 0.014 * Math.abs(Math.sin(u * Math.PI * 24)) * smooth(0.2, 0.45, u) * (1 - smooth(0.9, 1, u));
    for (let j = 0; j <= chords; j++) {
      const v = j / chords;
      // bombé du profil, nul aux deux bords
      positions.push(s * x, Math.sin(v * Math.PI) * 0.024 * (1 - (x / span) * (isHand ? 0.9 : 0.1)), front + (back + notch - front) * v);
      uv.push(u, v);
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
  const geometry = surface(positions, uv, index);
  const under = surface(positions, uv, index);
  return new THREE.Group().add(
    new THREE.Mesh(geometry, material(THREE.FrontSide, maps.top)),
    new THREE.Mesh(under, material(THREE.BackSide, maps.under)),
  );
}

// queue : barres serrées, large bande sombre et liseré clair au bout
const tailMap = (base, bar) => plumage(128, 256, (c, u, v) => {
  c.copy(base).lerp(bar, smooth(0.1, 0.7, wave(v * 7.5)) * 0.75);
  c.lerp(HOOD, smooth(0.73, 0.79, v));
  c.lerp(WHITE, smooth(0.93, 0.96, v));
  c.lerp(HOOD, smooth(0.85, 1, wave(u * 6)) * 0.35);
});

function createTail() {
  const columns = 12, rows = 16;
  const positions = [], uv = [], index = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    for (let j = 0; j <= columns; j++) {
      const u = (j / columns) * 2 - 1;
      positions.push(u * (0.052 + 0.06 * t), 0.014 - 0.012 * u * u, -0.27 - t * (0.32 - 0.045 * u * u));
      uv.push(j / columns, t);
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < columns; j++) {
      const a = i * (columns + 1) + j, b = a + columns + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geometry = surface(positions, uv, index);
  return new THREE.Group().add(
    new THREE.Mesh(geometry, material(THREE.FrontSide, tailMap(BACK, PRIMARY))),
    new THREE.Mesh(geometry, material(THREE.BackSide, tailMap(GREY, BAR))),
  );
}

function solid(geometry, tint) {
  return new THREE.Mesh(paint(geometry, tint), material(THREE.FrontSide));
}

function createHeadDetails(bird) {
  const cere = solid(new THREE.SphereGeometry(0.026, 14, 10), YELLOW);
  cere.position.set(0, 0.046, 0.428);
  const beak = solid(new THREE.ConeGeometry(0.022, 0.058, 12).rotateX(Math.PI / 2), BEAK);
  beak.position.set(0, 0.043, 0.465);
  const hook = solid(new THREE.ConeGeometry(0.009, 0.026, 8).rotateX(Math.PI * 0.85), BLACK);
  hook.position.set(0, 0.033, 0.488);
  bird.add(cere, beak, hook);
  for (const s of [-1, 1]) {
    const ring = solid(new THREE.SphereGeometry(0.018, 12, 8), YELLOW);
    ring.position.set(s * 0.052, 0.066, 0.373);
    const eye = solid(new THREE.SphereGeometry(0.0125, 12, 8), BLACK);
    eye.position.set(s * 0.063, 0.067, 0.376);
    bird.add(ring, eye);
    createFoot(bird, s);
  }
}

// grosses pattes jaunes repliées sous la queue, serres noires
function createFoot(bird, s) {
  const leg = solid(new THREE.CapsuleGeometry(0.021, 0.028, 3, 8).rotateX(Math.PI / 2), YELLOW);
  leg.position.set(s * 0.034, -0.052, -0.222);
  bird.add(leg);
  for (const k of [-1, 0, 1]) {
    const toe = solid(new THREE.CapsuleGeometry(0.0075, 0.048, 3, 6).rotateX(Math.PI / 2).rotateY(k * 0.35), YELLOW);
    toe.position.set(s * 0.034 + k * 0.016, -0.06, -0.262);
    const claw = solid(new THREE.ConeGeometry(0.005, 0.022, 6).rotateX(-Math.PI / 2), BLACK);
    claw.position.set(s * 0.034 + k * 0.027, -0.061, -0.298);
    bird.add(toe, claw);
  }
}

export function createFalcon() {
  const bird = new THREE.Group();
  bird.scale.setScalar(1.45);
  bird.add(createBody(), createTail());
  createHeadDetails(bird);

  const maps = { top: wingTop(), under: wingUnder() };
  const wings = [-1, 1].map((s) => {
    // le bras se raccourcit seul : étirer le pivot déformerait aussi la main
    const inner = new THREE.Group();
    const arm = createWingHalf(ARM, s, false, maps);
    inner.add(arm);
    const outer = createWingHalf(HAND, s, true, maps);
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
