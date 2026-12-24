/**
 * Dev-only URL flags for profiling, e.g. ?no=nebula,bloom,asteroids&dpr=1&auto=1
 *   no=   comma list of scene parts to skip: nebula, stars, deepspace, sun, orbits, planets, station, asteroids, ship, bloom
 *   dpr=  force a device pixel ratio
 *   auto= launch immediately once ready
 */
const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();

export const disabled = new Set((params.get('no') ?? '').split(',').filter(Boolean));
export const forcedDpr = params.get('dpr') ? Number(params.get('dpr')) : null;
export const autoLaunch = params.get('auto') === '1';
export const on = (name: string) => !disabled.has(name);
