import { ZeroHash } from 'ethers';
// Locate historical issuance without scanning the entire chain for logs.
export async function issuanceEvidence(registry,digest,transactionHash) {
  const provider=registry.runner;
  const event=registry.interface.getEvent('Issued');
  const topics=registry.interface.encodeFilterTopics(event,[digest]);
  const matches=log=>log.address.toLowerCase()===registry.target.toLowerCase()
    && log.topics[0]===topics[0] && log.topics[1]===digest;

  if(transactionHash){
    const receipt=await provider.getTransactionReceipt(transactionHash);
    const log=receipt?.logs.find(matches);
    if(log)return evidence(log);
  }

  const record=await registry.records(digest);
  if(!record.issuedAt)return null;
  const timestamp=Number(record.issuedAt);
  const latest=await provider.getBlock('latest');
  async function lowerBound(target){
    let low=0,high=latest.number+1;
    while(low<high){
      const mid=Math.floor((low+high)/2);
      const block=await provider.getBlock(mid);
      if(!block)throw Error('Block history is temporarily unavailable.');
      if(block.timestamp<target)low=mid+1;
      else high=mid;
    }
    return low;
  }
  const [fromBlock,nextBlock]=await Promise.all([lowerBound(timestamp),lowerBound(timestamp+1)]);
  if(fromBlock>=nextBlock)return null;
  const logs=await provider.getLogs({address:registry.target,topics,fromBlock,toBlock:nextBlock-1});
  const log=logs.find(matches);
  return log?evidence(log):null;
}
// A document records its block number, so its transaction is found within one block.
export async function documentEvidence(documents,digest){
  const stored=await documents.documents(digest);
  if(stored.sha256Hash===ZeroHash)return null;
  const blockNumber=Number(stored.blockNumber);
  const event=documents.interface.getEvent('DocumentAttached');
  const topics=documents.interface.encodeFilterTopics(event,[digest]);
  const logs=await documents.runner.getLogs({address:documents.target,topics,fromBlock:blockNumber,toBlock:blockNumber});
  const log=logs.find(log=>log.topics[1]===digest);
  return {sha256Hash:stored.sha256Hash,blockNumber,...(log?evidence(log):{})};
}
function evidence(log){
  return {blockNumber:log.blockNumber,blockHash:log.blockHash,transactionHash:log.transactionHash};
}

