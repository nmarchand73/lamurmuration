import { Flock } from './sim.js';
import { measure } from './metrics.js';

let flock = null;

function postState(doMeasure) {
  const pos = flock.pos.slice();
  const vel = flock.vel.slice();
  const roll = flock.bank.slice();
  const agit = flock.agit.slice();
  self.postMessage({
    type: 'state',
    n: flock.n,
    pos,
    vel,
    roll,
    agit,
    falcon: {
      active: flock.falcon.active,
      pos: flock.falcon.pos.slice(),
      vel: flock.falcon.vel.slice(),
      t: flock.falcon.t,
      phase: flock.falcon.phase,
      bank: flock.falcon.bank,
      flap: flock.falcon.flap,
      fold: flock.falcon.fold,
      target: flock.falcon.target,
    },
    centroid: flock.centroid(),
    meanVelocity: flock.meanVelocity(),
    shape: flock.shape,
    day: flock.dayPhase(),
    roost: { on: flock.roost !== null, angle: flock.roost?.angle, flying: flock.flying, landed: flock.landed },
    metrics: doMeasure ? measure(flock) : null,
  }, [pos.buffer, vel.buffer, roll.buffer, agit.buffer]);
}

self.onmessage = (event) => {
  const msg = event.data;
  switch (msg.type) {
    case 'init':
      flock = new Flock(msg.n, msg.params, msg.seed);
      postState(false);
      break;
    case 'params':
      if (flock) Object.assign(flock.p, msg.params);
      break;
    case 'attack':
      if (flock) {
        flock.attack();
        postState(false);
      }
      break;
    case 'roost':
      if (flock) {
        flock.startRoost();
        postState(false);
      }
      break;
    case 'day':
      if (flock) {
        flock.startDay();
        postState(false);
      }
      break;
    case 'pointer':
      if (flock) flock.setPointer(msg.x, msg.y, msg.z, msg.active);
      break;
    case 'measure':
      if (flock) postState(true);
      break;
    case 'step':
      if (!flock) break;
      if (msg.params) Object.assign(flock.p, msg.params);
      flock.step(msg.dt);
      postState(msg.measure);
      break;
    default: {
      const exhaustive = msg.type;
      throw new Error(`message inconnu : ${exhaustive}`);
    }
  }
};
