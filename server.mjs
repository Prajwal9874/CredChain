import http from 'node:http';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { ZeroHash, getAddress, verifyMessage, id } from 'ethers';
import { issuanceEvidence } from './lib/evidence.mjs';
import { verifyEmail } from './lib/identity.mjs';
import { canonical } from './public/proof.js';
import { role as issuerRole } from './lib/chain.mjs';
import { chainConfig } from './lib/network.mjs';
import { startRuntime } from './lib/runtime.mjs';

const {live,evm,wallets,store,students,credentials,artifacts,config}=await startRuntime();
const port=Number(process.env.PORT||4387);
const origin=new URL(process.env.APP_ORIGIN||process.env.RENDER_EXTERNAL_URL||'http://127.0.0.1:'+port).origin;
if(!live && !config.preview && new URL(origin).hostname!=='127.0.0.1') throw Error('Local demo sign-in requires a loopback origin.');
async function isAdministrator(wallet) {
  const roles=await Promise.all([students.hasRole(ZeroHash,wallet), credentials.hasRole(ZeroHash,wallet)]);
  return roles.every(Boolean);
}
const challenges=new Map(), sessions=new Map();
const expires=()=>Date.now()+300000;
setInterval(()=>{for(const map of [challenges,sessions]) for(const [key,v] of map) if(v.exp<Date.now()) map.delete(key)},60000).unref();
const textField=(value,max)=>{if(typeof value!=='string'||!value.trim()||value.length>max) throw Error('Check the required fields and their lengths.');return value.trim()};
const files={'/':'public/index.html','/app.js':'public/app.js','/style.css':'public/style.css','/proof.js':'public/proof.js','/ethers.js':'node_modules/ethers/dist/ethers.min.js'};
for (const file of ['manifest.webmanifest','icon-192.png','icon-512.png','sw.js','offline.html','edition.css','experience.js','batch.js','transcript.js','wallet-network.js','atlas.css','atrium.jpg']) files['/'+file]='public/'+file;
const setupNetwork=config.preview?chainConfig().publicNetwork:null;
if(setupNetwork){
  files['/setup/']='desktop/deploy.html';
  files['/setup/deploy.js']='desktop/deploy-browser.js';
}
const mime={jpg:'image/jpeg',css:'text/css',js:'text/javascript',webmanifest:'application/manifest+json',png:'image/png',html:'text/html; charset=utf-8'};
const server=http.createServer(async(req,res)=>{
 try {
  if(req.method==='GET' && req.url==='/healthz'){
    res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'});
    return res.end('ok');
  }
  if(req.headers.host!==new URL(origin).host) throw Error('Unexpected host.');
  const url=new URL(req.url,origin), path=url.pathname;
  const json=(value)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value))};
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  if(req.method==='GET' && Object.hasOwn(files,path)){
    res.setHeader('Content-Type',mime[files[path].split('.').pop()]);
    res.end(fs.readFileSync(files[path]));return;
  }
  if(req.method==='GET' && path==='/setup' && setupNetwork){
    res.writeHead(308,{Location:'/setup/'+url.search});return res.end();
  }
  if(req.method==='GET' && path==='/setup/artifacts' && setupNetwork){
    return json({artifacts,network:setupNetwork,deployment:null,hosted:true});
  }
  if(req.method==='GET' && path==='/api/config') return json(config);
  if(req.method!=='POST'||req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/json')) throw Error('Use the CredChain application origin.');
  let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>65000)throw Error('Request too large.')}
  const b=JSON.parse(raw||'{}');
  const token=req.headers.authorization?.replace(/^Bearer /,'');
  const session=sessions.get(token);
  const authenticated=session && session.exp>Date.now();
  if(path==='/rpc'){
    if(!['eth_chainId','eth_blockNumber','eth_call','eth_getCode','eth_getTransactionReceipt'].includes(b.method)) throw Error('Unsupported read request.');
    const result=await credentials.runner.send(b.method,b.params||[]);
    return json({id:b.id,jsonrpc:'2.0',result});
  }
  if(path==='/api/evidence'){
    const hashPattern=/^0x[0-9a-f]{64}$/i;
    if(!hashPattern.test(b.digest)|| (b.transactionHash&&!hashPattern.test(b.transactionHash)))throw Error('Invalid credential or transaction ID.');
    return json(await issuanceEvidence(credentials,b.digest.toLowerCase(),b.transactionHash));
  }
  if(config.preview){res.statusCode=403;throw Error('This hosted preview is read-only.')}
  if(path==='/api/demo'&&!live){
    const wallet=wallets[Number(b.index)];if(!wallet)throw Error('Unknown demo identity.');
    const key=randomUUID();sessions.set(key,{wallet:wallet.address.toLowerCase(),user_id:wallet.address.toLowerCase(),email:'applicant@northfield.example',exp:Date.now()+3600000});
    return json({token:key,wallet:wallet.address});
  }
  if(path==='/api/challenge'&&live){
    const wallet=getAddress(b.wallet).toLowerCase();
    const reply=await fetch(config.supabase.url+'/auth/v1/user',{headers:{apikey:config.supabase.key,Authorization:'Bearer '+b.accessToken}});
    if(!reply.ok)throw Error('Sign in with your email.');
    const user=await reply.json();
    const email=verifyEmail(user,process.env.INSTITUTION_DOMAINS);
    const nonce=randomUUID(),message=['CredChain wallet sign-in',origin,wallet,user.id,nonce,new Date(expires()).toISOString()].join('\n');
    challenges.set(nonce,{wallet,user_id:user.id,email,message,exp:expires()});return json({nonce,message});
  }
  if(path==='/api/login'&&live){
    const c=challenges.get(b.nonce);challenges.delete(b.nonce);
    if(!c||c.exp<Date.now()||verifyMessage(c.message,b.signature).toLowerCase()!==c.wallet)throw Error('Wallet sign-in failed. Try again.');
    if(!await store.linkWallet(c.user_id,c.wallet,c.email))throw Error('This wallet or account already has a different link. Use the originally linked wallet and email.');
    const key=randomUUID();sessions.set(key,{...c,exp:Date.now()+3600000});return json({token:key,wallet:c.wallet});
  }
  if(!authenticated){res.statusCode=401;throw Error('Sign in to open this workspace.')}
  const wallet=session.wallet;
  if(path==='/api/logout'){sessions.delete(token);return json({ok:true})}
  const profile=live || path==='/api/me' || path==='/api/apply' ? await store.profile(wallet) : null;
  if(live && profile && profile.user_id!==session.user_id){
    sessions.delete(token);res.statusCode=403;throw Error('This wallet is linked to a different account.');
  }
  if(path==='/api/me'){
    const [administrator,issuer,student]=await Promise.all([isAdministrator(wallet),credentials.hasRole(issuerRole,wallet),students.enrolled(wallet)]);
    return json({wallet,profile:profile||null,roles:{administrator,issuer,student}});
  }
  if(path==='/api/apply'){
    const application={wallet,user_id:session.user_id,email:session.email,name:textField(b.name,120),kind:b.kind,organization:textField(b.organization,180),evidence:textField(b.evidence,1000)};
    if(!['Student','Issuer'].includes(application.kind)) throw Error('Select an application type.');
    if(profile) throw Error('An application already exists for this wallet.');
    await store.addProfile(application);return json({ok:true});
  }
  if(path==='/api/applications'){
    if(!await isAdministrator(wallet)) throw Error('Registry administrator access required.');
    return json(await store.profiles());
  }
  if(path==='/api/draft'){
    const p=b.proof;const digest=id(canonical(p));
    if(p.issuer!==wallet || p.chainId!==String(config.chainId)||p.registry!==credentials.target.toLowerCase()||!await credentials.hasRole(issuerRole,wallet)||!await students.enrolled(p.student))throw Error('An approved issuer and enrolled student are required.');
    if(!await store.proof(digest)) await store.addProof(digest,p);
    return json({digest});
  }
  if(path==='/api/details'){
    if(!/^0x[0-9a-f]{64}$/.test(b.digest)) throw Error('Invalid digest.');
    const p=await store.proof(b.digest);
    return json(p && [p.student,p.issuer].includes(wallet)?p:null);
  }
  if(path==='/api/transaction'&&!live){
    const allowed=[students.target,credentials.target].map(x=>x.toLowerCase());
    if(!allowed.includes(String(b.to).toLowerCase()))throw Error('Unknown registry.');
    const hash=await evm.request({method:'eth_sendTransaction',params:[{from:wallet,to:b.to,data:b.data,gas:'0x100000'}]});
    const receipt=await evm.request({method:'eth_getTransactionReceipt',params:[hash]});
    if(receipt.status!=='0x1') throw Error('The registry rejected this transaction.');
    return json({hash});
  }
  res.statusCode=404;throw Error('Unknown endpoint.');
 } catch(e){res.statusCode=res.statusCode>=400?res.statusCode:400;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({error:e.shortMessage||e.message||'Request failed.'}))}
});
const bindAddress=process.env.BIND_ADDRESS||'127.0.0.1';
if(!live && !config.preview && bindAddress!=='127.0.0.1')throw Error('Demo mode only listens on loopback.');
if(bindAddress!=='127.0.0.1' && new URL(origin).protocol!=='https:')throw Error('Public deployments require an HTTPS APP_ORIGIN.');
server.listen(port,bindAddress,()=>console.log('CredChain ready at '+origin+' ('+(live?config.network.name:'local EVM')+')'));

