// Read-only client for services/projections (/v1/projections/*). Without an API origin every read
// resolves {status:'not-connected'} so the UI never shows fabricated figures.
const OPS = { leaderboard: 'leaderboard', week: 'week', jackpot: 'jackpot', hallOfFame: 'hall-of-fame', history: 'history',
  profile: 'profile', inventory: 'inventory', achievements: 'achievements', entries: 'entries', entry: 'entry' };
export function createProjectionClient({ base, fetch = globalThis.fetch } = {}) {
  return Object.freeze({
    connected: !!base,
    async read(op, body = {}) {
      if (!base) return { status: 'not-connected', data: null };
      if (!Object.hasOwn(OPS, op)) throw new TypeError('UNKNOWN_READ');
      let res;
      try {
        res = await fetch(new URL('/v1/projections/' + OPS[op], base).toString(), { method: 'POST', credentials: 'omit', redirect: 'error',
          cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      } catch { return { status: 'unreachable', data: null }; }
      if (!res.ok) return { status: 'unavailable', data: null };
      let j; try { j = await res.json(); } catch { return { status: 'unavailable', data: null }; }
      if (!j || typeof j !== 'object' || j.status === 'unavailable') return { status: 'unavailable', data: null };
      return { status: 'ok', data: j.data ?? j };
    },
  });
}
