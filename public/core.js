// Shared state and helpers for the CredChain pages.
import {BrowserProvider,JsonRpcProvider,Contract,id} from '/ethers.js';
import {switchWalletNetwork} from '/wallet-network.js';
import {canonical} from '/proof.js';

export const $=s=>document.querySelector(s);
export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const short=w=>w.slice(0,7)+'…'+w.slice(-5);
export const hashProof=p=>id(canonical(p));
export const data=form=>Object.fromEntries(new FormData(form));
export const field=(label,name,opts='')=>'<label>'+label+'<input required name="'+name+'" '+opts+'></label>';
export const submit=label=>'<button class="primary" type="submit">'+label+'</button>';
export const panel=inner=>'<section class="panel">'+inner+'</section>';

export const config=await fetch('/api/config').then(r=>r.json());
const provider=new JsonRpcProvider(location.origin+'/rpc',config.chainId,{staticNetwork:true,batchMaxCount:20,cacheTimeout:-1});
const contract=key=>config.addresses[key]?new Contract(config.addresses[key],config.abis[key],provider):null;
export const students=contract('students');
export const creds=contract('credentials');
export const docs=contract('documents');
export const revs=contract('revocations');
export const issuerRole=id('ISSUER_ROLE');

// auth is the signed-in session; roles and ownName come from /api/me through accountDetails.
export const state={auth:JSON.parse(sessionStorage.getItem('cc-session')||'null'),roles:{},ownName:null,generation:0};
// app.js installs the page renderer here, so modules can re-render without importing the router.
export const hooks={render:async()=>{}};

export function walletName(wallet){
  return (wallet.toLowerCase()===state.auth?.wallet.toLowerCase()&&state.ownName)||null;
}
export function walletLine(wallet){
  const name=walletName(wallet);
  return name?name+' · '+wallet:wallet;
}
export function status(message,error=false,el=$('#status')){
  if(el){el.textContent=message;el.className=message?'notice'+(error?' error':''):''}
}
// Runs an async handler with its button disabled, reporting errors in the nearest status line.
export function wire(sel,event,fn){
  const el=typeof sel==='string'?$(sel):sel;
  if(el)el.addEventListener(event,async e=>{
    e.preventDefault();
    const button=event==='submit'?e.submitter:el;
    if(button)button.disabled=true;
    try{await fn(e)}
    catch(err){status(err.shortMessage||err.message,true,$('#dialog').open?$('#authStatus'):$('#status'))}
    finally{if(button)button.disabled=false}
  });
}
export function updateRoleNavigation(roles={}){
  $('#registerNav').hidden=Boolean(roles.student||roles.issuer);
  $('#issueNav').hidden=!roles.issuer;
}
export function saveSession(session){
  if(state.auth?.token!==session?.token||!session){state.ownName=null;state.roles={};forgetAccount();updateRoleNavigation()}
  state.auth=session;
  if(session)sessionStorage.setItem('cc-session',JSON.stringify(session));
  else sessionStorage.removeItem('cc-session');
  $('#account').textContent=session?(walletName(session.wallet)||short(session.wallet)):'Open workspace';
}
async function request(path,init){
  const res=await fetch(path,{...init,method:'POST',headers:{...init.headers,Authorization:'Bearer '+(state.auth?.token||'')}});
  const out=await res.json();
  if(!res.ok){if(res.status===401)saveSession(null);throw Error(out.error)}
  return out;
}
export const api=(path,body={})=>request('/api/'+path,{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});

// The signed-in profile and roles rarely change, so pages reuse the last answer and refresh it in the
// background; if the refresh shows a change, the page is drawn again. Actions that change them call forgetAccount.
const refreshMs=30000;
let account=null;
export function forgetAccount(){account=null}
export async function accountDetails(){
  const token=state.auth?.token;
  if(!token)return null;
  if(account?.token!==token)account={token,at:0,value:null,pending:null};
  const entry=account;
  const load=()=>entry.pending??=api('me').then(value=>{
    // Fee estimates move with every block; only a change of profile or roles redraws the page.
    const key=v=>JSON.stringify([v.profile,v.roles]);
    const changed=entry.value!==null&&key(value)!==key(entry.value);
    entry.value=value;entry.at=Date.now();
    return changed;
  }).finally(()=>{entry.pending=null});
  if(entry.value){
    if(Date.now()-entry.at>refreshMs)load().then(changed=>{if(changed&&account===entry)hooks.render()},()=>{});
    return entry.value;
  }
  await load();
  return entry.value;
}
export const uploadPdf=async(digest,bytes)=>(await request('/api/document?digest='+digest,{headers:{'Content-Type':'application/pdf'},body:bytes})).sha256;

// The MetaMask provider in this browser, or null when there is none yet.
export const metaMask=()=>{const e=window.ethereum;return e?.providers?.find(p=>p.isMetaMask)||(e?.isMetaMask?e:null)};
// Signing a message works on any network; only transactions need the registry's network.
export async function walletSigner({network=true}={}){
  const ethereum=metaMask();
  if(!ethereum)throw Error('Install MetaMask in this browser, then try again.');
  await ethereum.request({method:'eth_requestAccounts'});
  if(network)await switchWalletNetwork(ethereum,config.network);
  return new BrowserProvider(ethereum).getSigner();
}
// Sends a transaction from the signed-in wallet and waits for it to be mined.
export async function send(target,method,args){
  const signer=await walletSigner();
  if((await signer.getAddress()).toLowerCase()!==state.auth.wallet.toLowerCase())throw Error('Select the wallet used to sign in.');
  const tx=await target.connect(signer)[method](...args);
  const receipt=await tx.wait();
  if(receipt?.status===0)throw Error('The transaction reverted.');
  return tx.hash;
}
