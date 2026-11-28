// PEPE RUN site panels: wallet, shop (20 permanent skins + Royal), inventory, paid run, verified rankings,
// jackpot/countdown, Hall of Fame, achievements, profile/share and swap. Wired to web/js/chain, web/js/swap
// and services/projections. Rules:
//  - Nothing prompts a wallet on load: discovery is EIP-6963 announcements only; connect() runs on click.
//  - Missing connections render "Not connected"; no figure is shown unless it came from a finalized read.
//  - Paid controls stay disabled unless paidGate() is enabled; the purchase flow re-checks server gates.
import { createProviderRegistry, createWalletSession, createApiClient, loadDeploymentConfig, paidReadiness,
  createPurchaseFlow, createPaidRunClient } from '../chain/index.mjs';
import { createReader, contractReads } from '../chain/contract.mjs';
import { createSwapClient, SWAP_DISCLOSURE } from '../swap/index.mjs';
import { ACHIEVEMENTS } from '../../../shared/achievements/index.mjs';
import { readSiteConfig } from './config.mjs';
import { createProjectionClient } from './projections.mjs';
import { paidGate, reasonText } from './gate.mjs';
import { countdown } from './week.mjs';
import { PERMANENT_SKINS, PRICES_IMD, DISCLOSURES, ownedView, ACTION, SKU_ROYAL, SKINS } from './catalog.mjs';
import { shareText, share } from './share.mjs';

export const NOT_CONNECTED = 'Not connected';
const short = (a) => (typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a) ? a.slice(0, 6) + '…' + a.slice(-4) : '—');
const fmtImd = (wei, unit) => { try { const u = BigInt(unit); const v = BigInt(wei); return (v / u).toString() + '.' + ((v % u) * 100n / u).toString().padStart(2, '0') + ' IMD'; } catch { return NOT_CONNECTED; } };

