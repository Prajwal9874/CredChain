import {BrowserProvider,JsonRpcProvider,Contract,ZeroAddress,ZeroHash,getAddress,id,randomBytes,hexlify} from '/ethers.js';
import {switchWalletNetwork} from '/wallet-network.js';
import {verifyBatch} from '/batch.js';
import {previewCertificate} from '/experience.js';
import {openTranscript,readProofFile} from '/transcript.js';
import {openDocument,documentLink,sha256,maxPdfBytes} from '/document.js';
import {canonical} from './proof.js';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const config=await fetch('/api/config').then(r=>r.json());
const provider=new JsonRpcProvider(location.origin+'/rpc',config.chainId,{staticNetwork:true,batchMaxCount:1,cacheTimeout:-1});
const students=new Contract(config.addresses.students,config.abis.students,provider);
const creds=new Contract(config.addresses.credentials,config.abis.credentials,provider);
const docs=config.addresses.documents?new Contract(config.addresses.documents,config.abis.documents,provider):null;
const showPdf=digest=>openDocument(digest,{documents:docs,network:config.network,evidence:d=>api('document-evidence',{digest:d}),escape:esc});
async function uploadPdf(digest,bytes){
 const res=await fetch('/api/document?digest='+digest,{method:'POST',headers:{'Content-Type':'application/pdf',Authorization:'Bearer '+(auth?.token||'')},body:bytes});
 const out=await res.json();if(!res.ok){if(res.status===401)save(null);throw Error(out.error)}return out.sha256;
}
let ownName=null;
function walletName(wallet){
 const address=wallet.toLowerCase();
 return (address===auth?.wallet.toLowerCase() && ownName) || null;
}
function walletLine(wallet){
 const name=walletName(wallet);
 return name ? name+' · '+wallet : wallet;
}
let auth=JSON.parse(sessionStorage.getItem('cc-session')||'null'),tab='digest',generation=0,queuedProof=null;
const short=w=>w.slice(0,7)+'…'+w.slice(-5);
const hashProof=p=>id(canonical(p));
const data=form=>Object.fromEntries(new FormData(form));
const field=(label,name,opts='')=>'<label>'+label+'<input required name="'+name+'" '+opts+'></label>';
const submit=label=>'<button class="primary" type="submit">'+label+'</button>';
const status=(s,error=false,el=$('#status'))=>{if(el){el.textContent=s;el.className=s?'notice'+(error?' error':''):''}};
const wire=(sel,event,fn)=>{const el=$(sel);if(el)el.addEventListener(event,async e=>{
 e.preventDefault();const b=event==='submit'?e.submitter:el;if(b)b.disabled=true;
 try{await fn(e)}catch(err){status(err.shortMessage||err.message,true,$('#dialog').open?$('#authStatus'):$('#status'))}finally{if(b)b.disabled=false}
})};
async function api(path,body={}){
 const res=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(auth?.token||'')},body:JSON.stringify(body)});
 const out=await res.json();if(!res.ok){if(res.status===401)save(null);throw Error(out.error)}return out;
}
function updateRoleNavigation(roles={}){
 $('#registerNav').hidden=Boolean(roles.student||roles.issuer);
 $('#issueNav').hidden=!roles.issuer;
}
function save(session){
 if(auth?.token!==session?.token||!session){ownName=null;updateRoleNavigation()}
 auth=session;queuedProof=null;
 if(auth)sessionStorage.setItem('cc-session',JSON.stringify(auth));
 else sessionStorage.removeItem('cc-session');
 $('#account').textContent=auth?(walletName(auth.wallet)||short(auth.wallet)):'Open workspace';
}
save(auth);
$('#network').textContent=config.network.name;
function hero(page,k,title,sub){
 return '<section class="hero" data-page="'+page+'"><div><span class="eyebrow">'+k+'</span><h1>'+title+'</h1><p>'+sub+'</p></div></section>';
}
function panel(inner){return '<section class="panel">'+inner+'</section>'}
function authView(){
 const dialog=$('#dialog');if(!dialog.open)dialog.showModal();
 const a=$('#auth');a.innerHTML=auth?(auth.email?'<p>Signed in as <strong>'+esc(auth.email)+'</strong></p>':'')+'<p>Linked wallet</p><p class="mono">'+esc(walletLine(auth.wallet))+'</p><button id="logout">Sign out</button>':
 '<p>Sign in to open your workspace. Connect MetaMask the first time to link your wallet.</p>'+
 '<button class="primary" id="google" '+(config.supabase.google?'':'disabled')+'>Continue with Google</button>'+
 (config.supabase.google?'':'<small class="auth-method-note">Google sign-in is awaiting provider setup.</small>')+
 '<form id="email">'+field('Email address','email','type="email" autocomplete="email"')+submit('Send sign-in email')+'</form>'+
 '<small class="auth-method-note">Use the same verified email for both methods to keep one account.</small><div id="otp"></div>';
 a.insertAdjacentHTML('beforeend','<p id="authStatus" role="status"></p>');
 wire('#logout','click',async()=>{try{await api('logout')}finally{save(null);dialog.close();await render()}});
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
  $('#otp').innerHTML='<form id="code">'+field('Code from your email','code','autocomplete="one-time-code"') +submit('Sign in')+'</form>';
  status('Check your inbox. Open the sign-in link in this browser, or enter the code if the email includes one.',false,$('#authStatus'));
  wire('#code','submit',async e=>{
   const {access_token}=await supa('verify',{email,token:data(e.target).code,type:'email'});
   localStorage.removeItem(oauthKey);
   await completeIdentitySignIn(access_token);
  })
 });
}
async function completeIdentitySignIn(accessToken){
 if(!accessToken)throw Error('The sign-in session could not be completed.');
 const session=await api('session',{accessToken});
 if(!session.walletRequired){
  await finishSignIn(session);
  return;
 }
 $('#auth').innerHTML='<p>Connect MetaMask and sign once to link your wallet to this account.</p><button class="primary" id="connectWallet">Connect MetaMask</button><p id="authStatus" role="status"></p>';
 wire('#connectWallet','click',()=>connectVerifiedWallet(accessToken));
}
async function connectVerifiedWallet(accessToken){
 const signer=await walletSigner(),wallet=await signer.getAddress();
 const challenge=await api('challenge',{wallet,accessToken});
 const signature=await signer.signMessage(challenge.message);
 await finishSignIn(await api('login',{nonce:challenge.nonce,signature}));
}
async function finishSignIn(session){
 save(session);
 $('#dialog').close();
 await render();
}
const oauthKey='cc-auth-pkce';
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
async function resumeSignIn(){
 const url=new URL(location.href);
 const method=url.searchParams.get('oauth');
 if(!['google','email'].includes(method))return;
 const code=url.searchParams.get('code');
 const storage=method==='email'?localStorage:sessionStorage;
 let flow;
 try{flow=JSON.parse(storage.getItem(oauthKey)||'null')}catch{flow=null}
 storage.removeItem(oauthKey);
 const returnRoute=['#verify','#register','#portfolio','#issue','#review'].includes(flow?.route)?flow.route:'#verify';
 history.replaceState(null,'','/'+returnRoute);
 await render();
 if(auth)return;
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
async function walletSigner(){
 const ethereum=window.ethereum?.providers?.find(p=>p.isMetaMask)||window.ethereum;
 if(!ethereum?.isMetaMask)throw Error('Open CredChain in a browser with the MetaMask extension.');
 await ethereum.request({method:'eth_requestAccounts'});
 await switchWalletNetwork(ethereum,config.network);
 return new BrowserProvider(ethereum).getSigner();
}
async function send(contract,method,args){
 const signer=await walletSigner();if((await signer.getAddress()).toLowerCase()!==auth.wallet.toLowerCase())throw Error('Select the wallet used to sign in.');
 const tx=await contract.connect(signer)[method](...args);await tx.wait();return tx.hash;
}
function verifyForm(){
 const names={digest:'Credential ID',wallet:'Student wallet',file:'Proof file',batch:'Batch check'};
 return panel('<h2>Look up a record</h2><div class="tabs">'+Object.entries(names).map(([k,n])=>'<button class="'+(tab===k?'on':'')+'" data-tab="'+k+'" aria-label="'+n+'" aria-pressed="'+(tab===k)+'">'+n+'</button>').join('')+'</div><form id="lookup"><div class="row">'+
 (tab==='batch'?'<label>Credential IDs<textarea name="ids" required maxlength="4000" placeholder="Paste up to 50 IDs, one per line"></textarea></label>':tab==='file'?field('Credential proof or transcript bundle','file','type="file" accept=".json,application/json"'):field(names[tab], 'query','spellcheck="false" placeholder="'+(tab==='wallet'?'0x… student address':'0x… credential digest')+'"'))+submit('Verify')+'</div></form>');
}
async function record(digest,provided){
 if(!/^0x[0-9a-fA-F]{64}$/.test(digest))throw Error('Enter a 32-byte credential ID beginning with 0x.');
 digest=digest.toLowerCase();const r=await creds.records(digest);
 if(r.issuer===ZeroAddress)throw Error('No credential with this ID exists in this registry.');
 const attached=docs?await docs.documents(digest):null;
 const pdf=attached&&attached.sha256Hash!==ZeroHash?attached.sha256Hash:null;
 const proof=provided||(auth?await api('details',{digest}):null);
 if(proof && (hashProof(proof)!==digest||proof.student!==r.student.toLowerCase()||proof.issuer!==r.issuer.toLowerCase()||proof.registry!==creds.target.toLowerCase()||proof.chainId!==String(config.chainId)))throw Error('Credential details do not match the on-chain record.');
 return {digest,proof,pdf,issuerLabel:walletLine(r.issuer),studentLabel:walletLine(r.student),issued:new Date(Number(r.issuedAt)*1000).toUTCString(),html:'<article class="item"><span class="tag">'+(proof?'Proof matched':'On-chain record')+'</span><h3 style="margin-top:12px">'+esc(proof?.title||'Credential provenance')+'</h3>'+
 (proof?'<p>'+esc(proof.category)+' · '+esc(proof.organization)+'</p><p>'+esc(proof.description)+'</p>':'<p>Upload the holder’s proof file to match its private details.</p>')+
 '<dl>'+[['Issued',new Date(Number(r.issuedAt)*1000).toLocaleString()],['Issuer',walletLine(r.issuer)],['Student',walletLine(r.student)],['Credential ID',digest]].map(([k,v])=>'<dt>'+k+'</dt><dd class="mono">'+esc(v)+'</dd>').join('')+'</dl><div class="actions"><button data-share="'+digest+'">Copy verification link</button><button data-evidence="'+digest+'">View block and transaction</button>'+(pdf?'<a class="button" data-pdf="'+digest+'" href="'+esc(documentLink(digest))+'">View certificate PDF</a>':'')+(proof?'<button data-download="'+digest+'">Download proof</button><button data-print="'+digest+'">View certificate</button>':'')+'</div><div class="chain-evidence" aria-live="polite"></div></article>'};
}
async function showEvidence(button,transactionHash){
 const target=button.closest('.item').querySelector('.chain-evidence');
 button.disabled=true;
 target.textContent='Reading block and transaction…';
 try{
  const digest=button.dataset.evidence;
  const receipt=await api('evidence',{digest,transactionHash});
  if(!receipt)throw Error('The issuing transaction is unavailable from this registry.');
  const links='<a class="button" href="' +esc(config.network.explorerUrl)+'/block/'+receipt.blockNumber+'" target="_blank" rel="noopener noreferrer">Open block '+receipt.blockNumber+'</a><a class="button" href="' +esc(config.network.explorerUrl)+'/tx/'+receipt.transactionHash+'" target="_blank" rel="noopener noreferrer">Open transaction</a>';
  target.innerHTML='<h4>'+ esc(config.network.name)+'</h4><dl><dt>Block</dt><dd>'+receipt.blockNumber+'</dd><dt>Block hash</dt><dd class="mono">'+esc(receipt.blockHash)+'</dd><dt>Transaction</dt><dd class="mono">'+esc(receipt.transactionHash)+'</dd></dl><div class="actions">'+links+'</div>';
  button.hidden=true;
 }catch(e){target.textContent=e.message;button.disabled=false}
}
function display(records,title,more=''){
 $('#results').innerHTML=panel('<h2>'+esc(title)+'</h2>'+records.map(r=>r.html).join('')+more);
 document.querySelectorAll('[data-evidence]').forEach(b=>b.onclick=()=>showEvidence(b));
 document.querySelectorAll('[data-print]').forEach(b=>b.onclick=()=>previewCertificate(records.find(r=>r.digest===b.dataset.print),esc,showPdf));
 document.querySelectorAll('[data-pdf]').forEach(a=>a.onclick=e=>{if(e.ctrlKey||e.metaKey||e.shiftKey||e.button)return;e.preventDefault();void showPdf(a.dataset.pdf)});
 document.querySelectorAll('[data-share]').forEach(b=>b.onclick=async()=>{
  const link=new URL('/',location.origin);link.searchParams.set('credential',b.dataset.share);link.hash='verify';
  try{await navigator.clipboard.writeText(link.href);status('Verification link copied.')}
  catch{status('Verification link: '+link.href)}
 });
 document.querySelectorAll('[data-download]').forEach(btn=>btn.onclick=()=>{
 const r=records.find(v=>v.digest===btn.dataset.download);const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(r.proof,null,2)],{type:'application/json'}));a.href=url;a.download='CredChain-'+r.digest.slice(2,14)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
 });
}
async function portfolio(wallet,page=0){
 wallet=getAddress(wallet);const count=Number(await creds.count(wallet));
 if(!count){display([],await students.enrolled(wallet)?'Enrolled student · no credentials yet':'No credentials for this wallet');return}
 const start=page*10,ids=await Promise.all(Array.from({length:Math.min(10,count-start)},(_,i)=>creds.at(wallet,count-1-start-i)));
 const rows=await Promise.all(ids.map(x=>record(x)));display(rows,'Portfolio · '+count+' credential'+(count===1?'':'s'),'<div class="actions">'+(page?'<button id="prev">Previous</button>':'')+(start+10<count?'<button id="next">Next</button>':'')+'</div>');
 wire('#next','click',()=>portfolio(wallet,page+1));wire('#prev','click',()=>portfolio(wallet,page-1));
}
async function render(){
 const gen=++generation;
 let route=location.hash.slice(1)||'verify';
 const pages={register:['REGISTRY ACCESS','Register','Apply for student enrollment or issuer access.'],verify:['PUBLIC VERIFIER','Verify a credential','Check academic records against the registry and trace them to the issuing wallet.'],portfolio:['STUDENT WORKSPACE','My portfolio','Manage your enrollment and download proofs to share with evaluators.'],issue:['ISSUER WORKSPACE','Issue a credential','Record a course, internship or certification for an enrolled student.'],review:['ADMINISTRATION','Review applications','Check identities and evidence before granting registry permissions.']};
 if(!Object.hasOwn(pages,route)){location.hash='verify';return}
 let profile,roles={},accountError;
 if(auth){
  try{({profile,roles}=await api('me'))}catch(error){accountError=error}
 }
 if(gen!==generation)return;
 updateRoleNavigation(roles);
 if(auth){
  ownName=profile?.name||null;
  $('#account').textContent=walletName(auth.wallet)||short(auth.wallet);
 }
 let redirectMessage='';
 if(route==='issue'&&!roles.issuer){
  route=roles.student?'portfolio':'register';
  redirectMessage='Issuance is available to approved issuers.';
 }else if(route==='register'&&(roles.student||roles.issuer)){
  route=roles.issuer?'issue':'portfolio';
 }
 if(location.hash&&location.hash!=='#'+route)history.replaceState(null,'','#'+route);
 document.querySelectorAll('nav a').forEach(a=>{
  const active=a.hash==='#'+route;
  a.classList.toggle('active',active);
  if(active)a.setAttribute('aria-current','page');
  else a.removeAttribute('aria-current');
 });
 $('#main').innerHTML=hero(route,...pages[route])+'<div id="body"></div><p id="status" role="status"></p><div id="results" aria-live="polite"></div>';
 const body=$('#body');
 if(redirectMessage)status(redirectMessage);
 if(route==='verify'){
  body.innerHTML='<div class="verify-layout">'+verifyForm()+'<section class="ledger"><h2>Registry details</h2><dl><dt>Network</dt><dd>'+ esc(config.network.name)+'</dd><dt>Chain ID</dt><dd>'+config.chainId+'</dd><dt>Credential registry</dt><dd title="'+esc(creds.target)+'">'+short(creds.target)+'</dd></dl></section></div>';
  const incoming=new URL(location.href).searchParams.get('credential');
  if(incoming){
   const showBlock=new URL(location.href).searchParams.get('evidence')==='1';
   const showDocument=new URL(location.href).searchParams.get('pdf')==='1';
   try{
    const row=await record(incoming);
    if(gen===generation){
     display([row],'Verification result');
     if(showBlock)void showEvidence($('[data-evidence]'));
     if(showDocument){if(row.pdf)void showPdf(row.digest);else status('No certificate PDF is attached to this credential.',true)}
    }
   }catch(e){if(gen===generation)status(e.message,true)}
  }
  document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;render()});
  wire('#lookup','submit',async e=>{
   $('#results').innerHTML='';status('Reading registry…');
   const v=data(e.target);if(tab==='batch')await verifyBatch(v.ids,creds,esc);else if(tab==='wallet')await portfolio(v.query.trim());
   else if(tab==='file'){const verified=await readProofFile(v.file,record,hashProof);display(verified.rows,verified.title)}
   else display([await record(v.query.trim())],'Verification result');status('');
  });return;
 }
 if(!auth){
  body.innerHTML=panel('<h2>Connect your workspace</h2><p>'+(route==='register'?'Sign in and connect MetaMask to register.':'Sign in to access your wallet’s records and permissions.')+'</p><button class="primary" id="open">Open workspace</button>');
  wire('#open','click',authView);
  return;
 }
 if(accountError){status(accountError.shortMessage||accountError.message,true);return}
 const {student:enrolled,issuer,administrator:admin}=roles;
 try{
  if(route==='register'){
   if(profile){
    body.innerHTML=panel('<h2>Application on file</h2><p>'+esc(profile.name)+' · '+esc(profile.organization)+' · '+esc(profile.kind)+'</p><p>Issuance or enrollment becomes available after administrator approval.</p>');
   }else application(body);
   return;
  }
  if(route==='portfolio'){
   body.innerHTML=panel('<h2>'+esc(profile?.name||'Wallet profile')+'</h2><p class="mono">'+esc(auth.wallet)+'</p><span class="tag">'+(admin?'Administrator':enrolled?'Enrolled student':issuer?'Authorized issuer':profile?'Application on file':'Unregistered')+'</span>');
   if(!enrolled&&!issuer&&!admin)body.insertAdjacentHTML('beforeend','<p><a href="#register">'+(profile?'Check registration status':'Register for registry access')+'</a></p>');
   body.querySelector('.panel').classList.add('wallet-card');
   const wallet=auth.wallet;
   await portfolio(wallet);
   if(gen!==generation || !await creds.count(wallet))return;
   body.querySelector('.wallet-card').insertAdjacentHTML('beforeend','<div class="actions" style="margin-top:16px"><button id="buildTranscript">Build transcript</button></div>');
   wire('#buildTranscript','click',async()=>{
    const count=Number(await creds.count(wallet)),rows=[];
    for(let end=count;end>0;end-=5){
     if(gen!==generation || auth?.wallet!==wallet)return;
     status('Checking portfolio proofs · '+rows.length+' of '+count);
     const group=Array.from({length:Math.min(end,5)},(_,i)=>creds.at(wallet,end-i-1).then(digest=>record(digest)));
     rows.push(...await Promise.all(group));
    }
    if(gen===generation && auth?.wallet===wallet){status('');openTranscript(rows,walletLine(wallet),esc)}
   });return;
  }
  if(route==='review'){
   if(!admin)throw Error('Sign in with the administrator wallet to review applications.');
   const list=await api('applications');body.innerHTML=panel('<h2>Registry applications</h2><div id="list"></div>');if(!list.length)$('#list').textContent='No applications yet.';
   for(const p of list){const student=p.kind==='Student';const active=student?await students.enrolled(p.wallet):await creds.hasRole(id('ISSUER_ROLE'),p.wallet);
    const item=document.createElement('article');item.className='item';item.innerHTML='<span class="tag">'+esc(p.kind)+' · '+(active?'Active':'Inactive')+'</span><h3>'+esc(p.name)+'</h3><p>'+esc(p.organization)+' · '+esc(p.email)+'</p><p>'+esc(p.evidence)+'</p><p class="mono">'+esc(p.wallet)+'</p><button>'+(active?'Deactivate':'Approve')+' '+(student?'enrollment':'issuer')+'</button>';body.querySelector('#list').append(item);
    item.querySelector('button').onclick=async e=>{e.target.disabled=true;try{await send(student?students:creds,student?'setEnrollment':active?'revokeRole':'grantRole',student?[p.wallet,!active]:[id('ISSUER_ROLE'),p.wallet]);await render()}catch(err){status(err.shortMessage||err.message,true);e.target.disabled=false}};
   }return;
  }
  body.innerHTML=panel('<h2>Credential details</h2><form id="issue">'+field('Enrolled student wallet','student','placeholder="0x…"')+'<label>Category<select name="category"><option>Course</option><option>Internship</option><option>Certification</option></select></label>'+field('Credential title','title','maxlength="180"')+field('Issuing organization','organization','maxlength="180" value="'+esc(profile?.organization||'')+'"')+'<label>Description<textarea maxlength="2000" name="description"></textarea></label>'+(docs?'<label>Certificate PDF (optional, up to 2 MB)<input type="file" name="pdf" accept="application/pdf,.pdf"></label><small>The PDF is stored by its SHA-256 hash, and the hash is recorded on-chain. Anyone with the credential ID can open it.</small>':'')+submit('Issue credential')+'</form>');
  wire('#issue','submit',async e=>{
   const {pdf:file,...v}=data(e.target);v.student=getAddress(v.student.trim()).toLowerCase();
   let pdfBytes=null,pdfHash=null;
   if(file?.size){
    if(file.size>maxPdfBytes)throw Error('Choose a PDF under 2 MB.');
    pdfBytes=await file.arrayBuffer();
    if(new TextDecoder().decode(pdfBytes.slice(0,5))!=='%PDF-')throw Error('The certificate must be a PDF file.');
    pdfHash=await sha256(pdfBytes);
   }
   const core={version:'1',chainId:String(config.chainId),registry:creds.target.toLowerCase(),issuer:auth.wallet.toLowerCase(),...v};
   if(!queuedProof||Object.keys(core).some(k=>core[k]!==queuedProof[k]))queuedProof={...core,salt:hexlify(randomBytes(32))};
   const {digest}=await api('draft',{proof:queuedProof});
   const attached=pdfHash?(await docs.documents(digest)).sha256Hash:ZeroHash;
   if(pdfHash&&attached!==ZeroHash&&attached!==pdfHash)throw Error('A different certificate PDF is already attached to this credential.');
   const attachPdf=pdfHash&&attached===ZeroHash;
   if(attachPdf){
    status('Uploading certificate PDF…');
    if(await uploadPdf(digest,pdfBytes)!==pdfHash)throw Error('The uploaded PDF hash did not match. Try again.');
   }
   status('Confirming issuance…');
   const transactionHash=(await creds.records(digest)).issuer===ZeroAddress
     ? await send(creds,'issue',[v.student,digest])
     : undefined;
   if(attachPdf){status('Confirm the certificate PDF hash in MetaMask…');await send(docs,'attachDocument',[digest,pdfHash])}
   display([await record(digest,queuedProof)],'Credential issued');queuedProof=null;e.target.reset();status('');
   void showEvidence($('[data-evidence]'),transactionHash);
  });
 }catch(e){if(gen===generation)status(e.shortMessage||e.message,true)}
}
function application(body){
 body.insertAdjacentHTML('beforeend',panel('<h2>Apply for registry access</h2><form id="apply"><label>Application type<select name="kind">'+'<option>Student</option><option>Issuer</option>'+'</select></label>'+field('Full name','name','maxlength="120"')+field('Institution or employer','organization','maxlength="180"')+'<label>Enrollment or issuer eligibility evidence<textarea required maxlength="1000" name="evidence" placeholder="Provide a reference the administrator can check."></textarea></label>'+submit('Submit application')+'</form>'));
 wire('#apply','submit',async e=>{await api('apply',data(e.target));await render()});
}
$('#account').onclick=authView;$('#close').onclick=()=>$('#dialog').close();window.addEventListener('hashchange',render);await render();
await resumeSignIn();
