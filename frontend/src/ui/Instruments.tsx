import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { SUN } from '@/data/portfolio';
import { useContent } from '@/store/useContent';
import { shipState, worldPositions, cometState } from '@/store/shipState';
import { useAppStore, useVisibleWorlds } from '@/store/useAppStore';
import { cometOrbitPath } from '@/scene/Comet';
import { DEEP_BODIES } from '@/data/deepSpace';

const FWD = new THREE.Vector3(0, 0, -1);
const tmp = new THREE.Vector3();

interface WorldSnap {
  id: string;
  name: string;
  color: string;
  x: number;
  z: number;
  /** Degrees, positive to the right of the nose. */
  bearing: number;
  dist: number;
}
export interface Snap {
  x: number;
  z: number;
  heading: number;
  worlds: WorldSnap[];
  aimedWorld: string | null;
  warpCharge: number;
  warping: boolean;
  comet: { x: number; z: number; bearing: number; dist: number } | null;
  /** The far bodies (black hole, pulsar, twin suns, wormhole). */
  deep: WorldSnap[];
}

function snapshot(): Snap {
  const f = tmp.copy(FWD).applyQuaternion(shipState.quaternion);
  const len = Math.hypot(f.x, f.z) || 1;
  const fx = f.x / len;
  const fz = f.z / len;
  const rx = -fz;
  const rz = fx;
  const heading = ((Math.atan2(fx, -fz) * 180) / Math.PI + 360) % 360;
  const p = shipState.position;
  const ws: WorldSnap[] = [];
  for (const w of useContent.getState().worlds) {
    const wp = worldPositions.get(w.id);
    if (!wp) continue;
    const dx = wp.x - p.x;
    const dz = wp.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const ux = dx / d;
    const uz = dz / d;
    const bearing = (Math.atan2(ux * rx + uz * rz, ux * fx + uz * fz) * 180) / Math.PI;
    ws.push({ id: w.id, name: w.name, color: w.colors.atmosphere, x: wp.x, z: wp.z, bearing, dist: d });
  }
  let cm: Snap['comet'] = null;
  if (cometState.mounted) {
    const cp = cometState.position;
    const dx = cp.x - p.x;
    const dz = cp.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const ux = dx / d;
    const uz = dz / d;
    cm = { x: cp.x, z: cp.z, bearing: (Math.atan2(ux * rx + uz * rz, ux * fx + uz * fz) * 180) / Math.PI, dist: cp.distanceTo(p) };
  }
  const deep: WorldSnap[] = DEEP_BODIES.map((b) => {
    const dx = b.position.x - p.x;
    const dz = b.position.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const bearing = (Math.atan2((dx / d) * rx + (dz / d) * rz, (dx / d) * fx + (dz / d) * fz) * 180) / Math.PI;
    return { id: b.id, name: b.name, color: b.color, x: b.position.x, z: b.position.z, bearing, dist: b.position.distanceTo(p) };
  });
  return { x: p.x, z: p.z, heading, worlds: ws, deep, aimedWorld: shipState.aimedWorld, warpCharge: shipState.warpCharge, warping: shipState.warping, comet: cm };
}

export function useInstruments(hz = 20) {
  const [snap, setSnap] = useState<Snap>(() => snapshot());
  useEffect(() => {
    const id = setInterval(() => setSnap(snapshot()), 1000 / hz);
    return () => clearInterval(id);
  }, [hz]);
  return snap;
}

