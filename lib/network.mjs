const SEPOLIA = {
  chainId: 11155111,
  name: 'Sepolia',
  currencySymbol: 'ETH',
  explorerUrl: 'https://sepolia.etherscan.io',
  rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com'
};

function httpUrl(value, name) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol)) throw Error(name+' must use HTTP or HTTPS.');
  return url;
}

export function chainConfig(env=process.env) {
  const chainId = Number(env.CHAIN_ID || SEPOLIA.chainId);
  if (!Number.isSafeInteger(chainId) || chainId < 1) throw Error('CHAIN_ID must be a positive integer.');
  const sepolia = chainId === SEPOLIA.chainId;
  const rpc = env.RPC_URL || (sepolia && (env.SEPOLIA_RPC_URL || SEPOLIA.rpcUrl));
  const explorer = env.EXPLORER_URL || (sepolia && SEPOLIA.explorerUrl);
  if (!rpc || !explorer) throw Error('Set RPC_URL and EXPLORER_URL for the configured chain.');
  const explorerUrl = httpUrl(explorer, 'EXPLORER_URL');
  if (explorerUrl.username || explorerUrl.password || explorerUrl.search || explorerUrl.hash) {
    throw Error('EXPLORER_URL must be a public base URL without credentials, a query, or a fragment.');
  }
  return {
    rpcUrl: httpUrl(rpc, 'RPC_URL').href,
    publicNetwork: {
      chainId,
      chainHex: '0x'+chainId.toString(16),
      name: env.CHAIN_NAME || (sepolia ? SEPOLIA.name : 'EVM chain '+chainId),
      currencySymbol: env.CURRENCY_SYMBOL || (sepolia ? SEPOLIA.currencySymbol : 'native token'),
      currencyDecimals: 18,
      explorerUrl: explorerUrl.href.replace(/\/+$/, '')
    },
    deploymentFile: 'deployment.'+chainId+'.json',
    documentsFile: 'document-registry.'+chainId+'.json',
    verificationFile: 'verification-input.'+chainId+'.json'
  };
}
