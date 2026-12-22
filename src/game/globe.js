/* The home globe: its continents, its shading and the way it turns. Terrain is
   computed once on the GPU into a cube map, so each frame only reads it. */

import { RELIEF_GLSL, createProgram, uniformsOf } from './relief.js';
import { SPOT } from './orbits.js';

const BAKE_VERTEX = `#version 300 es
in vec2 aPos;
out vec2 vPos;
void main() {
  vPos = aPos;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const BAKE_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
in vec2 vPos;
uniform int uFace;
uniform sampler2D uLand;
out vec4 outTerrain;
${RELIEF_GLSL}

vec3 faceDirection(int face, vec2 p) {
  if (face == 0) return vec3(1.0, -p.y, -p.x);
  if (face == 1) return vec3(-1.0, -p.y, p.x);
  if (face == 2) return vec3(p.x, 1.0, p.y);
  if (face == 3) return vec3(p.x, -1.0, -p.y);
  if (face == 4) return vec3(p.x, -p.y, 1.0);
  return vec3(-p.x, -p.y, -1.0);
}

// Fractal noise whose octaves fade on slopes, which carves valleys and leaves
// smooth plains the way water does.
float eroded(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  vec3 slope = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    vec4 n = noised(p);
    slope += n.yzw * 0.42;
    v += a * n.x / (1.0 + dot(slope, slope));
    p = TURN * p * 2.02;
    a *= 0.52;
  }
  return v;
}

const float SEA = 0.3;

// How much land there is around a point; a higher lod looks further around.
float landAt(vec3 p, float lod) {
  vec2 map = vec2(atan(p.x, p.z) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(p.y, -1.0, 1.0)) / PI);
  return textureLod(uLand, map, lod).r;
}

float terrain(vec3 p) {
  vec3 bend = vec3(
    noised(p * 26.0 + 11.0).x, noised(p * 26.0 + 23.0).x, noised(p * 26.0 + 37.0).x
  );
  // A slight bend breaks up the straight segments of the map's coastlines.
  float shore = smoothstep(0.3, 0.7, landAt(normalize(p + bend * 0.006), 1.0));
  float inland = landAt(p, 5.0);
  float carved = eroded(p * 3.2 + 5.0);
  float ridge = max(1.0 - abs(fbm3(p * 4.2 + 17.0, 5)) * 2.8, 0.0);
  float ground = 0.46 + 0.2 * inland + carved * 0.24 + ridge * 0.2 * inland;
  return mix(SEA, clamp(ground, 0.42, 1.0), shore);
}

void main() {
  vec3 n = normalize(faceDirection(uFace, vPos));
  vec3 side = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0)));
  vec3 up = cross(side, n);
  const float E = 0.0025;
  float dx = terrain(normalize(n + side * E)) - terrain(normalize(n - side * E));
  float dy = terrain(normalize(n + up * E)) - terrain(normalize(n - up * E));
  outTerrain = vec4((side * dx + up * dy) / (2.0 * E), terrain(n));
}
`;

/* paintGlobe() composites the trails, the obsidian globe and its satellites
   over the backdrop colour. Positions are in globe radii, seen straight on,
   with z toward the viewer. */
