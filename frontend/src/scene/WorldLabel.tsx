import type { World } from '@/data/portfolio';
import { useAppStore } from '@/store/useAppStore';

export function WorldLabel({ world, hovered, targeted, docked }: { world: World; hovered: boolean; targeted: boolean; docked: boolean }) {
  const active = hovered || targeted || docked;
  const launched = useAppStore((s) => s.phase === 'flying' || s.phase === 'orbiting' || s.phase === 'docked');
  return (
    <div
      style={{
        visibility: launched ? 'visible' : 'hidden',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 1,
        transform: `translateY(${active ? -3 : 0}px)`,
        opacity: active ? 1 : 0.6,
        transition: 'opacity 0.2s, transform 0.2s',
        whiteSpace: 'nowrap',
        userSelect: 'none',
        textShadow: '0 1px 2px rgba(0,0,0,0.9), 0 0 10px rgba(0,0,0,0.8)',
      }}
    >
      <span
        style={{
          fontFamily: 'var(--display)',
          fontWeight: 600,
          textTransform: 'uppercase',
          fontSize: active ? 19 : 16,
          letterSpacing: '0.08em',
          color: docked || targeted ? 'var(--accent)' : 'var(--ink)',
          transition: 'font-size 0.2s',
        }}
      >
        {world.name.toUpperCase()}
      </span>
      <span style={{ fontFamily: 'var(--mono)', fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--ink-2)' }}>
        {docked ? 'docked' : targeted ? 'en route' : world.label}
      </span>
      <span
        style={{
          width: 1,
          height: active ? 20 : 12,
          background: 'linear-gradient(rgba(235,229,216,0.6), transparent)',
          transition: 'height 0.2s',
        }}
      />
    </div>
  );
}
