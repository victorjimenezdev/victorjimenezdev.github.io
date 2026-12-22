/* Dark globes shaded by the processor: continents, glowing coasts and the
   coloured pools that passing spotlights leave. The home globe uses this when
   WebGL is missing; the sector map uses it everywhere. */

import { drawLand } from './land.js';
import { SPOT } from './orbits.js';

const NAVY = [0.0072, 0.0252, 0.0677];
const OCEAN = [0.0005, 0.0021, 0.0069];
const EMBER = [0.813, 0.201, 0.017];
const AIR = [0.27, 0.3, 0.33];

export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/* Linear light to display values, with the same soft shoulder as the shader.
   The table is long because the dark ocean lives in its first few steps. */
const LEVELS = 32768;
const DISPLAY = Uint8ClampedArray.from({ length: LEVELS }, (_, i) => {
  const x = (i / (LEVELS - 1)) * 2;
  return 255 * Math.pow(x / (1 + 0.35 * x), 1 / 2.2);
});

/** Smooth noise over 3D space, so a map has no seam. */
function createNoise() {
  const SIZE = 4096;
  let seed = 7;
  const values = Float32Array.from({ length: SIZE }, () => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  });
  const at = (x, y, z) => values[(x * 157 + y * 1129 + z * 2467) & (SIZE - 1)];
  const blend = (a, b, t) => a + (b - a) * t;
  return (x, y, z) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const k = Math.floor(z);
    const u = (x - i) ** 2 * (3 - 2 * (x - i));
    const v = (y - j) ** 2 * (3 - 2 * (y - j));
    const w = (z - k) ** 2 * (3 - 2 * (z - k));
    const layer = (n) =>
      blend(
        blend(at(i, j, n), at(i + 1, j, n), u),
        blend(at(i, j + 1, n), at(i + 1, j + 1, n), u),
        v
      );
    return blend(layer(k), layer(k + 1), w);
  };
}

const noise = createNoise();

/** Sums octaves of noise; `from` picks which part of the noise to read. */
function rough(x, y, z, frequency, octaves, from) {
  let sum = 0;
  let f = frequency;
  let a = 0.5;
  for (let octave = 0; octave < octaves; octave += 1) {
    sum += a * noise(x * f + from, y * f + from, z * f + from);
    f *= 2.1;
    a *= 0.5;
  }
  return sum;
}

/** Calls visit(index, x, y, z) for every place on a flat map of a sphere. */
function eachPlace(width, visit) {
  const rows = width / 2;
  for (let row = 0, i = 0; row < rows; row += 1) {
    const lat = (0.5 - (row + 0.5) / rows) * Math.PI;
    for (let column = 0; column < width; column += 1, i += 1) {
      const lon = ((column + 0.5) / width) * 2 * Math.PI;
      visit(
        i,
        Math.cos(lat) * Math.sin(lon),
        Math.sin(lat),
        Math.cos(lat) * Math.cos(lon)
      );
    }
  }
}

/** Turns land and height into flat maps of brightness and glow. */
function relief(land, height, width, steps) {
  const size = land.length;
  const wrap = width - 1;
  const shade = new Float32Array(size);
  const ember = new Float32Array(size);
  for (let i = 0; i < size; i += 1) {
    const here = land[i];
    if (here < 0.02) continue;
    const row = i & ~wrap;
    const west = row + ((i - 1) & wrap);
    const east = row + ((i + 1) & wrap);
    const north = Math.max(i - width, 0);
    const south = Math.min(i + width, size - 1);
    const slope = height[west] - height[east] + height[south] - height[north];
    shade[i] = here * clamp(0.75 + height[i] * 0.7 - slope * 3.2, 0.35, 2);
    const shore =
      Math.abs(land[west] - land[east]) + Math.abs(land[north] - land[south]);
    const level = Math.floor(height[i] * steps);
    const line =
      here > 0.98 &&
      (Math.floor(height[east] * steps) !== level ||
        Math.floor(height[south] * steps) !== level);
    ember[i] = Math.min(1, shore) * 0.42 + (line ? 0.07 : 0);
  }
  return { width, land, shade, ember };
}

