import { noiseGLSL } from './noise';

export const planetVertex = /* glsl */ `
varying vec3 vObjPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  vObjPos = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

/**
 * Procedural planet surface. uKind: 0 terra, 1 gas, 2 lava, 3 ice.
 * The sun sits at the world origin so the light direction is simply -worldPos.
 */
export const planetFragment = /* glsl */ `
${noiseGLSL}
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uColorC;
uniform vec3 uAtmo;
uniform float uTime;
uniform float uSeed;
uniform int uKind;
uniform int uOctaves;
uniform float uHover;
varying vec3 vObjPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

void main() {
  vec3 p = normalize(vObjPos);
  vec3 col = vec3(0.0);
  float land = 0.0;
  float clouds = 0.0;
  float emissive = 0.0;

  if (uKind == 0) {
    float n = fbm(p * 2.2 + uSeed, uOctaves);
    land = smoothstep(0.02, 0.12, n);
    float detail = fbm(p * 7.0 + uSeed * 2.0, uOctaves);
    vec3 landCol = mix(uColorB, uColorB * 0.55 + vec3(0.25, 0.18, 0.06), smoothstep(0.0, 0.3, detail));
    float snow = smoothstep(0.72, 0.95, abs(p.y) + detail * 0.15);
    landCol = mix(landCol, uColorC, snow);
    vec3 oceanCol = mix(uColorA * 0.55, uColorA, smoothstep(-0.4, 0.0, n));
    col = mix(oceanCol, landCol, land);
    float cl = fbm(p * 3.5 + vec3(uTime * 0.02, 0.0, 0.0) + uSeed * 3.0, uOctaves);
    clouds = smoothstep(0.15, 0.45, cl);
    col = mix(col, vec3(1.0), clouds * 0.85);
  } else if (uKind == 1) {
    float warp = fbm(p * 3.0 + uSeed, uOctaves);
    float bands = sin(p.y * 9.0 + warp * 1.6 + uTime * 0.03) * 0.5 + 0.5;
    col = mix(uColorA, uColorB, bands);
    float storm = smoothstep(0.35, 0.6, fbm(p * 5.0 - uSeed, uOctaves));
    col = mix(col, uColorC, storm * 0.55);
  } else if (uKind == 2) {
    float cracks = fbm(p * 4.0 + uSeed, uOctaves);
    float veins = 1.0 - smoothstep(0.0, 0.09, abs(cracks));
    float pulse = 0.75 + 0.25 * sin(uTime * 1.5 + cracks * 12.0);
    col = mix(uColorA, uColorB * pulse, veins);
    float hot = smoothstep(0.3, 0.6, fbm(p * 2.0 - uSeed * 2.0, uOctaves));
    col = mix(col, uColorC, hot * veins);
    emissive = veins * (0.6 + 0.4 * hot);
  } else {
    float n1 = fbm(p * 3.0 + uSeed, uOctaves);
    col = mix(uColorA, uColorB, smoothstep(-0.2, 0.4, n1));
    float frost = smoothstep(0.3, 0.7, fbm(p * 8.0 + uSeed, uOctaves));
    col = mix(col, uColorC, frost * 0.7);
  }

  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(-vWorldPos);
  float diff = max(dot(N, L), 0.0);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);

  vec3 lit = col * (0.07 + diff * 1.15);
  lit += uAtmo * fres * (0.25 + diff * 0.9);

  if (uKind == 0) {
    float night = 1.0 - smoothstep(0.0, 0.25, diff);
    float city = smoothstep(0.5, 0.8, fbm(p * 14.0 + uSeed, uOctaves)) * land * (1.0 - clouds);
    lit += vec3(1.0, 0.8, 0.45) * city * night * 0.9;
  }
  lit += col * emissive * 1.1;
  lit += uAtmo * uHover * (0.05 + fres * 0.7);

  gl_FragColor = vec4(lit, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const atmosphereVertex = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const atmosphereFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uPower;
uniform float uIntensity;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float rim = pow(1.0 - max(dot(N, V), 0.0), uPower);
  vec3 L = normalize(-vWorldPos);
  float lit = max(dot(N, L), 0.0) * 0.8 + 0.25;
  gl_FragColor = vec4(uColor * rim * uIntensity * lit, rim);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const ringsFragment = /* glsl */ `
${noiseGLSL}
uniform float uInner;
uniform float uOuter;
uniform vec3 uColor;
uniform float uSeed;
varying vec3 vObjPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  float r = length(vObjPos.xy);
  float t = clamp((r - uInner) / (uOuter - uInner), 0.0, 1.0);
  float bands = snoise(vec3(t * 42.0, uSeed, 0.0)) * 0.5 + 0.5;
  float bands2 = snoise(vec3(t * 9.0, uSeed * 2.0, 1.0)) * 0.5 + 0.5;
  float alpha = smoothstep(0.0, 0.06, t) * smoothstep(1.0, 0.92, t) * (0.3 + bands * 0.45 * bands2 + 0.15);
  alpha *= 1.0 - 0.85 * smoothstep(0.55, 0.58, t) * smoothstep(0.67, 0.64, t);
  vec3 col = uColor * (0.55 + 0.45 * bands2);
  vec3 L = normalize(-vWorldPos);
  vec3 N = normalize(vWorldNormal);
  float diff = abs(dot(N, L)) * 0.6 + 0.4;
  gl_FragColor = vec4(col * diff, alpha * 0.9);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
