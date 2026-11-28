// World/threshold selection and layer offsets for media/backgrounds/backgrounds.json.
// Pure functions, no DOM; usable by the renderer and by check.mjs.

export const DEFAULT_STARTS = Object.freeze([0, 400, 1000]); // Lily Marsh, Neon Rooftops, Ruined Observatory

// Index of the world with the greatest start <= meters. Final world is retained forever.
// Negative, NaN or non-finite-below values select world 0; +Infinity selects the last world.
export function worldIndexForDistance(meters, starts = DEFAULT_STARTS) {
  if (!Array.isArray(starts) || starts.length === 0) throw new Error('starts must be a non-empty array');
  if (typeof meters !== 'number' || Number.isNaN(meters)) return 0;
  let idx = 0;
  for (let i = 0; i < starts.length; i++) if (meters >= starts[i]) idx = i;
  return idx;
}

export function selectWorld(meta, meters) {
  const starts = meta.worlds.map((w) => w.startDistanceMeters);
  return meta.worlds[worldIndexForDistance(meters, starts)];
}

// Transition entry whose destination is the selected world, or null in the first world.
export function transitionInto(meta, worldId) {
  return (meta.transitions || []).find((t) => t.to === worldId) || null;
}

// Integer source column (0..period-1) of a layer for an integer camera position in source pixels.
export function layerSourceX(cameraPx, ratio, period = 320) {
  const d = Math.floor(cameraPx * ratio);
  return ((d % period) + period) % period;
}
