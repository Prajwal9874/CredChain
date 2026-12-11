import http from 'node:http';
import fs from 'node:fs';
import { Contract, Interface, JsonRpcProvider, ZeroHash, getAddress } from 'ethers';
import { compile } from './lib/chain.mjs';

import { chainConfig } from './lib/network.mjs';
import { addons, addonFile, savedAddon } from './lib/addons.mjs';

const {rpcUrl,publicNetwork,verificationFile,deploymentFile:saved}=chainConfig();
const {artifacts,input}=compile();
const provider=new JsonRpcProvider(rpcUrl);
const host='127.0.0.1:4395';
const origin='http://'+host;
const assets={'/':'desktop/deploy.html','/deploy.js':'desktop/deploy-browser.js','/wallet-network.js':'public/wallet-network.js','/ethers.js':'node_modules/ethers/dist/ethers.min.js'};
const server=http.createServer(async(req,res)=>{
  const json=(code,body)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body))};
  try{
    if(req.headers.host!==host)return json(403,{error:'Unexpected host.'});
    if(req.method==='GET' && Object.hasOwn(assets,req.url)){
      res.writeHead(200,{'Content-Type':req.url==='/'?'text/html; charset=utf-8':'text/javascript','Cache-Control':'no-store'});
      return res.end(fs.readFileSync(assets[req.url]));
    }
    if(req.method==='GET' && req.url==='/artifacts'){
      const deployment=fs.existsSync(saved)?JSON.parse(fs.readFileSync(saved,'utf8')):null;
      const extras=addons.map(addon=>({name:addon.name,key:addon.key,label:addon.label,env:addon.env,saved:savedAddon(addon,publicNetwork.chainId)}));
      return json(200,{artifacts,network:publicNetwork,deployment,registry:credentialRegistry(deployment),addons:extras});
    }
    if(req.method!=='POST'||!['/save','/save-addon'].includes(req.url)||req.headers.origin!==origin)return json(404,{error:'Invalid request.'});
    let raw='';
    for await(const chunk of req){raw+=chunk;if(raw.length>1024)throw Error('Invalid request size.')}
    const hashes=JSON.parse(raw);
    if(req.url==='/save-addon')return json(200,await saveAddon(hashes.name,hashes.transaction));
    if(![hashes.students,hashes.credentials].every(h=>typeof h==='string'&&/^0x[0-9a-f]{64}$/i.test(h)))throw Error('Two transaction hashes are required.');
    if((await provider.getNetwork()).chainId!==BigInt(publicNetwork.chainId))throw Error('RPC chain does not match '+publicNetwork.name+'.');
    const student=await validate(hashes.students,artifacts.StudentRegistry.bytecode);
    const constructorArgs=new Interface(artifacts.CredentialRegistry.abi).encodeDeploy([student.address]);
    const credential=await validate(hashes.credentials,artifacts.CredentialRegistry.bytecode+constructorArgs.slice(2));
    const registry=new Contract(credential.address,artifacts.CredentialRegistry.abi,provider);
    if(credential.owner!==student.owner||await registry.students()!==student.address)throw Error('Registries must be deployed by the same wallet and linked to each other.');
    const deployment={chainId:publicNetwork.chainId,students:student.address,credentials:credential.address,transactions:hashes};
    fs.writeFileSync(verificationFile,JSON.stringify(input));
    fs.writeFileSync(saved,JSON.stringify(deployment,null,2),{flag:'wx'});
    json(200,deployment);
  }catch(e){json(400,{error:e.shortMessage||e.message})}
});
async function validate(hash,creationData){
  const [tx,receipt]=await Promise.all([provider.getTransaction(hash),provider.getTransactionReceipt(hash)]);
  if(!receipt||receipt.status!==1||!receipt.contractAddress||tx?.to!==null||tx.data.toLowerCase()!==creationData.toLowerCase())throw Error('Could not verify the contract creation transaction. If the RPC has not indexed it yet, retry Save deployment.');
  return {address:receipt.contractAddress,owner:tx.from};
}
// The existing CredentialRegistry, from the saved deployment or the live app's environment.
function credentialRegistry(deployment){
  const address=deployment?.credentials||process.env.CREDENTIAL_REGISTRY_ADDRESS;
  return address?getAddress(address):null;
}
// Add-on contracts link to the existing CredentialRegistry, so existing records are kept.
async function saveAddon(name,hash){
  const addon=addons.find(a=>a.name===name);
  if(!addon)throw Error('Unknown add-on contract.');
  if(typeof hash!=='string'||!/^0x[0-9a-f]{64}$/i.test(hash))throw Error('A transaction hash is required.');
  const file=addonFile(addon,publicNetwork.chainId);
  if(fs.existsSync(file))throw Error('A '+name+' is already saved in '+file+'.');
  const deployment=fs.existsSync(saved)?JSON.parse(fs.readFileSync(saved,'utf8')):null;
  const registry=credentialRegistry(deployment);
  if(!registry)throw Error('Set CREDENTIAL_REGISTRY_ADDRESS or keep '+saved+' to link the '+name+'.');
  if((await provider.getNetwork()).chainId!==BigInt(publicNetwork.chainId))throw Error('RPC chain does not match '+publicNetwork.name+'.');
  const constructorArgs=new Interface(artifacts[name].abi).encodeDeploy([registry]);
  const contract=await validate(hash,artifacts[name].bytecode+constructorArgs.slice(2));
  const credentials=new Contract(registry,artifacts.CredentialRegistry.abi,provider);
  if(!await credentials.hasRole(ZeroHash,contract.owner))throw Error('Deploy the '+name+' from the CredentialRegistry administrator wallet.');
  const result={chainId:publicNetwork.chainId,credentials:registry,[addon.key]:contract.address,transaction:hash};
  fs.writeFileSync(verificationFile,JSON.stringify(input));
  fs.writeFileSync(file,JSON.stringify(result,null,2),{flag:'wx'});
  return result;
}
server.listen(4395,'127.0.0.1',()=>console.log('Open '+origin+' in your MetaMask browser.'));

