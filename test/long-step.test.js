import test from 'node:test';
import { checkBehaviour } from './behaviour.js';

// le navigateur allonge le pas quand le calcul ne suit pas
for (const hz of [30, 20]) {
  test(`le vol reste dans les bornes observées à ${hz} pas par seconde`, (t) => checkBehaviour(t, 2000, { dt: 1 / hz }));
}
