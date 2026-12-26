import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Suspense, useEffect, useRef, useState } from 'react';
import { PerformanceMonitor } from '@react-three/drei';
import { ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { EffectComposer, Bloom, Vignette, ToneMapping } from '@react-three/postprocessing';
import { useAppStore, useVisibleWorlds } from '@/store/useAppStore';
import { WarpStreaks } from './WarpStreaks';
import { Comet } from './Comet';
import { input, shipState, worldPositions, cometState, photoCam } from '@/store/shipState';
import { mouse, moveMouse, mouseSteering, release, useMouseFlight } from '@/store/mouseFlight';
import { AimProbe, MouseReticle } from '@/ui/MouseReticle';
import { TimeTrial } from './TimeTrial';
import { Arena } from './arena/Arena';
import { useArena, combat } from '@/store/arenaState';
import { PhotoCapture } from './PhotoCapture';
import { Sky } from './Sky';
import { DeepSpace } from './DeepSpace';
import { Sun } from './Sun';
import { Orbits } from './Orbits';
import { Planet } from './Planet';
import { Station } from './Station';
import { Ship } from './Ship';
import { CameraRig } from './CameraRig';
import { Asteroids } from './Asteroids';
import { LivePilots } from './LivePilots';
import { Race } from './Race';
import { SpaceDust } from './SpaceDust';
import { on, forcedDpr } from '@/debug';

/** Flips the store to 'ready' once the first frame has actually been drawn (shaders compiled). */
function ReadySignal() {
  const done = useRef(false);
  const { gl, scene, camera } = useThree();
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    // The first frame only compiles what the camera sees. Compile the rest now, behind the
    // launch menu, so worlds behind the ship don't stutter the first time they come into view.
    gl.compile(scene, camera);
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
      {/* The composer turns off the renderer's tone mapping, so apply the same ACES curve here
          or high quality renders with different colours from low. */}
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette eskil={false} offset={0.15} darkness={0.75} />
    </EffectComposer>
  );
}

/** Drops to low quality once if the frame rate stays poor, unless the visitor picked a setting. */
let autoDropped = false;
function onSlow() {
  const s = useAppStore.getState();
  if (autoDropped || s.quality === 'low' || s.qualityPicked) return;
  autoDropped = true;
  s.setQuality('low', false);
  s.notify('Switched to low quality to keep it smooth');
}

export function Scene() {
  const quality = useAppStore((s) => s.quality);
  const worlds = useVisibleWorlds();
  const inArena = useArena((st) => st.inArena);
  // A full-screen game or demo covers the 3D view, so stop drawing it.
  const covered = useAppStore((s) => !!s.activeGame || !!s.activeEmbed);
  // GPU resets (phone sleep, driver update, too many tabs) lose the WebGL context. Remount the
  // canvas when the browser gives it back; fall back to the classic view if it never does.
  const [contextLost, setContextLost] = useState(false);
  const [canvasKey, setCanvasKey] = useState(0);
  const [failed, setFailed] = useState(false);
  // Only the live canvas may report loss: R3F force-loses the old one when it unmounts.
  const liveCanvas = useRef<HTMLCanvasElement | null>(null);
  if (failed) throw new Error('WebGL context was lost and not restored');
  useEffect(() => {
    document.body.dataset.quality = quality;
  }, [quality]);
  // Look drags, tracked per pointer so two fingers (joystick thumb + look finger, or two look
  // fingers) never mix their positions. Only pointers that start on the 3D view count.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  const zoom = (factor: number) => {
    photoCam.distance = THREE.MathUtils.clamp(photoCam.distance * factor, 1.8, 45);
  };
  const pinchSpan = () => {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  // Mouse flight: the cursor steers, left button fires, right button boosts. A plain mouse with
  // mouse flight off keeps the drag-to-look behaviour.
  const mouseMode = (e: React.PointerEvent) => e.pointerType === 'mouse' && useMouseFlight.getState().enabled;
  const trackMouse = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    moveMouse(e.clientX - r.left, e.clientY - r.top, r.width, r.height);
    mouse.inside = true;
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (mouseMode(e)) {
      trackMouse(e);
      if (mouseSteering()) {
        if (e.button === 0) mouse.fire = true;
        if (e.button === 2) mouse.boost = true;
        if (e.button === 0 || e.button === 2) return;
      }
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (mouseMode(e)) trackMouse(e);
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
    if (e.pointerType === 'mouse') {
      if (e.type === 'pointerleave' || e.type === 'pointercancel') release();
      else if (e.button === 0) mouse.fire = false;
      else if (e.button === 2) mouse.boost = false;
    }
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
      onContextMenu={(e) => {
        if (useMouseFlight.getState().enabled) e.preventDefault();
      }}
    >
      {contextLost && <div className="context-note" role="status">Graphics paused. Restoring the 3D view…</div>}
      <MouseReticle />
      <Canvas
        key={canvasKey}
        frameloop={covered ? 'never' : 'always'}
        dpr={forcedDpr ?? (quality === 'high' ? [1, 1.5] : 1)}
        camera={{ fov: 60, near: 0.1, far: 4000, position: [0, 8, 60] }}
        gl={{ antialias: quality === 'high', powerPreference: 'high-performance', alpha: false }}
        onCreated={(state) => {
          const { gl } = state;
          const canvas = gl.domElement;
          canvas.setAttribute('role', 'img');
          canvas.setAttribute(
            'aria-label',
            'A 3D solar system. Each planet is a section of the portfolio; use the section buttons to open them.',
          );
          liveCanvas.current = canvas;
          let restoreTimer = 0;
          canvas.addEventListener('webglcontextlost', (e) => {
            if (canvas !== liveCanvas.current) return;
            e.preventDefault(); // tells the browser we want the context back
            setContextLost(true);
            restoreTimer = window.setTimeout(() => setFailed(true), 6000);
          });
          canvas.addEventListener('webglcontextrestored', () => {
            if (canvas !== liveCanvas.current) return;
            liveCanvas.current = null;
            window.clearTimeout(restoreTimer);
            setContextLost(false);
            setCanvasKey((k) => k + 1);
          });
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
            Object.assign(w, { __arena: useArena, __combat: combat, __photoCam: photoCam });
          }
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.05;
          // Integrated / mobile GPUs get the low preset automatically. The HUD toggle can override.
          const ctx = gl.getContext();
          const info = ctx.getExtension('WEBGL_debug_renderer_info');
          const renderer = info ? String(ctx.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
          if (/intel|mali|adreno|powervr|apple gpu|swiftshader|llvmpipe/i.test(renderer)) {
            useAppStore.getState().setQuality('low', false);
          }
        }}
      >
        <PerformanceMonitor onDecline={onSlow} flipflops={1} />
        <Suspense fallback={null}>
          <Sky nebula={on('nebula')} stars={on('stars')} />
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
              <Race />
              <LivePilots />
            </>
          )}
          <PhotoCapture />
          {on('ship') && <Ship />}
          <AimProbe />
          {on('ship') && <WarpStreaks />}
          {on('ship') && <SpaceDust />}
          <CameraRig />
          <Effects />
          <ReadySignal />
        </Suspense>
      </Canvas>
    </div>
  );
}
