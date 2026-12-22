import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { shipState } from '@/store/shipState';

const COUNT = 110;
const dummy = new THREE.Object3D();
const local = new THREE.Vector3();

/** Star streaks that rush past the ship during a warp jump. Lives in ship space. */
export function WarpStreaks() {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const seeds = useMemo(
    () =>
      Array.from({ length: COUNT }, () => ({
        angle: Math.random() * Math.PI * 2,
        radius: 1.5 + Math.random() * 9,
        z: -Math.random() * 60,
        len: 2 + Math.random() * 6,
      })),
    [],
  );

  useFrame((_, rawDt) => {
    const m = mesh.current;
    if (!m) return;
    const dt = Math.min(rawDt, 0.05);
    const intensity = shipState.warping ? Math.sin(Math.min(1, shipState.warpT) * Math.PI) : 0;
    m.visible = intensity > 0.02;
    if (!m.visible) return;
    const mat = m.material as THREE.MeshBasicMaterial;
    mat.opacity = 0.75 * intensity;
    const speed = 160 + intensity * 120;
    for (let i = 0; i < COUNT; i++) {
      const s = seeds[i];
      s.z += speed * dt;
      if (s.z > 8) s.z -= 68;
      local.set(Math.cos(s.angle) * s.radius, Math.sin(s.angle) * s.radius, s.z);
      local.applyQuaternion(shipState.quaternion).add(shipState.position);
      dummy.position.copy(local);
      dummy.quaternion.copy(shipState.quaternion);
      dummy.scale.set(1, 1, s.len * (0.5 + intensity * 2));
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, COUNT]} frustumCulled={false} visible={false}>
      <boxGeometry args={[0.05, 0.05, 1]} />
      <meshBasicMaterial color="#cfeeff" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
    </instancedMesh>
  );
}
