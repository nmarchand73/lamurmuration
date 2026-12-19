import test from 'node:test';
import assert from 'node:assert/strict';
import { Flock } from '../src/sim.js';
import { measure } from '../src/metrics.js';
import { PARAMS, INERTIA_WAVE_SPEED } from '../src/config.js';

// sans inertie, les oiseaux détachés mettent jusqu'à 75 s à rejoindre le vol
for (const [label, waveSpeed] of [['sans', 0], ['avec', INERTIA_WAVE_SPEED]]) {
  test(`le faucon enchaîne les passes et le vol se reforme, ${label} inertie`, (t) => {
    const flock = new Flock(2000, { ...PARAMS, waveSpeed }, 1);
    const dt = 1 / 60;
    for (let s = 0; s < 600; s++) flock.step(dt);
    flock.attack();
    let far = 0, slow = Infinity, fast = 0;
    while (flock.falcon.active) {
      flock.step(dt);
      const v = Math.hypot(...flock.falcon.vel);
      slow = Math.min(slow, v);
      fast = Math.max(fast, v);
      const c = flock.centroid();
      far = Math.max(far, Math.hypot(...c.map((v, k) => v - flock.falcon.pos[k])));
    }
    const { passes } = flock.falcon;
    for (let s = 0; s < 75 * 60; s++) flock.step(dt);
    const m = measure(flock);
    t.diagnostic(`passes=${passes} éloignement max=${far.toFixed(0)}m ; vitesse ${slow.toFixed(0)}–${fast.toFixed(0)} m/s ; 75 s après : alignement=${m.polarisation.toFixed(2)} groupe=${Math.round(m.largest * 100)}%`);
    assert.ok(passes >= 3, `${passes} passes à moins de 3 m d'un oiseau`);
    assert.ok(fast > 30 && slow < 22, `vitesse ${slow.toFixed(0)}–${fast.toFixed(0)} m/s : pas de piqué`);
    assert.ok(far < 120, `le faucon s'est éloigné à ${far.toFixed(0)} m du vol`);
    assert.ok(m.polarisation >= 0.75 && m.largest >= 0.9, 'le vol ne s\'est pas reformé');
  });
}
