import * as THREE from 'three';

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

const birdVertex = /* glsl */ `
  attribute vec3 iPos;
  attribute vec3 iVel;
  attribute float iRoll;
  attribute float iSeed;
  attribute float iWave;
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

    float freq = 30.0 + iSeed * 16.0;
    float phase = uTime * freq + iSeed * 37.0;
    float glide = smoothstep(0.2, 0.62, sin(uTime * (0.28 + iSeed * 0.2) + iSeed * 9.0));
    float w = max(wing, 0.0);
    // la pointe suit le poignet avec retard : l'aile se courbe au lieu de pivoter d'un bloc
    float beat = mix(sin(phase - w * 1.1), 0.12, glide);
    float upstroke = mix(max(cos(phase - w), 0.0), 0.0, glide);
    // au sol (vitesse de marche) : ailes repliées le long du corps
    float walking = 1.0 - step(1.5, speed);
    float span = abs(position.x);
    vec3 local = position;
    local.y += w * span * beat * 1.0 * uFlap;
    // à la remontée, la main se replie vers l'arrière
    local.z -= w * w * span * upstroke * 0.4 * uFlap;
    local.x *= 1.0 - w * w * upstroke * 0.16 * uFlap;
    if (walking > 0.5 && w > 0.0) {
      local = vec3(position.x * 0.18, position.y + 0.012 * w, position.z - 0.055 * w);
    }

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
    local_n.x -= w * beat * uFlap * sign(position.x) * step(0.001, w);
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
    lit += irid * shine * uIridescence * (1.0 - isWing) * near;

    // ailes et queue gris-brun, plus claires que le corps ; bord de fuite liseré de chamois
    float span = clamp(abs(vLocal.x) / 0.214, 0.0, 1.0);
    float tail = step(vLocal.z, -0.092) * (1.0 - isWing);
    float light = 0.55 + 0.45 * wrap;
    lit += vec3(0.05, 0.037, 0.026) * max(isWing * (1.0 - 0.45 * span), tail) * light * (0.35 + 0.65 * near);
    float feather = smoothstep(0.4, 1.0, sin((abs(vLocal.x) * 0.9 - vLocal.z * 0.45) * 330.0));
    lit += vec3(0.012, 0.009, 0.006) * feather * isWing * near;
    float edge = smoothstep(-0.03, -0.062, vLocal.z - abs(vLocal.x) * -0.02);
    lit += vec3(0.07, 0.05, 0.03) * edge * isWing * (1.0 - span) * near;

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
    lit += mix(vec3(0.16, 0.1, 0.05), vec3(0.34, 0.3, 0.23), belly) * spot * (1.0 - isWing) * (1.0 - tail) * close;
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

export function bindFlockAttributes(geometry, pos, vel, roll, seeds, wave) {
  const iPos = new THREE.InstancedBufferAttribute(pos, 3);
  const iVel = new THREE.InstancedBufferAttribute(vel, 3);
  const iRoll = new THREE.InstancedBufferAttribute(roll, 1);
  const iSeed = new THREE.InstancedBufferAttribute(seeds, 1);
  iPos.setUsage(THREE.DynamicDrawUsage);
  iVel.setUsage(THREE.DynamicDrawUsage);
  iRoll.setUsage(THREE.DynamicDrawUsage);
  const iWave = new THREE.InstancedBufferAttribute(wave, 1);
  iWave.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('iWave', iWave);
  geometry.setAttribute('iPos', iPos);
  geometry.setAttribute('iVel', iVel);
  geometry.setAttribute('iRoll', iRoll);
  geometry.setAttribute('iSeed', iSeed);
  return { iPos, iVel, iRoll, iWave };
}

export function makeSeeds(n) {
  const seeds = new Float32Array(n);
  for (let i = 0; i < n; i++) seeds[i] = (i * 0.6180339887) % 1;
  return seeds;
}
