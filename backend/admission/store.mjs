import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';

export class AdmissionStoreError extends Error {
  constructor(code) { super(code); this.name = 'AdmissionStoreError'; this.code = code; }
}
const fail = (code) => { throw new AdmissionStoreError(code); };
const hash = (value) => createHash('sha256').update(value).digest('hex');

export class AdmissionStore {
  #db; #clock;
  constructor(path, { clock = () => Math.floor(Date.now() / 1000) } = {}) {
    if (!path || path === ':memory:') fail('DURABLE_PATH_REQUIRED');
    this.#clock = clock;
    this.#db = new DatabaseSync(path);
    try {
      this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
      this.#tx(() => this.#initialize());
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }
  #initialize() {
    const legacy = this.#one("SELECT name FROM pragma_table_info('admission_quotes') WHERE name='seed_secret'");
    if (legacy) {
      if (this.#one('SELECT id FROM admission_quotes LIMIT 1')) fail('LEGACY_SEED_MIGRATION_REQUIRED');
      this.#db.exec('DROP TABLE admission_quotes; DROP TABLE admission_challenges;');
    }
    this.#db.exec(`
      CREATE TABLE IF NOT EXISTS admission_challenges(
        id TEXT PRIMARY KEY, nonce_hash TEXT NOT NULL, wallet TEXT NOT NULL, origin TEXT NOT NULL,
        client_hash TEXT NOT NULL, chain_id INTEGER NOT NULL, action INTEGER NOT NULL, sku INTEGER NOT NULL,
        issued_at INTEGER NOT NULL, expiry INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
        consumed INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS admission_challenges_expiry ON admission_challenges(expiry);
      CREATE TABLE IF NOT EXISTS admission_sessions(
        token_hash TEXT PRIMARY KEY, wallet TEXT NOT NULL, origin TEXT NOT NULL, chain_id INTEGER NOT NULL,
        action INTEGER NOT NULL, sku INTEGER NOT NULL, expiry INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS admission_sessions_expiry ON admission_sessions(expiry);
      CREATE TABLE IF NOT EXISTS admission_quotes(
        id TEXT PRIMARY KEY, scope_key TEXT NOT NULL, origin TEXT NOT NULL,
        wallet TEXT NOT NULL, action INTEGER NOT NULL, sku INTEGER NOT NULL, epoch TEXT NOT NULL,
        policy_hash TEXT NOT NULL, terms_hash TEXT NOT NULL, rules_hash TEXT NOT NULL,
        evidence_provider TEXT NOT NULL, evidence_reference TEXT NOT NULL, evidence_hash TEXT NOT NULL,
        evidence_expiry INTEGER NOT NULL, seed_commitment TEXT NOT NULL, seed_ciphertext TEXT NOT NULL,
        seed_key_ref TEXT NOT NULL, admission_json TEXT NOT NULL, digest TEXT UNIQUE, signature TEXT,
        state TEXT NOT NULL CHECK(state IN ('signing','signed','failed')),
        created_at INTEGER NOT NULL, expiry INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS admission_quotes_scope ON admission_quotes(scope_key, state, expiry);
      CREATE TABLE IF NOT EXISTS admission_uses(
        digest TEXT PRIMARY KEY, use_hash TEXT NOT NULL, used_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS admission_rate_windows(
        bucket TEXT PRIMARY KEY, used INTEGER NOT NULL, reset_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS admission_rate_expiry ON admission_rate_windows(reset_at);`);
  }
  close() { this.#db.close(); }
  #one(sql, ...values) { return this.#db.prepare(sql).get(...values); }
  #run(sql, ...values) { return this.#db.prepare(sql).run(...values); }
  #tx(fn) {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const value = fn();
      this.#db.exec('COMMIT');
      return value;
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }
  #prune(now) {
    this.#run('DELETE FROM admission_challenges WHERE expiry<=?', now);
    this.#run('DELETE FROM admission_sessions WHERE expiry<=?', now);
    this.#run('DELETE FROM admission_rate_windows WHERE reset_at<=?', now);
  }
  cleanup() { this.#tx(() => this.#prune(this.#clock())); }
  rateLimit(bucket, limit, windowSeconds, { prune = false } = {}) {
    this.#tx(() => {
      const now = this.#clock();
      if (prune) this.#run('DELETE FROM admission_rate_windows WHERE reset_at<=?', now);
      const old = this.#one('SELECT used, reset_at FROM admission_rate_windows WHERE bucket=?', bucket);
      if (!old || old.reset_at <= now) {
        this.#run('INSERT OR REPLACE INTO admission_rate_windows VALUES (?,?,?)', bucket, 1, now + windowSeconds);
      } else {
        if (old.used >= limit) fail('RATE_LIMITED');
        this.#run('UPDATE admission_rate_windows SET used=used+1 WHERE bucket=?', bucket);
      }
    });
  }
  createChallenge(c, clientHash, capacity) {
    this.#tx(() => {
      const now = this.#clock();
      this.#run('DELETE FROM admission_challenges WHERE expiry<=?', now);
      if (c.expiry <= now) fail('CHALLENGE_EXPIRED');
      if (this.#one('SELECT COUNT(*) AS total FROM admission_challenges').total >= capacity) fail('CHALLENGE_CAPACITY');
      this.#run(`INSERT INTO admission_challenges
        (id,nonce_hash,wallet,origin,client_hash,chain_id,action,sku,issued_at,expiry)
        VALUES (?,?,?,?,?,?,?,?,?,?)`, c.id, hash(c.nonce), c.wallet, c.origin, clientHash, c.chainId,
        c.action, c.sku, c.issuedAt, c.expiry);
    });
  }
  #checkedChallenge({ id, nonce, origin, clientHash, chainId }) {
    const c = this.#one('SELECT * FROM admission_challenges WHERE id=?', id);
    if (!c) fail('CHALLENGE_NOT_FOUND');
    if (c.expiry <= this.#clock()) fail('CHALLENGE_EXPIRED');
    if (c.nonce_hash !== hash(nonce) || c.origin !== origin || c.client_hash !== clientHash || c.chain_id !== chainId) fail('CHALLENGE_MISMATCH');
    if (c.consumed) fail('CHALLENGE_REPLAY');
    return c;
  }
  checkChallenge(proof) { return this.#checkedChallenge(proof); }
  claimAttempt(proof, attemptLimit) {
    return this.#tx(() => {
      const c = this.#checkedChallenge(proof);
      if (c.attempts >= attemptLimit) fail('CHALLENGE_ATTEMPTS_EXHAUSTED');
      this.#run('UPDATE admission_challenges SET attempts=attempts+1 WHERE id=?', c.id);
      return c;
    });
  }
  createSession(proof, token, expiry, capacity) {
    this.#tx(() => {
      const c = this.#checkedChallenge(proof);
      const now = this.#clock();
      if (expiry <= now) fail('SESSION_EXPIRED');
      this.#run('DELETE FROM admission_sessions WHERE expiry<=?', now);
      if (this.#one('SELECT COUNT(*) AS total FROM admission_sessions').total >= capacity) fail('SESSION_CAPACITY');
      this.#run('INSERT INTO admission_sessions VALUES (?,?,?,?,?,?,?)',
        hash(token), c.wallet, c.origin, c.chain_id, c.action, c.sku, expiry);
      this.#run('UPDATE admission_challenges SET consumed=1 WHERE id=?', c.id);
    });
  }
  session(token) {
    return this.#one('SELECT * FROM admission_sessions WHERE token_hash=? AND expiry>?', hash(token), this.#clock());
  }
  /** One outstanding signed or signing quote per wallet/action/SKU/epoch across processes. */
  reserveQuote(scopeKey, quote) {
    return this.#tx(() => {
      const now = this.#clock();
      if (quote.expiry <= now) fail('ADMISSION_EXPIRED');
      const current = this.#one(`SELECT q.* FROM admission_quotes q WHERE scope_key=?
        AND state IN ('signing','signed') AND expiry>?
        AND NOT EXISTS (SELECT 1 FROM admission_uses u WHERE u.digest=q.digest)
        ORDER BY created_at DESC LIMIT 1`, scopeKey, now);
      if (current) return { created: false, row: current };
      this.#run(`INSERT INTO admission_quotes VALUES
        (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,NULL,'signing',?,?)`, quote.id, scopeKey, quote.origin,
        quote.wallet, quote.action, quote.sku, quote.epoch, quote.policyHash, quote.termsHash, quote.rulesHash,
        quote.evidenceProvider, quote.evidenceReference, quote.evidenceHash, quote.evidenceExpiry,
        quote.seedCommitment, quote.seedCiphertext, quote.seedKeyRef, quote.admissionJson, now, quote.expiry);
      return { created: true, row: this.#one('SELECT * FROM admission_quotes WHERE id=?', quote.id) };
    });
  }
  completeQuote(id, digest, signature) {
    return this.#tx(() => {
      const result = this.#run(`UPDATE admission_quotes SET digest=?,signature=?,state='signed'
        WHERE id=? AND state='signing' AND expiry>?`, digest, signature, id, this.#clock());
      if (!result.changes) fail('ADMISSION_EXPIRED');
      return this.#one('SELECT * FROM admission_quotes WHERE id=?', id);
    });
  }
  failQuote(id) { this.#run("UPDATE admission_quotes SET state='failed' WHERE id=? AND state='signing'", id); }
  quoteByDigest(digest) {
    return this.#one("SELECT * FROM admission_quotes WHERE digest=? AND state='signed'", digest);
  }
  wasUsed(digest) { return !!this.#one('SELECT digest FROM admission_uses WHERE digest=?', digest); }
  recordUse(digest, useEvidence) {
    return this.#tx(() => {
      if (!this.quoteByDigest(digest)) fail('ADMISSION_NOT_ISSUED');
      const useHash = hash(useEvidence);
      const old = this.#one('SELECT * FROM admission_uses WHERE digest=?', digest);
      if (old) {
        if (old.use_hash !== useHash) fail('ADMISSION_USED');
        return { duplicate: true, usedAt: old.used_at };
      }
      const usedAt = this.#clock();
      this.#run('INSERT INTO admission_uses VALUES (?,?,?)', digest, useHash, usedAt);
      return { duplicate: false, usedAt };
    });
  }
}
