import fs from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { AbiCoder, getAddress } from 'ethers';
import solc from 'solc';
import { chainConfig } from './lib/network.mjs';
import { addons, savedAddon } from './lib/addons.mjs';

const {publicNetwork, deploymentFile, verificationFile}=chainConfig();
const apiKey=process.env.ETHERSCAN_API_KEY;
if(!apiKey) throw Error('Set ETHERSCAN_API_KEY in your local environment to submit verification.');
const deployment=JSON.parse(fs.readFileSync(deploymentFile,'utf8'));
if(deployment.chainId!==publicNetwork.chainId)throw Error('Saved deployment chain mismatch.');
const student=getAddress(deployment.students);
const credential=getAddress(deployment.credentials);
const source=fs.readFileSync(verificationFile,'utf8');
const {settings}=JSON.parse(source);
const compiler='v'+solc.version().split('.Emscripten')[0];
const endpoint='https://api.etherscan.io/v2/api';

async function request(action, fields, submit=false){
  const url=new URL(endpoint);
  url.search=new URLSearchParams({chainid:String(publicNetwork.chainId),module:'contract',action,apikey:apiKey});
  if(!submit)for(const [name,value] of Object.entries(fields)) url.searchParams.set(name,value);
  const response=await fetch(url,{
    method:submit?'POST':'GET',
    body:submit?new URLSearchParams(fields):undefined,
    signal:AbortSignal.timeout(20000)
  });
  if(!response.ok)throw Error('Etherscan returned HTTP '+response.status+'.');
  return await response.json();
}

function apiError(result){
  return String(result.result||result.message||'Unknown Etherscan error').replaceAll(apiKey,'[redacted]');
}

async function verify(name,contractaddress,constructorArguments){
  const contractPage=publicNetwork.explorerUrl+'/address/'+contractaddress+'#code';
  const submitted=await request('verifysourcecode',{
    contractaddress,sourceCode:source,contractname:name+'.sol:'+name,compilerversion:compiler,
    codeformat:'solidity-standard-json-input',optimizationUsed:settings.optimizer.enabled?'1':'0',
    runs:String(settings.optimizer.runs),constructorArguments,evmVersion:settings.evmVersion,licenseType:'3'
  },true);
  if(submitted.status!=='1'){
    if(/already verified/i.test(apiError(submitted))){
      console.log(name+' is already verified at '+contractPage);
      return;
    }
    throw Error(name+': '+apiError(submitted));
  }
  for(let attempt=0;attempt<24;attempt++){
    await delay(5000);
    const status=await request('checkverifystatus',{guid:submitted.result});
    if(status.status==='1'){
      console.log(name+' verified at '+contractPage);
      return;
    }
    if(!/pending|in queue/i.test(apiError(status)))throw Error(name+': '+apiError(status));
  }
  throw Error(name+' verification is still pending. Check '+contractPage);
}

try{
  await verify('StudentRegistry',student,'');
  await verify('CredentialRegistry',credential,AbiCoder.defaultAbiCoder().encode(['address'],[student]).slice(2));
  for(const addon of addons){
    const saved=savedAddon(addon,publicNetwork.chainId);
    if(saved)await verify(addon.name,getAddress(saved[addon.key]),AbiCoder.defaultAbiCoder().encode(['address'],[getAddress(saved.credentials)]).slice(2));
  }
}catch(error){
  console.error(error.message.replaceAll(apiKey,'[redacted]'));
  process.exitCode=1;
}

