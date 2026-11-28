// Opt-in audio. Nothing is fetched or played until the player turns sound on.
// Music: ../media/music/run.ogg (looped). SFX: ../media/sfx/cues.wav sliced by cues.json
// ({ "name": [startMs, endMs], ... }).

export const AUDIO_MEDIA = {
  music: '../../media/music/run.ogg',
  menuMusic: '../../media/music/menu.ogg',
  gameOverMusic: '../../media/music/game-over.ogg',
  jackpotMusic: '../../media/music/jackpot.ogg',
  sfx: '../../media/sfx/cues.wav',
  cues: '../../media/sfx/cues.json',
};
export const MUSIC_TRACKS = { run: 'music', menu: 'menuMusic', gameOver: 'gameOverMusic', jackpot: 'jackpotMusic' };

// Every event the session/runtime/UI can emit. check.mjs asserts each resolves to a cue in cues.json.
export const EVENTS = ['menu', 'start', 'jump', 'duck', 'landing', 'milestone', 'revive', 'death', 'best', 'pause', 'resume', 'countdown', 'click', 'purchase', 'royal', 'jackpot'];
export const BEST_AFTER_DEATH_MS = 120; // gap between the death cue ending and the best cue

// Event → candidate cue names, first one present in cues.json wins.
export const CUE_ALIASES = {
  start: ['start', 'go', 'ready'],
  jump: ['jump'],
  duck: ['duck', 'slide'],
  landing: ['landing', 'land'],
  revive: ['revive'],
  menu: ['menu'],
  countdown: ['countdown'],
  click: ['click'],
  purchase: ['purchase', 'unlock'],
  royal: ['royal'],
  jackpot: ['jackpot'],
  milestone: ['milestone', 'score', 'checkpoint', 'point'],
  death: ['death', 'die', 'hit', 'crash', 'gameover', 'game_over'],
  best: ['best', 'record', 'highscore', 'win'],
  pause: ['pause'],
  resume: ['resume', 'unpause'],
};

export function resolveCue(cues, event) {
  if (!cues) return null;
  for (const name of CUE_ALIASES[event] || [event]) {
    const r = cues[name];
    if (Array.isArray(r) && r.length >= 2 && r[1] > r[0] && r[0] >= 0) return { name, startMs: r[0], endMs: r[1] };
  }
  return null;
}

export class GameAudio {
  constructor(base, { reducedMotion = false } = {}) {
    this.base = base;
    this.enabled = false; // opt-in: sound off until the player turns it on
    this.muted = false;
    this.ctx = null;
    this.master = null;
    this.buffer = null;
    this.cues = null;
    this.music = null;
    this.track = null;
    this.loading = null;
    this.reducedMotion = reducedMotion;
    this.played = []; // recent cue log (names), for diagnostics/tests
  }

  url(k) { return new URL(AUDIO_MEDIA[k], this.base).href; }

  // Create/resume the AudioContext from a user gesture (browsers refuse earlier). Plays nothing.
  async unlock() {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!this.ctx && AC) {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 1;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx && this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
    return !!this.ctx && this.ctx.state !== 'suspended';
  }

  // First pointer/key/touch gesture unlocks the context (once). Returns a remover.
  attachGestureUnlock(target = globalThis) {
    const types = ['pointerdown', 'keydown', 'touchend'];
    const off = () => types.forEach((t) => target.removeEventListener(t, h, true));
    const h = () => { off(); this.unlock(); };
    types.forEach((t) => target.addEventListener(t, h, true));
    return off;
  }

  async enable() {
    this.enabled = true;
    await this.unlock();
    if (!this.music) this.setTrack('run');
    if (!this.loading) this.loading = this.loadSfx();
    return this.loading;
  }

  setTrack(name = 'run') {
    const key = MUSIC_TRACKS[name] || 'music';
    if (this.track === name && this.music) return;
    if (this.music) this.music.pause();
    this.track = name;
    this.music = new Audio(this.url(key));
    this.music.loop = name === 'run' || name === 'menu';
    this.music.volume = this.muted ? 0 : 0.45;
    this.music.preload = 'auto';
  }

  async loadSfx() {
    try {
      const [cuesRes, wavRes] = await Promise.all([fetch(this.url('cues')), fetch(this.url('sfx'))]);
      if (cuesRes.ok) this.cues = await cuesRes.json();
      if (wavRes.ok && this.ctx) this.buffer = await this.ctx.decodeAudioData(await wavRes.arrayBuffer());
    } catch { /* missing media: stay silent */ }
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master) this.master.gain.value = this.muted ? 0 : 1;
    if (this.music) this.music.volume = this.muted ? 0 : 0.45;
  }

  disable() {
    this.enabled = false;
    if (this.music) this.music.pause();
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
  }

  playMusic(track) {
    if (!this.enabled) return;
    if (track) this.setTrack(track);
    if (this.music) this.music.play().catch(() => {});
  }

  stopMusic(rewind = false) {
    if (!this.music) return;
    this.music.pause();
    if (rewind) this.music.currentTime = 0;
  }

  /**
   * Play a cue by event name. 'best' is always heard after 'death' (death ends, then best), also when
   * a caller only asks for 'best'; pass { solo: true } for the bare cue. Returns the scheduled cue names.
   */
  cue(event, { solo = false } = {}) {
    if (!this.enabled || !this.ctx || !this.buffer || this.muted) return [];
    const out = [];
    let when = this.ctx.currentTime;
    const seq = event === 'best' && !solo ? ['death', 'best'] : [event];
    for (const ev of seq) {
      const c = resolveCue(this.cues, ev);
      if (!c) continue;
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffer;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.8;
      src.connect(gain).connect(this.master || this.ctx.destination);
      const dur = (c.endMs - c.startMs) / 1000;
      src.start(when, c.startMs / 1000, dur);
      when += dur + BEST_AFTER_DEATH_MS / 1000;
      out.push(c.name);
      this.played.push(c.name);
      if (this.played.length > 64) this.played.shift();
    }
    return out;
  }

  /** Session/runtime event -> music + cues. death then best; landing/revive/menu hooks; reduced motion never silences audio. */
  onGameEvent(type, detail = {}) {
    if (type === 'start') { this.stopMusic(true); this.playMusic('run'); return this.cue('start'); }
    if (type === 'death') { this.stopMusic(); const r = this.cue(detail.newBest ? 'best' : 'death'); this.playMusic('gameOver'); return r; }
    if (type === 'pause') { this.stopMusic(); return this.cue('pause'); }
    if (type === 'resume') { this.playMusic('run'); return this.cue('resume'); }
    if (type === 'menu') { this.playMusic('menu'); return this.cue('menu'); }
    if (type === 'jackpot') { this.playMusic('jackpot'); return this.cue('jackpot'); }
    return this.cue(type);
  }
}

/** Events in the list with no usable cue in cues. Empty = full coverage. */
export function cueCoverage(cues, events = EVENTS) {
  return events.filter((e) => !resolveCue(cues, e));
}
