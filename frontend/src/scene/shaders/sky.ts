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
  float n = fbm(p * 3.0 + vec3(uTime * 0.05, 0.0, uTime * 0.02), uOctaves);
  float n2 = fbm(p * 8.0 - vec3(0.0, uTime * 0.08, 0.0), uOctaves);
  float t = n * 0.6 + n2 * 0.4;
  vec3 col = mix(uColorA, uColorB, smoothstep(-0.3, 0.5, t));
  col = mix(col, vec3(1.0, 0.98, 0.9), smoothstep(0.45, 0.8, t));
  vec3 V = normalize(cameraPosition - vWorldPos);
  float f = pow(1.0 - max(dot(normalize(vWorldNormal), V), 0.0), 2.0);
  col += uColorA * f * 1.6;
  gl_FragColor = vec4(col * 1.6, 1.0);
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
uniform int uOctaves;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float n1 = fbm(d * 2.0 + vec3(1.7, 3.1, 0.4), uOctaves);
  float n2 = fbm(d * 4.0 + n1 * 0.9 + vec3(9.1, 2.2, 5.5), uOctaves);
  vec3 col = vec3(0.012, 0.006, 0.03);
  col += uColA * smoothstep(0.05, 0.7, n1) * 0.55;
  col += uColB * smoothstep(0.2, 0.85, n2) * 0.35;
  col += uColC * pow(max(n1 * n2, 0.0), 1.4) * 1.4;
  float band = exp(-pow(d.y * 3.2 + d.x * 0.6, 2.0));
  col += vec3(0.4, 0.32, 0.7) * band * 0.22 * smoothstep(-0.1, 0.5, n2 + 0.3);
  col *= 0.5;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
