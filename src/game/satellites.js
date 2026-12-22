/* Technology logos that orbit the home globe and light it as they pass. The
   logo shapes come from Simple Icons (CC0). */

import aws from '../assets/satellites/amazonwebservices.svg?raw';
import angular from '../assets/satellites/angular.svg?raw';
import claude from '../assets/satellites/claude.svg?raw';
import docker from '../assets/satellites/docker.svg?raw';
import drupal from '../assets/satellites/drupal.svg?raw';
import graphql from '../assets/satellites/graphql.svg?raw';
import nextjs from '../assets/satellites/nextdotjs.svg?raw';
import nodejs from '../assets/satellites/nodedotjs.svg?raw';
import openai from '../assets/satellites/openai.svg?raw';
import php from '../assets/satellites/php.svg?raw';
import python from '../assets/satellites/python.svg?raw';
import react from '../assets/satellites/react.svg?raw';
import redis from '../assets/satellites/redis.svg?raw';
import rust from '../assets/satellites/rust.svg?raw';
import typescript from '../assets/satellites/typescript.svg?raw';
import wordpress from '../assets/satellites/wordpress.svg?raw';
import { SATELLITES, SPOT, VIEW_DISTANCE } from './orbits.js';

/* One per orbit. Tints are the brand colours, lifted to glow on dark ground. */
const LOGOS = [
  { svg: react, tint: '#6fdcfa' },
  { svg: rust, tint: '#f08a3c' },
  { svg: nodejs, tint: '#8fd07a' },
  { svg: nextjs, tint: '#f6f2e7' },
  { svg: python, tint: '#ffd866' },
  { svg: drupal, tint: '#5cbcf0' },
  { svg: typescript, tint: '#7fb0f5' },
  { svg: aws, tint: '#ffb04d' },
  { svg: wordpress, tint: '#a9d3e8' },
  { svg: claude, tint: '#e8916f' },
  { svg: openai, tint: '#8fe3cb' },
  { svg: php, tint: '#a9aef0' },
  { svg: graphql, tint: '#f47cc4' },
  { svg: docker, tint: '#6cb4ff' },
  { svg: redis, tint: '#ff8078' },
  { svg: angular, tint: '#f58ad6' },
];

const GRID = Math.ceil(Math.sqrt(LOGOS.length));
const CELL = 128;
const ICON = 96;
const VIEW_BOX = 24;

const outline = (svg) => /\sd="([^"]+)"/.exec(svg)[1];
const channels = (hex) =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);

export const SATELLITE_TINTS = LOGOS.flatMap(({ tint }) => channels(tint));
export const LOGO_TINTS = LOGOS.map(({ tint }) => tint);

const shapes = [];
/** Fills one logo, centred, for a badge that spans -1 to 1. */
export function drawLogo(pen, id) {
  const scale = 1.2 / VIEW_BOX;
  shapes[id] ??= new Path2D(outline(LOGOS[id].svg));
  pen.scale(scale, scale);
  pen.translate(-VIEW_BOX / 2, -VIEW_BOX / 2);
  pen.fill(shapes[id]);
}

export const SATELLITE_UNIFORMS = [
  'uLogos',
  'uSatellites',
  'uHeadings',
  'uBeams',
  'uTints',
  'uBadge',
];

/* paintTrails() and paintSatellites() draw one side of the globe at a time:
   far things before it, near things after it. Both use true perspective. */
