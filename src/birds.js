import * as THREE from 'three';

// Étourneau low-poly : x = droite, y = haut, z = avant. Envergure ≈ 0,42 m.
export function createBirdGeometry() {
  const positions = [];
  const normals = [];
  const wings = [];

  const addTri = (a, b, c, wing) => {
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
    let nx = aby * acz - abz * acy;
    let ny = abz * acx - abx * acz;
    let nz = abx * acy - aby * acx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (const p of [a, b, c]) {
      positions.push(p[0], p[1], p[2]);
      normals.push(nx, ny, nz);
      wings.push(wing);
    }
  };

  const nose = [0, 0.006, 0.125];
  const crown = [0, 0.03, 0.068];
  const belly = [0, -0.02, 0.018];
  const left = [-0.03, 0.002, 0.012];
  const right = [0.03, 0.002, 0.012];
  const rump = [0, 0.012, -0.068];
  const tailL = [-0.038, 0.005, -0.158];
  const tailR = [0.038, 0.005, -0.158];
  const tailC = [0, 0.008, -0.176];
  const beak = [0, -0.001, 0.168];
  const throat = [0, -0.012, 0.09];

  addTri(nose, crown, left, 0);
  addTri(nose, right, crown, 0);
  addTri(nose, left, throat, 0);
  addTri(nose, throat, right, 0);
  addTri(throat, left, belly, 0);
  addTri(throat, belly, right, 0);
  addTri(crown, rump, left, 0);
  addTri(crown, right, rump, 0);
  addTri(left, rump, belly, 0);
  addTri(right, belly, rump, 0);
  addTri(nose, beak, crown, 0);
  addTri(rump, tailL, tailC, 0);
  addTri(rump, tailC, tailR, 0);
  addTri(rump, tailR, tailL, 0);

  const wing = (side) => {
    const s = side;
    const rootF = [s * 0.032, 0.008, 0.048];
    const rootB = [s * 0.03, 0.002, -0.042];
    const midF = [s * 0.105, 0.014, 0.018];
    const midM = [s * 0.112, 0.01, -0.018];
    const midB = [s * 0.108, 0.004, -0.058];
    const tipF = [s * 0.188, 0.012, -0.008];
    const tip = [s * 0.214, 0.008, -0.034];
    const tipB = [s * 0.176, 0.004, -0.062];
    if (s < 0) {
      addTri(rootF, midF, rootB, 0.28);
      addTri(rootB, midF, midM, 0.4);
      addTri(rootB, midM, midB, 0.48);
      addTri(midF, tipF, midM, 0.72);
      addTri(midM, tipF, tip, 0.88);
      addTri(midM, tip, tipB, 0.94);
      addTri(midM, tipB, midB, 0.7);
    } else {
      addTri(rootF, rootB, midF, 0.28);
      addTri(rootB, midM, midF, 0.4);
      addTri(rootB, midB, midM, 0.48);
      addTri(midF, midM, tipF, 0.72);
      addTri(midM, tip, tipF, 0.88);
      addTri(midM, tipB, tip, 0.94);
      addTri(midM, midB, tipB, 0.7);
    }
  };
  wing(-1);
  wing(1);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('wing', new THREE.Float32BufferAttribute(wings, 1));
  return geometry;
}

const birdVertex = /* glsl */ `
  attribute vec3 iPos;
  attribute vec3 iVel;
  attribute float iRoll;
  attribute float iSeed;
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

  void main() {
    float speed = length(iVel);
    vec3 fwd = speed > 1e-4 ? iVel / speed : vec3(0.0, 0.0, 1.0);
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
    if (length(right) < 1e-4) right = vec3(1.0, 0.0, 0.0);
    vec3 up = normalize(cross(fwd, right));

    float c = cos(iRoll);
    float s = sin(iRoll);
    vec3 r2 = right * c + up * s;
    vec3 u2 = up * c - right * s;

    float freq = 30.0 + iSeed * 16.0;
    float phase = uTime * freq + iSeed * 37.0;
    float glide = smoothstep(0.2, 0.62, sin(uTime * (0.28 + iSeed * 0.2) + iSeed * 9.0));
    float beat = mix(sin(phase), 0.12, glide);
    vec3 local = position;
    local.y += wing * abs(position.x) * beat * 1.05 * uFlap;
    local.z += wing * abs(position.x) * beat * 0.14 * uFlap;
    local.x += wing * sign(position.x) * abs(beat) * 0.012 * uFlap;

    float dist = length(cameraPosition - iPos);
    float scale = uScale * mix(1.05, 1.85, smoothstep(18.0, 90.0, dist));
    local *= scale;

    vec3 world = iPos + r2 * local.x + u2 * local.y + fwd * local.z;
    vec3 n = normalize(r2 * normal.x + u2 * normal.y + fwd * normal.z);

    vNormal = n;
    vWorld = world;
    vWing = wing;
    vSeed = iSeed;
    vFlash = abs(iRoll);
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

  void main() {
    vec3 n = normalize(vNormal);
    vec3 viewDir = normalize(cameraPosition - vWorld);
    float ndl = max(dot(n, uSunDir), 0.0);
    float wrap = max(dot(n, uSunDir) * 0.5 + 0.5, 0.0);
    float hemi = n.y * 0.5 + 0.5;
    float rim = pow(1.0 - max(dot(n, viewDir), 0.0), 2.2);
    float underside = max(-n.y, 0.0);

    vec3 base = mix(vec3(0.01, 0.012, 0.018), vec3(0.028, 0.026, 0.024), vSeed * 0.4);
    vec3 lit = base;
    lit += uSkyColor * (0.035 + 0.045 * hemi);
    lit += uGroundColor * 0.025 * (1.0 - hemi);
    lit += uSunColor * ndl * 0.07;
    lit += uSunColor * wrap * 0.018;

    // flash d'aile : le dessous s'éclaire quand l'oiseau s'incline
    lit += vec3(0.22, 0.18, 0.16) * underside * vWing * (0.18 + 0.7 * vFlash);

    float flash = pow(max(dot(n, normalize(uSunDir + viewDir)), 0.0), 16.0);
    vec3 irid = mix(vec3(0.08, 0.22, 0.16), vec3(0.22, 0.08, 0.28), 0.5 + 0.5 * sin(vSeed * 12.0 + n.x * 4.0));
    lit += irid * (rim * 0.32 + flash * 0.8) * uIridescence * (0.3 + 0.7 * vWing);
    lit += uSunColor * rim * 0.07;

    float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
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

export function createFalconMaterial() {
  return new THREE.MeshBasicMaterial({
    color: 0xc2501c, // roux, pour le distinguer des étourneaux
    side: THREE.DoubleSide,
  });
}

export function bindFlockAttributes(geometry, pos, vel, roll, seeds) {
  const iPos = new THREE.InstancedBufferAttribute(pos, 3);
  const iVel = new THREE.InstancedBufferAttribute(vel, 3);
  const iRoll = new THREE.InstancedBufferAttribute(roll, 1);
  const iSeed = new THREE.InstancedBufferAttribute(seeds, 1);
  iPos.setUsage(THREE.DynamicDrawUsage);
  iVel.setUsage(THREE.DynamicDrawUsage);
  iRoll.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('iPos', iPos);
  geometry.setAttribute('iVel', iVel);
  geometry.setAttribute('iRoll', iRoll);
  geometry.setAttribute('iSeed', iSeed);
  return { iPos, iVel, iRoll };
}

export function makeSeeds(n) {
  const seeds = new Float32Array(n);
  for (let i = 0; i < n; i++) seeds[i] = (i * 0.6180339887) % 1;
  return seeds;
}
