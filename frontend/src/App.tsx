import { Scene } from '@/scene/Scene';
import { LaunchScreen } from '@/ui/LaunchScreen';
import { HUD } from '@/ui/HUD';
import { SectionPanel } from '@/ui/SectionPanel';
import { GamePlayer } from '@/ui/GamePlayer';
import { useKeyboard } from '@/hooks/useKeyboard';
import { useAudioSync } from '@/audio/useAudioSync';
import { useEffect } from 'react';
import { useContent } from '@/store/useContent';

export default function App() {
  useKeyboard();
  useAudioSync();
  useEffect(() => {
    void useContent.getState().load();
  }, []);
  return (
    <>
      <Scene />
      <HUD />
      <SectionPanel />
      <GamePlayer />
      <LaunchScreen />
    </>
  );
}
