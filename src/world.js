import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export const SUN_DIR = new THREE.Vector3(-0.72, 0.085, -0.42).normalize();
export const FOG_COLOR = new THREE.Color(0.36, 0.17, 0.16);
export const FOG_DENSITY = 0.00078;

const skyVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fallbackSkyFragment = /* glsl */ `
  uniform vec3 uSunDir;
  uniform float uTime;
  varying vec3 vDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 6; i++) {
      v += a * noise(p);
      p = p * 2.07 + 13.1;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    float sunDot = max(dot(d, uSunDir), 0.0);

    vec3 zenith = vec3(0.03, 0.048, 0.13);
    vec3 mid = vec3(0.26, 0.16, 0.36);
    vec3 rose = vec3(0.7, 0.32, 0.36);
    vec3 horizon = vec3(0.96, 0.5, 0.26);
    vec3 ground = vec3(0.1, 0.06, 0.07);

    vec3 col = mix(horizon, rose, smoothstep(-0.02, 0.12, h));
    col = mix(col, mid, smoothstep(0.08, 0.38, h));
    col = mix(col, zenith, smoothstep(0.32, 0.92, h));
    col = mix(ground, col, smoothstep(-0.18, 0.02, h));

    float glow = pow(sunDot, 6.0);
    float disk = pow(sunDot, 980.0);
    float halo = pow(sunDot, 26.0);
    col += vec3(1.0, 0.46, 0.16) * glow * 0.24;
    col += vec3(1.0, 0.7, 0.36) * halo * 0.3;
    col += vec3(1.1, 0.8, 0.48) * disk * 0.78;

    vec2 cuv = d.xz / max(0.1, h + 0.16);
    float clouds = fbm(cuv * 1.45 + vec2(uTime * 0.007, uTime * 0.003));
    float wisps = fbm(cuv * 3.4 - vec2(uTime * 0.01, 0.0));
    clouds = smoothstep(0.32, 0.7, clouds) * smoothstep(-0.01, 0.14, h) * (1.0 - smoothstep(0.58, 0.94, h));
    wisps = smoothstep(0.48, 0.78, wisps) * smoothstep(0.02, 0.2, h) * 0.35;
    vec3 cloudLit = mix(vec3(0.38, 0.22, 0.3), vec3(1.0, 0.58, 0.34), pow(sunDot, 0.65));
    col = mix(col, cloudLit, clouds * 0.7 + wisps);

    gl_FragColor = vec4(col, 1.0);
  }
`;

