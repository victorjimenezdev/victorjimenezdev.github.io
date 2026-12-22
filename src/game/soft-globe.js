/* The home globe for browsers without WebGL. The processor shades the same
   continents, orbits and spotlights into a small image each frame; a 2D canvas
   then adds beams, trails and logos at full sharpness. */

import { createPose } from './globe.js';
import { createGovernor } from './governor.js';
import { createLeader, setupHold } from './hold.js';
import { STILL_TIME, projected, satellitesAt } from './orbits.js';
import { LOGO_TINTS, SATELLITE_TINTS, drawLogo } from './satellites.js';
import {
  aimDisc,
  createDisc,
  earthMaps,
  lightsOf,
  shadeDisc,
} from './shade.js';
import { drawBeam, drawHalo, drawTrail } from './stage-lights.js';

const MAP_WIDTH = 1024;
/* Diameters of the shaded image, from fine to coarse. */
const DETAIL = [440, 330, 240];
const GLOBE_SHARE = 0.57;

const tintOf = (id) => SATELLITE_TINTS.slice(id * 3, id * 3 + 3);

/** Draws one satellite: its trail, its beam of light and its logo. */
function drawSatellite(pen, satellite, badge, light) {
  const { id, at } = satellite;
  const { x, y, scale } = projected(at);
  const size = badge * scale;
  const tint = tintOf(id);
  drawTrail(pen, satellite, tint);
  drawBeam(pen, satellite, tint, size, light ? 0.34 : 0.26, [1, 0.6]);
  drawHalo(pen, satellite, tint, size);

  pen.fillStyle = 'rgb(8 16 28)';
  pen.strokeStyle = LOGO_TINTS[id];
  pen.lineWidth = size * 0.09;
  pen.beginPath();
  pen.arc(x, y, size, 0, 2 * Math.PI);
  pen.fill();
  pen.stroke();
  pen.save();
  pen.translate(x, y);
  pen.scale(size, -size);
  pen.fillStyle = LOGO_TINTS[id];
  drawLogo(pen, id);
  pen.restore();
}

/**
 * Starts the globe inside its placeholder.
 * @param {object} options
 * @param {HTMLElement} options.planet
 * @param {HTMLElement | null} options.handle Disc that turns the globe.
 * @param {() => boolean} options.isLight
 * @param {() => boolean} options.reducedMotion
 * @returns {{ stop: () => void } | null}
 */
export function startSoftGlobe({ planet, handle, isLight, reducedMotion }) {
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d');
  const sheet = document.createElement('canvas');
  const sheetPen = sheet.getContext('2d');
  if (!pen || !sheetPen) return null;
  canvas.className = 'hero__soft';
  planet.prepend(canvas);

  const maps = earthMaps(MAP_WIDTH);
  const pose = createPose();
  const placeLeader = createLeader(planet);
  const phone = window.matchMedia('(width < 40rem)');
  let disc = createDisc(DETAIL[0]);
  let aimed = null;
  let box = null;
  let dirty = true;
  let visible = true;
  let running = true;
  let last = 0;
  let clock = STILL_TIME;

  const markDirty = () => {
    dirty = true;
  };
  function measure() {
    const width = planet.clientWidth;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = canvas.width;
    box = { width, height: width, radius: (width / 2) * GLOBE_SHARE };
    markDirty();
  }

  function draw() {
    const { view, body, sun, city, spin } = pose.solve([0, 0]);
    /* Spinning only slides the map sideways; tilting needs a new lookup. */
    if (!aimed || Math.abs(aimed.nod - view[1]) > 1e-3) {
      aimDisc(disc, { body, sun }, MAP_WIDTH);
      aimed = { nod: view[1], spin };
    }
    const shift = ((aimed.spin - spin) / (2 * Math.PI)) * MAP_WIDTH;
    const satellites = satellitesAt(clock, view);
    shadeDisc(disc, maps, shift % MAP_WIDTH, lightsOf(satellites, tintOf));
    if (sheet.width !== disc.size) {
      sheet.width = disc.size;
      sheet.height = disc.size;
    }
    sheetPen.putImageData(disc.image, 0, 0);

    const light = isLight();
    const badge = phone.matches ? 0.105 : 0.08;
    const unit = (canvas.width / 2) * GLOBE_SHARE;
    const middle = canvas.width / 2;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.setTransform(unit, 0, 0, -unit, middle, middle);
    for (const satellite of satellites) {
      if (satellite.at[2] < 0) drawSatellite(pen, satellite, badge, light);
    }
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(sheet, middle - unit, middle - unit, unit * 2, unit * 2);
    pen.setTransform(unit, 0, 0, -unit, middle, middle);
    if (city[2] > 0) {
      const size = Math.max(0.024, 3.2 / box.radius);
      pen.fillStyle = 'rgb(8 16 28)';
      pen.beginPath();
      pen.arc(city[0], city[1], size * 1.7, 0, 2 * Math.PI);
      pen.fill();
      pen.fillStyle = '#f6f2e7';
      pen.beginPath();
      pen.arc(city[0], city[1], size, 0, 2 * Math.PI);
      pen.fill();
    }
    for (const satellite of satellites) {
      if (satellite.at[2] >= 0) drawSatellite(pen, satellite, badge, light);
    }
    placeLeader(box, city, 1);
    dirty = false;
  }

  const govern = createGovernor((level) => {
    disc = createDisc(DETAIL[level]);
    aimed = null;
  });

  function loop(now) {
    if (!running) return;
    requestAnimationFrame(loop);
    if (document.hidden || !visible) return;
    const motion = !reducedMotion();
    if (!motion && !dirty) return;
    const gap = now - last;
    const dt = Math.min(gap, 100) / 1000;
    last = now;
    if (motion) {
      clock += dt;
      pose.step(now, dt);
    }
    draw();
    if (motion) govern(gap);
  }

  measure();
  const sizes = new ResizeObserver(measure);
  sizes.observe(planet);
  const views = new IntersectionObserver((entries) => {
    visible = entries.at(-1).isIntersecting;
    markDirty();
  });
  views.observe(planet);
  const themes = new MutationObserver(markDirty);
  themes.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  const hold = new AbortController();
  if (handle) {
    const globeBox = () => box;
    setupHold({
      handle,
      pose,
      globeBox,
      reducedMotion,
      onTurn: markDirty,
      signal: hold.signal,
    });
  }
  requestAnimationFrame(loop);

  return {
    stop() {
      running = false;
      hold.abort();
      sizes.disconnect();
      views.disconnect();
      themes.disconnect();
      canvas.remove();
    },
  };
}
