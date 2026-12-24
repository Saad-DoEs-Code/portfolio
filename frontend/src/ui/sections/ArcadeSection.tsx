import { useAppStore } from '@/store/useAppStore';
import { useShowcase } from '@/store/useShowcase';
import { audio } from '@/audio/AudioEngine';

export function ArcadeSection() {
  const setActiveGame = useAppStore((s) => s.setActiveGame);
  const setMuted = useAppStore((s) => s.setMuted);
  const games = useShowcase((s) => s.games);
  const source = useShowcase((s) => s.source);
  const site = useShowcase((s) => s.site);

  const play = (id: string) => {
    audio.playBlip();
    // Let the game own the speakers.
    setMuted(true);
    setActiveGame(id);
  };

  return (
    <div>
      {site.arcadeIntro && <p className="muted">{site.arcadeIntro}</p>}
      {source === 'static' && <p className="offline-note">Game server offline. Showing the list only.</p>}
      {games.map((g) => (
        <article key={g.id} className="game">
          <div className="meta">
            <span>{g.engine}</span>
            {g.genre && <span>{g.genre}</span>}
            {g.playUrl && <span style={{ color: 'var(--accent)' }}>playable</span>}
          </div>
          <h3>{g.title}</h3>
          {g.cover && <img src={g.cover} alt={`Screenshot from ${g.title}`} loading="lazy" />}
          <p>{g.blurb}</p>
          {g.controls && <div className="controls">{g.controls}</div>}
          <div className="actions">
            {g.playUrl ? (
              <button className="btn primary" onClick={() => play(g.id)}>
                Play
              </button>
            ) : (
              !g.downloadUrl && !g.videoUrl && <span className="pending">Build not uploaded yet</span>
            )}
            {g.downloadUrl && (
              <a className="btn primary" href={g.downloadUrl} target="_blank" rel="noreferrer">
                Download
              </a>
            )}
            {g.videoUrl && (
              <button className="btn" onClick={() => play(g.id)}>
                Watch
              </button>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}