/**
 * Maps of the Earth.
 * @param {number} width Columns; a power of two.
 */
export function earthMaps(width) {
  const sheet = document.createElement('canvas');
  sheet.width = width;
  sheet.height = width / 2;
  const pen = sheet.getContext('2d', { willReadFrequently: true });
  pen.drawImage(drawLand(), 0, 0, sheet.width, sheet.height);
  const { data } = pen.getImageData(0, 0, sheet.width, sheet.height);
  const land = Float32Array.from(
    { length: data.length / 4 },
    (_, i) => data[i * 4] / 255
  );
  const height = new Float32Array(land.length);
  eachPlace(width, (i, x, y, z) => {
    if (land[i] > 0.39) height[i] = rough(x, y, z, 5, 4, 20);
  });
  return relief(land, height, width, 14);
}

/**
 * Maps of an invented world. The sea level follows from the share of land, so
 * every world gets continents whatever the noise does.
 * @param {number} width Columns; a power of two.
 * @param {{ seed: number, frequency: number, share: number }} world
 */
export function inventedMaps(width, { seed, frequency, share }) {
  const height = new Float32Array((width * width) / 2);
  eachPlace(width, (i, x, y, z) => {
    height[i] = rough(x, y, z, frequency, 5, 40 + seed * 17.3);
  });
  const sorted = height.filter((_, i) => i % 7 === 0).sort();
  const sea = sorted[Math.floor(sorted.length * (1 - share))];
  const land = height.map((h) => {
    const t = clamp((h - sea) / 0.014, 0, 1);
    return t * t * (3 - 2 * t);
  });
  return relief(land, height, width, 22);
}

/** Everything about each pixel of the disc that does not change as it spins. */
export function createDisc(size) {
  const radius = size / 2 - 1;
  const pixels = [];
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      const x = (column + 0.5 - size / 2) / radius;
      const y = (size / 2 - row - 0.5) / radius;
      const reach = Math.hypot(x, y);
      if (reach > 1 + 1 / radius) continue;
      const inside = Math.min(1, 0.9995 / reach);
      pixels.push([row * size + column, x * inside, y * inside, reach]);
    }
  }
  const count = pixels.length;
  const disc = {
    size,
    count,
    at: new Uint32Array(count),
    x: new Float32Array(count),
    y: new Float32Array(count),
    z: new Float32Array(count),
    rim: new Float32Array(count),
    day: new Float32Array(count),
    row: new Int32Array(count),
    column: new Float32Array(count),
    image: new ImageData(size, size),
  };
  pixels.forEach(([at, x, y, reach], i) => {
    const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
    disc.at[i] = at * 4;
    disc.x[i] = x;
    disc.y[i] = y;
    disc.z[i] = z;
    disc.rim[i] = (1 - z) ** 3.5;
    disc.image.data[at * 4 + 3] = 255 * clamp((1 - reach) * radius + 0.5, 0, 1);
  });
  return disc;
}

/** Works out which map row and column each pixel shows at the given pose. */
export function aimDisc(disc, { body, sun }, width) {
  const { x, y, z } = disc;
  const rows = width / 2;
  for (let i = 0; i < disc.count; i += 1) {
    const across = x[i] * body[0] + y[i] * body[1] + z[i] * body[2];
    const up = x[i] * body[3] + y[i] * body[4] + z[i] * body[5];
    const near = x[i] * body[6] + y[i] * body[7] + z[i] * body[8];
    const lat = Math.asin(clamp(up, -1, 1));
    const row = Math.floor((0.5 - lat / Math.PI) * rows);
    disc.row[i] = clamp(row, 0, rows - 1) * width;
    disc.column[i] =
      (Math.atan2(across, near) / (2 * Math.PI) + 0.5) * width - 0.5;
    const macro = x[i] * sun[0] + y[i] * sun[1] + z[i] * sun[2];
    disc.day[i] = 0.4 + 0.75 * Math.max(0, macro) ** 1.5;
  }
}

