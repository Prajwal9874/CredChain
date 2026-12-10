export async function switchWalletNetwork(wallet, network) {
  if (BigInt(await wallet.request({method:'eth_chainId'})) !== BigInt(network.chainId)) {
    try {
      await wallet.request({method:'wallet_switchEthereumChain',params:[{chainId:network.chainHex}]});
    } catch (error) {
      if (error.code !== 4902) throw error;
      throw Error('Enable '+network.name+' in MetaMask and try again.');
    }
  }
  if (BigInt(await wallet.request({method:'eth_chainId'})) !== BigInt(network.chainId)) {
    throw Error('Select '+network.name+' in MetaMask before continuing.');
  }
}
