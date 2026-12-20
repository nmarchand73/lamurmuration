import * as THREE from 'three';
import { createGaits } from './flight.js';

// Étourneau : x = droite, y = haut, z = avant. Envergure ≈ 0,43 m. Corps fuselé, ailes
// triangulaires pointues, queue courte. Sommets indexés : moins de travail par oiseau.
export function createBirdGeometry() {
  const positions = [], normals = [], wings = [], index = [];
  const vertex = (p, n, wing) => {
    const l = Math.hypot(...n) || 1;
    positions.push(...p);
    normals.push(n[0] / l, n[1] / l, n[2] / l);
    wings.push(wing);
    return wings.length - 1;
  };

  // corps : anneaux hexagonaux [z, rayon, hauteur] ; wing = -1 marque le bec
  // formes et couleurs calées sur des photos : corps dodu, queue courte et carrée
  const rings = [
    [0.128, 0.007, 0.006, -1], [0.104, 0.022, 0.009, 0], [0.07, 0.03, 0.008, 0],
    [0.018, 0.038, -0.001, 0], [-0.045, 0.032, 0.001, 0], [-0.09, 0.013, 0.006, 0],
  ];
  const sides = 6;
  const ids = rings.map(([z, r, y, wing]) => Array.from({ length: sides }, (_, k) => {
    const a = (k / sides) * Math.PI * 2 + Math.PI / 2;
    return vertex([Math.cos(a) * r, y + Math.sin(a) * r, z], [Math.cos(a), Math.sin(a), 0], wing);
  }));
  for (let i = 0; i < rings.length - 1; i++) {
    for (let k = 0; k < sides; k++) {
      const n = (k + 1) % sides;
      index.push(ids[i][k], ids[i + 1][k], ids[i][n], ids[i][n], ids[i + 1][k], ids[i + 1][n]);
    }
  }
  const beak = vertex([0, 0.001, 0.172], [0, 0, 1], -1);
  for (let k = 0; k < sides; k++) index.push(beak, ids[0][k], ids[0][(k + 1) % sides]);

  const up = [0, 1, 0];
  const tail = [[-0.014, -0.082], [0.014, -0.082], [0.027, -0.132], [0, -0.128], [-0.027, -0.132]]
    .map(([x, z]) => vertex([x, 0.006, z], up, 0));
  index.push(tail[0], tail[1], tail[3], tail[1], tail[2], tail[3], tail[0], tail[3], tail[4]);

  // ailes [envergure, bord d'attaque, bord de fuite] : larges à la base, pointues au bout.
  // Cinq stations suffisent à l'arrondir ; chaque sommet se paie 16 000 fois.
  const stations = [
    [0.02, 0.066, -0.068], [0.072, 0.053, -0.066], [0.128, 0.027, -0.054],
    [0.175, -0.008, -0.056], [0.214, -0.05, -0.069],
  ];
  for (const s of [-1, 1]) {
    const wing = stations.map(([x, front, back]) => {
      const w = 0.2 + 0.8 * (x / 0.214);
      return [vertex([s * x, 0.008, front], up, w), vertex([s * x, 0.006, back], up, w)];
    });
    for (let i = 0; i < stations.length - 1; i++) {
      index.push(wing[i][0], wing[i + 1][0], wing[i][1], wing[i][1], wing[i + 1][0], wing[i + 1][1]);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('wing', new THREE.Float32BufferAttribute(wings, 1));
  geometry.setIndex(index);
  return geometry;
}

// Silhouette pour les oiseaux lointains : corps en losange et ailes en deux segments, 18 sommets
// au lieu de 62. Même envergure, même shader : le battement et les ondes restent identiques.
export function createFarBirdGeometry() {
  const positions = [], normals = [], wings = [], index = [];
  const vertex = (p, n, wing) => {
    positions.push(...p);
    normals.push(...n);
    wings.push(wing);
    return wings.length - 1;
  };
  const nose = vertex([0, 0.001, 0.165], [0, 0, 1], 0);
  const tail = vertex([0, 0.006, -0.128], [0, 0, -1], 0);
  const sides = [[0, 0.042, 0, 1], [-0.042, 0, -1, 0], [0, -0.042, 0, -1], [0.042, 0, 1, 0]]
    .map(([x, y, nx, ny]) => vertex([x, y, 0.015], [nx, ny, 0], 0));
  for (let k = 0; k < 4; k++) {
    const a = sides[k], b = sides[(k + 1) % 4];
    index.push(nose, a, b, tail, b, a);
  }
  const stations = [[0.02, 0.066, -0.075], [0.128, 0.027, -0.056], [0.214, -0.05, -0.069]];
  for (const s of [-1, 1]) {
    const wing = stations.map(([x, front, back]) => {
      const w = 0.2 + 0.8 * (x / 0.214);
      return [vertex([s * x, 0.008, front], [0, 1, 0], w), vertex([s * x, 0.006, back], [0, 1, 0], w)];
    });
    for (let i = 0; i < stations.length - 1; i++) {
      index.push(wing[i][0], wing[i + 1][0], wing[i][1], wing[i][1], wing[i + 1][0], wing[i + 1][1]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('wing', new THREE.Float32BufferAttribute(wings, 1));
  geometry.setIndex(index);
  return geometry;
}

const birdVertex = /* glsl */ `
  attribute vec3 iPos;
  attribute vec3 iVel;
  attribute float iRoll;
  attribute float iSeed;
  attribute float iWave;
  attribute vec3 iGait; // phase du battement, ampleur, repli (flight.js)
  attribute float wing;

  uniform float uTime;
  uniform float uScale;
  uniform float uFlap;

  varying vec3 vNormal;
  varying vec3 vWorld;
  varying float vWing;
  varying float vSeed;
  varying float vFogDepth;
  varying float vFlash;
  varying float vBeak;
  varying float vWave;
  varying vec3 vLocal;

  void main() {
    float speed = length(iVel);
    vec3 fwd = speed > 1e-4 ? iVel / speed : vec3(0.0, 0.0, 1.0);
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
    if (length(right) < 1e-4) right = vec3(1.0, 0.0, 0.0);
    vec3 up = normalize(cross(fwd, right));

    // onde : coup de roulis qui montre un instant le plat des ailes
    float roll = iRoll + iWave * 1.25;
    float c = cos(roll);
    float s = sin(roll);
    vec3 r2 = right * c + up * s;
    vec3 u2 = up * c - right * s;

    float w = max(wing, 0.0);
    float span = abs(position.x);
    // cycle : la descente (45 %) est plus brève que la remontée ; la pointe suit avec retard
    float u = fract(iGait.x - w * 0.16);
    float down = step(u, 0.45);
    float stroke = mix(-cos(3.14159 * (u - 0.45) / 0.55), cos(3.14159 * u / 0.45), down);
    // 28 cm d'amplitude en bout d'aile, mesurés ; sans battre, ailes à peine relevées
    float angle = mix(0.1, stroke * 0.82, iGait.y) * uFlap * step(0.001, w);
    float upstroke = (1.0 - down) * sin(3.14159 * clamp((u - 0.45) / 0.55, 0.0, 1.0)) * iGait.y * uFlap;
    // au sol (vitesse de marche) : ailes repliées le long du corps, comme dans un bond
    float fold = max(iGait.z, 1.0 - step(1.5, speed)) * step(0.001, w);
    vec3 local = position;
    local.y += span * sin(angle);
    local.x *= mix(1.0, cos(angle), w);
    // à la remontée, la main se replie vers l'arrière ; en plané elle reste un peu en flèche
    local.z -= w * w * span * (upstroke * 0.4 + (1.0 - iGait.y) * 0.12);
    local.x *= 1.0 - w * w * upstroke * 0.16;
    local = mix(local, vec3(position.x * 0.18, position.y + 0.012 * w, position.z - 0.055 * w), fold);

    float dist = length(cameraPosition - iPos);
    float scale = uScale * mix(1.05, 1.85, smoothstep(18.0, 90.0, dist));
    local *= scale;
    // surface gagnée calée sur une photo d'onde réelle : la bande reste grenue (voir README)
    local.xz *= 1.0 + iWave * 1.0 * smoothstep(8.0, 30.0, dist);
    // un voisin qui frôle l'œil (vue « Être un oiseau ») ne doit pas barrer l'image
    local *= smoothstep(0.35, 1.6, dist);

    vec3 world = iPos + r2 * local.x + u2 * local.y + fwd * local.z;
    // l'aile levée ou baissée change d'éclairage : sa normale suit le battement
    vec3 local_n = normal;
    local_n.x -= sin(angle) * sign(position.x);
    vec3 n = normalize(r2 * local_n.x + u2 * local_n.y + fwd * local_n.z);

    vNormal = n;
    vWorld = world;
    vWing = w;
    vBeak = step(wing, -0.5);
    vLocal = position;
    vSeed = iSeed;
    vFlash = abs(iRoll);
    vWave = iWave;
    vec4 mvPosition = viewMatrix * vec4(world, 1.0);
    vFogDepth = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const birdFragment = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyColor;
  uniform vec3 uGroundColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uIridescence;

  varying vec3 vNormal;
  varying vec3 vWorld;
  varying float vWing;
  varying float vSeed;
  varying float vFogDepth;
  varying float vFlash;
  varying float vBeak;
  varying float vWave;
  varying vec3 vLocal;

  void main() {
    vec3 n = normalize(vNormal);
    vec3 viewDir = normalize(cameraPosition - vWorld);
    // la face vue porte sa propre normale : sinon l'envers d'une aile s'allume comme un bord
    if (dot(n, viewDir) < 0.0) n = -n;
    float ndl = max(dot(n, uSunDir), 0.0);
    float wrap = max(dot(n, uSunDir) * 0.5 + 0.5, 0.0);
    float hemi = n.y * 0.5 + 0.5;
    float rim = pow(1.0 - max(dot(n, viewDir), 0.0), 2.2);
    float underside = max(-n.y, 0.0);

    // ambiance presque neutre : une teinte forte du ciel rendrait les oiseaux violets
    vec3 sky = mix(vec3(dot(uSkyColor, vec3(0.333))), uSkyColor, 0.3);
    float isWing = step(0.05, vWing);
    float near = 1.0 - smoothstep(10.0, 45.0, vFogDepth);

    vec3 lit = vec3(0.006, 0.0065, 0.008) * (0.8 + 0.5 * vSeed);
    lit += sky * (0.012 + 0.016 * hemi);
    lit += uSunColor * (ndl * 0.035 + wrap * 0.008 + rim * 0.012);
    // flash d'aile : le dessous s'éclaire quand l'oiseau s'incline
    lit += vec3(0.05, 0.042, 0.036) * underside * vWing * (0.2 + 0.6 * vFlash);

    // reflets du corps : violet sur la gorge et la poitrine, vert sur le dos et les flancs
    float breast = smoothstep(-0.01, 0.05, vLocal.z) * (1.0 - smoothstep(0.08, 0.11, vLocal.z));
    vec3 irid = mix(vec3(0.001, 0.007, 0.006), vec3(0.01, 0.002, 0.015), breast);
    float shine = 0.3 + rim * 0.5 + pow(max(dot(n, normalize(uSunDir + viewDir)), 0.0), 8.0) * 0.8;
    lit += irid * 1.8 * shine * uIridescence * (1.0 - isWing) * near;

    // reflets dorés : le soleil bas sur les pointes chamois du plumage d'hiver. Un éclat quand
    // l'angle renvoie le soleil vers l'oeil (l'aile qui bat scintille), atténué au loin.
    float glint = pow(max(dot(n, normalize(uSunDir + viewDir)), 0.0), 14.0);
    lit += vec3(1.0, 0.58, 0.14) * (glint * 0.16 + ndl * ndl * ndl * 0.035)
      * (0.25 + 0.75 * near) * (0.4 + 1.2 * vSeed) * uIridescence;

    // ailes et queue gris-brun, plus claires que le corps ; bord de fuite liseré de chamois
    float span = clamp(abs(vLocal.x) / 0.214, 0.0, 1.0);
    float tail = step(vLocal.z, -0.092) * (1.0 - isWing);
    float light = 0.55 + 0.45 * wrap;
    lit += vec3(0.05, 0.037, 0.026) * max(isWing * (1.0 - 0.45 * span), tail) * light * (0.35 + 0.65 * near);
    float feather = smoothstep(0.4, 1.0, sin((abs(vLocal.x) * 0.9 - vLocal.z * 0.45) * 330.0));
    lit += vec3(0.026, 0.017, 0.006) * feather * isWing * near;
    float edge = smoothstep(-0.03, -0.062, vLocal.z - abs(vLocal.x) * -0.02);
    lit += vec3(0.13, 0.085, 0.028) * edge * isWing * (1.0 - span) * near;

    // moucheté crème : dense sur le ventre et la poitrine, plus fin et chamois sur le dos
    float belly = 1.0 - smoothstep(-0.012, 0.012, vLocal.y);
    vec3 grain = vLocal * 185.0;
    vec3 cell = floor(grain);
    float chosen = step(mix(0.78, 0.5, belly), fract(sin(dot(cell, vec3(127.1, 311.7, 74.7))) * 43758.5453));
    // chaque tache est décalée dans sa case, pour ne pas dessiner de rangées
    vec3 jitter = fract(sin(vec3(dot(cell, vec3(269.5, 183.3, 12.9)), dot(cell, vec3(113.5, 271.9, 41.3)),
      dot(cell, vec3(57.1, 91.7, 213.7)))) * 43758.5453) - 0.5;
    float spot = chosen * (1.0 - smoothstep(0.18, mix(0.45, 0.6, belly), length(fract(grain) - 0.5 - jitter * 0.55)));
    float close = 1.0 - smoothstep(5.0, 20.0, vFogDepth);
    lit += mix(vec3(0.4, 0.23, 0.06), vec3(0.34, 0.3, 0.23), belly) * spot * (1.0 - isWing) * (1.0 - tail) * close;
    lit = mix(lit, vec3(0.045, 0.03, 0.018), vBeak); // bec sombre, comme en hiver

    lit *= 1.0 - 0.3 * vWave;
    // la brume pâlit un peu moins la bande
    float fog = (1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth)) * (1.0 - 0.2 * vWave);
    lit = mix(lit, uFogColor, fog);
    gl_FragColor = vec4(lit, 1.0);
  }
`;

export function createBirdMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: birdVertex,
    fragmentShader: birdFragment,
    side: THREE.DoubleSide,
    fog: false,
  });
}

// au-delà de cette distance (objectif de 48°), un oiseau ne fait plus qu'une trentaine de pixels
export const LOD_DISTANCE = 40;
const ITEMS = { iPos: 3, iVel: 3, iRoll: 1, iSeed: 1, iWave: 1, iGait: 3 };

function createLevel(base, material, n) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = base.index;
  for (const name of Object.keys(base.attributes)) geometry.setAttribute(name, base.attributes[name]);
  for (const [name, size] of Object.entries(ITEMS)) {
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
  }
  geometry.instanceCount = 0;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

// Deux dessins du même vol : l'oiseau complet près de la caméra, la silhouette au loin. À chaque
// image on répartit les oiseaux entre les deux ; ceux qui dorment (cachés sous l'eau) sont omis.
export function createFlockMeshes(n, material) {
  const seeds = makeSeeds(n);
  const meshes = [createBirdGeometry(), createFarBirdGeometry()].map((base) => createLevel(base, material, n));
  const levels = meshes.map((mesh) => mesh.geometry);
  const arrays = levels.map((geometry) => Object.keys(ITEMS).map((name) => geometry.attributes[name].array));
  const counts = [0, 0];
  const gaits = createGaits(n);
  const { gait } = gaits;

  function update({ pos, vel, roll, agit }, eye, near = LOD_DISTANCE, dt = 0) {
    const near2 = near * near;
    counts[0] = 0;
    counts[1] = 0;
    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      const x = pos[i3], y = pos[i3 + 1], z = pos[i3 + 2];
      if (y < -40) continue;
      const vx = vel[i3], vy = vel[i3 + 1], vz = vel[i3 + 2];
      if (dt > 0) gaits.step(i, dt, Math.sqrt(vx * vx + vy * vy + vz * vz), vy, roll[i], agit[i]);
      const level = (x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2 < near2 ? 0 : 1;
      const k = counts[level]++, k3 = k * 3;
      const [iPos, iVel, iRoll, iSeed, iWave, iGait] = arrays[level];
      iPos[k3] = x; iPos[k3 + 1] = y; iPos[k3 + 2] = z;
      iVel[k3] = vx; iVel[k3 + 1] = vy; iVel[k3 + 2] = vz;
      iGait[k3] = gait[i3]; iGait[k3 + 1] = gait[i3 + 1]; iGait[k3 + 2] = gait[i3 + 2];
      iRoll[k] = roll[i];
      iSeed[k] = seeds[i];
      iWave[k] = agit[i];
    }
    levels.forEach((geometry, level) => {
      const count = counts[level];
      geometry.instanceCount = count;
      meshes[level].visible = count > 0;
      if (!count) return;
      for (const [name, size] of Object.entries(ITEMS)) {
        const attribute = geometry.attributes[name];
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * size); // seule la partie utilisée part au GPU
        attribute.needsUpdate = true;
      }
    });
  }

  const dispose = () => levels.forEach((geometry) => geometry.dispose());
  return { meshes, counts, update, dispose };
}

export function makeSeeds(n) {
  const seeds = new Float32Array(n);
  for (let i = 0; i < n; i++) seeds[i] = (i * 0.6180339887) % 1;
  return seeds;
}