export const GLOBE_GLSL = `
uniform samplerCube uTerrain;
uniform vec3 uPlanet;
uniform mat3 uBody;
uniform vec3 uSun;
uniform vec3 uCity;
uniform float uLod;
uniform float uBuild;
uniform int uSteps;

const float RELIEF = 0.032;

// Slightly softer than the screen needs: the land looks cast, not gritty.
vec4 terrainAt(vec3 p) {
  return textureLod(uTerrain, p * uBody, uLod + 0.6);
}

// Light that the satellites throw on the glass: a spotlight in a faint spill,
// and its reflection in shine.
void satelliteLight(vec3 p, vec3 n, vec3 bumped, out vec3 pool, out vec3 shine) {
  pool = vec3(0.0);
  shine = vec3(0.0);
  for (int i = 0; i < SATELLITES; i++) {
    vec3 toward = uSatellites[i].xyz - p;
    float far2 = dot(toward, toward);
    vec3 ray = toward / sqrt(far2);
    float above = smoothstep(0.0, 0.4, dot(n, ray));
    if (above <= 0.0) continue;
    vec3 tint = toLinear(uTints[int(uSatellites[i].w)]) * above / (0.12 + far2);
    float cone = smoothstep(${SPOT.outer.toFixed(2)}, ${SPOT.inner.toFixed(2)}, -dot(ray, uBeams[i].xyz));
    tint *= ${SPOT.spill.toFixed(2)} + ${SPOT.power.toFixed(2)} * cone;
    pool += tint * max(dot(bumped, ray), 0.0);
    vec3 halfway = normalize(ray + vec3(0.0, 0.0, 1.0));
    shine += tint * pow(max(dot(bumped, halfway), 0.0), 26.0);
  }
}

vec3 paintGlobe(vec3 back, vec2 frag, float light) {
  vec2 d = (frag - uPlanet.xy) / uPlanet.z;
  float px = 1.0 / uPlanet.z;
  vec3 axis = uBody[1];
  float reach = length(d);
  if (reach > 2.6) return back;

  // The satellites switch on once the globe is nearly built.
  float launched = smoothstep(0.55, 1.0, uBuild);
  vec3 col = back;
  if (launched > 0.0) {
    col = paintTrails(col, d, px, light, -1.0, launched);
    col = paintBeams(col, d, light, -1.0, launched);
    col = paintSatellites(col, d, uSun, px, light, -1.0, launched);
  }

  float halo = exp(-max(reach - 1.0, 0.0) * mix(9.0, 13.0, light));
  float sunSide = 0.2 + 0.8 * smoothstep(-0.4, 0.9, dot(normalize(d + 1e-5), uSun.xy));
  vec3 haze = mix(mix(NAVY, CREAM, 0.45), NAVY, light);
  col = mix(col, haze, halo * sunSide * mix(0.3, 0.16, light) * uBuild);

  float lift = RELIEF * smoothstep(0.0, 1.0, uBuild);
  float outer = 1.0 + lift;
  if (reach < outer + px * 1.5) {
    // March through the thin shell that holds the relief.
    float z = sqrt(max(outer * outer - reach * reach, 0.0));
    float nearest = 1.0;
    vec3 p = vec3(d, z);
    bool hit = false;
    for (int i = 0; i < uSteps; i++) {
      vec3 s = vec3(d, z);
      float l = length(s);
      float above = l - (1.0 + lift * terrainAt(s / l).w);
      if (above < nearest) {
        nearest = above;
        p = s;
      }
      if (above < 0.0007) {
        hit = true;
        break;
      }
      // Divide by the descent rate: grazing rays cross the shell sideways.
      z -= max(above * 0.85 / max(z / l, 0.3), 0.0016);
      if (z < -0.12) break;
    }
    // A ray that runs out of steps well inside the disc still met ground.
    float cover = hit || reach < 0.96 ? 1.0 : clamp(1.0 - nearest / px, 0.0, 1.0);

    if (cover > 0.0) {
      vec3 n = normalize(p);
      vec4 ground = terrainAt(n);
      vec3 slope = uBody * ground.xyz;
      vec3 bumped = normalize(n - slope * lift * 2.2);
      vec3 body = n * uBody;
      float h = ground.w;

      // Construction front: finished glass below it, blueprint above.
      float height = body.y * 0.5 + 0.5;
      float frontLine = uBuild * 1.24 - 0.12;
      float built = 1.0 - smoothstep(frontLine - 0.05, frontLine + 0.01, height);
      float seam = exp(-abs(height - frontLine) * 60.0) * step(uBuild, 0.995);

      float macro = dot(n, uSun);
      // The sun is only a distant glow, so the satellites do the lighting.
      float day = smoothstep(-0.1, 0.9, macro) * max(dot(bumped, uSun), 0.0);

      vec3 ink = toLinear(NAVY_DEEP);
      float land = smoothstep(0.33, 0.4, h);
      vec3 ground3 = mix(
        toLinear(NAVY), toLinear(mix(NAVY, CREAM, 0.2)), smoothstep(0.45, 0.85, h)
      );
      vec3 glass = mix(ink * 0.32, ground3, land);
      float engraved = contours(h, slope, n, px, 13.0, 0.55) * land;
      float shoreline = 1.0 - smoothstep(
        0.5 * uDpr, 1.3 * uDpr, abs(h - 0.36) / max(footprint(slope, n, px), 1e-5)
      );
      shoreline *= smoothstep(0.08, 0.4, n.z);
      float grid = graticule(n, axis, body, px, 12.0, 0.5);
      vec3 pool;
      vec3 shine;
      satelliteLight(p, n, bumped, pool, shine);
      pool *= launched;
      shine *= launched;

      vec3 finished = glass * (0.34 + 0.8 * day);
      finished += toLinear(CREAM) * grid * (1.0 - land) * 0.025;
      finished += pool * mix(0.06, 0.26, land);
      finished += shine * mix(0.05, 0.02, land);
      // Coasts glow like embers, and all lines flare under a passing light.
      finished += engraved * (toLinear(ORANGE) * 0.08 + pool * 0.2);
      finished += shoreline * (toLinear(ORANGE) * 0.45 + pool * 0.4);
      finished = finished / (1.0 + 0.35 * finished);

      vec3 plan = mix(ink * 0.6, toLinear(ORANGE), shoreline * 0.6);
      plan = mix(plan, toLinear(CREAM), grid * 0.25);
      vec3 shaded = mix(plan, finished, built);

      float rim = pow(1.0 - clamp(n.z, 0.0, 1.0), 3.5);
      vec3 air = toLinear(mix(NAVY, CREAM, 0.6));
      shaded = mix(shaded, air, rim * (0.05 + 0.5 * smoothstep(-0.2, 0.8, macro)));
      shaded = mix(shaded, toLinear(ORANGE) * 1.2, seam);

      // Bogota: a marker drawn on the surface, so it foreshortens and sets.
      float angle = acos(clamp(dot(n, uCity), -1.0, 1.0));
      float size = max(0.024, 3.2 * px * uDpr);
      float soft = px * 1.2;
      float collar = 1.0 - smoothstep(size * 1.75 - soft, size * 1.75 + soft, angle);
      float centre = 1.0 - smoothstep(size - soft, size + soft, angle);
      float beat = fract(uTime * 0.32);
      float edge = abs(angle - size * (1.8 + beat * 4.5));
      float ripple = (1.0 - smoothstep(0.0, soft * 1.6, edge)) * (1.0 - beat);
      shaded = mix(shaded, toLinear(CREAM), ripple * 0.85 * built);
      shaded = mix(shaded, ink, collar * built);
      shaded = mix(shaded, toLinear(CREAM), centre * built);

      col = mix(col, toDisplay(shaded), cover);
    }
  }

  if (launched > 0.0) {
    col = paintTrails(col, d, px, light, 1.0, launched);
    col = paintBeams(col, d, light, 1.0, launched);
    col = paintSatellites(col, d, uSun, px, light, 1.0, launched);
  }
  return col;
}
`;

