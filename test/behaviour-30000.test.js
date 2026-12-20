import test from 'node:test';
import { checkBehaviour } from './behaviour.js';

test('le vol de 30000 oiseaux reste dans les bornes observées', (t) => checkBehaviour(t, 30000));