/**
 * Satellites as flat numbers, without those whose light cannot be seen.
 * @param {ReturnType<import('./orbits.js').satellitesAt>} satellites
 * @param {(id: number) => number[]} tintOf Display colour, 0 to 1.
 * @param {(id: number) => number} [powerOf]
 */
export function lightsOf(satellites, tintOf, powerOf = () => 1) {
  return satellites
    .filter(({ at }) => at[2] > -0.75)
    .map(({ id, at, beam }) => [
      ...at,
      ...beam,
      ...tintOf(id).map((c) => c ** 2.2 * powerOf(id)),
    ]);
}

/**
 * Shades the disc into its image.
 * @param {ReturnType<typeof createDisc>} disc
 * @param {ReturnType<typeof relief>} maps
 * @param {number} shift Columns that the ground has turned since aimDisc().
 * @param {number[][]} lights From lightsOf().
 * @param {number} [coast] Strength of the glowing coasts.
 */
export function shadeDisc(disc, maps, shift, lights, coast = 1) {
  const { data } = disc.image;
  const { width, land, shade, ember } = maps;
  const wrap = width - 1;
  const flat = Float32Array.from(lights.flat());
  const span = width * 4;
  const scale = (LEVELS - 1) / 2;
  for (let i = 0; i < disc.count; i += 1) {
    const place = disc.column[i] + shift + span;
    const whole = place | 0;
    const part = place - whole;
    const a = disc.row[i] + (whole & wrap);
    const b = disc.row[i] + ((whole + 1) & wrap);
    const ground = land[a] + (land[b] - land[a]) * part;
    const bright = shade[a] + (shade[b] - shade[a]) * part;
    const glow = (ember[a] + (ember[b] - ember[a]) * part) * coast;

    const x = disc.x[i];
    const y = disc.y[i];
    const z = disc.z[i];
    let poolR = 0;
    let poolG = 0;
    let poolB = 0;
    for (let l = 0; l < flat.length; l += 9) {
      const tx = flat[l] - x;
      const ty = flat[l + 1] - y;
      const tz = flat[l + 2] - z;
      const slope = tx * x + ty * y + tz * z;
      if (slope <= 0) continue;
      const far2 = tx * tx + ty * ty + tz * tz;
      const inverse = 1 / Math.sqrt(far2);
      const facing = slope * inverse;
      const toward =
        -(tx * flat[l + 3] + ty * flat[l + 4] + tz * flat[l + 5]) * inverse;
      let cone = (toward - SPOT.outer) / (SPOT.inner - SPOT.outer);
      cone = cone < 0 ? 0 : cone > 1 ? 1 : cone * cone * (3 - 2 * cone);
      const power =
        ((facing < 0.4 ? facing * 2.5 : 1) *
          facing *
          (SPOT.spill + SPOT.power * cone)) /
        (0.12 + far2);
      poolR += flat[l + 6] * power;
      poolG += flat[l + 7] * power;
      poolB += flat[l + 8] * power;
    }

    const day = disc.day[i];
    const lit = bright * day * 1.5;
    const sea = 1 - ground;
    const gain = 0.06 * sea + 0.24 * bright + glow * 0.9;
    const air = disc.rim[i] * (0.02 + 0.4 * (day - 0.4));
    const at = disc.at[i];
    const red =
      OCEAN[0] * sea * day +
      NAVY[0] * lit +
      EMBER[0] * glow +
      poolR * gain +
      AIR[0] * air;
    const green =
      OCEAN[1] * sea * day +
      NAVY[1] * lit +
      EMBER[1] * glow +
      poolG * gain +
      AIR[1] * air;
    const blue =
      OCEAN[2] * sea * day +
      NAVY[2] * lit +
      EMBER[2] * glow +
      poolB * gain +
      AIR[2] * air;
    data[at] = DISPLAY[Math.min(LEVELS - 1, red * scale) | 0];
    data[at + 1] = DISPLAY[Math.min(LEVELS - 1, green * scale) | 0];
    data[at + 2] = DISPLAY[Math.min(LEVELS - 1, blue * scale) | 0];
  }
}
