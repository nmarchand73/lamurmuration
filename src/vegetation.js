// Arbres et buissons : quelques formes basses, répétées en bosquets.
import * as THREE from 'three';
import { shoreRadius } from './shore.js';
import { noise2, terrainHeight, FIELDS, FIELD_RADIUS } from './terrain.js';

const vertexShader = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vColor;
  varying float vFogDepth;
  void main() {
    vColor = color;
    #ifdef USE_INSTANCING_COLOR
      vColor *= instanceColor;
    #endif
    vec4 world = instanceMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(instanceMatrix) * normal);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    vFogDepth = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const fragmentShader = /* glsl */ `
  float grain(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    vec4 k = vec4(dot(i, vec3(1.0, 57.0, 113.0))) + vec4(0.0, 1.0, 57.0, 58.0);
    vec4 a = fract(sin(k) * 43758.5453), b = fract(sin(k + 113.0) * 43758.5453);
    vec4 m = mix(a, b, f.z);
    return mix(mix(m.x, m.y, f.x), mix(m.z, m.w, f.x), f.y);
  }

  uniform vec3 uSunDir;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vColor;
  varying float vFogDepth;

  void main() {
    vec3 n = normalize(vNormal);
    float ndl = max(dot(n, uSunDir), 0.0);
    float facing = abs(dot(n, normalize(cameraPosition - vWorld)));
    float rim = pow(1.0 - facing, 2.0);
    // feuillage : bord déchiqueté et mouchetures, au lieu de facettes nettes
    float leaf = grain(vWorld * 2.1);
    if (vColor.g > vColor.r && leaf < 0.62 - facing) discard;
    // ciel par le dessus, soleil rasant de côté
    vec3 col = vColor * (0.22 + 0.3 * max(n.y, 0.0) + 1.1 * ndl) * (0.65 + 0.7 * leaf);
    col += vec3(0.42, 0.2, 0.1) * rim * 0.07;
    float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    col = mix(col, uFogColor, fog);
    gl_FragColor = vec4(col, 1.0);
  }
`;

// 0..1 : densité du bois à cet endroit (bosquets en grandes taches)
export function forestAt(x, z) {
  const n = noise2(x * 0.0105 + 31, z * 0.0105) * 0.72 + noise2(x * 0.034, z * 0.034 + 5) * 0.28;
  return THREE.MathUtils.smoothstep(n, 0.5, 0.68);
}

function rng(seed) {
  let a = seed;
  return () => {
    a = (a * 16807) % 2147483647;
    return (a - 1) / 2147483646;
  };
}

// réunit des morceaux colorés en une seule géométrie ; les sommets sont bousculés
// (de la même façon s'ils sont au même endroit) pour casser les silhouettes lisses
function merge(parts) {
  const positions = [], normals = [], colors = [];
  for (const { geo, color, jitter = 0, core = 0 } of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const k = Math.sin(x * 12.9 + y * 78.2 + z * 37.7) * 43758.5453;
      const d = (k - Math.floor(k) - 0.5) * jitter;
      positions.push(x + d, y + d * 0.7, z - d);
    }
    colors.push(...Array.from({ length: p.count }, () => color).flat());
    const flat = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      if (!core) {
        normals.push(flat.getX(i), flat.getY(i), flat.getZ(i));
        continue;
      }
      const k = positions.length - (p.count - i) * 3;
      const nx = positions[k], ny = positions[k + 1] - core, nz = positions[k + 2];
      const l = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / l, ny / l, nz / l);
    }
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return merged;
}

const TRUNK = [0.07, 0.048, 0.032];