const hdriSkyFragment = /* glsl */ `
  uniform sampler2D uEnv;
  uniform float uYaw;
  uniform float uExposure;
  varying vec3 vDir;

  vec3 rotateY(vec3 d, float yaw) {
    float c = cos(yaw);
    float s = sin(yaw);
    return vec3(c * d.x + s * d.z, d.y, -s * d.x + c * d.z);
  }

  vec2 equirectUv(vec3 dir) {
    float u = atan(dir.z, dir.x) * 0.15915494309 + 0.5;
    float v = asin(clamp(dir.y, -1.0, 1.0)) * 0.31830988618 + 0.5;
    return vec2(u, v);
  }

  vec3 tonemap(vec3 x) {
    x *= uExposure;
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }

  void main() {
    vec3 d = rotateY(normalize(vDir), uYaw);
    vec3 hdr = texture2D(uEnv, equirectUv(d)).rgb;
    vec3 col = tonemap(hdr);
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, 1.55);
    col = clamp((col - 0.5) * 1.2 + 0.47, 0.0, 1.0);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const waterVertex = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vFogDepth;

  void main() {
    vec3 p = position;
    float w = sin(p.x * 0.035 + uTime * 0.6) * 0.12
      + sin(p.z * 0.028 - uTime * 0.45) * 0.1
      + sin((p.x + p.z) * 0.06 + uTime * 0.9) * 0.04;
    p.y += w;
    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorld = world.xyz;
    float dx = cos(p.x * 0.035 + uTime * 0.6) * 0.035 * 0.12
      + cos((p.x + p.z) * 0.06 + uTime * 0.9) * 0.06 * 0.04;
    float dz = cos(p.z * 0.028 - uTime * 0.45) * 0.028 * 0.1
      + cos((p.x + p.z) * 0.06 + uTime * 0.9) * 0.06 * 0.04;
    vNormal = normalize(vec3(-dx, 1.0, -dz));
    vec4 mvPosition = viewMatrix * world;
    vFogDepth = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const waterFragment = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform sampler2D uEnv;
  uniform float uYaw;
  uniform float uExposure;
  uniform float uHasEnv;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vFogDepth;

  vec3 rotateY(vec3 d, float yaw) {
    float c = cos(yaw);
    float s = sin(yaw);
    return vec3(c * d.x + s * d.z, d.y, -s * d.x + c * d.z);
  }

  vec2 equirectUv(vec3 dir) {
    float u = atan(dir.z, dir.x) * 0.15915494309 + 0.5;
    float v = asin(clamp(dir.y, -1.0, 1.0)) * 0.31830988618 + 0.5;
    return vec2(u, v);
  }

  vec3 tonemap(vec3 x) {
    x *= uExposure;
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }

  void main() {
    vec3 n = normalize(vNormal);
    vec3 viewDir = normalize(cameraPosition - vWorld);
    float fres = pow(1.0 - max(dot(n, viewDir), 0.0), 2.4);
    vec3 deep = vec3(0.012, 0.014, 0.02);
    vec3 dusk = vec3(0.16, 0.07, 0.06);
    vec3 col = mix(deep, dusk, fres * 0.4);

    if (uHasEnv > 0.5) {
      vec3 refl = reflect(-viewDir, n);
      refl.y = abs(refl.y);
      vec3 sky = tonemap(texture2D(uEnv, equirectUv(rotateY(refl, uYaw))).rgb);
      float luma = dot(sky, vec3(0.2126, 0.7152, 0.0722));
      sky = mix(vec3(luma), sky, 1.35);
      // eau plus sombre que le ciel qu'elle reflète, surtout vue de dessus
      col = mix(col, sky * vec3(0.5, 0.56, 0.66), 0.2 + fres * 0.7);
    } else {
      vec3 sky = vec3(0.12, 0.09, 0.18);
      col = mix(col, sky, fres * 0.22);
    }

    vec3 halfV = normalize(uSunDir + viewDir);
    float spec = pow(max(dot(n, halfV), 0.0), 180.0);
    col += vec3(1.0, 0.62, 0.32) * spec * 0.42;

    float spark = pow(max(dot(reflect(-uSunDir, n), viewDir), 0.0), 70.0);
    col += vec3(1.0, 0.78, 0.48) * spark * 0.18;

    float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    col = mix(col, uFogColor, fog);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const terrainVertex = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying float vFogDepth;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vUv = uv;
    vec4 mvPosition = viewMatrix * world;
    vFogDepth = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const terrainFragment = /* glsl */ `
  uniform sampler2D uMud;
  uniform sampler2D uGrass;
  uniform sampler2D uMudNor;
  uniform sampler2D uGrassNor;
  uniform vec3 uSunDir;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying float vFogDepth;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  void main() {
    float dist = length(vWorld.xz);
    float n = noise(vWorld.xz * 0.018) * 0.55 + noise(vWorld.xz * 0.07) * 0.45;
    float grassMix = smoothstep(178.0, 230.0, dist + n * 18.0);
    vec2 uvMud = vWorld.xz * 0.045;
    vec2 uvGrass = vWorld.xz * 0.038;
    vec3 mud = texture2D(uMud, uvMud).rgb;
    vec3 grass = texture2D(uGrass, uvGrass).rgb;
    vec3 albedo = mix(mud * vec3(0.72, 0.62, 0.52), grass * vec3(0.78, 0.7, 0.52), grassMix);

    vec3 nMud = texture2D(uMudNor, uvMud).xyz * 2.0 - 1.0;
    vec3 nGrass = texture2D(uGrassNor, uvGrass).xyz * 2.0 - 1.0;
    vec3 nTex = mix(nMud, nGrass, grassMix);
    vec3 nrm = normalize(vNormal + vec3(nTex.x, 0.0, nTex.y) * 0.45);

    float ndl = max(dot(nrm, uSunDir), 0.0);
    float hemi = nrm.y * 0.5 + 0.5;
    vec3 col = albedo * (0.16 + 0.22 * hemi);
    col += albedo * vec3(1.0, 0.62, 0.38) * ndl * 0.72;
    col += vec3(0.18, 0.1, 0.12) * (1.0 - ndl) * 0.12;

    float wet = 1.0 - smoothstep(168.0, 186.0, dist);
    col = mix(col, col * vec3(0.45, 0.42, 0.4), wet * 0.55);
    col *= vec3(0.6, 0.62, 0.62); // assez sombre pour que les oiseaux s'en détachent

    float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    col = mix(col, uFogColor, fog);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const mistVertex = /* glsl */ `
  varying vec2 vUv;
  varying float vFogDepth;
  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vFogDepth = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const mistFragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uFogColor;
  varying vec2 vUv;
  varying float vFogDepth;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  void main() {
    vec2 uv = vUv * 6.0 + vec2(uTime * 0.015, uTime * 0.008);
    float n = noise(uv) * 0.6 + noise(uv * 2.3) * 0.4;
    float edge = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x)
      * smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
    float alpha = n * 0.2 * edge;
    gl_FragColor = vec4(uFogColor * 1.12, alpha);
  }
`;

const cardVertex = /* glsl */ `
  uniform float uTime;
  uniform float uWind;
  varying vec2 vUv;
  varying float vFogDepth;
  varying float vShade;

  void main() {
    vUv = uv;
    vec3 p = position;
    float h = uv.y;
    #ifdef USE_INSTANCING
      vec4 world = instanceMatrix * vec4(p, 1.0);
    #else
      vec4 world = modelMatrix * vec4(p, 1.0);
    #endif
    float sway = sin(uTime * 1.35 + world.x * 0.17 + world.z * 0.13) * uWind * h * h;
    world.x += sway;
    world.z += sway * 0.45;
    vShade = 0.72 + 0.28 * h;
    vec4 mvPosition = viewMatrix * world;
    vFogDepth = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const cardFragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uTint;
  uniform vec3 uSunDir;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec2 vUv;
  varying float vFogDepth;
  varying float vShade;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.38) discard;
    vec3 col = tex.rgb * uTint * vShade;
    col += vec3(0.18, 0.1, 0.06) * max(uSunDir.y, 0.0);
    float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    col = mix(col, uFogColor, fog);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const treeVertex = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vColor;
  varying float vFogDepth;
  void main() {
    vColor = color;
    #ifdef USE_INSTANCING
      vec4 world = instanceMatrix * vec4(position, 1.0);
      vNormal = normalize(mat3(instanceMatrix) * normal);
    #else
      vec4 world = modelMatrix * vec4(position, 1.0);
      vNormal = normalize(mat3(modelMatrix) * normal);
    #endif
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    vFogDepth = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const treeFragment = /* glsl */ `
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
    float rim = pow(1.0 - max(dot(n, normalize(cameraPosition - vWorld)), 0.0), 2.0);
    vec3 col = vColor * (0.12 + 0.55 * ndl);
    col += vec3(0.42, 0.2, 0.1) * rim * 0.18;
    float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    col = mix(col, uFogColor, fog);
    gl_FragColor = vec4(col, 1.0);
  }
