/* A full-viewport fragment shader paints the whole backdrop: warm wash, three
   parallax star layers, warp streaks and the home globe. One draw call per
   frame, no image files, no dependencies. The globe's position and size come
   from a DOM placeholder, so CSS owns the layout and the shader follows it. */

import {
  GLOBE_GLSL,
  GLOBE_UNIFORMS,
  bakeTerrain,
  createPose,
  terrainLod,
} from './globe.js';
import { createGovernor } from './governor.js';
import { createLeader, setupHold } from './hold.js';
import { drawLand } from './land.js';
import { STILL_TIME, satellitesAt } from './orbits.js';
import {
  RELIEF_GLSL,
  createProgram,
  forcedColours,
  uniformsOf,
} from './relief.js';
import {
  SATELLITE_GLSL,
  SATELLITE_TINTS,
  SATELLITE_UNIFORMS,
  uploadLogos,
} from './satellites.js';

const VERTEX = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp samplerCube;

uniform vec2 uRes;
uniform float uDpr;
uniform float uTime;
uniform vec2 uPointer;
uniform float uScroll;
uniform float uLight;
uniform float uWarp;
uniform float uPhosphor;
out vec4 outColour;
${RELIEF_GLSL}
${SATELLITE_GLSL}
${GLOBE_GLSL}

// cell and size are in CSS pixels, so stars stay points on every screen.
vec3 stars(vec2 frag, float cell, float size, int seed) {
  vec2 uv = frag / (cell * uDpr);
  ivec2 id = ivec2(floor(uv));
  float h = hash3(ivec3(id, seed));
  if (h < 0.86) return vec3(0.0);
  vec2 offset = vec2(hash3(ivec3(id, seed + 1)), hash3(ivec3(id, seed + 2)));
  vec2 d = (fract(uv) - 0.5 - (offset - 0.5) * 0.7) * cell;
  // Warp stretches each star along the travel axis.
  d.y /= 1.0 + uWarp * 14.0;
  float twinkle = 0.65 + 0.35 * sin(uTime * (1.0 + h * 3.0) + h * 40.0);
  float glow = (1.0 - smoothstep(size * 0.35, size, length(d))) * twinkle;
  vec3 tint = mix(CREAM, ORANGE, 0.4 * hash3(ivec3(id, seed + 3)));
  return tint * glow * (0.35 + (h - 0.86) * 4.0);
}

