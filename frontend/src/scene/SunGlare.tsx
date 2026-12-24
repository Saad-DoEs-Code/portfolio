import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SUN, worlds } from '@/data/portfolio';
import { worldPositions } from '@/store/shipState';
import { glowTexture, ringTexture, starburstTexture } from './textures';

/*
 * The glare a camera lens adds when it looks toward the sun: rays on the sun itself and a line of
 * faint ghosts through the middle of the view. It dims as worlds cover the disc (several points of
 * the disc are tested against every world), and fades out as the sun leaves the screen.
 */

// [position along the line (1 = the sun, 0 = screen centre, negative = beyond it), size, colour, opacity, texture]
const GHOSTS: [number, number, string, number, 'glow' | 'ring'][] = [
  [0.55, 0.05, '#ffcf8a', 0.16, 'glow'],
  [0.25, 0.09, '#8affc9', 0.08, 'glow'],
  [-0.2, 0.05, '#a9b8ff', 0.12, 'glow'],
  [-0.45, 0.16, '#ffd2a1', 0.07, 'ring'],
  [-0.8, 0.07, '#ff9ad5', 0.1, 'glow'],
  [-1.1, 0.24, '#9fd8ff', 0.05, 'ring'],
];

const SAMPLES = [
  [0, 0],
  [0.7, 0],
  [-0.7, 0],
  [0, 0.7],
  [0, -0.7],
  [0.5, 0.5],
  [-0.5, 0.5],
  [0.5, -0.5],
  [-0.5, -0.5],
];

const ORIGIN = new THREE.Vector3();
const ndc = new THREE.Vector3();
const point = new THREE.Vector3();
const dir = new THREE.Vector3();
const oc = new THREE.Vector3();
const right = new THREE.Vector3();
const up = new THREE.Vector3();

/** True if the segment from the camera to `target` passes through any world. */
function blocked(from: THREE.Vector3, target: THREE.Vector3) {
  dir.subVectors(target, from);
  const len = dir.length();
  dir.divideScalar(len);
  for (const w of worlds) {
    const c = worldPositions.get(w.id);
    if (!c) continue;
    oc.subVectors(c, from);
    const along = oc.dot(dir);
    if (along < 0 || along > len) continue;
    if (oc.lengthSq() - along * along < w.radius * w.radius) return true;
  }
  return false;
}

export function SunGlare() {
  const group = useRef<THREE.Group>(null);
  const shown = useRef(0);
  const textures = useMemo(() => ({ glow: glowTexture(), ring: ringTexture(), burst: starburstTexture() }), []);
  const sprites = useRef<(THREE.Sprite | null)[]>([]);

  useFrame(({ camera }, dt) => {
    const g = group.current;
    if (!g) return;
    ndc.copy(ORIGIN).project(camera);
    let target = 0;
    const inFront = ndc.z < 1;
    if (inFront) {
      // How much of the disc is in view: test points across it against every world.
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      let open = 0;
      for (const [x, y] of SAMPLES) {
        point.copy(ORIGIN).addScaledVector(right, x * SUN.radius).addScaledVector(up, y * SUN.radius);
        if (!blocked(camera.position, point)) open++;
      }
      const edge = Math.max(Math.abs(ndc.x), Math.abs(ndc.y));
      target = (open / SAMPLES.length) * (1 - THREE.MathUtils.smoothstep(edge, 0.9, 1.35));
    }
    shown.current += (target - shown.current) * (1 - Math.exp(-dt * 10));
    g.visible = shown.current > 0.01;
    if (!g.visible) return;

    // Lay the sprites out on a plane one unit in front of the camera.
    const persp = camera as THREE.PerspectiveCamera;
    const height = 2 * Math.tan(THREE.MathUtils.degToRad(persp.fov / 2));
    const aspect = persp.aspect;
    g.position.copy(camera.position);
    g.quaternion.copy(camera.quaternion);
    const place = (s: THREE.Sprite, k: number, size: number, opacity: number) => {
      s.position.set(((ndc.x * k) * height * aspect) / 2, ((ndc.y * k) * height) / 2, -1);
      s.scale.setScalar(size * height);
      (s.material as THREE.SpriteMaterial).opacity = opacity * shown.current;
    };
    sprites.current.forEach((s, i) => {
      if (!s) return;
      if (i === 0) place(s, 1, 0.55, 0.32);
      else {
        const [k, size, , opacity] = GHOSTS[i - 1];
        place(s, k, size, opacity);
      }
    });
  });

  return (
    <group ref={group} visible={false}>
      <sprite ref={(s) => (sprites.current[0] = s)} renderOrder={1000} frustumCulled={false}>
        <spriteMaterial map={textures.burst} color="#fff4dc" transparent depthTest={false} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </sprite>
      {GHOSTS.map(([, , color, , tex], i) => (
        <sprite key={i} ref={(s) => (sprites.current[i + 1] = s)} renderOrder={1000} frustumCulled={false}>
          <spriteMaterial map={textures[tex]} color={color} transparent depthTest={false} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </sprite>
      ))}
    </group>
  );
}
