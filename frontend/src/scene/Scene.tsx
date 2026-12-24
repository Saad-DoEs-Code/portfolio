import { Canvas, useFrame } from '@react-three/fiber';
import { Suspense, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import { useAppStore, useVisibleWorlds } from '@/store/useAppStore';
import { WarpStreaks } from './WarpStreaks';
import { Comet } from './Comet';
import { input, shipState, worldPositions, cometState, photoCam } from '@/store/shipState';
import { TimeTrial } from './TimeTrial';
import { Arena } from './arena/Arena';
import { useArena, combat } from '@/store/arenaState';
import { PhotoCapture } from './PhotoCapture';
import { Nebula } from './Nebula';
import { Starfield } from './Starfield';
import { DeepSpace } from './DeepSpace';
import { Sun } from './Sun';
import { Orbits } from './Orbits';
import { Planet } from './Planet';
import { Station } from './Station';
import { Ship } from './Ship';
import { CameraRig } from './CameraRig';
import { Asteroids } from './Asteroids';
import { on, forcedDpr } from '@/debug';

/** Flips the store to 'ready' once the first frame has actually been drawn (shaders compiled). */
function ReadySignal() {
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    // Give the GPU a beat to finish compiling before we let the user launch.
    setTimeout(() => {
      if (useAppStore.getState().phase === 'loading') useAppStore.getState().setPhase('ready');
    }, 400);
  });
  return null;
}

function Effects() {
  const quality = useAppStore((s) => s.quality);
  if (quality === 'low' || !on('bloom')) return null;
  return (
    <EffectComposer multisampling={0}>
      <Bloom luminanceThreshold={0.72} luminanceSmoothing={0.3} intensity={0.9} mipmapBlur radius={0.6} />
      <Vignette eskil={false} offset={0.15} darkness={0.75} />
    </EffectComposer>
  );
}

export function Scene() {
  const quality = useAppStore((s) => s.quality);
  const worlds = useVisibleWorlds();
  const inArena = useArena((st) => st.inArena);
  useEffect(() => {
    document.body.dataset.quality = quality;
  }, [quality]);
  // Look drags, tracked per pointer so two fingers (joystick thumb + look finger, or two look
  // fingers) never mix their positions. Only pointers that start on the 3D view count.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  const zoom = (factor: number) => {
    photoCam.distance = THREE.MathUtils.clamp(photoCam.distance * factor, 3.5, 45);
  };
  const pinchSpan = () => {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const last = pointers.current.get(e.pointerId);
    if (!last) return;
    // Photo mode: two fingers pinch to zoom instead of looking.
    if (useAppStore.getState().photoMode && pointers.current.size === 2) {
      last.x = e.clientX;
      last.y = e.clientY;
      const span = pinchSpan();
      if (pinch.current) zoom(pinch.current / Math.max(1, span));
      pinch.current = span;
      return;
    }
    pinch.current = null;
    const dx = e.clientX - last.x;
    const dy = e.clientY - last.y;
    last.x = e.clientX;
    last.y = e.clientY;
    const sens = e.pointerType === 'touch' ? 0.0042 : 0.0030;
    input.lookDX += dx * sens;
    input.lookDY += dy * sens;
  };
  const endDrag = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    pinch.current = null;
  };
  const onWheel = (e: React.WheelEvent) => {
    if (useAppStore.getState().photoMode) zoom(Math.exp(e.deltaY * 0.0012));
  };

  return (
    <div
      className="canvas-root"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerLeave={endDrag}
      onWheel={onWheel}
    >
      <Canvas
        dpr={forcedDpr ?? (quality === 'high' ? [1, 1.5] : 1)}
        camera={{ fov: 60, near: 0.1, far: 4000, position: [0, 8, 60] }}
        gl={{ antialias: quality === 'high', powerPreference: 'high-performance', alpha: false }}
        onCreated={(state) => {
          const { gl } = state;
          if (import.meta.env.DEV) {
            const w = window as unknown as {
              __r3f: typeof state;
              __ship: typeof shipState;
              __store: typeof useAppStore;
              __worlds: typeof worldPositions;
              __comet: typeof cometState;
            };
            w.__r3f = state;
            w.__ship = shipState;
            w.__store = useAppStore;
            w.__worlds = worldPositions;
            w.__comet = cometState;
            Object.assign(w, { __arena: useArena, __combat: combat });
          }
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.05;
          // Integrated / mobile GPUs get the low preset automatically. The HUD toggle can override.
          const ctx = gl.getContext();
          const info = ctx.getExtension('WEBGL_debug_renderer_info');
          const renderer = info ? String(ctx.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
          if (/intel|mali|adreno|powervr|apple gpu|swiftshader|llvmpipe/i.test(renderer)) {
            useAppStore.getState().setQuality('low');
          }
        }}
      >
        <Suspense fallback={null}>
          {on('nebula') && <Nebula />}
          {on('stars') && <Starfield />}
          {on('deepspace') && <DeepSpace />}
          {inArena ? (
            <Arena />
          ) : (
            <>
              {on('sun') && <Sun />}
              {on('orbits') && <Orbits />}
              {worlds.map((w) =>
                w.kind === 'station' ? (on('station') ? <Station key={w.id} world={w} /> : null) : on('planets') ? <Planet key={w.id} world={w} /> : null,
              )}
              {on('asteroids') && <Asteroids />}
              {on('comet') && <Comet />}
              <TimeTrial />
            </>
          )}
          <PhotoCapture />
          {on('ship') && <Ship />}
          {on('ship') && <WarpStreaks />}
          <CameraRig />
          <Effects />
          <ReadySignal />
        </Suspense>
      </Canvas>
    </div>
  );
}
