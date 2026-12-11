import { Wallet, parseEther, formatEther } from 'ethers';

// Gas a typical issue() and attachDocument() use, rounded up; only for showing roughly how many
// credentials a balance covers.
export const issueGas=160000n, attachGas=90000n;

// Test networks only: a key that pays real money must never be loaded by accident.
const testnets=new Set([11155111,17000,31337,1337]);

// Builds the wallet that gives newly approved issuers test ETH for fees, or null when it is not configured.
export function fundingWallet(env,provider,chainId){
  const key=env.FUNDING_PRIVATE_KEY;
  if(!key)return null;
  if(!testnets.has(Number(chainId)))throw Error('FUNDING_PRIVATE_KEY is only allowed on test networks.');
  return new Wallet(key,provider);
}

export function grantAmount(env){
  const amount=parseEther(env.ISSUER_GRANT_ETH||'0.05');
  if(amount<=0n||amount>parseEther('1'))throw Error('ISSUER_GRANT_ETH must be above 0 and at most 1.');
  return amount;
}

// Sends the grant unless the issuer already holds half of it, so a repeated approval does not pay twice.
export async function fundIssuer({funder,wallet,amount}){
  if(!funder)return null;
  const provider=funder.provider;
  const [held,available]=await Promise.all([provider.getBalance(wallet),provider.getBalance(funder.address)]);
  if(held*2n>=amount)return {skipped:'The issuer already has test ETH for fees.'};
  if(available<amount)return {skipped:'The funding wallet is out of test ETH.'};
  const tx=await funder.sendTransaction({to:wallet,value:amount});
  return {transactionHash:tx.hash,amount:formatEther(amount)};
}

// What the issuer's balance covers, in wei, for the setup checklist.
export async function feeOutlook(provider,wallet){
  const [balance,fees]=await Promise.all([provider.getBalance(wallet),provider.getFeeData()]);
  const price=fees.maxFeePerGas??fees.gasPrice??0n;
  return {balance:balance.toString(),perCredential:(price*issueGas).toString(),perAttachment:(price*attachGas).toString()};
}