export const SATELLITE_GLSL = `
const int SATELLITES = ${SATELLITES};
const float VIEW = ${VIEW_DISTANCE.toFixed(1)};
uniform sampler2D uLogos;
// Position in xyz and logo number in w, sorted from far to near.
uniform vec4 uSatellites[SATELLITES];
uniform vec3 uHeadings[SATELLITES];
// Direction of each spotlight in xyz and the distance it travels in w.
uniform vec4 uBeams[SATELLITES];
uniform vec3 uTints[SATELLITES];
uniform float uBadge;

// 0 for the farthest satellites, 1 for the nearest.
float nearness(float z) { return clamp(0.5 + z / 3.0, 0.0, 1.0); }

vec3 paintTrails(vec3 col, vec2 d, float px, float light, float side, float shown) {
  for (int i = 0; i < SATELLITES; i++) {
    vec3 at = uSatellites[i].xyz;
    float orbit = length(at);
    vec3 ahead = at / orbit;
    vec3 normal = cross(ahead, uHeadings[i]);
    // Follow the sight line through this pixel to the plane of the orbit.
    float m = dot(normal.xy, d);
    float slant = normal.z - m / VIEW;
    if (abs(slant) < 1e-3) continue;
    float z = -m / slant;
    // Near the horizon of a plane every distance blurs into one line.
    if (z * side < 0.0 || abs(z) > orbit * 1.02) continue;
    float k = 1.0 - z / VIEW;
    vec3 q = vec3(d * k, z);
    float radius = length(q);
    // The exact change of radius across one pixel keeps the line even.
    vec2 dz = -normal.z / (slant * slant) * normal.xy;
    vec2 change = (d * k * k + (z - dot(d, d) * k / VIEW) * dz) / max(radius, 1e-4);
    float away = abs(radius - orbit) / max(length(change) * px * uDpr, 1e-5);
    float close = nearness(z);
    float width = mix(0.9, 3.2, close);
    if (away > width) continue;
    float behind = fract(-atan(dot(q, uHeadings[i]), dot(q, ahead)) / (2.0 * PI));
    float trail = exp(-behind * 11.0) * smoothstep(0.75, 0.45, behind);
    float beam = 1.0 - smoothstep(0.0, 0.5 + (width - 0.5) * trail, away);
    vec3 tint = uTints[int(uSatellites[i].w)];
    tint = mix(tint, tint * 0.7, light);
    col = mix(col, tint, beam * trail * mix(0.35, 0.95, close) * shown);
  }
  return col;
}

// The light itself, seen from the side as it falls toward the globe.
vec3 paintBeams(vec3 col, vec2 d, float light, float side, float shown) {
  for (int i = 0; i < SATELLITES; i++) {
    vec3 at = uSatellites[i].xyz;
    if (at.z * side < 0.0) continue;
    float scale = VIEW / (VIEW - at.z);
    vec2 from = at.xy * scale;
    vec2 fall = (at + uBeams[i].xyz * uBeams[i].w).xy - from;
    float span = length(fall);
    vec2 along = fall / max(span, 1e-4);
    vec2 away = d - from;
    float s = dot(away, along) / max(span, 1e-4);
    if (s < 0.0 || s > 1.1) continue;
    float width = mix(uBadge * scale * 0.4, ${SPOT.spread.toFixed(2)}, s);
    float across = abs(away.x * along.y - away.y * along.x) / width;
    if (across > 1.0) continue;
    float haze = (1.0 - across * across) * (1.0 - smoothstep(0.35, 1.1, s));
    // Seen end on, the beam is hidden behind its own lamp.
    haze *= smoothstep(0.05, 0.25, span) * mix(0.35, 1.0, nearness(at.z));
    vec3 tint = uTints[int(uSatellites[i].w)];
    col = mix(col, tint, haze * mix(0.42, 0.5, light) * shown);
  }
  return col;
}

vec3 paintSatellites(
  vec3 col, vec2 d, vec3 sun, float px, float light, float side, float shown
) {
  for (int i = 0; i < SATELLITES; i++) {
    vec4 at = uSatellites[i];
    if (at.z * side < 0.0) continue;
    float scale = VIEW / (VIEW - at.z);
    float close = nearness(at.z);
    float size = uBadge * scale * shown;
    vec2 away = d - at.xy * scale;
    float reach = length(away);
    if (reach > size * 5.0) continue;
    int id = int(at.w);
    vec3 tint = uTints[id];
    float glow = exp(-max(reach - size, 0.0) / size * 1.7)
      * (1.0 - smoothstep(size * 3.0, size * 5.0, reach));
    col = mix(col, tint, glow * mix(0.12, 0.4, close) * mix(1.0, 0.75, light) * shown);

    float disc = 1.0 - smoothstep(size - px, size + px, reach);
    float edge = 1.0 - smoothstep(0.0, 1.3 * px * uDpr, abs(reach - size + px * uDpr));
    // Rounded like a small moon, lit from the same side as the globe.
    vec2 lean = away / size;
    vec3 round = vec3(lean, sqrt(max(1.0 - dot(lean, lean), 0.0)));
    vec3 badge = mix(NAVY_DEEP * 0.62, tint, 0.07);
    badge += mix(NAVY, tint, 0.3) * pow(max(dot(round, sun), 0.0), 2.0) * 0.55;
    badge = mix(badge, tint, edge * 0.7);
    float span = size * ${((2 * 0.6 * CELL) / ICON).toFixed(3)};
    vec2 uv = vec2(0.5 + away.x / span, 0.5 - away.y / span);
    if (all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)))) {
      vec2 cell = vec2(float(id % ${GRID}), float(id / ${GRID}));
      float lod = max(0.0, log2(${CELL}.0 * px / span) - 0.4);
      float ink = textureLod(uLogos, (cell + uv) / ${GRID}.0, lod).a;
      badge = mix(badge, mix(tint, CREAM, 0.3), ink);
    }
    col = mix(col, badge * mix(0.5, 1.0, close), disc);
  }
  return col;
}
`;

/** Draws every logo into one texture, bound to the given texture unit. */
export function uploadLogos(gl, unit) {
  const sheet = document.createElement('canvas');
  sheet.width = GRID * CELL;
  sheet.height = GRID * CELL;
  const pen = sheet.getContext('2d');
  LOGOS.forEach(({ svg }, i) => {
    const margin = (CELL - ICON) / 2;
    const scale = ICON / VIEW_BOX;
    pen.setTransform(
      scale,
      0,
      0,
      scale,
      (i % GRID) * CELL + margin,
      Math.floor(i / GRID) * CELL + margin
    );
    pen.fill(new Path2D(outline(svg)));
  });

  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gl.LINEAR_MIPMAP_LINEAR
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.activeTexture(gl.TEXTURE0);
}
