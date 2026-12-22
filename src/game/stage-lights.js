/* 2D drawing of what circles a globe: trails, beams and halos. The pen works
   in globe radii with y up. Tints are display colours from 0 to 1. */

import { SPOT, projected } from './orbits.js';
import { clamp } from './shade.js';

export const rgba = ([r, g, b], alpha) =>
  `rgb(${r * 255} ${g * 255} ${b * 255} / ${alpha})`;

/** How close a satellite is to the viewer, 0 to 1. */
export const nearness = (at) => clamp(0.5 + at[2] / 3, 0, 1);

/** The fading path behind a satellite, hidden where the globe covers it. */
export function drawTrail(
  pen,
  { at, heading },
  tint,
  { steps = 26, width = 1, strength = 1 } = {}
) {
  const near = nearness(at);
  const orbit = Math.hypot(...at);
  pen.lineCap = 'butt';
  let last = projected(at);
  for (let i = 1; i <= steps; i += 1) {
    const angle = (-i / steps) * 1.9;
    const point = projected(
      at.map(
        (v, axis) =>
          v * Math.cos(angle) + heading[axis] * orbit * Math.sin(angle)
      )
    );
    const hidden = at[2] < 0 && Math.hypot(point.x, point.y) < 1;
    if (!hidden) {
      const fade = (1 - i / steps) ** 2;
      pen.strokeStyle = rgba(tint, strength * fade * (0.25 + 0.6 * near));
      pen.lineWidth = (0.004 + 0.011 * fade * near) * width;
      pen.beginPath();
      pen.moveTo(last.x, last.y);
      pen.lineTo(point.x, point.y);
      pen.stroke();
    }
    last = point;
  }
}

/**
 * The visible cone of light from a satellite down to where it lands.
 * @param {number} size Radius of the satellite as drawn.
 * @param {number[]} layers Widths of the stacked cones, as shares.
 */
export function drawBeam(pen, { at, aim }, tint, size, strength, layers) {
  const { x, y } = projected(at);
  const [toX, toY] = aim;
  const length = Math.hypot(toX - x, toY - y);
  if (length <= 0.05) return;
  const acrossX = -(toY - y) / length;
  const acrossY = (toX - x) / length;
  const alpha = clamp((length - 0.05) * 5, 0, 1) * strength;
  for (const share of layers) {
    const fill = pen.createLinearGradient(x, y, toX, toY);
    fill.addColorStop(0, rgba(tint, alpha * (0.4 + 0.6 * nearness(at))));
    fill.addColorStop(1, rgba(tint, 0));
    const start = size * 0.4 * share;
    const end = SPOT.spread * share;
    pen.fillStyle = fill;
    pen.beginPath();
    pen.moveTo(x + acrossX * start, y + acrossY * start);
    pen.lineTo(toX + acrossX * end, toY + acrossY * end);
    pen.lineTo(toX - acrossX * end, toY - acrossY * end);
    pen.lineTo(x - acrossX * start, y - acrossY * start);
    pen.fill();
  }
}

/** The soft glow around a satellite. */
export function drawHalo(pen, { at }, tint, size, strength = 1) {
  const { x, y } = projected(at);
  const near = nearness(at);
  const reach = size * 3.2;
  const halo = pen.createRadialGradient(x, y, size * 0.8, x, y, reach);
  halo.addColorStop(0, rgba(tint, strength * (0.12 + 0.3 * near)));
  halo.addColorStop(0.35, rgba(tint, strength * (0.03 + 0.08 * near)));
  halo.addColorStop(1, rgba(tint, 0));
  pen.fillStyle = halo;
  pen.fillRect(x - reach, y - reach, reach * 2, reach * 2);
}
