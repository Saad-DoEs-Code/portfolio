import { noiseGLSL } from './noise';

export const sunFragment = /* glsl */ `
${noiseGLSL}
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uTime;
uniform int uOctaves;
varying vec3 vObjPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  vec3 p = normalize(vObjPos);
  // Granulation: convection cells (bright tops, dark lanes between), slowly boiling.
  float g1 = 1.0 - abs(snoise(p * 26.0 + vec3(0.0, uTime * 0.11, 0.0)));
  float g2 = 1.0 - abs(snoise(p * 52.0 - vec3(uTime * 0.17, 0.0, uTime * 0.05)));
  float gran = g1 * 0.6 + g2 * 0.4;
  // Larger, slower structure.
  float n = fbm(p * 3.0 + vec3(uTime * 0.03, 0.0, uTime * 0.015), uOctaves);
  // Sunspots form in two belts either side of the equator, ringed by bright faculae.
  float lat = abs(p.y);
  float belt = smoothstep(0.08, 0.22, lat) * (1.0 - smoothstep(0.42, 0.58, lat));
  float spots = snoise(p * 3.2 + vec3(0.0, 0.0, uTime * 0.008) + 17.0) * 0.5 + 0.12;
  float umbra = smoothstep(0.47, 0.55, spots) * belt;
  float penumbra = smoothstep(0.37, 0.47, spots) * belt;
  float faculae = smoothstep(0.2, 0.33, spots) * belt * (1.0 - penumbra);

  float t = 0.55 + 0.25 * n + 0.4 * (gran - 0.5);
  vec3 col = mix(uColorA, uColorB, smoothstep(0.15, 0.85, t));
  col = mix(col, vec3(1.0, 0.97, 0.88), smoothstep(0.72, 1.0, t));
  col *= 1.0 + faculae * 0.25;
  col *= 1.0 - penumbra * 0.4;
  col *= 1.0 - umbra * 0.55;
  // Limb darkening: toward the edge we see shallower, cooler gas, so the disc dims and reddens.
  vec3 V = normalize(cameraPosition - vWorldPos);
  float mu = max(dot(normalize(vWorldNormal), V), 0.0);
  col *= 1.0 - 0.6 * (1.0 - pow(mu, 0.6));
  col *= mix(vec3(1.0, 0.7, 0.42), vec3(1.0), pow(mu, 0.5));
  gl_FragColor = vec4(col * 1.9, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Corona and prominences, on a camera-facing quad around the sun (uv -1..1). */
export const coronaVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const coronaFragment = /* glsl */ `
${noiseGLSL}
uniform float uTime;
uniform float uR;
uniform float uDetail;
varying vec2 vUv;
const float TAU = 6.2831853;
void main() {
  float r = length(vUv);
  if (r < uR * 0.97 || r > 1.0) discard;
  float a = atan(vUv.y, vUv.x);
  float h = (r - uR) / uR; // height above the surface, in sun radii
  // Corona: pale streamers fanning out, fading with height.
  vec3 q = vec3(cos(a) * 2.2, sin(a) * 2.2, uTime * 0.015);
  float streamers = snoise(q) * 0.5 + 0.5;
  if (uDetail > 0.5) streamers = streamers * 0.6 + (snoise(q * 3.1 + 5.0) * 0.5 + 0.5) * 0.4;
  float corona = exp(-h * 3.0) * (0.3 + 0.7 * streamers * streamers);
  // Prominences: arches of hot gas anchored to the surface, drifting and flickering.
  float loops = 0.0;
  // Arches never rise past about half a radius, so skip the work above that.
  if (h < 0.6) for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float centre = fi * 1.7 + 0.4 + uTime * 0.004 * (fi - 1.5);
    float da = mod(a - centre + TAU * 0.5, TAU) - TAU * 0.5;
    float width = 0.09 + 0.05 * fract(fi * 0.61);
    float height = 0.22 + 0.12 * sin(uTime * 0.07 + fi * 2.3);
    float e = length(vec2(da / width, h / height));
    float arc = exp(-pow((e - 1.0) / 0.22, 2.0)) * step(0.0, h);
    if (arc < 0.01) continue;
    float flicker = snoise(vec3(da * 18.0, h * 14.0 - uTime * 0.3, fi * 7.0)) * 0.5 + 0.5;
    loops += arc * (0.1 + 1.2 * flicker * flicker);
  }
  // Now and then a flare: one part of the limb flashes bright for a few seconds.
  float burst = pow(max(sin(uTime * 0.11) * sin(uTime * 0.071 + 1.3), 0.0), 10.0);
  float site = exp(-pow((mod(a - 2.4 + TAU * 0.5, TAU) - TAU * 0.5) / 0.25, 2.0)) * exp(-h * 6.0);
  vec3 col = vec3(1.0, 0.8, 0.55) * corona * 0.55
    + vec3(1.0, 0.36, 0.16) * loops * 0.55
    + vec3(1.0, 0.92, 0.75) * site * burst * 1.6;
  col *= smoothstep(1.0, 0.8, r);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const nebulaVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const nebulaFragment = /* glsl */ `
${noiseGLSL}
uniform vec3 uColA;
uniform vec3 uColB;
uniform vec3 uColC;
uniform vec3 uGalN;
uniform vec3 uGalC;
uniform int uOctaves;
varying vec3 vDir;

// The Milky Way: the glow of unresolved stars along the galactic plane, thicker and warmer toward
// the galactic centre, with clumpy star clouds and a dark dust rift along the middle.
vec3 milkyWay(vec3 d) {
  float lat = dot(d, uGalN);
  vec3 pl = normalize(d - uGalN * lat + 1e-5);
  float lon = acos(clamp(dot(pl, uGalC), -1.0, 1.0));
  float width = 0.075 + 0.085 * exp(-lon * lon * 1.4);
  float band = exp(-pow(lat / width, 2.0));
  float bulge = exp(-pow(lon / 0.55, 2.0)) * exp(-pow(lat / 0.13, 2.0));
  float clouds = fbm(d * 7.0 + 3.0, uOctaves) * 0.5 + 0.5;
  // Countless faint stars, too many to draw one by one: a sparse speckle, densest in the band.
  vec3 cell = floor(d * 420.0);
  float h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float specks = step(1.0 - (0.004 + 0.07 * band * clouds), h) * pow(fract(h * 91.7), 2.0);
  float lane = smoothstep(0.1, 0.45, fbm(d * 6.0 + 7.0, uOctaves)) * exp(-pow((lat - 0.012) / (width * 0.35), 2.0));
  float glow = band * (0.15 + 0.85 * clouds * clouds) + bulge * 1.2;
  glow *= 1.0 - lane * 0.9;
  glow += specks * (0.5 + band * 0.9) * (1.0 - lane * 0.8);
  vec3 tint = mix(vec3(0.6, 0.67, 0.86), vec3(1.0, 0.85, 0.64), clamp(bulge * 1.4 + exp(-lon * lon) * 0.35, 0.0, 1.0));
  return tint * glow;
}

void main() {
  vec3 d = normalize(vDir);
  float n1 = fbm(d * 2.0 + vec3(1.7, 3.1, 0.4), uOctaves);
  float n2 = fbm(d * 4.0 + n1 * 0.9 + vec3(9.1, 2.2, 5.5), uOctaves);
  // Space itself is close to black; the coloured gas is faint emission on top of it.
  vec3 col = vec3(0.004, 0.003, 0.012);
  col += uColA * smoothstep(0.1, 0.75, n1) * 0.42;
  col += uColB * smoothstep(0.25, 0.9, n2) * 0.26;
  col += uColC * pow(max(n1 * n2, 0.0), 1.4) * 1.1;
  col *= 0.5;
  col += milkyWay(d) * 0.085;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
