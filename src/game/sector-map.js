/* Paints the sector map in the style of the home globe: eleven dark worlds with
   their own continents, each circled by one small light per project, around a
   dark Earth that one light per sector plays on. It is a 2D canvas behind the
   ordinary DOM buttons, so every browser gets the same map. */

import { bodyOf } from './globe.js';
import { createGovernor } from './governor.js';
import { STILL_TIME, projected, satellitesAt } from './orbits.js';
import { forcedColours } from './relief.js';
import {
  aimDisc,
  clamp,
  createDisc,
  earthMaps,
  inventedMaps,
  lightsOf,
  shadeDisc,
} from './shade.js';
import {
  drawBeam,
  drawHalo,
  drawTrail,
  nearness,
  rgba,
} from './stage-lights.js';

/* One look per sector, in order. tint: display colour of its lights.
   frequency: how broken up the land is. share: how much of it there is. */
const LOOKS = [
  { tint: [1, 0.5, 0.6], frequency: 1.5, share: 0.42, lean: -0.42 },
  { tint: [1, 0.84, 0.4], frequency: 1.9, share: 0.38, lean: 0.3 },
  { tint: [0.5, 0.9, 0.76], frequency: 1.3, share: 0.46, lean: -0.2 },
  { tint: [0.96, 0.58, 0.24], frequency: 1.7, share: 0.4, lean: 0.46 },
  { tint: [0.55, 0.86, 0.45], frequency: 2.3, share: 0.36, lean: -0.52 },
  { tint: [0.97, 0.93, 0.8], frequency: 1.4, share: 0.36, lean: 0.16 },
  { tint: [0.44, 0.7, 1], frequency: 1.6, share: 0.44, lean: -0.32 },
  { tint: [0.78, 0.66, 1], frequency: 2.1, share: 0.42, lean: 0.38 },
  { tint: [1, 0.68, 0.5], frequency: 1.8, share: 0.34, lean: -0.12 },
  { tint: [0.4, 0.86, 0.96], frequency: 2.5, share: 0.4, lean: 0.24 },
  { tint: [0.96, 0.52, 0.84], frequency: 1.5, share: 0.38, lean: -0.46 },
];
/* In phosphor mode every light is the palette orange. */
const PHOSPHOR = [0.91, 0.482, 0.157];
const EARTH_LEAN = -0.42;
/* Keeps the lights of the Earth clear of the nearest worlds. */
const EARTH_REACH = 0.86;
const NOD = 0.22;

/* Columns of each world's map. */
const MAP = 512;
/* Seconds for one turn of a world; each is a little slower than the last. */
const TURN = 34;
/* Small orbits are walked faster, or their motion would not show. */
const PACE = 1.7;
/* Radius of a light, in radii of the globe it circles. */
const LIGHT = 0.06;
const EARTH_LIGHT = 0.042;

const SCAN_MS = 900;
const FOCUS_MS = 220;
const MAX_PIXELS = 2_400_000;
const PHONE_ROWS = '(width < 48rem)';
/* Share of full sharpness, from fine to coarse. */
const DETAIL = [1, 0.75, 0.55];

const easeOut = (t) => 1 - (1 - t) ** 3;
const approach = (value, target, step) =>
  value < target
    ? Math.min(target, value + step)
    : Math.max(target, value - step);

/**
 * Starts the map renderer.
 * @param {object} options
 * @param {HTMLElement} options.map Positioned box that holds the planets.
 * @param {HTMLElement | null} options.core The central project count.
 * @param {HTMLButtonElement[]} options.buttons One per sector, in order.
 * @param {number[]} options.projects Projects in each sector, in order.
 * @param {() => boolean} options.isLight
 * @param {() => boolean} options.isPhosphor
 * @param {() => boolean} options.reducedMotion
 * @returns {boolean} False when the CSS planets should stay.
 */