/** Top-down system map. 1 scene unit = 1 map unit; the viewBox spans 200 units. */
export function MiniMap({ snap }: { snap: Snap }) {
  const target = useAppStore((s) => s.target);
  const docked = useAppStore((s) => s.docked);
  const visible = useVisibleWorlds();
  const caught = useAppStore((s) => s.cometCaught);
  const cometPath = useMemo(() => cometOrbitPath().map(([x, z]) => `${x.toFixed(1)},${z.toFixed(1)}`).join(' '), []);
  const focus = target ?? docked;
  return (
    <div className="instrument minimap" aria-hidden>
      <span className="caption">System map</span>
      <svg viewBox="-100 -100 200 200">
        <circle className="belt" r="41.5" />
        <circle className="belt" r="71.75" />
        {visible.map((w) => (
          <circle key={w.id} className="orbit" r={w.orbitRadius} />
        ))}
        <polyline className="comet-path" points={cometPath} />
        <circle className="sun" r={SUN.radius * 0.5} />
        {snap.comet && <circle className={`comet ${caught ? 'caught' : ''}`} cx={snap.comet.x} cy={snap.comet.z} r="1.6" />}
        {snap.worlds.map((w) => (
          <g key={w.id}>
            <circle cx={w.x} cy={w.z} r={w.id === focus ? 2.6 : 2.1} fill={w.color} />
            {w.id === focus && <circle className="ring" cx={w.x} cy={w.z} r="6" />}
          </g>
        ))}
        {snap.deep.map((b) => {
          // Far beyond the map: pinned to its rim, in their direction from the sun.
          const r = Math.hypot(b.x, b.z) || 1;
          const inside = r < 92;
          const x = inside ? b.x : (b.x / r) * 92;
          const z = inside ? b.z : (b.z / r) * 92;
          return <rect key={b.id} className="deep-pip" x={x - 2} y={z - 2} width="4" height="4" fill={b.color} transform={`rotate(45 ${x} ${z})`} />;
        })}
        <polygon className="ship" points="0,-4.5 2.8,3.2 0,1.8 -2.8,3.2" transform={`translate(${snap.x.toFixed(1)} ${snap.z.toFixed(1)}) rotate(${snap.heading.toFixed(1)})`} />
      </svg>
    </div>
  );
}

/** Heading tape with world markers. Shows ±70° around the nose. */
export function Compass({ snap }: { snap: Snap }) {
  const cometName = useContent((s) => s.site.cometName);
  const target = useAppStore((s) => s.target);
  const docked = useAppStore((s) => s.docked);
  const W = 380;
  const H = 42;
  const span = 70;
  const ppd = W / (span * 2);
  const cx = W / 2;
  const ticks: { deg: number; x: number; major: boolean }[] = [];
  const start = Math.floor((snap.heading - span) / 10) * 10;
  for (let d = start; d <= snap.heading + span; d += 10) {
    const x = cx + (d - snap.heading) * ppd;
    if (x < 0 || x > W) continue;
    ticks.push({ deg: ((d % 360) + 360) % 360, x, major: d % 30 === 0 });
  }
  return (
    <div className="instrument compass" aria-hidden>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        {ticks.map((t) => (
          <g key={t.deg + ':' + t.x.toFixed(0)}>
            <line className={`tick ${t.major ? 'major' : ''}`} x1={t.x} x2={t.x} y1={t.major ? 30 : 36} y2={H} />
            {t.major && (
              <text x={t.x} y={27} textAnchor="middle">
                {String(t.deg).padStart(3, '0')}
              </text>
            )}
          </g>
        ))}
        {(() => {
          // Label the active world first, then nearer ones; drop labels that would collide.
          const base = [...snap.worlds, ...snap.deep];
          const entries = snap.comet
            ? [...base, { id: 'comet', name: cometName, color: 'var(--accent-2)', x: 0, z: 0, bearing: snap.comet.bearing, dist: snap.comet.dist }]
            : base;
          const visible = entries
            .filter((w) => Math.abs(w.bearing) <= span)
            .map((w) => ({ ...w, x: cx + w.bearing * ppd, active: w.id === target || w.id === docked }))
            .sort((a, b) => Number(b.active) - Number(a.active) || a.dist - b.dist);
          const labelled: number[] = [];
          return visible.map((w) => {
            const showLabel = labelled.every((lx) => Math.abs(lx - w.x) > 58);
            if (showLabel) labelled.push(w.x);
            return (
              <g key={w.id} className={`marker ${w.active ? 'active' : ''}`}>
                <polygon points={`${w.x},19 ${w.x - 3},14 ${w.x + 3},14`} fill={w.active ? 'var(--accent)' : w.color} />
                {showLabel && (
                  <text x={w.x} y={10} textAnchor="middle">
                    {w.name.toUpperCase()}
                  </text>
                )}
              </g>
            );
          });
        })()}
        <line className="center" x1={cx} x2={cx} y1={22} y2={H} />
      </svg>
    </div>
  );
}

