import fs from 'node:fs';
import { getAddress } from 'ethers';

// Optional contracts deployed after the main registries and linked to the CredentialRegistry.
// Each one is enabled by its environment variable or by the file the deploy page saves.
export const addons = [
  { name: 'DocumentRegistry', key: 'documents', env: 'DOCUMENT_REGISTRY_ADDRESS', file: 'document-registry', label: 'Certificate PDFs' },
  { name: 'RevocationRegistry', key: 'revocations', env: 'REVOCATION_REGISTRY_ADDRESS', file: 'revocation-registry', label: 'Credential revocation' }
];

export const addonFile = (addon, chainId) => addon.file + '.' + chainId + '.json';

export function savedAddon(addon, chainId) {
  const file = addonFile(addon, chainId);
  if (!fs.existsSync(file)) return null;
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (saved.chainId !== chainId) throw Error('Saved ' + addon.name + ' chain mismatch.');
  return saved;
}

export function addonAddress(addon, chainId, env = process.env) {
  if (env[addon.env]) return getAddress(env[addon.env]);
  const saved = savedAddon(addon, chainId);
  return saved ? getAddress(saved[addon.key]) : null;
}