export const GLOBE_UNIFORMS = [
  'uTerrain',
  'uPlanet',
  'uBody',
  'uSun',
  'uCity',
  'uLod',
  'uBuild',
  'uSteps',
];

/**
 * Draws the terrain into a cube map: slope in rgb, height in alpha. Expects a
 * full-screen triangle in the bound array buffer.
 * @param {WebGL2RenderingContext} gl
 * @param {number} size Texels along each face edge.
 * @param {TexImageSource} land Flat map of the continents.
 * @returns {WebGLTexture | null} Null when the GPU cannot render to it.
 */
export function bakeTerrain(gl, size, land) {
  if (
    !gl.getExtension('EXT_color_buffer_float') &&
    !gl.getExtension('EXT_color_buffer_half_float')
  ) {
    return null;
  }
  const program = createProgram(gl, BAKE_VERTEX, BAKE_FRAGMENT);
  gl.useProgram(program);
  const aPos = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  const { uFace } = uniformsOf(gl, program, ['uFace']);

  const map = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, map);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, land);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gl.LINEAR_MIPMAP_LINEAR
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, texture);
  gl.texStorage2D(
    gl.TEXTURE_CUBE_MAP,
    Math.floor(Math.log2(size)) + 1,
    gl.RGBA16F,
    size,
    size
  );
  const target = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.viewport(0, 0, size, size);
  let usable = true;
  for (let face = 0; face < 6 && usable; face += 1) {
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_CUBE_MAP_POSITIVE_X + face,
      texture,
      0
    );
    usable =
      gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (usable) {
      gl.uniform1i(uFace, face);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(target);
  gl.deleteTexture(map);
  gl.deleteProgram(program);
  if (usable) {
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
    gl.texParameteri(
      gl.TEXTURE_CUBE_MAP,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR
    );
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    usable = gl.getError() === gl.NO_ERROR;
  }
  if (!usable) {
    gl.deleteTexture(texture);
    return null;
  }
  return texture;
}

