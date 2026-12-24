import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mouse, mouseSteering, release, useMouseFlight } from '@/store/mouseFlight';
import { shipState } from '@/store/shipState';
import { AIM_RANGE } from '@/scene/aim';

const FWD = new THREE.Vector3(0, 0, -1);
const nose = new THREE.Vector3();

/** Inside the Canvas: projects the point the nose is aimed at, for the reticle. */
export function AimProbe() {
  useFrame((state) => {
    if (!useMouseFlight.getState().enabled) return;
    nose.copy(FWD).applyQuaternion(shipState.quaternion).multiplyScalar(AIM_RANGE).add(shipState.position).project(state.camera);
    mouse.noseOn = nose.z < 1;
    mouse.noseX = (nose.x * 0.5 + 0.5) * state.size.width;
    mouse.noseY = (-nose.y * 0.5 + 0.5) * state.size.height;
  });
  return null;
}

/**
 * Mouse flight overlay: the cursor becomes a reticle, a small ring marks where the nose points,
 * and a faint circle in the middle shows the dead zone (rest the cursor there to fly straight).
 */
export function MouseReticle() {
  const enabled = useMouseFlight((s) => s.enabled);
  const root = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const noseEl = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!enabled) return;
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const on = mouseSteering();
      document.body.classList.toggle('mouse-flying', on);
      if (!root.current || !cursor.current || !noseEl.current) return;
      root.current.style.display = on ? '' : 'none';
      if (!on) return;
      cursor.current.style.transform = `translate(${mouse.px}px, ${mouse.py}px)`;
      cursor.current.classList.toggle('firing', mouse.fire);
      noseEl.current.style.display = mouse.noseOn ? '' : 'none';
      noseEl.current.style.transform = `translate(${mouse.noseX}px, ${mouse.noseY}px)`;
    };
    tick();
    const blur = () => release();
    window.addEventListener('blur', blur);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('blur', blur);
      document.body.classList.remove('mouse-flying');
    };
  }, [enabled]);

  if (!enabled) return null;
  return (
    <div ref={root} className="mouse-reticle" aria-hidden="true" style={{ display: 'none' }}>
      <div className="dead-zone" />
      <div ref={noseEl} className="nose-mark" />
      <div ref={cursor} className="cursor-mark" />
    </div>
  );
}
