import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { LaunchScreen } from '@/ui/LaunchScreen';
import { HUD } from '@/ui/HUD';
import { SectionPanel } from '@/ui/SectionPanel';
import { GamePlayer } from '@/ui/GamePlayer';
import { ShipLogLayer } from '@/ui/ShipLog';
import { ArenaFade } from '@/ui/ArenaHUD';
import { ClassicView, canUseWebGL } from '@/ui/ClassicView';
import { useGamepad } from './hooks/useGamepad';
import { useKeyboard } from '@/hooks/useKeyboard';
import { useHistorySync } from '@/hooks/useHistorySync';
import { useAudioSync } from '@/audio/useAudioSync';
import { useContent } from '@/store/useContent';
import { useLayoutModeSync } from '@/store/useLayoutMode';
import { useAppStore } from '@/store/useAppStore';
import { watchBadges } from '@/store/progress';
import { useLiveConnection } from '@/ui/LiveUI';
import { useViewMode } from '@/store/viewMode';
import { watchAnalytics } from '@/analytics';

// Loaded after the menu, so the text shows without waiting for the 3D engine.
const Scene = lazy(() => import('@/scene/Scene').then((m) => ({ default: m.Scene })));

/** If the 3D view fails to start (lost or refused GPU context), fall back instead of a blank page. */
class SceneBoundary extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn('3D view failed, switching to the classic view:', error);
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const NO_WEBGL = 'Your browser has 3D graphics (WebGL) turned off, so here is the plain version of the site.';
const FAILED = 'The 3D view could not start on this device, so here is the plain version of the site.';
const QUICK = 'Quick read: the same portfolio as a plain page.';

export default function App() {
  const [classic, setClassic] = useState<string | null>(() => (canUseWebGL() ? null : NO_WEBGL));
  useLayoutModeSync();
  useEffect(() => {
    void useContent.getState().load();
  }, []);
  useEffect(() => watchAnalytics(), []);
  const quickRead = useViewMode((s) => s.quickRead);
  if (classic) return <ClassicApp reason={classic} />;
  if (quickRead) return <ClassicApp reason={QUICK} onPlay={() => useViewMode.getState().setQuickRead(false)} />;
  return <SpaceApp onFail={() => setClassic(FAILED)} />;
}

function SpaceApp({ onFail }: { onFail: () => void }) {
  useKeyboard();
  useGamepad();
  useAudioSync();
  useHistorySync();
  useLiveConnection();
  useEffect(() => watchBadges(), []);
  const photoMode = useAppStore((s) => s.photoMode);
  useEffect(() => {
    document.body.dataset.photo = photoMode ? 'on' : 'off';
  }, [photoMode]);
  // Let the browser paint the menu before the heavy 3D start-up.
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setPainted(true), 60);
    return () => clearTimeout(id);
  }, []);
  return (
    <main>
      <SceneBoundary onFail={onFail}>
        <Suspense fallback={null}>{painted && <Scene />}</Suspense>
      </SceneBoundary>
      <HUD />
      <SectionPanel />
      <ShipLogLayer />
      <ArenaFade />
      <GamePlayer />
      <LaunchScreen />
    </main>
  );
}

function ClassicApp({ reason, onPlay }: { reason: string; onPlay?: () => void }) {
  return (
    <main>
      <ClassicView reason={reason} onPlay={onPlay} />
      <GamePlayer />
    </main>
  );
}