export function mountApp({ doc = globalThis.document, win = globalThis.window, fetch = globalThis.fetch, nav = globalThis.navigator,
  records, achievements, session, now = () => Date.now(), play = null, WebSocket = win?.WebSocket,
  services = {} } = {}) {
  // `services` replaces external endpoints only (API client, deployment readiness, finalized inventory read, purchase
  // flow); every UI, gate and session-ownership path below stays the real one.
  const $ = (id) => doc.getElementById(id);
  const cfg = readSiteConfig(doc);
  const api = services.api !== undefined ? services.api : (cfg.apiBase ? createApiClient({ base: cfg.apiBase, origin: win.location?.origin, fetch }) : null);
  const proj = createProjectionClient({ base: cfg.apiBase, fetch });
  const live = $('app-live');
  const say = (msg) => { if (live && live.textContent !== msg) live.textContent = msg; };
  const st = { wallet: null, readiness: null, deployment: null, inventory: null, gate: null, busy: false, paid: null, epoch: 0, claims: [] };
  // epoch increments whenever the wallet identity becomes invalid; every async continuation compares it.
  const sameAccount = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();
  function onWallet(s) {
    const prev = st.wallet;
    const valid = s.status === 'connected';
    const invalidated = !valid || !prev || prev.status !== 'connected' || !sameAccount(prev.account, s.account) || prev.chainId !== s.chainId;
    st.wallet = s;
    if (invalidated) {
      st.epoch++;
      st.readiness = null; st.deployment = null; st.inventory = null; st.claims = [];
      if (session) session.skinId = 0; // equipment came from the old account's inventory
      api?.forget();
      if (play && play.mode === 'paid' && play.paidWallet && !(valid && sameAccount(play.paidWallet, s.account))) {
        play.invalidate(!s.account ? 'WALLET_DISCONNECTED' : s.status === 'wrong-chain' ? 'WRONG_CHAIN' : 'ACCOUNT_CHANGED');
      }
      renderShop();
    }
    refreshGate();
  }

  // ---------- static disclosures ----------
  $('disc-split').textContent = DISCLOSURES.split;
  $('disc-royal').textContent = DISCLOSURES.royal;
  $('disc-skins').textContent = DISCLOSURES.skins;
  $('disc-settle').textContent = DISCLOSURES.settlement;
  $('disc-verify').textContent = DISCLOSURES.verification;
  $('disc-swap').textContent = SWAP_DISCLOSURE;
  $('api-status').textContent = cfg.apiBase ? 'Game API: ' + cfg.apiBase : 'Game API: ' + NOT_CONNECTED;

  // ---------- wallet (EIP-6963 discovery only; no request until a click) ----------
  let registry = null, wallet = null;
  try {
    registry = createProviderRegistry({ target: win, onChange: renderWallets });
    wallet = createWalletSession({ registry, onState: onWallet });
  } catch { /* no browser events: wallet stays not connected */ }

  function renderWallets() {
    const list = registry ? registry.list() : [];
    const box = $('wallet-list');
    box.replaceChildren(...list.map((w) => {
      const b = doc.createElement('button');
      b.type = 'button'; b.className = 'chip'; b.textContent = 'Connect ' + w.label + (w.ambiguous ? ' (ambiguous — refused)' : '');
      b.disabled = !!w.ambiguous;
      b.addEventListener('click', () => connect(w.uuid));
      return b;
    }));
    $('wallet-none').hidden = list.length > 0;
  }
  async function connect(uuid) {
    try { say('Connecting wallet…'); await wallet.connect(uuid); say('Wallet connected.'); }
    catch (e) { say('Wallet: ' + reasonText(e.code || 'WALLET_NOT_CONNECTED')); }
    refreshGate();
  }
  $('wallet-switch').addEventListener('click', async () => { try { await wallet.switchToMainnet(); } catch (e) { say(reasonText(e.code)); } refreshGate(); });
  $('wallet-disconnect').addEventListener('click', () => { wallet?.disconnect(); api?.forget(); say('Wallet disconnected locally.'); });

  const readinessOf = services.readiness || (async () => {
    if (!cfg.deploymentUrl) throw Object.assign(new Error(), { code: 'DEPLOYMENT_MISSING' });
    const deploymentConfig = await loadDeploymentConfig(cfg.deploymentUrl, { fetch });
    return paidReadiness({ walletSession: wallet, api, deploymentConfig });
  });
  const inventoryOf = services.inventory || ((account, deployment) => contractReads(createReader(wallet.request), deployment).inventory(account, 'finalized'));
  let gateRun = null;
  async function refreshGate() {
    const ws = st.wallet?.status || 'idle';
    $('wallet-state').textContent = ws === 'connected' ? 'Connected ' + short(st.wallet.account) + ' · Ethereum mainnet'
      : ws === 'wrong-chain' ? 'Connected ' + short(st.wallet.account) + ' · wrong network' : 'Wallet: ' + NOT_CONNECTED;
    $('wallet-switch').hidden = ws !== 'wrong-chain';
    $('wallet-disconnect').hidden = !(ws === 'connected' || ws === 'wrong-chain');
    applyGate();
    if (ws === 'connected' && api && !st.readiness) {
      if (gateRun && gateRun.epoch === st.epoch) return gateRun.p;
      const epoch = st.epoch, account = st.wallet.account;
      const run = (async () => {
        let readiness;
        try { readiness = await readinessOf(account); }
        catch (e) { readiness = { paid: false, reasons: [{ code: e?.code || 'DEPLOYMENT_MISSING' }] }; }
        if (epoch !== st.epoch) return; // late reply for an invalidated wallet: never restores the previous account
        st.readiness = readiness; st.deployment = readiness?.deployment || null;
        let inv = null;
        if (st.deployment) { try { inv = await inventoryOf(account, st.deployment); } catch { inv = null; } }
        if (epoch !== st.epoch) return;
        st.inventory = inv;
        applyGate(); renderShop();
      })();
      gateRun = { epoch, p: run.finally(() => { if (gateRun?.p === run) gateRun = null; }) };
      gateRun.p = run;
      return run;
    }
  }

  function applyGate() {
    st.gate = paidGate({ apiConfigured: !!api, walletStatus: st.wallet?.status, readiness: st.readiness });
    const on = st.gate.enabled && !st.busy;
    for (const el of doc.querySelectorAll('[data-paid]')) { el.disabled = !on; el.setAttribute('aria-disabled', String(!on)); }
    $('paid-reasons').replaceChildren(...st.gate.reasons.map((r) => { const li = doc.createElement('li'); li.textContent = reasonText(r); return li; }));
    $('paid-state').textContent = st.gate.enabled ? 'Paid play available (verified deployment, server gates open).' : 'Paid play unavailable. Free practice is always available.';
  }

  // ---------- shop + inventory ----------
  function renderShop() {
    const view = ownedView(st.inventory);
    $('inv-source').textContent = view.source === 'chain-finalized' ? 'Inventory from finalized Ethereum block.' : 'Inventory: ' + NOT_CONNECTED + ' (Classic only).';
    $('royal-state').textContent = st.inventory ? (view.royal ? 'Royal active this week.' : 'No Royal this week.') : 'Royal: ' + NOT_CONNECTED;
    $('shop').replaceChildren(...PERMANENT_SKINS.map((s) => {
      const li = doc.createElement('li'); li.className = 'skin';
      const name = doc.createElement('span'); name.textContent = s.name + ' · ' + s.priceImd + ' IMD';
      const b = doc.createElement('button'); b.type = 'button'; b.className = 'chip';
      if (view.owned.has(s.id)) { b.textContent = 'Equip'; b.addEventListener('click', () => equip(s.id)); }
      else { b.textContent = 'Buy'; b.dataset.paid = '1'; b.addEventListener('click', () => buy(ACTION.SKIN, s.id)); }
      li.append(name, b); return li;
    }));
    const eq = session ? session.skinId | 0 : 0;
    $('equipped').textContent = 'Equipped: ' + (SKINS[view.owned.has(eq) ? eq : 0].name);
    applyGate();
  }
  function equip(id) { if (play && play.mode === 'paid' && play.describe().phase !== 'ended') { say('Equipment is fixed while a paid run owns the stage.'); return; }
    if (session && ownedView(st.inventory).owned.has(id)) { session.skinId = id; say('Equipped ' + SKINS[id].name + ' (cosmetic).'); renderShop(); } }
  $('equip-classic').addEventListener('click', () => equip(0));

  function makeFlow() {
    if (services.purchase) return { buy: (o) => services.purchase(o) };
    return createPurchaseFlow({ wallet, reader: createReader(wallet.request), deployment: st.deployment, api,
      confirm: (req) => Promise.resolve(win.confirm(req.kind === 'approve' ? 'Approve exactly the purchase price (never unlimited) to the PEPE RUN contract?' : 'Confirm purchase? ' + DISCLOSURES.split)),
      onStep: (s) => say('Purchase: ' + s.step) });
  }
  async function buy(action, sku) {
    if (!st.gate?.enabled || st.busy) { say('Paid play unavailable.'); return null; }
    const epoch = st.epoch, account = st.wallet?.account;
    st.busy = true; applyGate();
    const claim = { action, sku, account }; st.claims.push(claim); renderClaims();
    try {
      const signedIn = await api.signIn({ walletSession: wallet, action, sku, confirm: (r) => Promise.resolve(win.confirm('Sign in with Ethereum?\n\n' + r.message)) });
      if (epoch !== st.epoch) throw Object.assign(new Error(), { code: 'ACCOUNT_CHANGED' });
      if (!signedIn) throw Object.assign(new Error(), { code: 'CANCELLED' });
      const r = await makeFlow().buy({ action, sku });
      if (epoch !== st.epoch) throw Object.assign(new Error(), { code: 'ACCOUNT_CHANGED' }); // late result: never shown for a new account
      say('Purchase finalized.'); st.readiness = null; await refreshGate();
      return r ? { ...r, account } : r;
    } catch (e) { if (epoch === st.epoch || e.code === 'ACCOUNT_CHANGED') say('Purchase stopped: ' + reasonText(e.code)); return null; }
    finally { st.claims = st.claims.filter((c) => c !== claim); renderClaims(); st.busy = false; applyGate(); }
  }
  function renderClaims() { const el = $('paid-claims'); if (el) el.textContent = st.claims.length ? 'Pending: ' + st.claims.length + ' purchase step(s) awaiting wallet/finality.' : ''; }
  $('buy-royal').addEventListener('click', () => buy(ACTION.ROYAL, SKU_ROYAL));
  $('buy-entry').addEventListener('click', async () => {
    if (!play) { say('Paid run unavailable: no play controller.'); return; }
    const r = await buy(ACTION.ENTRY, 0);
    if (!r || r.status !== 'finalized') return;
    if (!sameAccount(r.account, st.wallet?.account) || st.wallet?.status !== 'connected') { say('Paid run not started: wallet changed.'); return; }
    try {
      const client = createPaidRunClient({ api, WebSocket, ...(services.runtime || {}), onState: () => renderPaid() });
      const eq = session ? session.skinId | 0 : 0;
      await play.beginPaid({ client, entryId: r.entryId, requestId: 'entry-' + r.entryId, wallet: r.account, skinId: ownedView(st.inventory).owned.has(eq) ? eq : 0 });
      say('Paid run started on the server. Inputs are timestamped by the server.');
    } catch (e) { say('Paid run could not start: ' + reasonText(e.code)); }
    renderPaid();
  });
  /** Same-wallet SIWE renewal for a live paid run (API README: re-login, then a WS auth frame). */
  async function renew() {
    if (!play || play.mode !== 'paid') return false;
    const ok = await play.renew(async () => {
      const s = await api.signIn({ walletSession: wallet, action: ACTION.ENTRY, sku: 0, confirm: (r) => Promise.resolve(win.confirm('Renew sign-in for this paid run?\n\n' + r.message)) });
      return s ? api.signedInWallet : null;
    });
    say(ok ? 'Sign-in renewed.' : 'Sign-in not renewed.');
    renderPaid(); return ok;
  }
  $('paid-renew').addEventListener('click', renew);
  $('paid-exit').addEventListener('click', () => { if (play?.exitPaid()) say('Back to free practice.'); renderPaid(); });
  function renderPaid(d = play ? play.describe() : null) {
    const run = $('paid-run'), renewB = $('paid-renew'), exitB = $('paid-exit');
    if (!d || d.owner !== 'paid') { run.textContent = ''; renewB.hidden = true; exitB.hidden = true; return; }
    const m = d.distanceMm === null ? '—' : Math.floor(d.distanceMm / 1000) + ' m';
    const royal = d.royal ? (d.royalUsed ? ' · Royal life used' : ' · Royal life available') : '';
    run.textContent = 'Paid run #' + d.entryId + ': ' + d.phase + ' · server distance ' + m + royal + ' · inputs acknowledged ' + d.acked + '/' + d.sent + (d.unacked ? ' (' + d.unacked + ' awaiting ACK)' : '') + (d.message ? ' — ' + d.message : '');
    renewB.hidden = !(d.phase === 'running' || d.phase === 'retrying' || d.phase === 'auth-required');
    exitB.hidden = !(d.phase === 'terminal' || d.phase === 'invalidated' || d.phase === 'failed');
  }

  // ---------- jackpot / countdown / rankings / hall of fame ----------
  function tick() {
    try { const c = countdown(Math.floor(now() / 1000)); $('countdown').textContent = 'Week ' + c.epoch + ': ' + c.text + ' (local clock; the contract decides).'; } catch { /* clock */ }
  }
  tick(); const timer = win.setInterval ? win.setInterval(tick, 1000) : null;

  async function loadBoards() {
    const ep = (() => { try { return countdown(Math.floor(now() / 1000)).epoch; } catch { return 0; } })();
    const [jp, lb, hof] = await Promise.all([proj.read('jackpot'), proj.read('leaderboard', { epoch: ep, finality: 'finalized', limit: 10 }), proj.read('hallOfFame', { limit: 10 })]);
    const unit = jp.data?.tokenUnit;
    $('jackpot').textContent = jp.status === 'ok' && jp.data?.currentWeek?.pot !== undefined ? 'Pot: ' + fmtImd(jp.data.currentWeek.pot, unit) : 'Jackpot: ' + (jp.status === 'not-connected' ? NOT_CONNECTED : 'unavailable');
    list('verified', lb, (r) => `#${r.entryId} ${short(r.wallet)} · ${r.distanceMeters} m${r.royal ? ' · Royal' : ''} · ${r.finality}`);
    list('hof', hof, (r) => `Week ${r.epoch} · ${short(r.winner || r.wallet)} · ${r.distanceMeters ?? '—'} m`);
  }
  function list(id, res, fmt) {
    const items = res.status === 'ok' && Array.isArray(res.data?.items) ? res.data.items.slice(0, 20) : [];
    $(id).replaceChildren(...items.map((r) => { const li = doc.createElement('li'); li.textContent = fmt(r); return li; }));
    $(id + '-empty').textContent = res.status === 'ok' ? (items.length ? '' : 'No finalized entries yet.') : (res.status === 'not-connected' ? NOT_CONNECTED : 'Unavailable right now.');
  }

  // ---------- achievements (practice = local only, reward none) + profile/share ----------
  function renderAchievements() {
    const got = new Set(achievements ? achievements.unlocked : []);
    $('achievements').replaceChildren(...ACHIEVEMENTS.map((a) => {
      const li = doc.createElement('li'); li.className = got.has(a.id) ? 'got' : 'locked';
      li.textContent = (got.has(a.id) ? '★ ' : '☆ ') + a.name + ' — ' + a.description; return li;
    }));
    $('profile-best').textContent = records ? 'Practice best: ' + Math.floor(records.best / 1000) + ' m (local, unverified)' : '';
  }
  $('share').addEventListener('click', async () => { say('Share: ' + await share(shareText({ mode: 'practice', distanceMm: records?.best || 0 }), nav)); });

  // ---------- swap ----------
  let swap = null;
  async function swapStatus() {
    if (!wallet || st.wallet?.status !== 'connected') { $('swap-state').textContent = 'Swap: ' + NOT_CONNECTED; return; }
    try { swap = createSwapClient({ wallet, policy: null }); const r = await swap.readiness(); $('swap-state').textContent = r.ok ? 'Swap ready.' : 'Swap unavailable: ' + (r.reasons || []).map(reasonText).join(' '); }
    catch (e) { $('swap-state').textContent = 'Swap unavailable: ' + reasonText(e.code); }
  }
  $('swap-check').addEventListener('click', swapStatus);

  renderWallets(); refreshGate(); renderShop(); renderAchievements(); loadBoards().catch(() => {}); swapStatus();
  renderPaid();
  return Object.freeze({ state: st, refresh: () => { renderAchievements(); }, renderPaid, renew, buy, close: () => { if (timer) win.clearInterval(timer); registry?.close(); } });
}