export function startSectorMap({
  map,
  core,
  buttons,
  projects,
  isLight,
  isPhosphor,
  reducedMotion,
}) {
  if (forcedColours()) return false;
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d');
  if (!pen) return false;
  canvas.className = 'galaxy__worlds';
  canvas.setAttribute('aria-hidden', 'true');

  const phoneRows = window.matchMedia(PHONE_ROWS);
  const globe = (orb, index, lights, look) => ({
    orb,
    index,
    lights,
    ...look,
    maps: null,
    disc: null,
    sheet: document.createElement('canvas'),
    stale: true,
    x: 0,
    y: 0,
    radius: 0,
    scan: 0,
    focus: 0,
    chosen: 0,
  });
  const sectors = buttons.map((button, index) => ({
    ...globe(
      button.querySelector('.planet__orb'),
      index,
      projects[index],
      LOOKS[index % LOOKS.length]
    ),
    button,
  }));
  const earth = globe(core, sectors.length, sectors.length, {
    lean: EARTH_LEAN,
  });
  const globes = [...sectors, earth];

  let detail = 0;
  let dirty = true;
  let near = false;
  let visible = false;
  let last = 0;
  let frame = 0;
  let clock = STILL_TIME;

  /** Gives every globe a disc that fits its size. */
  function prepare() {
    for (const item of globes) {
      if (!item.radius) continue;
      const size = Math.max(24, Math.round(item.radius * 2));
      if (item.disc?.size !== size) {
        item.disc = createDisc(size);
        item.sheet.width = size;
        item.sheet.height = size;
      }
      /* The worlds catch their daylight from the middle of the map. */
      const lit = earth.radius && item !== earth;
      const across = lit ? earth.x - item.x : -1;
      const up = lit ? item.y - earth.y : 1;
      const length = Math.hypot(across, up) || 1;
      const sun = [(across / length) * 0.78, (up / length) * 0.78, 0.6258];
      aimDisc(item.disc, { body: bodyOf(item.lean, NOD, 0), sun }, MAP);
      item.stale = true;
    }
    dirty = true;
  }

  /* Orbs only move when the layout does, so positions are read here and never
     inside the frame loop. */
  function measure() {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const sharpest = Math.min(
      window.devicePixelRatio || 1,
      2,
      Math.sqrt(MAX_PIXELS / (box.width * box.height))
    );
    const scale = sharpest * DETAIL[detail];
    canvas.width = Math.round(box.width * scale);
    canvas.height = Math.round(box.height * scale);
    for (const item of globes) {
      const rect = item.orb?.getBoundingClientRect();
      item.radius = rect ? (rect.width / 2) * scale : 0;
      if (!item.radius) continue;
      item.x = (rect.left - box.left + rect.width / 2) * scale;
      item.y = (rect.top - box.top + rect.height / 2) * scale;
    }
    prepare();
    /* Sizing a canvas clears it, so it is painted again at once. */
    if (visible) draw(0, reducedMotion());
  }

  const tintOf = (index) => (isPhosphor() ? PHOSPHOR : sectors[index].tint);

  /** Colour and strength of one light. The Earth has one per sector. */
  function lampOf(item, id) {
    if (item === earth) {
      return { tint: tintOf(id), power: 0.35 + 0.65 * sectors[id].scan };
    }
    const power = Math.min(1, 0.6 + 0.4 * item.scan + 0.25 * item.focus);
    return { tint: tintOf(item.index), power };
  }

  function shade(item, satellites) {
    const lights = lightsOf(
      satellites,
      (id) => lampOf(item, id).tint,
      (id) => lampOf(item, id).power * 1.25
    );
    const coast = item === earth ? 1 : 0.8 + 0.9 * item.scan + 0.5 * item.focus;
    const turns = clock / (TURN + item.index * 2.3) + item.index * 0.21;
    shadeDisc(item.disc, item.maps, -(turns % 1) * MAP, lights, coast);
    item.sheet.getContext('2d').putImageData(item.disc.image, 0, 0);
    item.stale = false;
  }

  function drawLight(item, satellite, light) {
    const { tint, power } = lampOf(item, satellite.id);
    const { x, y, scale } = projected(satellite.at);
    const size = (item === earth ? EARTH_LIGHT : LIGHT) * scale;
    drawTrail(pen, satellite, tint, {
      steps: 8,
      width: item === earth ? 1.8 : 2.6,
      strength: power,
    });
    drawBeam(pen, satellite, tint, size, power * (light ? 0.42 : 0.34), [1]);
    drawHalo(pen, satellite, tint, size * 1.3, power);
    /* A dark collar makes the light readable on both themes. */
    pen.fillStyle = 'rgb(8 16 28)';
    pen.beginPath();
    pen.arc(x, y, size * 1.35, 0, 2 * Math.PI);
    pen.fill();
    const white = 0.35 * nearness(satellite.at);
    pen.fillStyle = rgba(
      tint.map((c) => c + (1 - c) * white),
      0.5 + 0.5 * power
    );
    pen.beginPath();
    pen.arc(x, y, size, 0, 2 * Math.PI);
    pen.fill();
  }

  function drawGlobe(item, light, turning) {
    if (!item.radius || !item.maps) return;
    const time = clock * PACE + item.index * 9.7;
    const satellites = satellitesAt(time, [item.index * 0.35, 0], {
      count: item.lights,
      reach: item === earth ? EARTH_REACH : 1,
    });
    if (turning || item.stale) shade(item, satellites);

    const unit = item.radius * (1 + 0.05 * item.focus);
    pen.setTransform(unit, 0, 0, -unit, item.x, item.y);
    for (const satellite of satellites) {
      if (satellite.at[2] < 0) drawLight(item, satellite, light);
    }
    pen.save();
    pen.scale(1, -1);
    pen.drawImage(item.sheet, -1, -1, 2, 2);
    pen.restore();
    if (item === earth) {
      /* Keeps the project count readable while the continents pass. */
      const veil = pen.createRadialGradient(0, 0, 0.3, 0, 0, 0.92);
      veil.addColorStop(0, 'rgb(6 13 24 / 0.76)');
      veil.addColorStop(0.5, 'rgb(6 13 24 / 0.7)');
      veil.addColorStop(1, 'rgb(6 13 24 / 0)');
      pen.fillStyle = veil;
      pen.fillRect(-1, -1, 2, 2);
    } else if (item.scan > 0 && item.scan < 1) {
      pen.strokeStyle = rgba(tintOf(item.index), (1 - item.scan) * 0.9);
      pen.lineWidth = 0.05;
      pen.beginPath();
      pen.arc(0, 0, 1 + 0.8 * easeOut(item.scan), 0, 2 * Math.PI);
      pen.stroke();
    }
    for (const satellite of satellites) {
      if (satellite.at[2] >= 0) drawLight(item, satellite, light);
    }
  }

  /** The scanner's beam, from the middle of the map to the chosen world. */
  function drawScanner(item, light) {
    if (!item.chosen || !earth.radius || !item.radius) return;
    const across = item.x - earth.x;
    const down = item.y - earth.y;
    const length = Math.hypot(across, down);
    const alpha = item.chosen * (light ? 0.32 : 0.3);
    const fill = pen.createLinearGradient(0, 0, length, 0);
    const edge = clamp(earth.radius / length, 0, 1);
    fill.addColorStop(edge, rgba(tintOf(item.index), alpha));
    fill.addColorStop(1, rgba(tintOf(item.index), alpha * 0.2));
    const cos = across / length;
    const sin = down / length;
    const start = earth.radius * 0.12;
    pen.setTransform(cos, sin, -sin, cos, earth.x, earth.y);
    pen.fillStyle = fill;
    pen.beginPath();
    pen.moveTo(0, -start);
    pen.lineTo(length, -item.radius * 0.8);
    pen.lineTo(length, item.radius * 0.8);
    pen.lineTo(0, start);
    pen.fill();
  }

  function draw(ms, still) {
    let moving = false;
    const ease = (item, key, on, duration) => {
      const target = on ? 1 : 0;
      item[key] = still ? target : approach(item[key], target, ms / duration);
      moving ||= item[key] !== target;
    };
    for (const item of sectors) {
      const { button } = item;
      const chosen = button.getAttribute('aria-pressed') === 'true';
      const focused = chosen || button.matches(':hover, :focus-visible');
      ease(item, 'scan', button.dataset.scanned === 'true', SCAN_MS);
      ease(item, 'focus', focused, FOCUS_MS);
      ease(item, 'chosen', chosen, FOCUS_MS * 2);
    }
    const light = isLight();
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.width, canvas.height);
    for (const item of sectors) drawScanner(item, light);
    /* The ground turns slowly, so half of the globes are shaded each frame;
       their lights still move in every one. */
    frame += 1;
    globes.forEach((item, index) =>
      drawGlobe(item, light, still || index % 2 === frame % 2)
    );
    dirty = moving;
  }

  /** Builds the maps of one globe. Returns false when all are ready. */
  function buildNext() {
    const item = globes.find(({ maps, radius }) => radius && !maps);
    if (!item) return false;
    const { index: seed, frequency, share } = item;
    item.maps =
      item === earth
        ? earthMaps(MAP)
        : inventedMaps(MAP, { seed, frequency, share });
    dirty = true;
    return true;
  }

  const govern = createGovernor((level) => {
    detail = level;
    measure();
  });

  let queued = 0;
  function schedule() {
    if (!queued && near) queued = requestAnimationFrame(loop);
  }
  function loop(now) {
    queued = 0;
    /* One globe per frame, before the map scrolls into view. */
    const building = buildNext();
    const still = reducedMotion();
    const gap = now - last;
    last = now;
    if (visible && (dirty || !still)) {
      const ms = clamp(gap, 0, 100);
      if (!still) clock += ms / 1000;
      draw(ms, still);
      if (!still && !building) govern(gap);
    }
    if (building || (visible && (dirty || !still))) schedule();
  }
  const invalidate = () => {
    dirty = true;
    schedule();
  };

  /* Over the orbit lines, under the project count and the buttons. */
  if (core) core.before(canvas);
  else map.prepend(canvas);
  map.dataset.worlds = 'canvas';
  const remeasure = () => {
    measure();
    schedule();
  };
  new ResizeObserver(remeasure).observe(map);
  phoneRows.addEventListener('change', remeasure);
  document.fonts?.ready.then(remeasure);
  new IntersectionObserver(
    (entries) => {
      near = entries.at(-1).isIntersecting;
      if (near) invalidate();
    },
    { rootMargin: '900px 0px' }
  ).observe(map);
  new IntersectionObserver((entries) => {
    visible = entries.at(-1).isIntersecting;
    if (visible) invalidate();
  }).observe(map);

  /* Scans, theme and phosphor mode all show up as attributes. */
  const refresh = () => {
    for (const item of globes) item.stale = true;
    invalidate();
  };
  const watcher = new MutationObserver(refresh);
  watcher.observe(map, {
    subtree: true,
    attributeFilter: ['data-scanned', 'aria-pressed'],
  });
  watcher.observe(document.documentElement, {
    attributeFilter: ['data-theme', 'data-mode'],
  });
  for (const type of ['pointerover', 'pointerout', 'focusin', 'focusout']) {
    map.addEventListener(type, invalidate);
  }

  measure();
  return true;
}
