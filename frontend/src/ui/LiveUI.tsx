import { useEffect, useRef, useState } from 'react';
import { connection, duel, live, liveActions, now, pilotStatus, aimedPilot, useLive, DUEL_CREDITS } from '@/net/live';
import { useAppStore } from '@/store/useAppStore';
import { paintById } from '@/store/progress';
import { shipState } from '@/store/shipState';

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{1,15}$/;

/** Joins the live sky once the visitor launches, and keeps the paint in sync. */
export function useLiveConnection() {
  const launched = useAppStore((s) => s.phase !== 'loading' && s.phase !== 'ready');
  const enabled = useLive((s) => s.enabled);
  useEffect(() => {
    if (launched && enabled) connection.start();
  }, [launched, enabled]);
}

/** Re-render a few times a second for distances and timers that live outside React. */
function useTicker(ms: number, on = true) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!on) return;
    const id = window.setInterval(() => set((n) => n + 1), ms);
    return () => window.clearInterval(id);
  }, [ms, on]);
}

export function PilotsButton() {
  const status = useLive((s) => s.status);
  const enabled = useLive((s) => s.enabled);
  const count = useLive((s) => s.roster.length);
  const show = useLive((s) => s.showPanel);
  const setShow = useLive((s) => s.setShowPanel);
  const label = !enabled ? 'Other pilots are hidden' : status === 'online' ? `${count} other pilot${count === 1 ? '' : 's'} online` : 'Live pilots: connecting';
  return (
    <button
      className={`btn icon log-btn pilots-btn${status === 'online' ? ' online' : ''}`}
      title={`${label} (O)`}
      aria-label={label}
      aria-expanded={show}
      onClick={() => setShow(!show)}
    >
      <PilotsIcon />
      {enabled && status === 'online' && <span className="log-count">{count}</span>}
    </button>
  );
}

const PilotsIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="3.5" />
    <path d="M12 12 18 6" />
    <circle cx="16.5" cy="15.5" r="1" fill="currentColor" stroke="none" />
  </svg>
);

