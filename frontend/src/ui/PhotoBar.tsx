import { useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { capturePhoto } from '@/scene/PhotoCapture';
import { audio } from '@/audio/AudioEngine';

const STAMP = typeof window !== 'undefined' ? window.location.hostname.replace(/^www\./, '') || 'orbital portfolio' : '';

/** Save a blob: the share sheet on phones (straight to the camera roll or a chat), a download elsewhere. */
async function deliver(blob: Blob, isTouch: boolean) {
  const name = `orbital-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (isTouch && nav.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

export function PhotoBar() {
  const isTouch = useAppStore((s) => s.isTouch);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState(0);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    const blob = await capturePhoto(STAMP);
    setFlash(Date.now());
    audio.playBlip();
    const s = useAppStore.getState();
    if (!blob) s.notify('Could not save the picture');
    else if (await deliver(blob, isTouch)) {
      s.markPhotoTaken();
      s.notify('Picture saved');
    }
    setBusy(false);
  };

  return (
    <>
      {flash > 0 && <div className="photo-flash" key={flash} />}
      <div className="photo-bar">
        <span className="photo-hint">{isTouch ? 'Drag to orbit · pinch to zoom' : 'Drag to orbit · scroll to zoom · P to exit'}</span>
        <div className="photo-actions">
          <button className="btn primary" onClick={save} disabled={busy}>
            {busy ? 'Saving' : 'Save picture'}
          </button>
          <button className="btn" onClick={() => useAppStore.getState().setPhotoMode(false)}>
            Done
          </button>
        </div>
      </div>
    </>
  );
}
