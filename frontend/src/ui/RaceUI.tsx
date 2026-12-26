import { useEffect, useRef } from 'react';
import { liveActions, now, ordinal, race, useLive, RACE_CREDITS, EMOTES } from '@/net/live';
import { useAppStore } from '@/store/useAppStore';

/*
 * Race screens: the lobby card everyone in the system sees, the in-race bar and standings, the
 * marker to the next gate and the results. Also the "someone joined" cards.
 */

function useCountdown(until: number | undefined, el: React.RefObject<HTMLElement | null>, format: (left: number) => string) {
  useEffect(() => {
    if (until === undefined) return;
    let raf = 0;
    const loop = () => {
      const left = Math.max(0, until - now());
      if (el.current) {
        const text = format(left);
        if (el.current.textContent !== text) el.current.textContent = text;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [until, el, format]);
}

const secs = (left: number) => `${Math.ceil(left)} s`;

/** Shown to everyone in the system while a race lobby is open. */
export function RaceLobbyCard() {
  const lobby = useLive((s) => s.lobby);
  const myId = useLive((s) => s.myId);
  const inDuel = useLive((s) => !!s.duel && !s.duel.result);
  const isTouch = useAppStore((s) => s.isTouch);
  const timer = useRef<HTMLSpanElement>(null);
  useCountdown(lobby?.closesAt, timer, secs);
  if (!lobby || !myId) return null;
  const joined = lobby.entrants.some((e) => e.id === myId);
  const mine = lobby.host === myId;
  return (
    <div className="invite-card race-card" role="alertdialog" aria-label="Race lobby">
      <p>
        {mine ? 'Your race is open' : joined ? 'You are in the race' : <><b>{lobby.hostName}</b> is starting a race</>}
      </p>
      <span className="rules">
        {lobby.laps} laps round the system · <span className="nowrap">starts in <span ref={timer} /></span>
      </span>
      <ul className="racers">
        {lobby.entrants.map((e) => (
          <li key={e.id}>{e.id === myId ? 'You' : e.name}</li>
        ))}
      </ul>
      {joined && lobby.entrants.length < 2 && <span className="rules">Waiting for at least one more pilot…</span>}
      <div className="actions">
        {joined ? (
          <button className="btn small" onClick={liveActions.leaveRace}>Leave</button>
        ) : (
          <>
            <button className="btn primary small" disabled={inDuel || lobby.entrants.length >= lobby.max} onClick={liveActions.joinRace}>
              {isTouch ? 'Join race' : 'Join race (J)'}
            </button>
            <button className="btn small" onClick={() => useLive.setState({ lobby: null })}>Not now</button>
          </>
        )}
      </div>
    </div>
  );
}

function clock(s: number) {
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
}

/** Lap, gate, time and position while racing, then the results. */
export function RaceHUD() {
  const v = useLive((s) => s.race);
  const myId = useLive((s) => s.myId);
  const big = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const marker = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!v || v.result) return;
    let raf = 0;
    const loop = () => {
      const t = now();
      if (big.current) {
        const text = t < v.goAt ? String(Math.ceil(v.goAt - t)) : t < v.goAt + 0.8 ? 'Go' : '';
        if (big.current.textContent !== text) big.current.textContent = text;
      }
      if (time.current && !race.finished) time.current.textContent = clock(Math.max(0, t - v.goAt));
      const m = marker.current;
      if (m) {
        const sc = race.screen;
        if (!sc.distance || race.finished) m.style.display = 'none';
        else {
          m.style.display = '';
          const w = window.innerWidth / 2;
          const h = window.innerHeight / 2;
          let x = sc.x;
          let y = sc.y;
          if (!sc.onScreen) {
            const a = Math.atan2(y, x || 1e-6);
            x = Math.cos(a) * 0.9;
            y = Math.sin(a) * 0.82;
            m.style.setProperty('--angle', `${-a}rad`);
          }
          m.dataset.edge = sc.onScreen ? '0' : '1';
          m.style.transform = `translate(${w + x * w}px, ${h - y * h}px)`;
          (m.lastElementChild as HTMLElement).textContent = `${Math.round(sc.distance)} m`;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [v]);

  if (!v || !myId) return null;
  const perLap = v.total / v.laps;
  const me = v.rows.find((r) => r.id === myId);
  const passed = me?.gates ?? 0;
  const order = [...v.rows].sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity) || b.gates - a.gates);
  const myPlace = order.findIndex((r) => r.id === myId) + 1;

  if (v.result) {
    const mine = v.result.find((r) => r.id === myId);
    const won = v.result[0]?.id === myId && mine?.time != null;
    return (
      <div className="duel-result race-result" role="status" data-won={won ? '1' : '0'}>
        <h3>{won ? 'You won the race' : mine?.time != null ? `You finished ${ordinal(mine.place ?? myPlace)}` : 'Race over'}</h3>
        <ol>
          {v.result.map((r) => (
            <li key={r.id} className={r.id === myId ? 'me' : ''}>
              <b>{r.id === myId ? 'You' : r.name}</b>
              <span>{r.time != null ? clock(r.time) : r.gates < 0 ? 'left' : 'did not finish'}</span>
            </li>
          ))}
        </ol>
        {won && v.rows.length > 1 && <p className="ranked">+{RACE_CREDITS} credits</p>}
      </div>
    );
  }

  return (
    <>
      <div className="duel-bar race-bar" role="status" aria-label={`Race: lap ${Math.min(v.laps, Math.floor(passed / perLap) + 1)} of ${v.laps}, position ${myPlace}`}>
        <div className="side">
          <span className="who">Lap</span>
          <b>{Math.min(v.laps, Math.floor(passed / perLap) + 1)}/{v.laps}</b>
        </div>
        <div className="mid">
          <span className="clock" ref={time}>0:00.0</span>
          <span className="rule">gate {Math.min(perLap, (passed % perLap) + 1)}/{perLap}</span>
        </div>
        <div className="side">
          <span className="who">Position</span>
          <b>{ordinal(myPlace)}/{v.rows.length}</b>
        </div>
      </div>
      <ol className="race-standings" aria-label="Standings">
        {order.map((r) => (
          <li key={r.id} className={r.id === myId ? 'me' : ''}>
            <b>{r.id === myId ? 'You' : r.name}</b>
            <span>{r.time != null ? clock(r.time) : r.gates < 0 ? 'left' : `${Math.max(0, r.gates)}/${v.total}`}</span>
          </li>
        ))}
      </ol>
      <div className="duel-big" ref={big} aria-live="assertive" />
      <div className="foe-marker gate-marker" ref={marker} aria-hidden="true" style={{ display: 'none' }}>
        <svg className="bracket" viewBox="0 0 36 36">
          <circle cx="18" cy="18" r="13" fill="none" strokeWidth="2.5" />
        </svg>
        <svg className="arrow" viewBox="0 0 18 18">
          <path d="M3 3 15 9 3 15z" />
        </svg>
        <span className="dist" />
      </div>
      {!race.finished && (
        <button className="btn small duel-forfeit" onClick={liveActions.leaveRace}>
          Leave race
        </button>
      )}
    </>
  );
}

/** "Bravo joined": a short card with a wave and, when there is no race on, a quick way to start one. */
export function JoinCards() {
  const joins = useLive((s) => s.joins);
  const busy = useLive((s) => !!s.race || !!s.lobby || (!!s.duel && !s.duel.result));
  if (!joins.length) return null;
  return (
    <div className="join-cards" role="status" aria-live="polite">
      {joins.map((j) => (
        <div className="join-card" key={j.at}>
          <span>
            <b>{j.name}</b> joined the system
          </span>
          <button className="btn small" onClick={() => liveActions.emote(0)}>
            {EMOTES[0].replace('!', '')}
          </button>
          {!busy && (
            <button className="btn small" onClick={liveActions.openRace}>
              Race
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
