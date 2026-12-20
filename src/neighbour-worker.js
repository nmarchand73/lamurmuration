// Calculateur auxiliaire : il ne cherche que les voisins, pour les oiseaux qu'on lui confie.
import { Flock } from './sim.js';

let flock = null;

self.onmessage = (event) => {
  const msg = event.data;
  if (msg.type === 'init') {
    flock = new Flock(msg.n, msg.params, 1);
    return;
  }
  const result = flock.solveNeighbours(msg);
  self.postMessage(result, [result.ids.buffer, result.nb.buffer, result.count.buffer]);
};