void main() {
  vec2 frag = gl_FragCoord.xy;

  // Backdrop gradient for each theme: flat cream paper, or warm navy.
  float vy = frag.y / uRes.y;
  vec3 dark = mix(mix(NAVY, NAVY_DEEP, 0.6), NAVY, vy);
  vec3 col = mix(dark, CREAM, uLight);

  // A broad apricot wash keeps the paper warm without full-screen noise.
  vec2 wash = frag / uRes - vec2(0.75, 0.65) - uPointer * 0.015;
  float warmth = max(0.0, 1.0 - dot(wash, wash) * 2.0);
  col = mix(col, mix(CREAM, ORANGE, 0.12), warmth * 0.16 * uLight);
  col = mix(col, mix(NAVY, ORANGE, 0.12), warmth * 0.22 * (1.0 - uLight));

  // Three star layers, nearer ones move more with scroll and pointer.
  if (uLight < 0.999) {
    vec2 drift = vec2(0.0, uScroll);
    vec2 lean = uPointer * uRes.y;
    vec3 s = stars(frag + drift * 0.08 + lean * 0.004, 26.0, 0.9, 1) * 0.7;
    s += stars(frag + drift * 0.18 + lean * 0.01, 50.0, 1.2, 17) * 0.85;
    s += stars(frag + drift * 0.34 + lean * 0.02, 100.0, 1.6, 43);
    col += s * (1.0 - uLight);
  }

  if (uPlanet.z > 1.0) col = paintGlobe(col, frag, uLight);

  // Vignette in the dark theme only; on paper it would read as grime.
  vec2 vc = frag / uRes - 0.5;
  col *= 1.0 - dot(vc, vc) * 0.45 * (1.0 - uLight);

  if (uPhosphor > 0.5) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = ORANGE * lum * 1.3;
  }

  outColour = vec4(col, 1.0);
}
`;

const UNIFORMS = [
  'uRes',
  'uDpr',
  'uTime',
  'uPointer',
  'uScroll',
  'uLight',
  'uWarp',
  'uPhosphor',
  ...GLOBE_UNIFORMS,
  ...SATELLITE_UNIFORMS,
];

/* Rendering follows device resolution so rim, ring and contour lines stay
   sharp, up to a pixel budget that bounds fill cost on large dense screens. */
const MAX_PIXELS = 5_200_000;
const PHONE = '(width < 40rem)';
const BUILD_MS = 1600;
const BUILT_KEY = 'globe-built';
const LOGO_UNIT = 1;

/** True when this session has already shown the construction sweep. */
function wasBuilt() {
  try {
    const built = sessionStorage.getItem(BUILT_KEY) === '1';
    sessionStorage.setItem(BUILT_KEY, '1');
    return built;
  } catch {
    return false;
  }
}

/**
 * Starts the sky renderer.
 * @param {object} options
 * @param {HTMLCanvasElement} options.canvas
 * @param {HTMLElement | null} options.planet Placeholder the globe tracks.
 * @param {HTMLElement | null} options.handle Disc that turns the globe.
 * @param {(ready: boolean) => void} options.onReady Called with true when the
 *   canvas takes over from the CSS globe, and with false when it stops.
 * @param {() => boolean} options.isLight
 * @param {() => boolean} options.isPhosphor
 * @param {() => boolean} options.reducedMotion
 * @returns {{ warp: () => void, refresh: () => void } | null}
 */
export function startSky({
  canvas,
  planet,
  handle,
  onReady,
  isLight,
  isPhosphor,
  reducedMotion,
}) {
  if (forcedColours()) return null;
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: 'low-power',
    preserveDrawingBuffer: false,
    /* Emulated WebGL would crawl; the 2D globe is quicker there. */
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return null;

  const phone = window.matchMedia(PHONE);
  const faceSize = phone.matches ? 384 : 512;
  let u;

  function build() {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW
    );
    if (!bakeTerrain(gl, faceSize, drawLand())) return false;
    const program = createProgram(gl, VERTEX, FRAGMENT);
    gl.useProgram(program);
    const aPos = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    u = uniformsOf(gl, program, UNIFORMS);
    gl.uniform1i(u.uTerrain, 0);
    uploadLogos(gl, LOGO_UNIT);
    gl.uniform1i(u.uLogos, LOGO_UNIT);
    gl.uniform3fv(u.uTints, SATELLITE_TINTS);
    return true;
  }

  function tryBuild() {
    try {
      return build();
    } catch (error) {
      console.warn('Sky shader unavailable', error);
      return false;
    }
  }
  let usable = tryBuild();
  if (!usable) return null;

  const pose = createPose();
  const placeLeader = createLeader(planet);
  const state = {
    scale: 1,
    detail: 1,
    steps: 14,
    pointer: [0, 0],
    pointerTarget: [0, 0],
    light: isLight() ? 1 : 0,
    warp: 0,
    warpTarget: 0,
    dirty: true,
    heroVisible: true,
    lastFrame: 0,
    start: performance.now(),
    buildStart: 0,
    built: wasBuilt(),
    /* CSS size of the canvas, which excludes a scrollbar that takes space. */
    size: [innerWidth, innerHeight],
  };

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.size = [
      canvas.clientWidth || innerWidth,
      canvas.clientHeight || innerHeight,
    ];
    const [width, height] = state.size;
    const css = Math.max(1, width * height);
    state.scale =
      Math.max(1, Math.min(dpr, Math.sqrt(MAX_PIXELS / css))) * state.detail;
    canvas.width = Math.max(1, Math.round(width * state.scale));
    canvas.height = Math.max(1, Math.round(height * state.scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
    state.dirty = true;
  }

  const govern = createGovernor((level) => {
    if (level === 1) {
      state.steps = 9;
      return;
    }
    state.detail = 0.75;
    resize();
  });

  /** Globe centre and radius in CSS pixels, or null when out of view. */
  function globeBox() {
    const rect = planet?.getBoundingClientRect();
    if (!rect || rect.bottom < -rect.height || rect.width === 0) return null;
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      radius: (rect.width / 2) * (phone.matches ? 0.56 : 0.57),
      width: rect.width,
      height: rect.height,
    };
  }

  function buildProgress(now, motion) {
    if (state.built || !motion) {
      state.built = true;
      return 1;
    }
    /* The clock starts with the first frame, after the terrain is ready. */
    state.buildStart ||= now;
    const t = Math.min(1, (now - state.buildStart) / BUILD_MS);
    state.built = t === 1;
    return t * t * (3 - 2 * t);
  }

  function drawGlobe({ now, dt, time, pointer, motion }) {
    const box = globeBox();
    if (!box) {
      gl.uniform3f(u.uPlanet, 0, 0, 0);
      return;
    }
    const built = buildProgress(now, motion);
    if (motion) pose.step(now, dt);
    const sway =
      motion && !pose.held
        ? [Math.sin(time * 0.21) * 0.05 + pointer[0] * 0.07, pointer[1] * -0.05]
        : [0, 0];
    const { view, body, sun, city } = pose.solve(sway);
    const radius = box.radius * state.scale;
    gl.uniform3f(
      u.uPlanet,
      box.x * state.scale,
      (state.size[1] - box.y) * state.scale,
      radius
    );
    gl.uniformMatrix3fv(u.uBody, false, body);
    gl.uniform3f(u.uSun, ...sun);
    gl.uniform3f(u.uCity, ...city);
    gl.uniform1f(u.uLod, terrainLod(faceSize, radius));
    gl.uniform1f(u.uBuild, built);
    gl.uniform1i(u.uSteps, state.steps);
    const farToNear = satellitesAt(time, view);
    gl.uniform4fv(
      u.uSatellites,
      farToNear.flatMap(({ at, id }) => [...at, id])
    );
    gl.uniform3fv(
      u.uHeadings,
      farToNear.flatMap(({ heading }) => heading)
    );
    gl.uniform4fv(
      u.uBeams,
      farToNear.flatMap(({ beam, throwTo }) => [...beam, throwTo])
    );
    gl.uniform1f(u.uBadge, phone.matches ? 0.105 : 0.08);
    placeLeader(box, city, built);
  }

  function draw(now, dt) {
    const motion = !reducedMotion();
    const time = motion ? (now - state.start) / 1000 : STILL_TIME;
    const follow = motion ? 1 - Math.exp(-4.5 * dt) : 1;
    state.pointer[0] += (state.pointerTarget[0] - state.pointer[0]) * follow;
    state.pointer[1] += (state.pointerTarget[1] - state.pointer[1]) * follow;
    const fade = motion ? 1 - Math.exp(-7 * dt) : 1;
    state.light += ((isLight() ? 1 : 0) - state.light) * fade;
    state.warp += (state.warpTarget - state.warp) * 0.12;
    state.warpTarget *= 0.92;
    // Pointer parallax is motion too, so reduced motion keeps the scene still.
    const pointer = motion ? state.pointer : [0, 0];

    gl.uniform2f(u.uRes, canvas.width, canvas.height);
    gl.uniform1f(u.uDpr, state.scale);
    gl.uniform1f(u.uTime, time);
    gl.uniform2f(u.uPointer, ...pointer);
    gl.uniform1f(u.uScroll, scrollY * state.scale);
    gl.uniform1f(u.uLight, state.light);
    gl.uniform1f(u.uWarp, motion ? state.warp : 0);
    gl.uniform1f(u.uPhosphor, isPhosphor() ? 1 : 0);
    drawGlobe({ now, dt, time, pointer, motion });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    state.dirty = false;
  }

  /* Full frame rate while the hero is on screen, a gentle 20 fps twinkle
     further down, and only on demand under reduced motion or a hidden tab. */
  function loop(now) {
    requestAnimationFrame(loop);
    if (!usable || document.hidden || gl.isContextLost()) return;
    const motion = !reducedMotion();
    const gap = now - state.lastFrame;
    const interval = state.heroVisible ? 0 : 50;
    if (!motion && !state.dirty) return;
    if (motion && gap < interval && !state.dirty) return;
    if (motion && state.heroVisible) govern(gap);
    state.lastFrame = now;
    draw(now, Math.min(gap, 100) / 1000);
  }

  const markDirty = () => {
    state.dirty = true;
  };
  resize();
  if (handle && planet) {
    setupHold({ handle, pose, globeBox, reducedMotion, onTurn: markDirty });
  }
  window.addEventListener('resize', resize);
  window.addEventListener('scroll', markDirty, { passive: true });
  window.addEventListener(
    'pointermove',
    (event) => {
      state.pointerTarget = [
        (event.clientX / innerWidth) * 2 - 1,
        1 - (event.clientY / innerHeight) * 2,
      ];
      state.dirty = true;
    },
    { passive: true }
  );

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    canvas.dataset.lost = 'true';
    onReady(false);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    usable = tryBuild();
    if (!usable) return;
    delete canvas.dataset.lost;
    resize();
    onReady(true);
  });

  if (planet && 'IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      state.heroVisible = entry.isIntersecting;
    }).observe(planet);
  }

  requestAnimationFrame(loop);
  canvas.dataset.ready = 'true';
  onReady(true);

  return {
    warp() {
      if (!reducedMotion()) state.warpTarget = 1;
    },
    refresh: markDirty,
  };
}