export function Readouts({ snap }: { snap: Snap }) {
  const target = useAppStore((s) => s.target);
  const docked = useAppStore((s) => s.docked);
  const score = useAppStore((s) => s.score);
  const artifactFound = useAppStore((s) => s.artifactFound);
  const fragments = useAppStore((s) => s.fragments);
  const unlocked = useAppStore((s) => s.unlocked);
  const cometCaught = useAppStore((s) => s.cometCaught);
  const fragmentsToUnlock = useContent((s) => s.site.fragmentsToUnlock);
  const [speed, setSpeed] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setSpeed(shipState.speed), 120);
    return () => clearInterval(id);
  }, []);
  const dest = snap.worlds.find((w) => w.id === (target ?? docked));
  return (
    <div className="instrument readouts" aria-label="Ship readouts">
      <span className="caption">Readouts</span>
      {/* Each label/value pair is a group so the phone HUD can show a compact strip of the key ones. */}
      <div className="ro" data-k="speed">
        <span>speed</span>
        <b>{speed.toFixed(0)}</b>
      </div>
      <div className="ro" data-k="heading">
        <span>heading</span>
        <b>{String(Math.round(snap.heading) % 360).padStart(3, '0')}°</b>
      </div>
      <div className="ro" data-k="dest">
        <span>dest</span>
        <b>{dest ? dest.name : 'none'}</b>
      </div>
      <div className="ro" data-k="range">
        <span>range</span>
        <b>{dest ? `${Math.max(0, Math.round(dest.dist))} km` : 'none'}</b>
      </div>
      <div className="ro" data-k="score">
        <span>score</span>
        <b>{score}</b>
      </div>
      <div className="ro" data-k="ore">
        <span>ore</span>
        <b className={unlocked ? 'accent' : ''}>{unlocked ? 'vault open' : `${fragments}/${fragmentsToUnlock}`}</b>
      </div>
      <div className="ro" data-k="core">
        <span>core</span>
        <b className={artifactFound ? 'accent' : ''}>{artifactFound ? 'found' : 'missing'}</b>
      </div>
      <div className="ro" data-k="comet">
        <span>comet</span>
        <b className={cometCaught ? 'accent' : ''}>{cometCaught ? 'caught' : snap.comet ? `${Math.round(snap.comet.dist)} km` : 'none'}</b>
      </div>
    </div>
  );
}

/** Warp drive hint and charge bar, shown under the compass whenever a world is in the cone. */
export function WarpIndicator({ snap, isTouch }: { snap: Snap; isTouch: boolean }) {
  const name = (snap.worlds.find((w) => w.id === snap.aimedWorld) ?? snap.deep.find((w) => w.id === snap.aimedWorld))?.name;
  if (snap.warping) return <div className="warp-hint warping">warp in progress</div>;
  if (!name) return null;
  const blocks = 12;
  const filled = Math.round(snap.warpCharge * blocks);
  return (
    <div className={`warp-hint ${snap.warpCharge > 0 ? 'charging' : ''}`}>
      <span className="label">{snap.warpCharge > 0 ? 'charging warp' : isTouch ? 'hold warp' : 'hold shift'}, {name}</span>
      <span className="bar">
        {Array.from({ length: blocks }, (_, i) => (
          <i key={i} className={i < filled ? 'on' : ''} />
        ))}
      </span>
    </div>
  );
}
