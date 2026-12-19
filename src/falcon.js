import * as THREE from 'three';

// Faucon pèlerin : x = droite, y = haut, z = bec. Envergure ≈ 2,7 m : grossi pour rester
// lisible depuis la caméra (les étourneaux dessinés font ≈ 0,8 m).
const SLATE = 0x66748c, DARK = 0x1a1f2b, RUST = 0x9a683a;

function mesh(triangles, color, side) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(triangles.flat(2), 3));
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, side, fog: false }));
}

// dos bleu ardoise (se détache de la terre), dessous roux foncé (tranche sur le ciel)
const sheet = (triangles) => new THREE.Group().add(
  mesh(triangles, SLATE, THREE.FrontSide),
  mesh(triangles, RUST, THREE.BackSide),
);

export function createFalcon() {
  const bird = new THREE.Group();
  bird.scale.setScalar(1.5);

  const nose = [0, 0.03, 0.42], back = [0, 0.11, 0.08], belly = [0, -0.11, 0.08];
  const l = [-0.11, 0, 0.1], r = [0.11, 0, 0.1], rump = [0, 0.01, -0.32];
  bird.add(mesh([[nose, l, back], [nose, back, r], [back, l, rump], [back, rump, r]], SLATE, THREE.DoubleSide));
  bird.add(mesh([[nose, belly, l], [nose, r, belly], [belly, rump, l], [belly, r, rump]], RUST, THREE.DoubleSide));
  // calotte sombre et queue
  bird.add(mesh([[[0, 0.05, 0.44], [-0.07, 0.07, 0.27], [0.07, 0.07, 0.27]]], DARK, THREE.DoubleSide));
  bird.add(mesh([
    [[0, 0.01, -0.26], [-0.13, 0, -0.56], [0.13, 0, -0.56]],
  ], DARK, THREE.DoubleSide));

  const wings = [-1, 1].map((s) => {
    // l'ordre des sommets garde la face « dessus » vers le haut des deux côtés
    const up = (a, b, c) => (s > 0 ? [a, b, c] : [a, c, b]);
    const inner = sheet([
      up([0, 0, 0.14], [s * 0.42, 0, 0.11], [0, 0, -0.16]),
      up([0, 0, -0.16], [s * 0.42, 0, 0.11], [s * 0.42, 0, -0.12]),
    ]);
    const outer = sheet([
      up([0, 0, 0.11], [s * 0.48, 0, -0.14], [0, 0, -0.12]),
    ]);
    inner.position.set(s * 0.08, 0.03, 0.05);
    outer.position.x = s * 0.42;
    inner.add(outer);
    bird.add(inner);
    return { s, inner, outer };
  });

  // flap, fold dans [0, 1] ; phase du battement en radians
  bird.userData.pose = (phase, flap, fold) => {
    for (const { s, inner, outer } of wings) {
      inner.rotation.z = s * (Math.sin(phase) * 0.75 * flap + 0.06);
      outer.rotation.z = s * Math.sin(phase - 1) * 0.55 * flap;
      // en piqué le poignet se plie et les pointes rejoignent la queue
      inner.rotation.y = s * fold * 0.75;
      outer.rotation.y = s * fold * 0.95;
      inner.scale.x = 1 - fold * 0.35;
    }
  };
  return bird;
}
