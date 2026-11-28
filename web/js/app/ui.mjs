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
  records, achievements, session, now = () => Date.now() } = {}) {
  const $ = (id) => doc.getElementById(id);
  const cfg = readSiteConfig(doc);
  const api = cfg.apiBase ? createApiClient({ base: cfg.apiBase, origin: win.location?.origin, fetch }) : null;
  const proj = createProjectionClient({ base: cfg.apiBase, fetch });
  const live = $('app-live');
  const say = (msg) => { if (live && live.textContent !== msg) live.textContent = msg; };
  const st = { wallet: null, readiness: null, deployment: null, inventory: null, gate: null, busy: false, paid: null };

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
    wallet = createWalletSession({ registry, onState: (s) => { st.wallet = s; st.readiness = null; st.inventory = null; api?.forget(); refreshGate(); } });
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

  async function refreshGate() {
    const ws = st.wallet?.status || 'idle';
    $('wallet-state').textContent = ws === 'connected' ? 'Connected ' + short(st.wallet.account) + ' · Ethereum mainnet'
      : ws === 'wrong-chain' ? 'Connected ' + short(st.wallet.account) + ' · wrong network' : 'Wallet: ' + NOT_CONNECTED;
    $('wallet-switch').hidden = ws !== 'wrong-chain';
    $('wallet-disconnect').hidden = !(ws === 'connected' || ws === 'wrong-chain');
    applyGate();
    if (ws === 'connected' && api && !st.readiness) {
      let deploymentConfig = null;
      try { if (!cfg.deploymentUrl) throw Object.assign(new Error(), { code: 'DEPLOYMENT_MISSING' }); deploymentConfig = await loadDeploymentConfig(cfg.deploymentUrl, { fetch }); }
      catch (e) { st.readiness = { paid: false, reasons: [{ code: e.code || 'DEPLOYMENT_MISSING' }] }; applyGate(); return; }
      st.readiness = await paidReadiness({ walletSession: wallet, api, deploymentConfig });
      st.deployment = st.readiness.deployment;
      if (st.deployment) {
        try { st.inventory = await contractReads(createReader(wallet.request), st.deployment).inventory(st.wallet.account, 'finalized'); } catch { st.inventory = null; }
      }
      applyGate(); renderShop();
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
  function equip(id) { if (session && ownedView(st.inventory).owned.has(id)) { session.skinId = id; say('Equipped ' + SKINS[id].name + ' (cosmetic).'); renderShop(); } }
  $('equip-classic').addEventListener('click', () => equip(0));

  function makeFlow() {
    return createPurchaseFlow({ wallet, reader: createReader(wallet.request), deployment: st.deployment, api,
      confirm: (req) => Promise.resolve(win.confirm(req.kind === 'approve' ? 'Approve exactly the purchase price (never unlimited) to the PEPE RUN contract?' : 'Confirm purchase? ' + DISCLOSURES.split)),
      onStep: (s) => say('Purchase: ' + s.step) });
  }
  async function buy(action, sku) {
    if (!st.gate?.enabled || st.busy) { say('Paid play unavailable.'); return null; }
    st.busy = true; applyGate();
    try {
      const signedIn = await api.signIn({ walletSession: wallet, action, sku, confirm: (r) => Promise.resolve(win.confirm('Sign in with Ethereum?\n\n' + r.message)) });
      if (!signedIn) throw Object.assign(new Error(), { code: 'CANCELLED' });
      const r = await makeFlow().buy({ action, sku });
      say('Purchase finalized.'); st.readiness = null; await refreshGate(); return r;
    } catch (e) { say('Purchase stopped: ' + reasonText(e.code)); return null; }
    finally { st.busy = false; applyGate(); }
  }
  $('buy-royal').addEventListener('click', () => buy(ACTION.ROYAL, SKU_ROYAL));
  $('buy-entry').addEventListener('click', async () => {
    const r = await buy(ACTION.ENTRY, 0);
    if (!r || r.status !== 'finalized') return;
    try {
      st.paid = createPaidRunClient({ api, onState: (s) => { $('paid-run').textContent = 'Paid run: ' + (s.status || s.phase || 'connecting'); } });
      await st.paid.start({ entryId: r.entryId, requestId: String(now()) });
      say('Paid run started on the server. Inputs are timestamped by the server.');
    } catch (e) { say('Paid run could not start: ' + reasonText(e.code)); }
  });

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
  return Object.freeze({ state: st, refresh: () => { renderAchievements(); }, buy, close: () => { if (timer) win.clearInterval(timer); registry?.close(); } });
}