function clumps(rand, count, centre, spread, size, color) {
  return Array.from({ length: count }, () => {
    const a = rand() * Math.PI * 2, h = rand() * 2 - 1;
    const r = Math.sqrt(1 - h * h) * (0.45 + 0.55 * rand());
    const geo = new THREE.IcosahedronGeometry(size * (0.7 + 0.6 * rand()), 0);
    geo.rotateX(rand() * 3).rotateY(rand() * 3);
    geo.translate(Math.cos(a) * r * spread[0], centre + h * spread[1], Math.sin(a) * r * spread[0]);
    const shade = 0.75 + 0.5 * ((h + 1) / 2);
    return { geo, color: color.map((c) => c * shade), jitter: size * 0.55, core: centre };
  });
}

function broadleaf() {
  const trunk = new THREE.CylinderGeometry(0.22, 0.45, 5, 5).translate(0, 2.3, 0);
  return merge([{ geo: trunk, color: TRUNK }, ...clumps(rng(5), 24, 7, [3, 3], 1.2, [0.062, 0.085, 0.032])]);
}

function conifer() {
  const tiers = [[2.6, 4.4, 2.2], [2.15, 4, 4.4], [1.65, 3.6, 6.5], [1.05, 3.2, 8.5]];
  return merge([
    { geo: new THREE.CylinderGeometry(0.18, 0.34, 3, 5).translate(0, 1.4, 0), color: TRUNK },
    ...tiers.map(([r, h, y], k) => ({
      geo: new THREE.ConeGeometry(r, h, 8, 1, true).rotateY(k * 0.8).translate(0, y + h / 2 - 0.8, 0),
      color: [0.032, 0.062, 0.042].map((c) => c * (0.85 + k * 0.14)),
      jitter: 0.6,
    })),
  ]);
}

function bush() {
  return merge(clumps(rng(11), 6, 0.8, [1.4, 0.55], 0.85, [0.08, 0.09, 0.036]));
}

// teintes d'automne léger, propres à chaque pied
const TINTS = [[1, 1, 1], [1.25, 1.05, 0.8], [0.8, 0.95, 0.9], [1.7, 1.05, 0.55], [0.9, 1.15, 0.85]];

// formes simplifiées pour le lointain
function farBroadleaf() {
  return merge(clumps(rng(5), 4, 7, [2.1, 2], 2.4, [0.062, 0.085, 0.032]));
}

function farConifer() {
  return merge([{ geo: new THREE.ConeGeometry(2.5, 11, 5, 1, true).translate(0, 6, 0), color: [0.034, 0.066, 0.044] }]);
}

// les cimes, rangées par cases : la caméra les consulte pour ne pas filmer depuis un feuillage
const CELL = 10;
const crowns = new Map();
const key = (x, z) => Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
function record(spots, radius, height) {
  for (const { matrix } of spots) {
    const e = matrix.elements;
    const wide = Math.hypot(e[0], e[1], e[2]), tall = e[5];
    const crown = { x: e[12], z: e[14], r: radius * wide, top: e[13] + height * tall };
    const k = key(crown.x, crown.z);
    if (!crowns.has(k)) crowns.set(k, []);
    crowns.get(k).push(crown);
  }
}

// hauteur du feuillage à cet endroit (0 : rien au-dessus)
export function canopyAt(x, z) {
  let top = 0;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (const c of crowns.get(key(x + i * CELL, z + j * CELL)) || []) {
        if (c.top > top && Math.hypot(x - c.x, z - c.z) < c.r + 1) top = c.top;
      }
    }
  }
  return top;
}

const TILE = 400, REACH = 2400; // m : côté d'une tuile, rayon planté autour du lac
const DETAIL = 550, VISIBLE = 2300; // m : arbres détaillés jusqu'ici, puis simplifiés, puis rien

