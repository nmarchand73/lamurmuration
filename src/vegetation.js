// Arbres et buissons : quelques formes basses, répétées en bosquets.
import * as THREE from 'three';
import { shoreRadius } from './shore.js';
import { noise2, terrainHeight } from './terrain.js';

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

function plant(scene, material, geometry, count, rand, accept, size) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
  let placed = 0;
  for (let tries = 0; placed < count && tries < count * 40; tries++) {
    const a = rand() * Math.PI * 2;
    const inland = accept.from + rand() * rand() * accept.to;
    const r = shoreRadius(a) + inland;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const y = terrainHeight(x, z);
    if (rand() > accept.chance(x, y, z)) continue;
    const scale = size(rand);
    p.set(x, y - 0.3, z);
    s.set(scale * (0.8 + rand() * 0.4), scale * (0.8 + rand() * 0.45), scale * (0.8 + rand() * 0.4));
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    mesh.setMatrixAt(placed, m.compose(p, q, s));
    mesh.setColorAt(placed, tint.setRGB(...TINTS[Math.floor(rand() * TINTS.length)]));
    placed++;
  }
  mesh.count = placed;
  mesh.frustumCulled = false;
  scene.add(mesh);
}

export function createVegetation(scene, uniforms) {
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, vertexColors: true, side: THREE.DoubleSide });
  const rand = rng(29);
  // feuillus en bas, conifères sur les hauteurs, quelques arbres isolés dans les prés
  plant(scene, material, broadleaf(), 1400, rand, {
    from: 26, to: 620,
    chance: (x, y, z) => (forestAt(x, z) + 0.02) * (1 - THREE.MathUtils.smoothstep(y, 22, 52)),
  }, (r) => 0.7 + r() * 0.75);
  plant(scene, material, conifer(), 2600, rand, {
    from: 40, to: 800,
    chance: (x, y, z) => forestAt(x, z) * (0.12 + 0.88 * THREE.MathUtils.smoothstep(y, 8, 34)) * (1 - THREE.MathUtils.smoothstep(y, 75, 105)),
  }, (r) => 0.65 + r() * 0.7);
  // forêts lointaines sur les montagnes, pour qu'elles ne soient pas nues
  plant(scene, material, conifer(), 2000, rand, {
    from: 380, to: 620,
    chance: (x, y, z) => forestAt(x * 0.6, z * 0.6) * (1 - THREE.MathUtils.smoothstep(y, 95, 140)),
  }, (r) => 1.1 + r() * 0.9);
  plant(scene, material, bush(), 2200, rand, {
    from: 6, to: 330,
    chance: (x, y, z) => 0.15 + 0.85 * noise2(x * 0.03 + 11, z * 0.03) ** 2,
  }, (r) => 0.6 + r() * 1.1);
}
