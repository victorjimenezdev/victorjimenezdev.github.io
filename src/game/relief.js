/* The shared material of every planet on the page: palette, noise, contour
   lines and the blueprint grid, plus the small WebGL2 helpers both renderers
   need. */

/* Palette source colours match the CSS tokens. Light is computed in linear
   space and converted back once, so orange falls to navy without grey. */
export const RELIEF_GLSL = `
const float PI = 3.14159265;
const vec3 CREAM = vec3(0.965, 0.949, 0.906);
const vec3 NAVY = vec3(0.106, 0.188, 0.294);
const vec3 NAVY_DEEP = vec3(0.051, 0.102, 0.176);
const vec3 ORANGE = vec3(0.910, 0.482, 0.157);

vec3 toLinear(vec3 c) { return pow(c, vec3(2.2)); }
vec3 toDisplay(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }

float hash3(ivec3 q) {
  uvec3 u = uvec3(q) * uvec3(1597334673u, 3812015801u, 2798796415u);
  uint n = (u.x ^ u.y ^ u.z) * 1597334673u;
  n = (n ^ (n >> 15)) * 2246822519u;
  return float(n ^ (n >> 13)) / 4294967295.0;
}

// Value noise in x, its exact gradient in yzw.
vec4 noised(vec3 x) {
  ivec3 i = ivec3(floor(x));
  vec3 w = fract(x);
  vec3 u = w * w * w * (w * (w * 6.0 - 15.0) + 10.0);
  vec3 du = 30.0 * w * w * (w * (w - 2.0) + 1.0);
  float a = hash3(i);
  float b = hash3(i + ivec3(1, 0, 0));
  float c = hash3(i + ivec3(0, 1, 0));
  float d = hash3(i + ivec3(1, 1, 0));
  float e = hash3(i + ivec3(0, 0, 1));
  float f = hash3(i + ivec3(1, 0, 1));
  float g = hash3(i + ivec3(0, 1, 1));
  float h = hash3(i + ivec3(1, 1, 1));
  float k1 = b - a;
  float k2 = c - a;
  float k3 = e - a;
  float k4 = a - b - c + d;
  float k5 = a - c - e + g;
  float k6 = a - b - e + f;
  float k7 = -a + b + c - d + e - f - g + h;
  float v = a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y
    + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z;
  vec3 dv = du * vec3(
    k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z,
    k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x,
    k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y
  );
  return vec4(v * 2.0 - 1.0, dv * 2.0);
}

const mat3 TURN = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);

float fbm3(vec3 p, int octaves) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < octaves; i++) {
    v += a * noised(p).x;
    p = TURN * p * 2.03;
    a *= 0.5;
  }
  return v;
}

// How far a surface quantity moves across one pixel, given its gradient on a
// unit sphere seen from the front. Lines divided by this keep one width.
float footprint(vec3 gradient, vec3 n, float px) {
  float nz = max(n.z, 0.12);
  return length(gradient.xy - gradient.z * n.xy / nz) * px;
}

float inkLine(float value, float width, float weight) {
  float w = max(width, 1e-5);
  float away = abs(fract(value - 0.5) - 0.5);
  float line = 1.0 - smoothstep(weight - 0.5, weight + 0.5, away / w);
  // Where lines would merge into a tone, or level ground would fill with ink,
  // let them go.
  return line * (1.0 - smoothstep(0.16, 0.42, w)) * smoothstep(0.002, 0.008, w);
}

float contours(float h, vec3 gradient, vec3 n, float px, float levels, float weight) {
  float line = inkLine(h * levels, footprint(gradient, n, px) * levels, weight);
  return line * smoothstep(0.12, 0.45, n.z);
}

// Latitude and longitude lines. axis is the pole and body the surface point
// in planet coordinates.
float graticule(vec3 n, vec3 axis, vec3 body, float px, float cells, float weight) {
  float cosLat = sqrt(max(1.0 - body.y * body.y, 1e-4));
  float lat = asin(clamp(body.y, -1.0, 1.0)) / PI * cells;
  float lon = atan(body.x, body.z) / PI * cells;
  vec3 north = (axis - n * dot(n, axis)) / cosLat;
  vec3 east = cross(axis, n) / cosLat;
  float k = cells / PI;
  float parallels = inkLine(lat, footprint(north, n, px) * k, weight);
  float meridians = inkLine(lon, footprint(east, n, px) * k / cosLat, weight);
  return max(parallels, meridians * smoothstep(0.12, 0.3, cosLat));
}
`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile failed: ${log}`);
  }
  return shader;
}

export function createProgram(gl, vertex, fragment) {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Shader link failed: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}

/** Looks up every named uniform once. */
export function uniformsOf(gl, program, names) {
  return Object.fromEntries(
    names.map((name) => [name, gl.getUniformLocation(program, name)])
  );
}

/** Forced colours replace the palette, so both canvases stand aside. */
export const forcedColours = () =>
  window.matchMedia('(forced-colors: active)').matches;
