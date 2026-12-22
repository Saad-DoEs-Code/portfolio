import { useAppStore } from '@/store/useAppStore';
import { useShowcase } from '@/store/useShowcase';

/** Full-screen overlay for a game build, a game video, or an embedded demo app. */
export function GamePlayer() {
  const activeGame = useAppStore((s) => s.activeGame);
  const activeEmbed = useAppStore((s) => s.activeEmbed);
  const setActiveGame = useAppStore((s) => s.setActiveGame);
  const setActiveEmbed = useAppStore((s) => s.setActiveEmbed);
  const games = useShowcase((s) => s.games);
  const game = games.find((g) => g.id === activeGame);

  if (activeEmbed) {
    return (
      <div className="game-player" role="dialog" aria-label={activeEmbed.title}>
        <div className="bar">
          <div>
            <span className="title">{activeEmbed.title}</span>
            <span className="tag">live demo · hosted app</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <a className="btn small" href={activeEmbed.url} target="_blank" rel="noreferrer">
              Open in new tab
            </a>
            <button className="btn small" onClick={() => setActiveEmbed(null)}>
              Close
            </button>
          </div>
        </div>
        <iframe src={activeEmbed.url} title={activeEmbed.title} allow="clipboard-write; microphone; camera" />
      </div>
    );
  }

  if (!game) return null;
  const src = game.playUrl || game.videoUrl;

  return (
    <div className="game-player" role="dialog" aria-label={`Playing ${game.title}`}>
      <div className="bar">
        <div>
          <span className="title">{game.title}</span>
          <span className="tag">
            {game.engine}
            {game.controls ? ` · ${game.controls}` : ''}
          </span>
        </div>
        <button className="btn small" onClick={() => setActiveGame(null)}>
          Close
        </button>
      </div>
      {src ? (
        <iframe src={src} title={game.title} allow="autoplay; fullscreen; gamepad; xr-spatial-tracking" allowFullScreen />
      ) : (
        <div className="missing">
          <div>
            <p style={{ color: 'var(--ink)', fontSize: '1.1rem' }}>No build uploaded yet.</p>
            <p>
              Upload a WebGL build zip for {game.title} in the Django admin under Games, or run{' '}
              <code>python manage.py import_build {game.id} path/to/build.zip</code>.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
