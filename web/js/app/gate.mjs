// Paid-path gate shared by every paid control. Enabled only when the wallet is on chain 1 AND
// paidReadiness() (verified deployment + server security/infrastructure/legal gates) says paid:true.
// The UI disables controls from this; the services (api.assertPaidOpen, purchase flow) enforce it again.
export const REASON_TEXT = Object.freeze({
  API_NOT_CONFIGURED: 'Game API not connected (no API origin published for this site).',
  WALLET_NOT_CONNECTED: 'Wallet not connected.',
  WRONG_CHAIN: 'Wallet is not on Ethereum mainnet (chain 1).',
  DEPLOYMENT_MISSING: 'Contracts not deployed / deployment not published.',
  DEPLOYMENT_INVALID: 'Published deployment failed verification.',
  PAID_DISABLED: 'Paid play disabled by the server gates.',
  UNAVAILABLE: 'Game API unreachable.',
  SWAP_POLICY_MISSING: 'Swap not enabled: no published swap policy.',
  SWAP_DISABLED: 'Swap disabled by operator policy.',
  APPROVAL_MISSING: 'Swap legal/eligibility approval not published.',
  ELIGIBILITY_CHECK_MISSING: 'Swap eligibility check not connected.',
  NOT_ELIGIBLE: 'This wallet is not eligible.',
});
export const reasonText = (r) => { const c = typeof r === 'string' ? r : r?.code; return REASON_TEXT[c] || ('Not available: ' + String(c || 'unknown').replace(/[^A-Z0-9_]/gi, '')); };

export function paidGate({ apiConfigured, walletStatus, readiness }) {
  const reasons = [];
  if (!apiConfigured) reasons.push('API_NOT_CONFIGURED');
  if (walletStatus !== 'connected') reasons.push(walletStatus === 'wrong-chain' ? 'WRONG_CHAIN' : 'WALLET_NOT_CONNECTED');
  if (!readiness) { if (apiConfigured && walletStatus === 'connected') reasons.push('PAID_DISABLED'); }
  else if (readiness.paid !== true) for (const r of readiness.reasons || []) reasons.push(r.code || String(r));
  const uniq = [...new Set(reasons)];
  return Object.freeze({ enabled: uniq.length === 0 && readiness?.paid === true, reasons: Object.freeze(uniq) });
}