`;

function hash2(x, z) {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function noise2(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a, b, ux), THREE.MathUtils.lerp(c, d, ux), uz);
}

function shoreRadius(a) {
  return 168 + Math.sin(a * 3.0) * 16 + Math.sin(a * 7.0 + 1.2) * 9 + Math.sin(a * 13.0) * 4;
}

function terrainHeight(x, z) {
  const dist = Math.hypot(x, z);
  const a = Math.atan2(z, x);
  const shore = shoreRadius(a);
  const inland = Math.max(0, dist - shore);
  const rise = Math.min(1, inland / 90);
  const rolling = noise2(x * 0.012, z * 0.012) * 3.4 + noise2(x * 0.035, z * 0.035) * 1.1;
  const hills = Math.max(0, dist - 380) * 0.046
    + Math.sin(a * 2.0 + 0.4) * 16
    + Math.sin(a * 5.0) * 8;
  return 0.07 + rise * (0.7 + rolling) + Math.max(0, hills) * Math.min(1, inland / 220);
}

function scatter(mesh, count, rand, place) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    place(i, p, s, q, rand);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

function makeRng() {
  let a = 17;
  return () => {
    a = (a * 16807) % 2147483647;
    return (a - 1) / 2147483646;
  };
}

function createTerrain() {
  const rings = 56;
  const segs = 160;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const inner = shoreRadius(a) - 1.5;
      const rad = inner + t * (1480 - inner);
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      positions.push(x, terrainHeight(x, z), z);
      uvs.push(s / segs, t);
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const i = r * (segs + 1) + s;
      const j = i + segs + 1;
      // sens trigonométrique vu de dessus, sinon le sol est éliminé au rendu
      indices.push(i, i + 1, j, i + 1, j + 1, j);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createCardGeometry(width, height) {
  const geo = new THREE.BufferGeometry();
  const hw = width * 0.5;
  const positions = [
    -hw, 0, 0, hw, 0, 0, hw, height, 0, -hw, height, 0,
    0, 0, -hw, 0, 0, hw, 0, height, hw, 0, height, -hw,
  ];
  const uvs = [
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
  ];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  geo.computeVertexNormals();
  return geo;
}

function paintReedTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, 256, 512);
  const rand = makeRng();
  for (let i = 0; i < 78; i++) {
    const x = 6 + rand() * 244;
    const lean = (rand() - 0.5) * 22;
    const top = 8 + rand() * 58;
    const w = 1.3 + rand() * 2.2;
    g.strokeStyle = `rgba(${70 + rand() * 40}, ${62 + rand() * 28}, ${32 + rand() * 18}, ${0.75 + rand() * 0.25})`;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, 512);
    g.quadraticCurveTo(x + lean * 0.4, 280, x + lean, top);
    g.stroke();
    if (rand() > 0.35) {
      g.fillStyle = `rgba(${92 + rand() * 30}, ${70 + rand() * 20}, ${38}, 0.9)`;
      g.beginPath();
      g.ellipse(x + lean, top + 8, 2.2, 9 + rand() * 6, lean * 0.02, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function paintGrassTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, 256, 256);
  const rand = makeRng();
  for (let i = 0; i < 70; i++) {
    const x = 16 + rand() * 224;
    const lean = (rand() - 0.5) * 28;
    g.strokeStyle = `rgba(${78 + rand() * 36}, ${70 + rand() * 28}, ${34 + rand() * 16}, ${0.7 + rand() * 0.3})`;
    g.lineWidth = 1 + rand() * 1.6;
    g.beginPath();
    g.moveTo(x, 256);
    g.quadraticCurveTo(x + lean * 0.5, 150, x + lean, 30 + rand() * 50);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTreeGeometry() {
  const trunk = new THREE.CylinderGeometry(0.18, 0.42, 7.6, 5);
  trunk.translate(0, 3.8, 0);
  const crownA = new THREE.IcosahedronGeometry(2.5, 1);
  crownA.scale(1.05, 1.35, 0.95);
  crownA.translate(0.15, 9.2, 0);
  const crownB = new THREE.IcosahedronGeometry(2.05, 1);
  crownB.scale(0.95, 1.25, 1.05);
  crownB.translate(1.15, 11.4, -0.35);
  const crownC = new THREE.IcosahedronGeometry(1.85, 1);
  crownC.scale(1.1, 1.2, 0.9);
  crownC.translate(-1.2, 10.9, 0.55);
  const crownD = new THREE.IcosahedronGeometry(1.45, 1);
  crownD.scale(0.9, 1.3, 0.85);
  crownD.translate(0.1, 13.4, 0.1);
  const geos = [
    { geo: trunk, color: new THREE.Color(0.06, 0.04, 0.03) },
    { geo: crownA, color: new THREE.Color(0.035, 0.04, 0.028) },
    { geo: crownB, color: new THREE.Color(0.04, 0.038, 0.026) },
    { geo: crownC, color: new THREE.Color(0.032, 0.036, 0.024) },
    { geo: crownD, color: new THREE.Color(0.03, 0.034, 0.022) },
  ];
  const positions = [];
  const normals = [];
  const colors = [];
  for (const part of geos) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
      normals.push(n.getX(i), n.getY(i), n.getZ(i));
      colors.push(part.color.r, part.color.g, part.color.b);
    }
    if (g !== part.geo) g.dispose();
    part.geo.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return merged;
}

function loadTexture(url, srgb) {
  return new Promise((resolve, reject) => {
    new THREE.TextureLoader().load(url, (tex) => {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 4;
      if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
      resolve(tex);
    }, undefined, reject);
  });
}

function readChannel(data, index, half) {
  return half ? THREE.DataUtils.fromHalfFloat(data[index]) : data[index];
}

function analyzeHdr(texture) {
  const img = texture.image;
  const data = img.data;
  const width = img.width;
  const height = img.height;
  const half = texture.type === THREE.HalfFloatType;
  let best = -1;
  let bx = 0;
  let by = 0;
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * 4;
      const lum = readChannel(data, i, half) * 0.3
        + readChannel(data, i + 1, half) * 0.5
        + readChannel(data, i + 2, half) * 0.2;
      if (lum > best) {
        best = lum;
        bx = x;
        by = y;
      }
    }
  }
  const u = (bx + 0.5) / width;
  const v = 1 - (by + 0.5) / height;
  const phi = (v - 0.5) * Math.PI;
  const theta = (u - 0.5) * Math.PI * 2;
  const dir = new THREE.Vector3(
    Math.cos(phi) * Math.cos(theta),
    Math.sin(phi),
    Math.cos(phi) * Math.sin(theta),
  ).normalize();
  if (dir.y < 0.035) dir.y = 0.035;
  dir.normalize();

  const fog = new THREE.Color(0, 0, 0);
  let samples = 0;
  const horizonY = Math.floor(height * 0.5);
  for (let x = 0; x < width; x += 8) {
    const i = (horizonY * width + x) * 4;
    fog.r += readChannel(data, i, half);
    fog.g += readChannel(data, i + 1, half);
    fog.b += readChannel(data, i + 2, half);
    samples++;
  }
  fog.multiplyScalar(1 / samples);
  fog.r = fog.r / (fog.r + 1);
  fog.g = fog.g / (fog.g + 1);
  fog.b = fog.b / (fog.b + 1);
  return { dir, fog };
}

function alignSun(dir) {
  // Soleil bas, décalé à droite de la vue Sol pour garder le ciel lisible.
  const want = Math.atan2(-0.18, 0.92);
  const az = Math.atan2(dir.z, dir.x);
  const yaw = want - az;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const aligned = new THREE.Vector3(
    dir.x * c + dir.z * s,
    dir.y,
    -dir.x * s + dir.z * c,
  ).normalize();
  return { dir: aligned, yaw };
}

function makeSky(envMap, yaw) {
  const uniforms = envMap
    ? {
      uEnv: { value: envMap },
      uYaw: { value: yaw },
      uExposure: { value: 0.5 },
    }
    : {
      uSunDir: { value: SUN_DIR.clone() },
      uTime: { value: 0 },
    };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1800, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms,
      vertexShader: skyVertex,
      fragmentShader: envMap ? hdriSkyFragment : fallbackSkyFragment,
    }),
  );
  sky.frustumCulled = false;
  return { sky, uniforms };
}

export async function createWorld(scene) {
  let envMap = null;
  let yaw = 0;
  let mud = null;
  let grass = null;
  let mudNor = null;
  let grassNor = null;

  try {
    const hdr = await new HDRLoader().loadAsync('/env/belfast_sunset_puresky_2k.hdr');
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    hdr.magFilter = THREE.LinearFilter;
    hdr.minFilter = THREE.LinearFilter;
    const analyzed = analyzeHdr(hdr);
    const aligned = alignSun(analyzed.dir);
    SUN_DIR.copy(aligned.dir);
    FOG_COLOR.copy(analyzed.fog).lerp(new THREE.Color(0.42, 0.22, 0.18), 0.28);
    yaw = aligned.yaw;
    envMap = hdr;
    [mud, grass, mudNor, grassNor] = await Promise.all([
      loadTexture('/env/mud_diff.jpg', true),
      loadTexture('/env/grass_diff.jpg', true),
      loadTexture('/env/mud_nor.jpg', false),
      loadTexture('/env/grass_nor.jpg', false),
    ]);
  } catch {
    envMap = null;
  }

  const { sky, uniforms: skyUniforms } = makeSky(envMap, yaw);
  scene.add(sky);

  const waterUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: SUN_DIR.clone() },
    uFogColor: { value: FOG_COLOR.clone() },
    uFogDensity: { value: FOG_DENSITY },
    uEnv: { value: envMap },
    uYaw: { value: yaw },
    uExposure: { value: 0.5 },
    uHasEnv: { value: envMap ? 1 : 0 },
  };
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(2200, 2200, 96, 96),
    new THREE.ShaderMaterial({
      uniforms: waterUniforms,
      vertexShader: waterVertex,
      fragmentShader: waterFragment,
    }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.02;
  scene.add(water);

  const fallbackMud = mud || new THREE.DataTexture(new Uint8Array([42, 32, 24, 255]), 1, 1);
  const fallbackGrass = grass || new THREE.DataTexture(new Uint8Array([92, 78, 48, 255]), 1, 1);
  const fallbackNor = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  fallbackMud.needsUpdate = true;
  fallbackGrass.needsUpdate = true;
  fallbackNor.needsUpdate = true;

  const terrainUniforms = {
    uMud: { value: fallbackMud },
    uGrass: { value: fallbackGrass },
    uMudNor: { value: mudNor || fallbackNor },
    uGrassNor: { value: grassNor || fallbackNor },
    uSunDir: { value: SUN_DIR.clone() },
    uFogColor: { value: FOG_COLOR.clone() },
    uFogDensity: { value: FOG_DENSITY },
  };
  const terrain = new THREE.Mesh(
    createTerrain(),
    new THREE.ShaderMaterial({
      uniforms: terrainUniforms,
      vertexShader: terrainVertex,
      fragmentShader: terrainFragment,
    }),
  );
  scene.add(terrain);

  const mistUniforms = {
    uTime: { value: 0 },
    uFogColor: { value: FOG_COLOR.clone() },
  };
  const mist = new THREE.Mesh(
    new THREE.PlaneGeometry(900, 900, 1, 1),
    new THREE.ShaderMaterial({
      uniforms: mistUniforms,
      vertexShader: mistVertex,
      fragmentShader: mistFragment,
      transparent: true,
      depthWrite: false,
    }),
  );
  mist.rotation.x = -Math.PI / 2;
  mist.position.y = 1.35;
  scene.add(mist);

  const rand = makeRng();
  const reedMap = paintReedTexture();
  const grassMap = paintGrassTexture();
  const reedUniforms = {
    uTime: { value: 0 },
    uWind: { value: 0.22 },
    uMap: { value: reedMap },
    uTint: { value: new THREE.Color(0.42, 0.32, 0.18) },
    uSunDir: { value: SUN_DIR.clone() },
    uFogColor: { value: FOG_COLOR.clone() },
    uFogDensity: { value: FOG_DENSITY },
  };
  const reeds = new THREE.InstancedMesh(
    createCardGeometry(2.6, 4.8),
    new THREE.ShaderMaterial({
      uniforms: reedUniforms,
      vertexShader: cardVertex,
      fragmentShader: cardFragment,
      side: THREE.DoubleSide,
    }),
    2800,
  );
  const clumps = [];
  for (let c = 0; c < 56; c++) {
    const a = (c / 56) * Math.PI * 2 + rand() * 0.08;
    clumps.push({ a, r: shoreRadius(a) - 5 - rand() * 14, spread: 9 + rand() * 12 });
  }
  scatter(reeds, reeds.count, rand, (i, p, s, q) => {
    const clump = clumps[i % clumps.length];
    const a = clump.a + (rand() - 0.5) * 0.16;
    const r = clump.r + (rand() - 0.5) * clump.spread;
    const h = 0.78 + rand() * 0.55;
    p.set(Math.cos(a) * r, 0.0, Math.sin(a) * r);
    s.set(0.85 + rand() * 0.7, h, 0.85 + rand() * 0.7);
    q.setFromEuler(new THREE.Euler(0, rand() * Math.PI, 0));
  });
  scene.add(reeds);

  const tuftUniforms = {
    uTime: { value: 0 },
    uWind: { value: 0.16 },
    uMap: { value: grassMap },
    uTint: { value: new THREE.Color(0.62, 0.52, 0.32) },
    uSunDir: { value: SUN_DIR.clone() },
    uFogColor: { value: FOG_COLOR.clone() },
    uFogDensity: { value: FOG_DENSITY },
  };
  const tufts = new THREE.InstancedMesh(
    createCardGeometry(1.3, 1.15),
    new THREE.ShaderMaterial({
      uniforms: tuftUniforms,
      vertexShader: cardVertex,
      fragmentShader: cardFragment,
      side: THREE.DoubleSide,
    }),
    900,
  );
  scatter(tufts, tufts.count, rand, (i, p, s, q) => {
    const a = rand() * Math.PI * 2;
    const r = shoreRadius(a) + 4 + rand() * 70;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    p.set(x, terrainHeight(x, z), z);
    const sc = 0.7 + rand() * 0.8;
    s.set(sc, sc * (0.8 + rand() * 0.5), sc);
    q.setFromEuler(new THREE.Euler(0, rand() * Math.PI, 0));
  });
  scene.add(tufts);

  const treeUniforms = {
    uSunDir: { value: SUN_DIR.clone() },
    uFogColor: { value: FOG_COLOR.clone() },
    uFogDensity: { value: FOG_DENSITY },
  };
  const trees = new THREE.InstancedMesh(
    createTreeGeometry(),
    new THREE.ShaderMaterial({
      uniforms: treeUniforms,
      vertexShader: treeVertex,
      fragmentShader: treeFragment,
      vertexColors: true,
    }),
    240,
  );
  scatter(trees, trees.count, rand, (i, p, s, q) => {
    const a = rand() * Math.PI * 2;
    const band = i < 150 ? 0 : 1;
    const r = (band === 0 ? 300 : 500) + rand() * (band === 0 ? 140 : 240);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const sc = (band === 0 ? 0.82 : 1.05) + rand() * 0.7;
    p.set(x, terrainHeight(x, z), z);
    s.set(sc * (0.85 + rand() * 0.3), sc, sc * (0.85 + rand() * 0.3));
    q.setFromEuler(new THREE.Euler(0, rand() * Math.PI, 0));
  });
  scene.add(trees);

  const hemi = new THREE.HemisphereLight(0x8a6a88, 0x1a1010, 0.35);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffb070, 0.85);
  sun.position.copy(SUN_DIR).multiplyScalar(200);
  scene.add(sun);

  scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);
  scene.background = FOG_COLOR.clone();

  return {
    sky,
    water,
    update(camera, time) {
      sky.position.copy(camera.position);
      if (skyUniforms.uTime) skyUniforms.uTime.value = time;
      waterUniforms.uTime.value = time;
      mistUniforms.uTime.value = time;
      reedUniforms.uTime.value = time;
      tuftUniforms.uTime.value = time;
    },
  };
}
