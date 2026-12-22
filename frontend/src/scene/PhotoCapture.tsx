import { useEffect } from 'react';
import { addAfterEffect, useThree } from '@react-three/fiber';

let pending: ((canvas: HTMLCanvasElement | null) => void) | null = null;

/**
 * Grab the next rendered frame. The copy happens right after the frame is drawn (post-processing
 * included), while the WebGL buffer still holds it, so no preserveDrawingBuffer cost every frame.
 */
export function capturePhoto(stamp: string): Promise<Blob | null> {
  return new Promise((resolve) => {
    pending = (gl) => {
      if (!gl) return resolve(null);
      const out = document.createElement('canvas');
      out.width = gl.width;
      out.height = gl.height;
      const ctx = out.getContext('2d');
      if (!ctx) return resolve(null);
      ctx.drawImage(gl, 0, 0);
      // A small credit in the corner, so a shared picture says where it came from.
      const size = Math.max(12, Math.round(out.width / 90));
      ctx.font = `500 ${size}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillText(stamp, out.width - size * 1.2 + 1, out.height - size + 1);
      ctx.fillStyle = 'rgba(235,229,216,0.85)';
      ctx.fillText(stamp, out.width - size * 1.2, out.height - size);
      out.toBlob((b) => resolve(b), 'image/png');
    };
  });
}

export function PhotoCapture() {
  const gl = useThree((s) => s.gl);
  useEffect(
    () =>
      addAfterEffect(() => {
        if (!pending) return;
        const done = pending;
        pending = null;
        done(gl.domElement);
      }),
    [gl],
  );
  return null;
}
