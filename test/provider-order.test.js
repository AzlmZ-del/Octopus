import assert from 'node:assert/strict';
import test from 'node:test';
import { providerIdsInDisplayOrder } from '../lib/index.js';

test('registers groups in case-insensitive alphabetical order, then Han names', () => {
  const groups = Object.freeze([
    { id: 3, name: 'DeepSeek' },
    { id: 2, name: 'ShiHui' },
    { id: 4, name: 'TokenShop' },
    { id: 5, name: 'deepseek' },
    { id: 7, name: '中转' },
    { id: 6, name: '星驰' },
  ]);
  assert.deepEqual(providerIdsInDisplayOrder(groups), [
    'octopus-g3', 'octopus-g5', 'octopus-g2', 'octopus-g4', 'octopus-g6', 'octopus-g7',
  ]);
});
