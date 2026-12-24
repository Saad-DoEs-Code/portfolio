import { noiseGLSL } from './noise';

export const planetVertex = /* glsl */ `
varying vec3 vObjPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vCenter;
varying vec3 vAxis;
varying vec3 vLobj;
void main() {
  vObjPos = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vCenter = modelMatrix[3].xyz;
  vAxis = normalize(modelMatrix[1].xyz);
  // Direction to the sun in the body's own coordinates (for cloud shadows).
  vec3 L = normalize(-wp.xyz);
  vLobj = normalize(vec3(dot(modelMatrix[0].xyz, L), dot(modelMatrix[1].xyz, L), dot(modelMatrix[2].xyz, L)));
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

/** Ring opacity at t (0 inner edge, 1 outer edge). Shared by the rings and the shadow they cast. */
const ringDensityGLSL = /* glsl */ `
float ringDensity(float t, float seed) {
  float bands = snoise(vec3(t * 42.0, seed, 0.0)) * 0.5 + 0.5;
  float bands2 = snoise(vec3(t * 9.0, seed * 2.0, 1.0)) * 0.5 + 0.5;
  float a = smoothstep(0.0, 0.06, t) * smoothstep(1.0, 0.92, t) * (0.3 + bands * 0.45 * bands2 + 0.15);
  // The gap.
  a *= 1.0 - 0.85 * smoothstep(0.55, 0.58, t) * smoothstep(0.67, 0.64, t);
  return a * 0.9;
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
uniform float uRingInner;
uniform float uRingOuter;
uniform float uRelief;
varying vec3 vObjPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vCenter;
varying vec3 vAxis;
varying vec3 vLobj;
${ringDensityGLSL}

// Terrain relief from a height value, using screen-space derivatives (bump mapping without a
// texture, Mikkelsen 2010): mountains and crater walls catch the light at a low sun.
vec3 bumpNormal(vec3 N, float h) {
  vec3 dpdx = dFdx(vWorldPos);
  vec3 dpdy = dFdy(vWorldPos);
  float dhdx = dFdx(h);
  float dhdy = dFdy(h);
  vec3 r1 = cross(dpdy, N);
  vec3 r2 = cross(N, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2);
  return normalize(abs(det) * N - grad);
}

void main() {
  vec3 p = normalize(vObjPos);
  vec3 col = vec3(0.0);
  float height = 0.0;
  float land = 0.0;
  float landNoise = 0.0;
  float clouds = 0.0;
  float emissive = 0.0;
  // Rough sun angle, to skip work on the side that cannot show it.
  float sunAngle = dot(normalize(vWorldNormal), normalize(-vWorldPos));

  if (uKind == 0) {
    float n = fbm(p * 2.2 + uSeed, uOctaves);
    landNoise = n;
    land = smoothstep(0.02, 0.12, n);
    float detail = fbm(p * 7.0 + uSeed * 2.0, uOctaves);
    vec3 landCol = mix(uColorB, uColorB * 0.55 + vec3(0.25, 0.18, 0.06), smoothstep(0.0, 0.3, detail));
    float snow = smoothstep(0.72, 0.95, abs(p.y) + detail * 0.15);
    landCol = mix(landCol, uColorC, snow);
    vec3 oceanCol = mix(uColorA * 0.55, uColorA, smoothstep(-0.4, 0.0, n));
    col = mix(oceanCol, landCol, land);
    height = land * (0.55 * n + 0.45 * detail + snow * 0.2);
    vec3 drift = vec3(uTime * 0.02, 0.0, 0.0) + uSeed * 3.0;
    float cl = fbm(p * 3.5 + drift, uOctaves);
    clouds = smoothstep(0.15, 0.45, cl);
    // Clouds float above the ground, so each one casts its shadow a little away from the sun.
    // Only the day side can show it, and three octaves are plenty for a soft shadow.
    if (sunAngle > -0.15) {
      float above = fbm(normalize(p + vLobj * 0.035) * 3.5 + drift, 3);
      col *= 1.0 - smoothstep(0.15, 0.45, above) * 0.5 * (1.0 - clouds);
    }
    col = mix(col, vec3(1.0), clouds * 0.85);
    height *= 1.0 - clouds; // cloud tops hide the ground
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
    height = (1.0 - veins) * (0.5 + 0.5 * cracks);
  } else {
    float n1 = fbm(p * 3.0 + uSeed, uOctaves);
    col = mix(uColorA, uColorB, smoothstep(-0.2, 0.4, n1));
    float frost = smoothstep(0.3, 0.7, fbm(p * 8.0 + uSeed, uOctaves));
    col = mix(col, uColorC, frost * 0.7);
    height = n1 * 0.6 + frost * 0.25;
  }

  // Lit by the sun alone (it sits at the origin). The night side is close to black, as in space.
  vec3 N = normalize(vWorldNormal);
  // Called outside any branch on purpose: a derivative inside a branch makes Windows (ANGLE/D3D)
  // flatten every branch of the shader, so all four kinds of world would be computed per pixel.
  // With uRelief 0 (low quality) or height 0 (gas giants) the normal comes back unchanged.
  N = bumpNormal(N, height * uRelief);
  vec3 L = normalize(-vWorldPos);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdL = dot(N, L);
  float NdV = max(dot(N, V), 0.0);
  float fres = pow(1.0 - NdV, 3.0);
  bool airy = uKind == 0 || uKind == 1;

  // Shadow of the rings, where the ray toward the sun crosses the ring plane inside them.
  float shade = 1.0;
  if (uRingOuter > 0.0) {
    float facing = dot(L, vAxis);
    if (abs(facing) > 1e-3) {
      float along = dot(vCenter - vWorldPos, vAxis) / facing;
      if (along > 0.0) {
        float rr = length(vWorldPos + L * along - vCenter);
        float t = (rr - uRingInner) / (uRingOuter - uRingInner);
        if (t > 0.0 && t < 1.0) shade = 1.0 - ringDensity(t, uSeed) * 0.9;
      }
    }
  }

  // Air softens the line between day and night; airless worlds get a hard edge.
  float soft = airy ? 0.1 : 0.03;
  float sun = smoothstep(-soft, soft, NdL) * max(NdL + soft, 0.0) / (1.0 + soft) * shade;
  // Gas giants darken toward the edge of the disc, like any thick atmosphere.
  if (uKind == 1) col *= 0.62 + 0.38 * pow(NdV, 0.4);

  vec3 lit = col * (0.012 + sun * 1.2);
  if (airy) {
    lit += uAtmo * fres * smoothstep(-0.25, 0.5, NdL) * 0.85 * shade;
    // Sunset colours along the terminator, where there is air and ground to see them on.
    if (uKind == 0) lit += vec3(1.0, 0.42, 0.18) * exp(-pow(NdL / 0.1, 2.0)) * 0.05;
  }

  if (uKind == 0) {
    // Sun glint off open ocean.
    vec3 H = normalize(L + V);
    float glint = pow(max(dot(N, H), 0.0), 90.0) * (1.0 - land) * (1.0 - clouds) * sun;
    lit += vec3(1.0, 0.94, 0.82) * glint * 0.9;
    // City lights on the night side, in clusters, dimmed by cloud.
    float night = 1.0 - smoothstep(-0.12, 0.05, NdL);
    if (night > 0.0 && land > 0.0) {
      // Cities cluster along coasts and thin out inland.
      float coast = 1.0 - smoothstep(0.12, 0.4, landNoise);
      float cluster = smoothstep(0.4, 0.75, fbm(p * 9.0 + uSeed, uOctaves));
      float towns = smoothstep(0.55, 0.85, snoise(p * 60.0 + uSeed) * 0.5 + 0.5);
      float city = (cluster * 0.8 + towns * 0.35) * (0.25 + 0.75 * coast) * land * (1.0 - clouds * 0.8);
      lit += vec3(1.0, 0.72, 0.36) * city * night * 1.3;
    }
  }
  if (uKind == 3) {
    vec3 H = normalize(L + V);
    lit += vec3(0.85, 0.95, 1.0) * pow(max(dot(N, H), 0.0), 40.0) * sun * 0.3;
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
  // The shell is 1.16 times the planet: its own edge is the top of the air, where it thins to
  // nothing, so the glow peaks just outside the planet's limb (NdV about 0.5) and fades both ways.
  float NdV = max(dot(N, V), 0.0);
  float rim = smoothstep(0.0, 0.5, NdV) * (1.0 - smoothstep(0.5, 0.95, NdV)) * pow(1.0 - NdV, uPower - 3.0);
  vec3 L = normalize(-vWorldPos);
  float NdL = dot(N, L);
  // Air glows only where sunlight reaches it, and brightest when the sun is behind the planet
  // (light scattered forward through the limb, the ring you see around a world at eclipse).
  float day = smoothstep(-0.3, 0.45, NdL);
  float forward = pow(max(dot(-V, L), 0.0), 6.0) * smoothstep(-0.55, 0.05, NdL);
  float lit = day * 0.95 + forward * 1.4;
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
uniform float uPlanetRadius;
varying vec3 vObjPos;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vCenter;
${ringDensityGLSL}
void main() {
  float r = length(vObjPos.xy);
  float t = clamp((r - uInner) / (uOuter - uInner), 0.0, 1.0);
  float alpha = ringDensity(t, uSeed);
  float bands2 = snoise(vec3(t * 9.0, uSeed * 2.0, 1.0)) * 0.5 + 0.5;
  vec3 col = uColor * (0.55 + 0.45 * bands2);
  vec3 L = normalize(-vWorldPos);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 N = normalize(vWorldNormal);
  // The side facing the sun is lit directly; from the other side you see only the light that
  // filters through, brighter where the ring is thin.
  float sunSide = dot(N, L) * dot(N, V) > 0.0 ? 1.0 : 0.0;
  float diff = mix((1.0 - alpha) * 0.5 + 0.08, 0.25 + abs(dot(N, L)) * 0.85, sunSide);
  // The planet's shadow falls across the rings behind it.
  vec3 oc = vWorldPos - vCenter;
  float b = dot(oc, L);
  float miss = sqrt(max(dot(oc, oc) - b * b, 0.0));
  float shadow = b < 0.0 ? 1.0 - smoothstep(uPlanetRadius * 0.96, uPlanetRadius * 1.04, miss) : 0.0;
  diff *= 1.0 - shadow * 0.94;
  gl_FragColor = vec4(col * diff, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