// ======================================================================================================
// Play ownership: exactly one owner of the stage at a time.
//  - 'practice': the local PracticeSession simulates, scores locally and stores local records only.
//  - 'paid': the server runtime is authoritative. The browser never steps the engine, never scores, and
//    never shows a figure it did not receive in a whitelisted server snapshot. Keyboard and trusted touch
//    edges go to createPaidRunClient (seq/ACK retry, reconnect generation) and nowhere else.
// Practice is not ticked, cannot be started or resumed and records nothing while the paid owner is active.
// There is no pause, free life, invented tick or silent fallback to practice: leaving paid mode is a click.
// ======================================================================================================
export const RUN_STATUS = Object.freeze(['active', 'disconnected', 'finished', 'expired', 'invalidated', 'fenced', 'dead', 'terminal']);
const TERMINAL_STATUS = new Set(['finished', 'expired', 'invalidated', 'fenced', 'dead', 'terminal']);
const TERMINAL_CODES = new Set(['SESSION_NOT_LIVE', 'RUN_TERMINAL', 'RUN_FINISHED', 'SESSION_EXPIRED', 'RUN_EXPIRED', 'CUTOFF_PASSED', 'ENTRY_CUTOFF', 'RECONNECT_EXHAUSTED', 'GRACE_EXPIRED', 'NOT_FOUND']);
const RETRY_CODES = new Set(['RUNTIME_TIMEOUT', 'INPUT_NOT_ACKNOWLEDGED', 'RUNTIME_BEHIND']);
const TRANSPORT_CODES = new Set(['WS_CLOSED', 'WS_UNAVAILABLE', 'WS_PROTOCOL']);
const AUTH_CODES = new Set(['UNAUTHENTICATED', 'NOT_SIGNED_IN', 'CSRF_INVALID']);
const MAX_OBSTACLES = 64;
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const BITS = [[1, 'jump'], [2, 'duck']];

