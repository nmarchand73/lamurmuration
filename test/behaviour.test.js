import test from 'node:test';
import { checkBehaviour } from './behaviour.js';

// au plus grand pas de temps de l'application (30 pas par seconde), réglages par défaut
test('le vol de 2000 oiseaux reste dans les bornes observées', (t) => checkBehaviour(t, 2000, { dt: 1 / 30 }));
