import { ZeroAddress } from 'ethers';

// Issuing saves the private proof as a draft before the transaction is sent. A draft whose
// credential never reaches the chain, because the issuer cancelled or the transaction failed,
// is deleted after a grace period. Issued drafts are marked confirmed so they are not checked again.
// The grace period is long because the draft is the only server copy of the credential's details:
// a retry within it reuses the same draft, and a retry after it simply saves the draft again.
export async function cleanupDrafts({ store, credentials, graceMs = 7 * 24 * 3600000, now = Date.now() }) {
  const result = { confirmed: 0, removed: 0 };
  const stale = await store.unconfirmedProofs(new Date(now - graceMs).toISOString());
  for (const { digest } of stale || []) {
    const record = await credentials.records(digest);
    if (record.issuer !== ZeroAddress) { await store.markProofConfirmed(digest); result.confirmed++; continue; }
    await store.dropProof(digest);
    result.removed++;
  }
  return result;
}
