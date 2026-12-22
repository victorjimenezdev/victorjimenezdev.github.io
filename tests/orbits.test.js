import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SATELLITES,
  VIEW_DISTANCE,
  projected,
  satellitesAt,
} from '../src/game/orbits.js';

const MOMENTS = Array.from({ length: 1200 }, (_, i) => i / 2);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (v) => v.map((x) => x / Math.hypot(...v));

test('satellites clear the ground and stay inside the hero circle', () => {
  for (const time of MOMENTS) {
    for (const { at } of satellitesAt(time)) {
      const { x, y } = projected(at);
      assert.ok(Math.hypot(...at) > 1.3);
      assert.ok(Math.hypot(x, y) < 1.7, `reaches ${Math.hypot(x, y)}`);
    }
  }
});

test('every orbit has its own plane or direction', () => {
  const normals = satellitesAt(0).map(({ at, heading }) =>
    unit(cross(at, heading))
  );
  normals.forEach((a, i) =>
    normals.slice(i + 1).forEach((b, j) => {
      assert.ok(dot(a, b) < 0.95, `orbits ${i} and ${i + 1 + j} match`);
    })
  );
});

test('each satellite passes both in front of and behind the globe', () => {
  const seen = Array.from({ length: SATELLITES }, () => new Set());
  for (const time of MOMENTS) {
    for (const { id, at } of satellitesAt(time)) {
      const { x, y } = projected(at);
      if (Math.hypot(x, y) < 1) seen[id].add(at[2] > 0 ? 'front' : 'behind');
    }
  }
  assert.ok(seen.every((sides) => sides.size === 2));
});

test('near satellites look larger than far ones', () => {
  assert.equal(projected([0, 0, 0]).scale, 1);
  assert.ok(projected([0, 0, 1.5]).scale / projected([0, 0, -1.5]).scale > 2);
  assert.ok(VIEW_DISTANCE > 2);
});

test('the heading points where the satellite goes next', () => {
  const now = satellitesAt(10, [0.4, 0.2]);
  const next = satellitesAt(10.05, [0.4, 0.2]);
  now.forEach(({ id, at, heading }) => {
    const later = next.find((satellite) => satellite.id === id);
    const step = unit(later.at.map((v, axis) => v - at[axis]));
    assert.ok(dot(step, heading) > 0.99);
    assert.ok(Math.abs(dot(at, heading)) < 1e-9);
  });
});

test('some satellite lights the visible side nearly all the time', () => {
  const lit = MOMENTS.filter((time) =>
    satellitesAt(time).some(
      ({ at: [x, y, z] }) => z > 0 && Math.hypot(x, y) < 1.1
    )
  );
  const share = lit.length / MOMENTS.length;
  assert.ok(share > 0.9, `lit ${share} of the time`);
});

test('a few satellites start all round the globe and can circle closer', () => {
  for (const count of [2, 3, 4, 5, 8, 9, 10, 11]) {
    const few = satellitesAt(0, [0, 0], { count, reach: 0.86 });
    assert.equal(few.length, count);
    few.forEach(({ at }, i) => {
      assert.ok(Math.hypot(...at) > 1.1 && Math.hypot(...at) < 1.35);
      few.slice(i + 1).forEach(({ at: other }) => {
        const gap = Math.hypot(...at.map((v, axis) => v - other[axis]));
        assert.ok(gap > 0.2, `${count} satellites start ${gap} apart`);
      });
    });
  }
});
