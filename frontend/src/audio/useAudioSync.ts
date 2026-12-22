import { useEffect } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { audio } from './AudioEngine';

/** Keeps the audio engine in step with the store (mute toggle, tab visibility). */
export function useAudioSync() {
  const muted = useAppStore((s) => s.muted);
  useEffect(() => {
    audio.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    const onVis = () => {
      if (document.hidden) audio.setMuted(true);
      else audio.setMuted(useAppStore.getState().muted);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
}