/** Validate and whitelist an authoritative runtime snapshot. Anything malformed, stale or foreign is refused (null). */
export function validRuntimeSnapshot(s, { sessionId = null, generation = null, minTick = -1 } = {}) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
  if (sessionId !== null && s.sessionId !== undefined && s.sessionId !== sessionId) return null;
  if (!Number.isSafeInteger(s.tick) || s.tick < 0 || s.tick < minTick) return null;
  if (!Number.isSafeInteger(s.generation) || (generation !== null && s.generation !== generation)) return null;
  if (typeof s.alive !== 'boolean' || !fin(s.distanceMm) || s.distanceMm < 0 || !fin(s.speedMmPerSec) || !fin(s.heightPx)) return null;
  if (!Array.isArray(s.obstacles) || s.obstacles.length > MAX_OBSTACLES) return null;
  const obstacles = [];
  for (const o of s.obstacles) {
    if (!o || typeof o !== 'object' || !(Number.isSafeInteger(o.id) || typeof o.id === 'string') || typeof o.kind !== 'string') return null;
    if (![o.xPx, o.widthPx, o.bottomPx, o.heightPx].every(fin)) return null;
    obstacles.push({ id: o.id, kind: o.kind.slice(0, 32), xPx: o.xPx, widthPx: o.widthPx, bottomPx: o.bottomPx, heightPx: o.heightPx });
  }
  const status = RUN_STATUS.includes(s.status) ? s.status : (s.alive ? 'active' : 'dead');
  return Object.freeze({ tick: s.tick, generation: s.generation, status, distanceMm: s.distanceMm, speedMmPerSec: s.speedMmPerSec,
    heightPx: s.heightPx, ducking: s.ducking === true, alive: s.alive, royal: s.royal === true,
    livesLeft: Number.isSafeInteger(s.livesLeft) ? s.livesLeft : 0, royalUsed: s.royalUsed === true,
    lastSeq: Number.isSafeInteger(s.lastSeq) ? s.lastSeq : null, cutoffAtMs: fin(s.cutoffAtMs) ? s.cutoffAtMs : null, obstacles });
}