function PilotsPanel() {
  const status = useLive((s) => s.status);
  const enabled = useLive((s) => s.enabled);
  const roster = useLive((s) => s.roster);
  const dueling = useLive((s) => s.dueling);
  const outgoing = useLive((s) => s.outgoing);
  const inDuel = useLive((s) => !!s.duel && !s.duel.result);
  const myName = useLive((s) => s.myName);
  const setEnabled = useLive((s) => s.setEnabled);
  const setShow = useLive((s) => s.setShowPanel);
  const [name, setName] = useState(myName);
  const [nameError, setNameError] = useState('');
  useTicker(500);
  useEffect(() => setName(myName), [myName]);

  const saveName = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!NAME_RE.test(clean)) {
      setNameError('2 to 16 letters, numbers, spaces, dots, dashes or underscores.');
      return;
    }
    setNameError('');
    useAppStore.getState().setPilotName(clean);
    liveActions.rename(clean);
  };

  return (
    <div className="help pilots-panel" role="dialog" aria-label="Pilots in this system">
      <div className="pilots-head">
        <h3>Pilots</h3>
        <button className="btn small" onClick={() => setShow(false)}>Close</button>
      </div>
      {!enabled ? (
        <p>Other pilots are hidden, and your ship is not shared.</p>
      ) : status !== 'online' ? (
        <p>{status === 'full' ? 'The system is full right now. Trying again shortly.' : 'Connecting to the live system…'}</p>
      ) : (
        <>
          <form className="callsign" onSubmit={saveName}>
            <label htmlFor="callsign">Your callsign</label>
            <div>
              <input id="callsign" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} autoComplete="off" spellCheck={false} />
              <button className="btn small" type="submit" disabled={name.trim() === myName}>Save</button>
            </div>
            {nameError && <span className="form-error">{nameError}</span>}
          </form>
          {roster.length === 0 ? (
            <p>No one else is flying right now. When it is quiet, echoes of earlier flights drift through the system.</p>
          ) : (
            <ul className="pilot-list">
              {roster.map((r) => {
                const p = live.pilots.get(r.id);
                const st = p ? pilotStatus(p) : 'busy';
                const busy = dueling.includes(r.id) ? 'in a duel' : st === 'busy' ? 'busy' : st === 'docked' ? 'docked' : null;
                const dist = p?.visible ? `${Math.round(p.pos.distanceTo(shipState.position))} m` : '';
                const waiting = outgoing?.to === r.id;
                return (
                  <li key={r.id}>
                    <i style={{ background: paintById(r.paint).glow }} />
                    <span className="who">
                      <b>{r.name}</b>
                      <span>{busy ?? dist}</span>
                    </span>
                    <button
                      className="btn small"
                      disabled={inDuel || !!outgoing || busy === 'in a duel' || busy === 'busy'}
                      onClick={() => liveActions.challenge(r.id)}
                    >
                      {waiting ? 'Waiting…' : 'Duel'}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      <label className="live-toggle">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        Fly with other visitors
      </label>
      <p className="privacy-note">
        Others see your ship, callsign and shots while you fly. Flight paths are kept without names, to replay as echoes.
      </p>
    </div>
  );
}

function InviteCard() {
  const invite = useLive((s) => s.invite);
  const isTouch = useAppStore((s) => s.isTouch);
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!invite) return;
    const total = invite.expires - now();
    let raf = 0;
    const loop = () => {
      const left = Math.max(0, invite.expires - now());
      if (bar.current) bar.current.style.transform = `scaleX(${left / total})`;
      if (left <= 0) useLive.setState({ invite: null });
      else raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [invite]);
  if (!invite) return null;
  return (
    <div className="invite-card" role="alertdialog" aria-label={`${invite.name} challenges you to a duel`}>
      <p>
        <b>{invite.name}</b> challenges you to a duel
      </p>
      <span className="rules">First to 3 kills · 3 minutes</span>
      <div className="actions">
        <button className="btn primary small" onClick={liveActions.accept}>{isTouch ? 'Accept' : 'Accept (Y)'}</button>
        <button className="btn small" onClick={liveActions.decline}>{isTouch ? 'Decline' : 'Decline (N)'}</button>
      </div>
      <span className="timer"><span ref={bar} /></span>
    </div>
  );
}

/** "Press C to challenge" when the nose points at a nearby pilot. */
function AimHint() {
  const isTouch = useAppStore((s) => s.isTouch);
  const busy = useLive((s) => !!s.duel || !!s.outgoing || !!s.invite);
  const dueling = useLive((s) => s.dueling);
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (isTouch || busy) {
      setName(null);
      return;
    }
    const id = window.setInterval(() => {
      const p = aimedPilot();
      setName(p && pilotStatus(p) !== 'busy' && !dueling.includes(p.id) ? p.name : null);
    }, 250);
    return () => window.clearInterval(id);
  }, [isTouch, busy, dueling]);
  if (!name) return null;
  return (
    <div className="aim-hint">
      <kbd>C</kbd> challenge {name} to a duel
    </div>
  );
}

function formatClock(s: number) {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

function DuelHUD() {
  const d = useLive((s) => s.duel);
  const myId = useLive((s) => s.myId);
  const maxHull = useLive((s) => s.maxHull);
  const isTouch = useAppStore((s) => s.isTouch);
  const clock = useRef<HTMLSpanElement>(null);
  const big = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  const hurt = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!d || d.result) return;
    let raf = 0;
    const loop = () => {
      const t = now();
      if (clock.current) clock.current.textContent = formatClock(Math.max(0, Math.min(d.endsAt - d.goAt, d.endsAt - t)));
      if (big.current) {
        let text = '';
        if (t < d.goAt) text = String(Math.ceil(d.goAt - t));
        else if (t < d.goAt + 0.8) text = 'Fight';
        else if (duel.downUntil > 0) text = `Destroyed · respawn in ${Math.max(1, Math.ceil(duel.downUntil - t))}`;
        else if (t < duel.banner.until) text = duel.banner.text;
        if (big.current.textContent !== text) big.current.textContent = text;
        big.current.dataset.small = t >= d.goAt + 0.8 ? '1' : '0';
      }
      if (duel.hurt > 0 || hurt.current?.style.opacity !== '0') {
        duel.hurt = Math.max(0, duel.hurt - 0.04);
        if (hurt.current) hurt.current.style.opacity = String(duel.hurt * 0.8);
      }
      const m = marker.current;
      if (m) {
        const sc = duel.screen;
        if (!sc.distance) m.style.display = 'none';
        else {
          m.style.display = '';
          const w = window.innerWidth / 2;
          const h = window.innerHeight / 2;
          let x = sc.x;
          let y = sc.y;
          if (!sc.onScreen) {
            // Pin to an ellipse just inside the edge, pointing the way to turn.
            const a = Math.atan2(y, x || 1e-6);
            x = Math.cos(a) * 0.9;
            y = Math.sin(a) * 0.82;
            m.style.setProperty('--angle', `${-a}rad`);
          }
          m.dataset.edge = sc.onScreen ? '0' : '1';
          m.style.transform = `translate(${w + x * w}px, ${h - y * h}px)`;
          const label = m.lastElementChild as HTMLElement;
          label.textContent = `${Math.round(sc.distance)} m`;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [d]);

  if (!d || !myId) return null;
  const mine = d.hull[myId] ?? maxHull;
  const theirs = d.hull[d.foe.id] ?? maxHull;
  const myKos = d.kos[myId] ?? 0;
  const foeKos = d.kos[d.foe.id] ?? 0;

  if (d.result) {
    const { winner, reason } = d.result;
    const won = winner === myId;
    const title = winner === null ? 'Draw' : won ? 'Victory' : 'Defeat';
    const why =
      reason === 'forfeit'
        ? won ? `${d.foe.name} forfeited` : 'You forfeited'
        : reason === 'left'
          ? won ? `${d.foe.name} left the system` : 'Duel ended'
          : reason === 'time'
            ? 'Time up'
            : won ? `You destroyed ${d.foe.name} ${myKos} times` : `${d.foe.name} won the duel`;
    return (
      <div className="duel-result" role="status" data-won={won ? '1' : '0'}>
        <h2>{title}</h2>
        <p className="score">{myKos} – {foeKos}</p>
        <p>{why}{won && myKos > 0 ? ` · +${DUEL_CREDITS} credits` : ''}</p>
      </div>
    );
  }

  return (
    <>
      <div className="duel-hurt" ref={hurt} aria-hidden="true" />
      <div className="duel-bar" role="status" aria-label={`Duel with ${d.foe.name}: ${myKos} to ${foeKos}`}>
        <div className="side me">
          <span className="who">You</span>
          <span className="hull"><i style={{ width: `${(mine / maxHull) * 100}%` }} /></span>
        </div>
        <div className="mid">
          <b>{myKos} – {foeKos}</b>
          <span ref={clock}>3:00</span>
          <span className="rule">first to {d.kosToWin}</span>
        </div>
        <div className="side foe">
          <span className="who">{d.foe.name}</span>
          <span className="hull"><i style={{ width: `${(theirs / maxHull) * 100}%` }} /></span>
        </div>
      </div>
      <div className="duel-big" ref={big} aria-live="assertive" />
      <div className="foe-marker" ref={marker} aria-hidden="true">
        <svg className="bracket" viewBox="0 0 36 36">
          <path d="M2 11V2h9M25 2h9v9M34 25v9h-9M11 34H2v-9" />
        </svg>
        <svg className="arrow" viewBox="0 0 18 18">
          <path d="M17 9 1 1l4 8-4 8z" />
        </svg>
        <span className="dist" />
      </div>
      <button className="btn small duel-forfeit" onClick={liveActions.forfeit}>
        Forfeit
      </button>
      {!isTouch && <div className="duel-help">Space to fire</div>}
    </>
  );
}

export function LiveOverlay() {
  const show = useLive((s) => s.showPanel);
  const photoMode = useAppStore((s) => s.photoMode);
  if (photoMode) return null;
  return (
    <>
      {show && <PilotsPanel />}
      <InviteCard />
      <AimHint />
      <DuelHUD />
    </>
  );
}
