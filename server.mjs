import http from 'node:http';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { ZeroHash, getAddress, verifyMessage, id } from 'ethers';
import { issuanceEvidence, documentEvidence } from './lib/evidence.mjs';
import { documentStore, pdfHash, maxDocumentBytes } from './lib/document.mjs';
import { verifyEmail } from './lib/identity.mjs';
import { canonical } from './public/proof.js';
import { role as issuerRole } from './lib/chain.mjs';
import { startRuntime } from './lib/runtime.mjs';

const {store,students,credentials,documents,config}=await startRuntime();
const pdfStore=documentStore();
const port=Number(process.env.PORT||4387);
const origin=new URL(process.env.APP_ORIGIN||process.env.RENDER_EXTERNAL_URL||'http://127.0.0.1:'+port).origin;
async function isAdministrator(wallet) {
  const roles=await Promise.all([students.hasRole(ZeroHash,wallet), credentials.hasRole(ZeroHash,wallet)]);
  return roles.every(Boolean);
}
const challenges=new Map(), sessions=new Map();
const expires=()=>Date.now()+300000;
async function verifiedAccount(accessToken){
  if(typeof accessToken!=='string'||!accessToken)throw Error('Sign in with Google or email.');
  const reply=await fetch(config.supabase.url+'/auth/v1/user',{
    headers:{apikey:config.supabase.key,Authorization:'Bearer '+accessToken}
  });
  if(!reply.ok)throw Error('Sign in with Google or email.');
  const user=await reply.json();
  return {user_id:user.id,email:verifyEmail(user,process.env.INSTITUTION_DOMAINS)};
}
function openSession({user_id,wallet,email}){
  const token=randomUUID();
  sessions.set(token,{user_id,wallet,email,exp:Date.now()+3600000});
  return {token,wallet,email};
}
setInterval(()=>{for(const map of [challenges,sessions]) for(const [key,v] of map) if(v.exp<Date.now()) map.delete(key)},60000).unref();
const textField=(value,max)=>{if(typeof value!=='string'||!value.trim()||value.length>max) throw Error('Check the required fields and their lengths.');return value.trim()};
const files={'/':'public/index.html','/privacy':'public/privacy.html','/app.js':'public/app.js','/style.css':'public/style.css','/proof.js':'public/proof.js','/ethers.js':'node_modules/ethers/dist/ethers.min.js'};
for (const file of ['manifest.webmanifest','icon-192.png','icon-512.png','sw.js','offline.html','edition.css','experience.js','batch.js','transcript.js','wallet-network.js','atlas.css','atrium.jpg','document.js']) files['/'+file]='public/'+file;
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
  if(req.method==='GET' && path==='/api/config') return json(config);
  const documentPath=/^\/documents\/([0-9a-f]{64})\.pdf$/.exec(path);
  if(req.method==='GET' && documentPath){
    // Anyone with the hash can fetch the PDF; viewers compare it with the on-chain hash.
    const bytes=documents && await pdfStore.get('0x'+documentPath[1]);
    if(!bytes){res.statusCode=404;throw Error('Certificate PDF not found.')}
    res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':'inline; filename="CredChain-'+documentPath[1].slice(0,12)+'.pdf"','Cache-Control':'public, max-age=31536000, immutable'});
    return res.end(bytes);
  }
  const upload=path==='/api/document';
  const type=upload?'application/pdf':'application/json';
  if(req.method!=='POST'||req.headers.origin!==origin||!req.headers['content-type']?.startsWith(type)) throw Error('Use the CredChain application origin.');
  const chunks=[];let size=0;
  for await(const chunk of req){size+=chunk.length;if(size>(upload?maxDocumentBytes:65000)){res.statusCode=413;throw Error(upload?'Choose a PDF under 2 MB.':'Request too large.')}chunks.push(chunk)}
  const raw=Buffer.concat(chunks);
  const b=upload?{}:JSON.parse(raw.toString('utf8')||'{}');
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
  if(path==='/api/document-evidence'){
    if(!documents)throw Error('Certificate PDFs are not configured.');
    if(!/^0x[0-9a-f]{64}$/i.test(b.digest))throw Error('Invalid credential ID.');
    return json(await documentEvidence(documents,b.digest.toLowerCase()));
  }
  if(path==='/api/session'){
    const account=await verifiedAccount(b.accessToken);
    const link=await store.linkedWallet(account.user_id);
    if(!link || link.verified_email.toLowerCase()!==account.email.toLowerCase()) {
      return json({walletRequired:true});
    }
    return json(openSession({...account,wallet:getAddress(link.wallet).toLowerCase()}));
  }
  if(path==='/api/challenge'){
    const wallet=getAddress(b.wallet).toLowerCase();
    const account=await verifiedAccount(b.accessToken);
    const nonce=randomUUID(),expiresAt=expires();
    const message=['CredChain wallet sign-in',origin,wallet,account.user_id,nonce,new Date(expiresAt).toISOString()].join('\n');
    challenges.set(nonce,{...account,wallet,message,exp:expiresAt});return json({nonce,message});
  }
  if(path==='/api/login'){
    const c=challenges.get(b.nonce);challenges.delete(b.nonce);
    if(!c||c.exp<Date.now()||verifyMessage(c.message,b.signature).toLowerCase()!==c.wallet)throw Error('Wallet sign-in failed. Try again.');
    if(!await store.linkWallet(c.user_id,c.wallet,c.email))throw Error('This wallet or account already has a different link. Use the originally linked wallet and email.');
    return json(openSession(c));
  }
  if(!authenticated){res.statusCode=401;throw Error('Sign in to open this workspace.')}
  const wallet=session.wallet;
  if(path==='/api/logout'){sessions.delete(token);return json({ok:true})}
  const profile=await store.profile(wallet);
  if(profile && profile.user_id!==session.user_id){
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
  if(path==='/api/document'){
    // Stored before the on-chain attachment, like the proof itself.
    if(!documents)throw Error('Certificate PDFs are not configured.');
    const digest=url.searchParams.get('digest')||'';
    if(!/^0x[0-9a-f]{64}$/.test(digest))throw Error('Invalid digest.');
    const p=await store.proof(digest);
    if(!p||p.issuer!==wallet||!await credentials.hasRole(issuerRole,wallet))throw Error('Only the issuing wallet can upload this credential’s PDF.');
    const sha256=pdfHash(raw);
    await pdfStore.put(sha256,raw);
    return json({sha256});
  }
  if(path==='/api/details'){
    if(!/^0x[0-9a-f]{64}$/.test(b.digest)) throw Error('Invalid digest.');
    const p=await store.proof(b.digest);
    return json(p && [p.student,p.issuer].includes(wallet)?p:null);
  }
  res.statusCode=404;throw Error('Unknown endpoint.');
 } catch(e){res.statusCode=res.statusCode>=400?res.statusCode:400;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({error:e.shortMessage||e.message||'Request failed.'}))}
});
const bindAddress=process.env.BIND_ADDRESS||'127.0.0.1';
if(bindAddress!=='127.0.0.1' && new URL(origin).protocol!=='https:')throw Error('Public deployments require an HTTPS APP_ORIGIN.');
server.listen(port,bindAddress,()=>console.log('CredChain ready at '+origin+' ('+config.network.name+')'));

