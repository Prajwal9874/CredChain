// Sign-in: Supabase Google or email (PKCE), then a one-time MetaMask signature to link the wallet.
import {randomBytes,hexlify} from '/ethers.js';
import {$,esc,data,field,submit,status,wire,api,accountDetails,config,state,hooks,saveSession,walletLine,walletSigner,metaMask} from '/core.js';

const oauthKey='cc-auth-pkce';
const routes=['#verify','#register','#portfolio','#issue','#review'];

export function authView(){
  const dialog=$('#dialog');if(!dialog.open)dialog.showModal();
  const auth=state.auth,box=$('#auth');
  const pending=!auth&&pendingLink();
  if(pending)return linkWalletView(pending);
  box.innerHTML=auth?(auth.email?'<p>Signed in as <strong>'+esc(auth.email)+'</strong></p>':'')+'<p>Linked wallet</p><p class="mono">'+esc(walletLine(auth.wallet))+'</p><button id="logout">Sign out</button>':
    '<p>Sign in to open your workspace. Connect MetaMask the first time to link your wallet.</p>'+
    '<button class="primary" id="google" '+(config.supabase.google?'':'disabled')+'>Continue with Google</button>'+
    (config.supabase.google?'':'<small class="auth-method-note">Google sign-in is awaiting provider setup.</small>')+
    '<form id="email">'+field('Email address','email','type="email" autocomplete="email"')+submit('Send sign-in email')+'</form>'+
    '<small class="auth-method-note">Use the same verified email for both methods to keep one account.</small><div id="otp"></div>';
  box.insertAdjacentHTML('beforeend','<p id="authStatus" role="status"></p>');
  wire('#logout','click',async()=>{try{await api('logout')}finally{saveSession(null);dialog.close();await hooks.render()}});
  wire('#google','click',startGoogleSignIn);
  wire('#email','submit',async e=>{
    const email=data(e.target).email.trim();
    const {challenge,callback}=await createAuthFlow('email');
    const query=new URLSearchParams({redirect_to:callback});
    try{
      await supa('otp?'+query,{email,create_user:true,code_challenge:challenge,code_challenge_method:'s256'});
    }catch(error){
      localStorage.removeItem(oauthKey);
      throw error;
    }
    $('#otp').innerHTML='<form id="code">'+field('Code from your email','code','autocomplete="one-time-code"')+submit('Sign in')+'</form>';
    status('Check your inbox. Open the sign-in link in this browser, or enter the code if the email includes one.',false,$('#authStatus'));
    wire('#code','submit',async e=>{
      const {access_token}=await supa('verify',{email,token:data(e.target).code,type:'email'});
      localStorage.removeItem(oauthKey);
      await completeIdentitySignIn(access_token);
    });
  });
}
async function completeIdentitySignIn(accessToken){
  if(!accessToken)throw Error('The sign-in session could not be completed.');
  const session=await api('session',{accessToken});
  if(!session.walletRequired)return finishSignIn(session);
  keepPendingLink(accessToken);
  linkWalletView(accessToken);
}

