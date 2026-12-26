import { create } from 'zustand';

/**
 * Whether the visitor chose the plain page ("Quick read") over the 3D game. A link with ?read
 * opens it directly, so the plain version can be shared on its own.
 */
const fromUrl = typeof location !== 'undefined' && new URLSearchParams(location.search).has('read');

export const useViewMode = create<{ quickRead: boolean; setQuickRead: (v: boolean) => void }>((set) => ({
  quickRead: fromUrl,
  setQuickRead: (quickRead) => {
    const url = new URL(location.href);
    if (quickRead) url.searchParams.set('read', '');
    else url.searchParams.delete('read');
    history.replaceState(history.state, '', url.toString().replace('read=', 'read'));
    set({ quickRead });
  },
}));
