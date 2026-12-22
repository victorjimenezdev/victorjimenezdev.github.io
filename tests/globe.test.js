import assert from 'node:assert/strict';
import test from 'node:test';
import { TURN_SECONDS, createPose } from '../src/game/globe.js';

const STILL = [0, 0];
const FRAME = 1 / 60;
const gap = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
function run(pose, seconds, start = 0) {
  for (let t = 0; t < seconds; t += FRAME) {
    pose.step((start + t) * 1000, FRAME);
  }
}

test('the globe opens with Bogota facing the visitor', () => {
  assert.ok(createPose().solve(STILL).city[2] > 0.8);
});

test('the globe spins east and comes full circle', () => {
  const pose = createPose();
  const start = pose.solve(STILL).city;
  run(pose, 2);
  assert.ok(pose.solve(STILL).city[0] > start[0], 'it moves to the right');
  run(pose, TURN_SECONDS / 2 - 2);
  assert.ok(pose.solve(STILL).city[2] < 0, 'the city goes round the back');
  run(pose, TURN_SECONDS / 2);
  assert.ok(gap(pose.solve(STILL).city, start) < 0.01);
});

test('the axis stays fixed while the globe spins', () => {
  const pose = createPose();
  const axis = () => pose.solve(STILL).body.slice(3, 6);
  const start = axis();
  run(pose, 20);
  assert.ok(gap(axis(), start) < 1e-9);
});

test('a hand stops the spin, and a throw settles back to it', () => {
  const pose = createPose();
  const yaw = () => pose.solve(STILL).view[0];
  pose.grab();
  const held = pose.solve(STILL).city;
  run(pose, 1);
  assert.deepEqual(pose.solve(STILL).city, held);
  pose.turn(0.5, 0.2, 0.05);
  assert.equal(yaw(), 0.5);
  assert.ok(pose.solve(STILL).view[1] > 0.1);
  pose.release(1000, true);
  run(pose, 15, 1);
  assert.ok(yaw() > 0.6, 'it coasts');
  assert.ok(Math.abs(pose.solve(STILL).view[1]) < 0.001, 'the axis returns');
});