// A signed-in person who still has to link a wallet keeps that step across a reload in this tab,
// for example after installing MetaMask, until the sign-in token expires.
const pendingKey='cc-pending-link';
function keepPendingLink(accessToken){
  let expiresAt=Date.now()+50*60*1000;
  try{expiresAt=Math.min(expiresAt,JSON.parse(atob(accessToken.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).exp*1000-60000)}catch{}
  sessionStorage.setItem(pendingKey,JSON.stringify({accessToken,expiresAt}));
}
function pendingLink(){
  let pending=null;
  try{pending=JSON.parse(sessionStorage.getItem(pendingKey)||'null')}catch{}
  if(pending&&pending.expiresAt>Date.now()&&typeof pending.accessToken==='string')return pending.accessToken;
  sessionStorage.removeItem(pendingKey);
  return null;
}

const onPhone=()=>/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.maxTouchPoints>1&&/Macintosh/.test(navigator.userAgent));
let watcher=null;
// Shows the connect button when MetaMask is present, and a short setup guide when it is not.
function linkWalletView(accessToken){
  clearInterval(watcher);
  const box=$('#auth');
  if(metaMask()){
    box.innerHTML='<p>Last step: connect MetaMask and sign once to link your wallet to this account. Signing is free and sends nothing.</p><button class="primary" id="connectWallet">Connect MetaMask</button><p id="authStatus" role="status"></p>';
    wire('#connectWallet','click',()=>connectVerifiedWallet(accessToken));
    startOver(box);
    return;
  }
  const appLink='https://metamask.app.link/dapp/'+location.host+location.pathname;
  box.innerHTML='<p>CredChain keeps your records under a wallet address, and MetaMask holds that wallet. It takes a few minutes to set up.</p>'+
    '<ol class="setup">'+(onPhone()
      ?'<li><b>Install the MetaMask app</b>from the App Store or Google Play.</li><li><b>Create a wallet</b>Write down the recovery phrase and keep it offline. CredChain never asks for it.</li><li><b>Open CredChain inside MetaMask</b>Use the button below, then sign in again there.</li>'
      :'<li><b>Install MetaMask</b>Add the extension from <a href="https://metamask.io/download/" target="_blank" rel="noopener noreferrer">metamask.io/download</a>.</li><li><b>Create a wallet</b>Write down the recovery phrase and keep it offline. CredChain never asks for it.</li><li><b>Come back to this tab</b>Reload it if the connect button does not appear on its own. You stay signed in.</li>')+
    '</ol><div class="actions">'+(onPhone()?'<a class="button primary" href="'+esc(appLink)+'">Open in MetaMask app</a>':'<a class="button primary" href="https://metamask.io/download/" target="_blank" rel="noopener noreferrer">Get MetaMask</a><button id="reloadForWallet">I’ve installed it</button>')+'</div><p id="authStatus" role="status"></p>';
  startOver(box);
  wire('#reloadForWallet','click',async()=>{if(metaMask())linkWalletView(accessToken);else location.reload()});
  // Some browsers add MetaMask to open pages without a reload.
  watcher=setInterval(()=>{if(!$('#dialog').open)clearInterval(watcher);else if(metaMask())linkWalletView(accessToken)},1000);
}
// Leaves the half-finished sign-in, for example to use another Google or email account.
function startOver(box){
  box.insertAdjacentHTML('beforeend','<button class="link" id="startOver" type="button">Sign in with a different account</button>');
  $('#startOver').onclick=()=>{clearInterval(watcher);sessionStorage.removeItem(pendingKey);authView()};
}
async function connectVerifiedWallet(accessToken){
  const signer=await walletSigner({network:false}),wallet=await signer.getAddress();
  const challenge=await api('challenge',{wallet,accessToken});
  const signature=await signer.signMessage(challenge.message);
  await finishSignIn(await api('login',{nonce:challenge.nonce,signature}));
}
async function finishSignIn(session){
  sessionStorage.removeItem(pendingKey);
  saveSession(session);
  $('#dialog').close();
  // Someone with no application and no access yet goes straight to the application form.
  const me=await accountDetails().catch(()=>null);
  if(me&&!me.profile&&!Object.values(me.roles||{}).some(Boolean)&&location.hash!=='#register'){location.hash='register';return}
  await hooks.render();
}
async function createAuthFlow(method){
  const verifier=hexlify(randomBytes(32)).slice(2);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  const challenge=btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/=+$/,'').replaceAll('+','-').replaceAll('/','_');
  const storage=method==='email'?localStorage:sessionStorage;
  storage.setItem(oauthKey,JSON.stringify({method,verifier,route:location.hash,expiresAt:Date.now()+15*60*1000}));
  return {challenge,callback:location.origin+'/?oauth='+method};
}
async function startGoogleSignIn(){
  const {challenge,callback}=await createAuthFlow('google');
  const url=new URL('/auth/v1/authorize',config.supabase.url);
  url.search=new URLSearchParams({provider:'google',redirect_to:callback,code_challenge:challenge,code_challenge_method:'s256'});
  location.assign(url);
}
// Completes a Google or email-link sign-in after Supabase redirects back with ?oauth=…&code=…
export async function resumeSignIn(){
  const url=new URL(location.href);
  const method=url.searchParams.get('oauth');
  if(!['google','email'].includes(method)){
    if(!state.auth&&pendingLink())authView();
    return;
  }
  const code=url.searchParams.get('code');
  const storage=method==='email'?localStorage:sessionStorage;
  let flow;
  try{flow=JSON.parse(storage.getItem(oauthKey)||'null')}catch{flow=null}
  storage.removeItem(oauthKey);
  history.replaceState(null,'','/'+(routes.includes(flow?.route)?flow.route:'#verify'));
  await hooks.render();
  if(state.auth)return;
  authView();
  const label=method==='google'?'Google':'Email';
  if(!code||flow?.method!==method||!flow.verifier||flow.expiresAt<=Date.now()){
    status(label+' sign-in could not be completed in this browser. Try again.',true,$('#authStatus'));
    return;
  }
  try{
    const {access_token}=await supa('token?grant_type=pkce',{auth_code:code,code_verifier:flow.verifier});
    await completeIdentitySignIn(access_token);
  }catch(e){status(e.message,true,$('#authStatus'))}
}
async function supa(method,body){
  const r=await fetch(config.supabase.url+'/auth/v1/'+method,{method:'POST',headers:{apikey:config.supabase.key,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const v=await r.json();if(!r.ok)throw Error(v.msg||v.message||'Authentication failed.');return v;
}
