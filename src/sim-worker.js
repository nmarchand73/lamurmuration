import { Flock } from './sim.js';
import { measure } from './metrics.js';

let flock = null;
let helpers = [];

// Grands vols seulement : en dessous, un seul cœur tient le temps réel.
const PARALLEL_FROM = 20000;

function startHelpers() {
  helpers.forEach((h) => h.worker.terminate());
  helpers = [];
  flock.external = false;
  const cores = self.navigator.hardwareConcurrency || 4;
  if (flock.n < PARALLEL_FROM || cores < 4 || typeof Worker === 'undefined') return;
  for (let k = 0; k < Math.min(4, cores - 3); k++) {
    const helper = { worker: new Worker(new URL('./neighbour-worker.js', import.meta.url), { type: 'module' }), busy: false };
    helper.worker.onmessage = (event) => {
      flock.applyNeighbours(event.data);
      helper.busy = false;
    };
    // si un calculateur tombe, le vol reprend la recherche lui-même
    helper.worker.onerror = () => { flock.external = false; };
    helper.worker.postMessage({ type: 'init', n: flock.n, params: { ...flock.p } });
    helpers.push(helper);
  }
  flock.external = true;
}

function askNeighbours(dt) {
  if (!flock.external) return;
  flock.neighbourJobs(dt, helpers.length).forEach((job, k) => {
    const helper = helpers[k];
    if (helper.busy || !job.ids.length) return; // en retard : ces oiseaux gardent leur liste
    helper.busy = true;
    helper.worker.postMessage(job, [job.ids.buffer, job.pos.buffer, job.vel.buffer, job.state.buffer]);
  });
}

// reply : réponse à un calcul demandé, le main peut envoyer le suivant
function postState(doMeasure, reply = false) {
  const pos = flock.pos.slice();
  const vel = flock.vel.slice();
  const roll = flock.bank.slice();
  const agit = flock.agit.slice();
  self.postMessage({
    type: 'state',
    reply,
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
    census: flock.census(),
    roost: { on: flock.roost !== null, angle: flock.roost?.angle, flying: flock.flying, landed: flock.landed },
    metrics: doMeasure ? measure(flock) : null,
  }, [pos.buffer, vel.buffer, roll.buffer, agit.buffer]);
}

self.onmessage = (event) => {
  const msg = event.data;
  switch (msg.type) {
    case 'init':
      flock = new Flock(msg.n, msg.params, msg.seed);
      startHelpers();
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
      if (flock) postState(true, true);
      break;
    case 'step':
      if (!flock) break;
      if (msg.params) Object.assign(flock.p, msg.params);
      flock.step(msg.dt);
      postState(msg.measure, true);
      askNeighbours(msg.dt);
      break;
    default: {
      const exhaustive = msg.type;
      throw new Error(`message inconnu : ${exhaustive}`);
    }
  }
};