const RESULT_TEXT = Object.freeze({
  finished: 'Runtime result: finished. Not yet independently verified, accepted on chain or paid out.',
  expired: 'Runtime result: expired. No score for this entry.',
  invalidated: 'Runtime result: invalidated by the runtime. No score for this entry.',
  verified: 'Independent verification attested this score. Not yet relayed or accepted on chain.',
  relayed: 'Score receipt relayed on chain; awaiting finality.',
  accepted: 'Score accepted on chain (finalized). Winner is decided by the contract at the weekly close.',
  disputed: 'Score disputed; verification is not complete.',
});
/** Whitelisted, display-only view of a runtime `result` reply. */
export function resultView(r) {
  if (!r || typeof r !== 'object' || typeof r.state !== 'string') return null;
  const state = r.state.replace(/[^a-z_-]/gi, '').slice(0, 24);
  const m = fin(r.distanceMm) && r.distanceMm >= 0 ? Math.floor(r.distanceMm / 1000) : null;
  return Object.freeze({ state, distanceM: m, royalUsed: r.royalUsed === true,
    text: (RESULT_TEXT[state] || 'Runtime result: ' + state + '. Verification status unknown.') + (m === null ? '' : ' Server distance ' + m + ' m.') });
}

/**
 * @param o.practice  PracticeSession
 * @param o.controls  ControlState used by practice
 * @param o.audio     GameAudio (onGameEvent / updateWorld)
 * @param o.worldOf   distanceMm -> world id (render.worldIdAt bound to media metadata)
 * @param o.Feed      RuntimeViewFeed constructor (session.mjs)
 * @param o.mono      monotonic clock (performance.now)
 * @param o.wall      wall clock (Date.now) for the server cutoff
 */