// place les pieds d'une espèce sur une tuile
function scatterTile(rand, x0, z0, tries, chance, size) {
  const spots = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let k = 0; k < tries; k++) {
    const x = x0 + rand() * TILE, z = z0 + rand() * TILE;
    const luck = rand();
    const inland = Math.hypot(x, z) - shoreRadius(Math.atan2(z, x));
    if (inland < 6 || FIELDS.some(([fx, fz]) => Math.hypot(x - fx, z - fz) < FIELD_RADIUS)) continue;
    const odds = chance(x, z, inland);
    if (luck > odds.first) continue;
    const y = terrainHeight(x, z);
    if (luck > odds.first * odds.height(y)) continue;
    const scale = size(rand);
    spots.push({
      matrix: new THREE.Matrix4().compose(
        new THREE.Vector3(x, y - 0.7, z),
        new THREE.Quaternion().setFromAxisAngle(up, rand() * Math.PI * 2),
        new THREE.Vector3(scale * (0.8 + rand() * 0.4), scale * (0.8 + rand() * 0.45), scale * (0.8 + rand() * 0.4)),
      ),
      tint: TINTS[Math.floor(rand() * TINTS.length)],
    });
  }
  return spots;
}

function instances(scene, material, geometry, spots) {
  const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
  const tint = new THREE.Color();
  spots.forEach((spot, i) => {
    mesh.setMatrixAt(i, spot.matrix);
    mesh.setColorAt(i, tint.setRGB(...spot.tint));
  });
  mesh.computeBoundingSphere(); // la tuile hors champ n'est pas dessinée
  scene.add(mesh);
  return mesh;
}

// Des bosquets sur tout le trajet du voyage, découpés en tuiles.
export function createVegetation(scene, uniforms) {
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, vertexColors: true, side: THREE.DoubleSide });
  const shapes = { broadleaf: broadleaf(), conifer: conifer(), bush: bush(), farBroadleaf: farBroadleaf(), farConifer: farConifer() };
  const step = THREE.MathUtils.smoothstep;
  const tiles = [];
  for (let x0 = -REACH; x0 < REACH; x0 += TILE) {
    for (let z0 = -REACH; z0 < REACH; z0 += TILE) {
      const cx = x0 + TILE / 2, cz = z0 + TILE / 2;
      if (Math.hypot(cx, cz) > REACH) continue;
      const rand = rng(1 + ((x0 + REACH) / TILE) * 1009 + ((z0 + REACH) / TILE) * 9176);
      // feuillus en bas, conifères sur les hauteurs, quelques arbres isolés dans les prés
      const leafy = scatterTile(rand, x0, z0, 420, (x, z) => ({
        first: forestAt(x, z) + 0.02, height: (y) => 1 - step(y, 22, 52),
      }), (r) => 0.7 + r() * 0.75);
      const firs = scatterTile(rand, x0, z0, 1100, (x, z) => ({
        first: forestAt(x, z), height: (y) => (0.12 + 0.88 * step(y, 8, 34)) * (1 - step(y, 100, 150)),
      }), (r) => 0.65 + r() * 0.8);
      const bushes = scatterTile(rand, x0, z0, 260, (x, z, inland) => ({
        first: (0.15 + 0.85 * noise2(x * 0.03 + 11, z * 0.03) ** 2) * (inland < 330 ? 1 : 0.3), height: () => 1,
      }), (r) => 0.6 + r() * 1.1);
      record(leafy, 4.2, 10);
      record(firs, 2.8, 11.5);
      record(bushes, 2.2, 2);
      tiles.push({
        x: cx, z: cz,
        near: [
          instances(scene, material, shapes.broadleaf, leafy),
          instances(scene, material, shapes.conifer, firs),
          instances(scene, material, shapes.bush, bushes),
        ],
        far: [
          instances(scene, material, shapes.farBroadleaf, leafy),
          instances(scene, material, shapes.farConifer, firs),
        ],
      });
    }
  }
  return {
    update(eye) {
      for (const tile of tiles) {
        const d = Math.hypot(tile.x - eye.x, tile.z - eye.z);
        for (const mesh of tile.near) mesh.visible = d < DETAIL;
        for (const mesh of tile.far) mesh.visible = d >= DETAIL && d < VISIBLE;
      }
    },
  };
}