/** Mip level at which one texel covers about one pixel. */
export function terrainLod(size, radius) {
  return Math.max(0, Math.log2(size / (Math.PI / 2) / Math.max(radius, 1)));
}

export const BOGOTA = {
  lat: (4.711 * Math.PI) / 180,
  lon: (-74.0721 * Math.PI) / 180,
};
/** Seconds for one full turn of the globe. */
export const TURN_SECONDS = 70;
const CRUISE = (2 * Math.PI) / TURN_SECONDS;
/* Where Bogota starts, in radians east of the middle of the globe. */
const OPENING = -0.35;

/* The pole leans left by 24 degrees, like the Earth's, and toward the visitor. */
const LEAN = -0.42;
const NOD = 0.22;
const NOD_RANGE = [-0.4, 0.85];
const REST_DELAY = 3500;
/* Direction of the faint sunlight: over the visitor's left shoulder. */
const SUN = [-0.55, 0.55, 0.6285];

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** The pole and the two directions across it, for a leaning globe. */
function frameOf(lean, nod) {
  const axis = [
    Math.sin(lean) * Math.cos(nod),
    Math.cos(lean) * Math.cos(nod),
    Math.sin(nod),
  ];
  const front = [
    -Math.sin(lean) * Math.sin(nod),
    -Math.cos(lean) * Math.sin(nod),
    Math.cos(nod),
  ];
  const east = [
    axis[1] * front[2] - axis[2] * front[1],
    axis[2] * front[0] - axis[0] * front[2],
    axis[0] * front[1] - axis[1] * front[0],
  ];
  return { axis, front, east };
}

/** Where a latitude and longitude, in radians, sit in front of the viewer. */
const placeOn = ({ axis, front, east }, lat, lon) =>
  axis.map(
    (v, i) =>
      v * Math.sin(lat) +
      Math.cos(lat) * (east[i] * Math.sin(lon) + front[i] * Math.cos(lon))
  );

/**
 * A globe's orientation as columns: longitude 90 E, the pole, longitude 0.
 * @param {number} lean Of the pole to the right, in radians.
 * @param {number} nod Of the pole toward the viewer, in radians.
 * @param {number} spin About the pole, in radians.
 */
export function bodyOf(lean, nod, spin) {
  const frame = frameOf(lean, nod);
  const at = (lon) => placeOn(frame, 0, lon + spin);
  return [...at(Math.PI / 2), ...frame.axis, ...at(0)];
}

/** Orientation of the globe: it spins on its axis and can be turned by hand. */
export function createPose() {
  const hand = { yaw: 0, nod: 0, spin: 0 };
  let spun = 0;
  let held = false;
  let released = -Infinity;

  return {
    get held() {
      return held;
    },
    grab() {
      held = true;
      hand.spin = 0;
    },
    /** Turns by an angle; dt in seconds sets the speed kept on release. */
    turn(yaw, nod, dt) {
      hand.yaw += yaw;
      hand.nod = clamp(hand.nod + nod, NOD_RANGE[0] - NOD, NOD_RANGE[1] - NOD);
      const speed = clamp(yaw / Math.max(dt, 0.008), -9, 9);
      hand.spin += (speed - hand.spin) * 0.4;
    },
    release(now, coast) {
      held = false;
      released = now;
      if (!coast) hand.spin = 0;
    },
    /** Spins, coasts after a throw, then rights its axis once left alone. */
    step(now, dt) {
      if (held) return;
      spun = (spun + CRUISE * dt) % (2 * Math.PI);
      hand.yaw += hand.spin * dt;
      hand.spin *= Math.exp(-2.2 * dt);
      if (now - released < REST_DELAY) return;
      hand.nod *= Math.exp(-1.1 * dt);
    },
    /**
     * @param {[number, number]} sway Extra yaw and nod in radians.
     */
    solve(sway) {
      const nod = clamp(NOD + hand.nod + sway[1], ...NOD_RANGE);
      const spin = OPENING - BOGOTA.lon + spun + hand.yaw + sway[0];
      return {
        /* How far hand and sway have turned the scene from rest. */
        view: [hand.yaw + sway[0], nod - NOD],
        /* Total turn about the axis. */
        spin,
        body: bodyOf(LEAN, nod, spin),
        sun: SUN,
        city: placeOn(frameOf(LEAN, nod), BOGOTA.lat, BOGOTA.lon + spin),
      };
    },
  };
}
