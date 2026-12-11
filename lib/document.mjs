import { createHash } from 'node:crypto';

export const maxDocumentBytes = 2 * 1024 * 1024;
export const documentBucket = 'credchain-documents';
const sha256Pattern = /^0x[0-9a-f]{64}$/;

// Checks an uploaded certificate and returns its 0x-prefixed SHA-256 hash.
export function pdfHash(bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw Error('Choose a PDF file.');
  if (bytes.length > maxDocumentBytes) throw Error('Choose a PDF under 2 MB.');
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') throw Error('The certificate must be a PDF file.');
  return '0x' + createHash('sha256').update(bytes).digest('hex');
}

export function isSha256(value) {
  return typeof value === 'string' && sha256Pattern.test(value);
}

// Stores PDFs in a private Supabase Storage bucket, named by their SHA-256 hash.
export function documentStore(env = process.env) {
  const object = hash => {
    if (!isSha256(hash)) throw Error('Invalid document hash.');
    return env.SUPABASE_URL + '/storage/v1/object/' + documentBucket + '/' + hash.slice(2) + '.pdf';
  };
  const headers = extra => ({ apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY, ...extra });
  return {
    async put(hash, bytes) {
      // The name is the content hash, so overwriting can only rewrite identical bytes.
      const response = await fetch(object(hash), { method: 'POST', headers: headers({ 'Content-Type': 'application/pdf', 'x-upsert': 'true' }), body: bytes });
      if (!response.ok) throw Error('Document storage is unavailable. Check the credchain-documents bucket.');
    },
    async get(hash) {
      const response = await fetch(object(hash), { headers: headers() });
      if (response.status === 400 || response.status === 404) return null;
      if (!response.ok) throw Error('Document storage is unavailable.');
      const bytes = Buffer.from(await response.arrayBuffer());
      return pdfHash(bytes) === hash ? bytes : null;
    },
    async remove(hash) {
      if (!isSha256(hash)) throw Error('Invalid document hash.');
      const response = await fetch(env.SUPABASE_URL + '/storage/v1/object/' + documentBucket, { method: 'DELETE', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ prefixes: [hash.slice(2) + '.pdf'] }) });
      if (!response.ok) throw Error('Document storage is unavailable.');
    }
  };
}

// PDFs are uploaded before their hash is attached on-chain. Uploads that were never attached,
// because the issuer cancelled or the transaction failed, are removed after a grace period.
export async function cleanupDocuments({ store, pdfStore, documents, graceMs = 24 * 3600000, now = Date.now() }) {
  const result = { kept: 0, removed: 0 };
  const stale = await store.unattachedDocuments(new Date(now - graceMs).toISOString());
  for (const { sha256, digest } of stale || []) {
    const onChain = (await documents.documents(digest)).sha256Hash.toLowerCase();
    if (onChain === sha256) { await store.markAttached(sha256, digest); result.kept++; continue; }
    await store.dropDocument(sha256, digest);
    // The same file may have been uploaded for another credential; keep it while any upload remains.
    if (!(await store.documentUses(sha256)).length) await pdfStore.remove(sha256);
    result.removed++;
  }
  return result;
}
