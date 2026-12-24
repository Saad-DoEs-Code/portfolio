import { useEffect, useState, type FormEvent } from 'react';
import { fetchLeaderboard, submitScore, type LeaderboardEntry } from '@/api/client';
import { DIFFICULTIES, type Difficulty } from '@/data/missions';
import { useAppStore } from '@/store/useAppStore';
import type { ArenaResult } from '@/store/arenaState';

function Table({ entries, highlight }: { entries: LeaderboardEntry[]; highlight?: number }) {
  return (
    <ol className="lb-table">
      {entries.map((e, i) => (
        <li key={e.id} className={e.id === highlight ? 'me' : ''}>
          <span className="lb-rank">{i + 1}</span>
          <span className="lb-name">{e.name}</span>
          <span className="lb-wave">w{e.wave}</span>
          <b>{e.score.toLocaleString()}</b>
        </li>
      ))}
    </ol>
  );
}

/** Top pilots for one mission and difficulty, loaded when shown. */
export function LeaderboardList({ mission, difficulty }: { mission: string; difficulty: Difficulty }) {
  const [state, setState] = useState<{ entries: LeaderboardEntry[] | null; error: string }>({ entries: null, error: '' });

  useEffect(() => {
    const ctl = new AbortController();
    setState({ entries: null, error: '' });
    fetchLeaderboard(mission, difficulty, ctl.signal)
      .then((entries) => setState({ entries, error: '' }))
      .catch((e: Error) => {
        if (e.name !== 'AbortError') setState({ entries: null, error: 'Leaderboard is offline right now.' });
      });
    return () => ctl.abort();
  }, [mission, difficulty]);

  if (state.error) return <p className="lb-note">{state.error}</p>;
  if (!state.entries) return <p className="lb-note">Loading…</p>;
  if (!state.entries.length) return <p className="lb-note">No scores on {DIFFICULTIES[difficulty].label} yet. Be the first.</p>;
  return <Table entries={state.entries} />;
}

/** Post a finished run to the leaderboard, then show where it landed. */
export function SubmitScore({ result }: { result: ArenaResult }) {
  const saved = useAppStore((s) => s.pilotName);
  const [name, setName] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [placed, setPlaced] = useState<{ id: number; rank: number; entries: LeaderboardEntry[] } | null>(null);

  if (result.score <= 0) return null;

  const send = async (ev: FormEvent) => {
    ev.preventDefault();
    const clean = name.trim().replace(/\s+/g, ' ');
    if (clean.length < 2) {
      setError('Use at least 2 characters.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await submitScore({
        mission: result.missionId,
        difficulty: result.difficulty,
        name: clean,
        score: result.score,
        wave: Math.max(1, result.wave),
        seconds: Math.round(result.seconds),
        won: result.won,
      });
      useAppStore.getState().setPilotName(clean);
      setPlaced(res);
    } catch (e) {
      setError(e instanceof Error && !/fetch/i.test(e.message) ? e.message : 'Could not reach the leaderboard. Try again later.');
    } finally {
      setBusy(false);
    }
  };

  if (placed) {
    return (
      <div className="lb-submit done">
        <p>
          Placed <b>#{placed.rank}</b> on {DIFFICULTIES[result.difficulty].label}
        </p>
        <Table entries={placed.entries} highlight={placed.id} />
      </div>
    );
  }
  return (
    <form className="lb-submit" onSubmit={send}>
      <label htmlFor="pilot-name">Post to the leaderboard</label>
      <div className="row">
        <input
          id="pilot-name"
          value={name}
          maxLength={16}
          autoComplete="nickname"
          placeholder="Pilot name"
          onChange={(e) => setName(e.target.value)}
        />
        <button className="btn small" disabled={busy}>
          {busy ? 'Posting…' : 'Post'}
        </button>
      </div>
      {error && <p className="lb-error">{error}</p>}
      <p className="lb-note">Your pilot name and score are public. Your IP address is not stored, only a one-way hash used to stop flooding.</p>
    </form>
  );
}
