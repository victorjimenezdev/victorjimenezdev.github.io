import assert from 'node:assert/strict';
import test from 'node:test';
import { createGovernor } from '../src/game/governor.js';

/** Levels reported after feeding the same frame gap many times. */
function levelsAt(gap, frames = 400) {
  const levels = [];
  const govern = createGovernor((level) => levels.push(level));
  for (let i = 0; i < frames; i += 1) govern(gap);
  return levels;
}

test('slow frames step quality down twice and then stop', () => {
  assert.deepEqual(levelsAt(26), [1, 2]);
  assert.deepEqual(levelsAt(50), [1, 2]);
});

test('normal pacing and a power-saving 30 Hz keep full quality', () => {
  for (const gap of [8.3, 16.7, 20, 33.3]) assert.deepEqual(levelsAt(gap), []);
});

test('long pauses are not counted as slow frames', () => {
  assert.deepEqual(levelsAt(400), []);
});
