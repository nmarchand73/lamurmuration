import test from 'node:test';
import { checkBehaviour } from './behaviour.js';

// le navigateur allonge le pas quand le calcul ne suit pas, jusqu'à 1/30 s (MAX_STEP, main.js).
// Avec l'inertie le vol se disloque à 1/20 s : ce pas-là n'est vérifié que sans elle.
test('le vol reste dans les bornes observées à 30 pas par seconde', (t) => checkBehaviour(t, 2000, { dt: 1 / 30 }));
test('sans inertie, il y reste encore à 20 pas par seconde', (t) => checkBehaviour(t, 2000, { dt: 1 / 20, params: { waveSpeed: 0 } }));