export function createPlayController({ practice, controls, audio = null, worldOf = () => null, Feed, mono = () => globalThis.performance.now(),
  wall = () => Date.now(), setTimer = globalThis.setTimeout, clearTimer = globalThis.clearTimeout, snapshotMs = 1000, retryMs = 250,
  maxRetries = 3, resultRetries = 5, onChange = () => {} } = {}) {
  if (!practice || !controls || typeof Feed !== 'function') throw new Error('play controller needs practice, controls and a view feed');
  let mode = 'practice', link = 0, trusted = false, p = null;
  const changed = () => { try { onChange(api()); } catch { /* UI */ } };
  const cue = (t, d) => { try { audio?.onGameEvent(t, d); } catch { /* audio is optional */ } };

  function stopTimers() { if (!p) return; for (const k of ['pollT', 'retryT', 'resultT']) if (p[k]) { clearTimer(p[k]); p[k] = null; } }
  const live = () => p && (p.phase === 'running' || p.phase === 'retrying');
  const set = (phase, message) => { if (!p) return; p.phase = phase; if (message !== undefined) p.message = message; changed(); };
  const current = (g) => p && g === link;

  // ---------- inputs ----------
  function edge(bit, kind) {
    const name = BITS.find(([b]) => b === bit)[1];
    if (kind === 'start') {
      if (!live() || p.renewing || p.cutoff || p.hidden) { p.dropped++; changed(); return; }
      p.sentHeld |= bit;
    } else {
      if (!(p.sentHeld & bit)) return;
      p.sentHeld &= ~bit;
      if (!live() || p.renewing) { p.pendingEnd |= bit; return; } // sent after reconnect/renewal so every start has its end
    }
    send(name + '_' + kind);
  }
  function send(action) {
    const g = link, c = p.client;
    const clientTick = p.lastSnap ? p.lastSnap.tick : 0; // the last authoritative tick; the server assigns the real one
    p.sent++;
    c.input(action, clientTick).then(() => { if (current(g)) { p.acked = c.state().lastAckedSeq; if (p.phase === 'retrying') set('running', ''); else changed(); } },
      (e) => { if (current(g)) failure(e, 'input'); });
  }
  function flushPendingEnds() {
    if (!p || !live() || p.renewing) return;
    const bits = p.pendingEnd; p.pendingEnd = 0;
    for (const [b, n] of BITS) if (bits & b) send(n + '_end');
  }
  function paidPress(id, bits) {
    if (!trusted || p.idsOf.has(id)) return;
    p.idsOf.set(id, bits);
    for (const [b] of BITS) if (bits & b) { const s = p.held.get(b); if (!s.size) edge(b, 'start'); s.add(id); }
  }
  function paidRelease(id) {
    const bits = p.idsOf.get(id); if (bits === undefined) return;
    p.idsOf.delete(id);
    for (const [b] of BITS) if (bits & b) { const s = p.held.get(b); s.delete(id); if (!s.size) edge(b, 'end'); }
  }
  function paidReleaseAll() { for (const id of [...p.idsOf.keys()]) paidRelease(id); }

  /** ControlState-compatible router handed to bindControls: practice gets its ControlState, paid gets edges. */
  const routed = {
    get held() { return controls.held; },
    press(id, bit) { if (mode === 'practice') return controls.press(id, bit); if (p) paidPress(id, bit); },
    release(id) { if (mode === 'practice') return controls.release(id); if (p) paidRelease(id); },
    releaseAll() { controls.releaseAll(); if (mode === 'paid' && p) paidReleaseAll(); },
  };

  // ---------- errors / recovery ----------
  function failure(e, where) {
    const code = e?.code || 'RUNTIME_ERROR';
    if (!p || p.phase === 'terminal' || p.phase === 'invalidated' || p.phase === 'ended') return;
    if (code === 'RUN_NOT_ACTIVE' && (p.phase === 'reconnecting' || p.renewing)) return;
    if (code === 'STALE_GENERATION' || code === 'RUNTIME_BAD_RESPONSE') { p.rejected++; return terminal('Runtime reply refused (' + code + ').'); }
    if (TERMINAL_CODES.has(code)) return terminal();
    if (AUTH_CODES.has(code)) { p.authLost = true; return set('auth-required', 'Sign-in expired or suspended: renew with the same wallet to keep controlling this run. The server run continues meanwhile.'); }
    if (TRANSPORT_CODES.has(code) || code === 'RUN_NOT_ACTIVE') return reconnect();
    if (RETRY_CODES.has(code)) {
      if (where === 'snapshot' && code !== 'RUNTIME_BEHIND') return; // the next poll is the retry
      return scheduleRetry();
    }
    p.message = 'Paid run: ' + reasonText(code); changed();
  }
  function scheduleRetry() {
    if (p.retryT) return;
    if (p.retries >= maxRetries) { p.retries = 0; return reconnect(); }
    p.retries++; set('retrying', 'Input not yet acknowledged by the server; retrying the same inputs.');
    const g = link;
    p.retryT = setTimer(() => {
      if (!current(g)) return; p.retryT = null;
      p.client.retry().then(() => { if (current(g)) { p.retries = 0; p.acked = p.client.state().lastAckedSeq; set('running', ''); flushPendingEnds(); } },
        (e) => { if (current(g)) failure(e, 'retry'); });
    }, retryMs);
  }
  function reconnect() {
    if (p.reconnecting || p.phase === 'terminal') return p.reconnecting;
    const g = link;
    if (p.retryT) { clearTimer(p.retryT); p.retryT = null; }
    set('reconnecting', 'Connection lost: reconnecting once. The server run keeps going; this is not a pause.');
    p.reconnecting = p.client.reconnect().then((r) => {
      if (!current(g)) return;
      p.reconnecting = null;
      if (p.client.state().status === 'terminal') return terminal();
      p.generation = p.client.generation; p.lastSnap = null; // tick order restarts at the new generation's first snapshot
      p.retries = 0; p.acked = p.client.state().lastAckedSeq;
      set('running', 'Reconnected (generation ' + p.generation + ').');
      if (r?.snapshot) applySnapshot(r.snapshot, g);
      flushPendingEnds(); poll();
    }, (e) => {
      if (!current(g)) return;
      p.reconnecting = null;
      terminal('Reconnect refused (' + reasonText(e?.code) + ').');
    });
    return p.reconnecting;
  }

  // ---------- snapshots ----------
  function applySnapshot(raw, g) {
    if (!current(g)) return false;
    const v = validRuntimeSnapshot(raw, { sessionId: p.sessionId, generation: p.client.generation, minTick: p.lastSnap ? p.lastSnap.tick : -1 });
    if (!v) { p.rejected++; changed(); return false; }
    const before = p.lastSnap;
    p.lastSnap = v; p.snapshots++;
    p.feed.push(v, mono()); p.pushedAt = mono();
    if (audio) { const w = worldOf(v.distanceMm); if (w != null) try { audio.updateWorld(w); } catch { /* audio */ } }
    if (before && v.alive && (v.livesLeft < before.livesLeft || (v.royalUsed && !before.royalUsed))) cue('revive', { livesLeft: v.livesLeft });
    if (!v.alive || TERMINAL_STATUS.has(v.status)) terminal();
    else changed();
    return true;
  }
  function poll() {
    if (!p || p.pollT) return;
    const g = link;
    p.pollT = setTimer(() => {
      if (!current(g)) return; p.pollT = null;
      if (!live() || p.renewing) { if (p.phase !== 'terminal' && p.phase !== 'invalidated' && p.phase !== 'ended') poll(); return; }
      checkCutoff();
      p.client.snapshot().then((s) => { if (current(g)) { applySnapshot(s, g); if (live()) poll(); } },
        (e) => { if (!current(g)) return; failure(e, 'snapshot'); if (live()) poll(); });
    }, snapshotMs);
  }
  function checkCutoff() {
    const c = p.client.state().cutoffAtMs;
    if (!p.cutoff && fin(c) && c > 0 && wall() >= c) {
      p.cutoff = true; paidReleaseAll();
      p.message = 'Entry cutoff reached: no further inputs are sent; the runtime seals this run.'; changed();
    }
  }

  // ---------- terminal / result ----------
  function terminal(message) {
    if (!p || p.phase === 'terminal' || p.phase === 'invalidated' || p.phase === 'ended') return;
    stopTimers(); paidReleaseAll(); p.pendingEnd = 0;
    set('terminal', message || 'Run over. Fetching the authoritative runtime result…');
    cue('death', { newBest: false });
    fetchResult(link, 0);
  }
  function fetchResult(g, attempt) {
    p.client.result().then((r) => {
      if (!current(g)) return;
      const v = resultView(r);
      if (!v) throw Object.assign(new Error(), { code: 'RUNTIME_BAD_RESPONSE' });
      if (v.state === 'active' || v.state === 'running' || v.state === 'disconnected') throw Object.assign(new Error(), { code: 'RESULT_PENDING' });
      p.result = v; p.message = v.text; changed();
    }).catch((e) => {
      if (!current(g)) return;
      if (attempt + 1 >= resultRetries) { p.message = 'Runtime result unavailable (' + reasonText(e?.code) + '). Nothing is shown until the server reports it.'; changed(); return; }
      p.message = 'Waiting for the runtime result…'; changed();
      p.resultT = setTimer(() => { if (current(g)) { p.resultT = null; fetchResult(g, attempt + 1); } }, retryMs * (attempt + 1));
    });
  }

  // ---------- lifecycle ----------
  async function beginPaid({ client, entryId, requestId, wallet, skinId = 0 }) {
    if (mode === 'paid' && p && p.phase !== 'terminal' && p.phase !== 'invalidated' && p.phase !== 'ended') throw Object.assign(new Error('paid run already owns the stage'), { code: 'RUN_ALREADY_BOUND' });
    // practice yields the stage: frozen, controls released, nothing recorded
    try { practice.pause('paid'); } catch { /* not running */ }
    controls.releaseAll();
    if (p) { stopTimers(); try { p.client.close(); } catch { /* old */ } }
    const g = ++link;
    mode = 'paid';
    p = { client, entryId, requestId, wallet: typeof wallet === 'string' ? wallet.toLowerCase() : null, feed: new Feed({ skinId }), phase: 'starting', message: 'Starting paid run on the server…',
      sessionId: null, generation: null, lastSnap: null, pushedAt: 0, held: new Map(BITS.map(([b]) => [b, new Set()])), idsOf: new Map(),
      sentHeld: 0, pendingEnd: 0, sent: 0, acked: 0, dropped: 0, rejected: 0, snapshots: 0, retries: 0, cutoff: false, hidden: false,
      renewing: false, authLost: false, reconnecting: null, result: null, pollT: null, retryT: null, resultT: null };
    changed();
    let r;
    try { r = await client.start({ entryId, requestId }); }
    catch (e) { if (current(g)) { set('failed', 'Paid run could not start: ' + reasonText(e?.code)); } throw e; }
    if (!current(g)) return null;
    if (client.state().status === 'terminal') { terminal(); return r; }
    p.sessionId = r.sessionId; p.generation = client.generation;
    cue('start', {});
    set('running', 'Paid run live. Inputs are timestamped by the server; the score is the server’s.');
    if (r.snapshot) applySnapshot(r.snapshot, g);
    poll();
    return r;
  }
  /** Wallet account/chain/disconnect: this page stops controlling the run. Late replies are discarded. */
  function invalidate(reason = 'WALLET_CHANGED') {
    if (mode !== 'paid' || !p) return false;
    if (p.phase === 'ended') return false;
    link++; stopTimers();
    try { p.client.close(); } catch { /* closed */ }
    p.idsOf.clear(); for (const s of p.held.values()) s.clear(); p.sentHeld = 0; p.pendingEnd = 0;
    p.phase = 'invalidated';
    p.message = 'Wallet changed or disconnected (' + String(reason).replace(/[^A-Z_]/g, '') + '): this page no longer controls the paid run. Runtime rules still apply on the server; nothing here grants a pause or a life.';
    changed();
    return true;
  }
  /** Same-wallet SIWE renewal: finish pending inputs, sign in again, re-auth this socket. */
  async function renew(signIn) {
    if (mode !== 'paid' || !p || !(live() || p.phase === 'auth-required')) return false;
    const g = link, c = p.client;
    p.renewing = true; changed();
    try {
      if (c.state().unacked && c.state().status === 'running') await c.retry().catch(() => {});
      if (!current(g)) return false;
      const who = await signIn();
      if (!current(g)) return false;
      if (!who || typeof who !== 'string' || who.toLowerCase() !== p.wallet) { invalidate('WALLET_CHANGED'); return false; }
      await c.reauth();
      if (!current(g)) return false;
      p.renewing = false; p.authLost = false;
      set('running', 'Sign-in renewed for the same wallet; the run, generation and Royal state are unchanged.');
      flushPendingEnds(); poll();
      return true;
    } catch (e) {
      if (!current(g)) return false;
      p.renewing = false; failure(e, 'renew'); return false;
    } finally { if (current(g) && p) p.renewing = false; }
  }
  function visibility(hidden) {
    if (mode === 'practice') { if (hidden) practice.pause('hidden'); return; }
    if (!p) return;
    p.hidden = !!hidden;
    if (hidden) { paidReleaseAll(); if (live()) { p.message = 'Tab hidden: the paid run keeps running on the server. Hiding is not a pause and grants no life.'; changed(); } return; }
    if (live() && p.client.state().status === 'disconnected') reconnect();
    else if (live()) { if (p.pollT) { clearTimer(p.pollT); p.pollT = null; } snapshotNow(); }
  }
  function snapshotNow() {
    const g = link;
    p.client.snapshot().then((s) => { if (current(g)) { applySnapshot(s, g); if (live()) poll(); } }, (e) => { if (current(g)) { failure(e, 'snapshot'); if (live()) poll(); } });
  }
  /** Explicit return to practice (only after the paid run is terminal, failed or invalidated). */
  function exitPaid() {
    if (mode !== 'paid') return false;
    if (p && (live() || p.phase === 'starting' || p.phase === 'reconnecting' || p.phase === 'auth-required')) return false;
    link++; stopTimers(); try { p?.client.close(); } catch { /* closed */ }
    if (p) p.phase = 'ended';
    mode = 'practice'; controls.releaseAll(); cue('menu', {});
    changed();
    return true;
  }

  // ---------- frame / actions from main.mjs ----------
  function frame(t) {
    if (mode === 'practice') {
      const ticks = practice.frame(t);
      return { owner: 'practice', ticks, view: practice.view(), phase: practice.phase };
    }
    practice.lastNow = t; // practice clock does not accrue time while paid owns the stage
    if (p && live()) checkCutoff();
    const alpha = p && p.pushedAt ? Math.min(1, Math.max(0, (t - p.pushedAt) / snapshotMs)) : 1;
    const view = p ? p.feed.view(alpha, t) : null;
    return { owner: 'paid', ticks: 0, view, phase: p && p.phase === 'terminal' ? 'dead' : (view && view.alive === false ? 'dead' : 'running') };
  }
  /** bindControls onAction. Paid: inputs are never consumed by practice; start/pause are not paid operations. */
  function onAction(action, nowMs) {
    if (mode === 'practice') {
      if (action === 'input') return practice.input(nowMs);
      if (action === 'start') return practice.primary(nowMs);
      if (action === 'pause') return practice.togglePause(nowMs);
      return undefined;
    }
    if (action === 'input') return false;
    if (action === 'pause' && p) { p.message = 'Paid runs cannot be paused; the server clock keeps running.'; changed(); }
    return undefined;
  }
  function primary(nowMs) { if (mode === 'practice') return practice.primary(nowMs); return exitPaid(); }
  function pauseButton() { if (mode === 'practice') return practice.pause('user'); onAction('pause'); return false; }
  /** Capture-phase hook: only trusted (user-agent generated) events can create paid input edges. */
  function noteEvent(e) { trusted = e?.isTrusted === true; queueMicrotask(() => { trusted = false; }); }

  function describe() {
    if (mode === 'practice') return Object.freeze({ owner: 'practice', phase: practice.phase });
    const c = p.client.state();
    return Object.freeze({ owner: 'paid', phase: p.phase, message: p.message, entryId: p.entryId, sessionId: p.sessionId, generation: c.generation,
      royal: p.lastSnap ? p.lastSnap.royal : c.royal, royalUsed: p.lastSnap ? p.lastSnap.royalUsed : false, livesLeft: p.lastSnap ? p.lastSnap.livesLeft : null,
      tick: p.lastSnap ? p.lastSnap.tick : null, distanceMm: p.lastSnap ? p.lastSnap.distanceMm : null, speedMmPerSec: p.lastSnap ? p.lastSnap.speedMmPerSec : null,
      transport: c.status, sent: p.sent, acked: c.lastAckedSeq, unacked: c.unacked, dropped: p.dropped, rejected: p.rejected, snapshots: p.snapshots,
      cutoff: p.cutoff, renewing: p.renewing, result: p.result });
  }
  function api() { return describe(); }
  return Object.freeze({ controls: routed, get mode() { return mode; }, describe, frame, onAction, primary, pauseButton, noteEvent,
    beginPaid, invalidate, renew, visibility, exitPaid, get paidWallet() { return p && mode === 'paid' ? p.wallet : null; } });
}
