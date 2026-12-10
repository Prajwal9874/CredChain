import http from 'node:http';
import fs from 'node:fs';
import { Contract, Interface, JsonRpcProvider } from 'ethers';
import { compile } from './lib/chain.mjs';

import { chainConfig } from './lib/network.mjs';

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
      return json(200,{artifacts,network:publicNetwork,deployment});
    }
    if(req.method!=='POST'||req.url!=='/save'||req.headers.origin!==origin)return json(404,{error:'Invalid request.'});
    let raw='';
    for await(const chunk of req){raw+=chunk;if(raw.length>1024)throw Error('Invalid request size.')}
    const hashes=JSON.parse(raw);
    if(![hashes.students,hashes.credentials].every(h=>typeof h==='string'&&/^0x[0-9a-f]{64}$/i.test(h)))throw Error('Two transaction hashes are required.');
    if((await provider.getNetwork()).chainId!==BigInt(publicNetwork.chainId))throw Error('RPC chain does not match '+publicNetwork.name+'.');
    async function validate(hash,creationData){
      const [tx,receipt]=await Promise.all([provider.getTransaction(hash),provider.getTransactionReceipt(hash)]);
      if(!receipt||receipt.status!==1||!receipt.contractAddress||tx?.to!==null||tx.data.toLowerCase()!==creationData.toLowerCase())throw Error('Could not verify the contract creation transaction. If the RPC has not indexed it yet, retry Save deployment.');
      return {address:receipt.contractAddress,owner:tx.from};
    }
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
server.listen(4395,'127.0.0.1',()=>console.log('Open '+origin+' in your MetaMask browser.'));

