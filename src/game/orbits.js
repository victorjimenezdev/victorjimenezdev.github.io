/* Paths of the technology satellites. Each one circles the globe in its own
   plane, height and direction. Lengths are in globe radii, with z toward the
   viewer. */

const DEGREE = Math.PI / 180;

/** Distance from the viewer to the globe's centre; sets the perspective. */
export const VIEW_DISTANCE = 4;

/* turn: angle of the long axis on screen.
   open: short axis over long axis; below zero the near half passes on top.
   way: 1 or -1, the direction of travel. period: seconds for one circle.
   Every orbit is narrow enough to cross the face of the globe. */
const ORBITS = [
  { radius: 1.36, turn: 18, open: 0.34, way: 1, period: 30, phase: 215 },
  { radius: 1.5, turn: 118, open: 0.42, way: -1, period: 37, phase: 160 },
  { radius: 1.42, turn: 64, open: -0.42, way: 1, period: 33, phase: 20 },
  { radius: 1.54, turn: -12, open: -0.3, way: -1, period: 41, phase: 250 },
  { radius: 1.33, turn: 146, open: 0.46, way: 1, period: 28, phase: 300 },
  { radius: 1.47, turn: 88, open: 0.3, way: 1, period: 36, phase: 95 },
  { radius: 1.39, turn: 36, open: -0.38, way: -1, period: 31, phase: 330 },
  { radius: 1.52, turn: 160, open: -0.38, way: 1, period: 39, phase: 130 },
  { radius: 1.44, turn: 100, open: -0.44, way: -1, period: 34, phase: 55 },
  { radius: 1.35, turn: 52, open: 0.24, way: -1, period: 29, phase: 30 },
  { radius: 1.49, turn: 132, open: -0.28, way: -1, period: 38, phase: 110 },
  { radius: 1.41, turn: 2, open: 0.44, way: -1, period: 32, phase: 120 },
  { radius: 1.53, turn: 76, open: -0.2, way: -1, period: 42, phase: 200 },
  { radius: 1.37, turn: 172, open: 0.24, way: -1, period: 30, phase: 60 },
  { radius: 1.46, turn: 110, open: 0.18, way: 1, period: 35, phase: 340 },
  { radius: 1.51, turn: 28, open: -0.22, way: 1, period: 40, phase: 150 },
].map(({ turn, open, way, phase, ...orbit }) => {
  const cos = Math.cos(turn * DEGREE);
  const sin = Math.sin(turn * DEGREE);
  const depth = Math.sqrt(1 - open * open);
  return {
    ...orbit,
    phase: phase * DEGREE,
    /* The phase at which it starts level with the right of the screen. */
    level: -Math.sign(open) * way * turn * DEGREE,
    long: [cos, sin, 0],
    short: [-sin * open * way, cos * open * way, -depth * way],
  };
});
/* Seconds for one circle when a few satellites keep their distance. */
const SHARED_PERIOD = 34;

export const SATELLITES = ORBITS.length;
/** The moment of every orbit shown when nothing may move. */
export const STILL_TIME = 2.5;

/** Each satellite's spotlight. outer and inner are cosines of its edge. */
export const SPOT = {
  outer: 0.86,
  inner: 0.97,
  /* Light around the spot, and inside it. */
  spill: 0.1,
  power: 2,
  /* Half the width of the visible beam where it lands. */
  spread: 0.2,
};

/**
 * Where a spotlight lands on the globe. It sways like a stage light, forward
 * and sideways at different speeds, around the ground straight below.
 */
function aimed(up, heading, id, time) {
  const side = [
    up[1] * heading[2] - up[2] * heading[1],
    up[2] * heading[0] - up[0] * heading[2],
    up[0] * heading[1] - up[1] * heading[0],
  ];
  const forward = 0.4 * Math.sin(time * 1.15 + id * 1.7);
  const across = 0.34 * Math.sin(time * 0.85 + id * 2.9);
  const spot = up.map((v, i) => v + heading[i] * forward + side[i] * across);
  const length = Math.hypot(...spot);
  return spot.map((v) => v / length);
}

/** Turns a point as the globe turns in the hand: yaw east, then nod. */
function turned([x, y, z], [yaw, nod]) {
  const across = x * Math.cos(yaw) + z * Math.sin(yaw);
  const near = z * Math.cos(yaw) - x * Math.sin(yaw);
  return [
    across,
    y * Math.cos(nod) - near * Math.sin(nod),
    y * Math.sin(nod) + near * Math.cos(nod),
  ];
}

/**
 * Every satellite's place, heading and spotlight, from far to near.
 * @param {number} time Seconds.
 * @param {[number, number]} view Yaw and nod of the whole system in radians.
 * @param {object} [options]
 * @param {number} [options.count] Fewer satellites, spaced out evenly.
 * @param {number} [options.reach] Scales every orbit.
 */
export function satellitesAt(
  time,
  view = [0, 0],
  { count = SATELLITES, reach = 1 } = {}
) {
  /* A few satellites would bunch up at the phases meant for all of them, so
     they start all round the globe and walk at one speed. */
  const angleOf = ({ phase, period, level, short, long }, id) => {
    if (count === SATELLITES) return phase + (time / period) * 2 * Math.PI;
    const round = Math.sign(long[0] * short[1] - long[1] * short[0]);
    return (
      level +
      (round * id * 2 * Math.PI) / count +
      (time / SHARED_PERIOD) * 2 * Math.PI
    );
  };
  return ORBITS.slice(0, count)
    .map((orbit, id) => {
      const angle = angleOf(orbit, id);
      const long = turned(orbit.long, view);
      const short = turned(orbit.short, view);
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const up = long.map((v, i) => v * cos + short[i] * sin);
      /* Unit direction of travel; with `at` it spans the orbit's plane. */
      const heading = long.map((v, i) => short[i] * cos - v * sin);
      const at = up.map((v) => v * orbit.radius * reach);
      const aim = aimed(up, heading, id, time);
      const drop = aim.map((v, i) => v - at[i]);
      const throwTo = Math.hypot(...drop);
      return {
        id,
        at,
        heading,
        aim,
        /* Unit direction of the light, and how far it travels. */
        beam: drop.map((v) => v / throwTo),
        throwTo,
      };
    })
    .sort((a, b) => a.at[2] - b.at[2]);
}

/** Position and scale on screen, in globe radii. */
export function projected([x, y, z]) {
  const scale = VIEW_DISTANCE / (VIEW_DISTANCE - z);
  return { x: x * scale, y: y * scale, scale };
}
