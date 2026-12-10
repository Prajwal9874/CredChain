import {BrowserProvider,JsonRpcProvider,Contract,ZeroAddress,getAddress,id,randomBytes,hexlify} from '/ethers.js';
import {verifyBatch} from '/batch.js';
import {previewCertificate} from '/experience.js';
import {openTranscript,readProofFile} from '/transcript.js';
import {canonical} from './proof.js';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const config=await fetch('/api/config').then(r=>r.json());
const provider=new JsonRpcProvider(location.origin+'/rpc',config.chainId,{staticNetwork:true,batchMaxCount:1,cacheTimeout:-1});
const students=new Contract(config.addresses.students,config.abis.students,provider);
const creds=new Contract(config.addresses.credentials,config.abis.credentials,provider);
const publicWalletNames=new Map(config.demo.filter(d=>d.displayName).map(d=>[d.wallet.toLowerCase(),d.displayName]));
let ownName=null;
function walletName(wallet){
 const address=wallet.toLowerCase();
 return (address===auth?.wallet.toLowerCase() && ownName) || publicWalletNames.get(address) || null;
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
function save(session){if(auth?.wallet!==session?.wallet)ownName=null;auth=session;queuedProof=null;if(auth)sessionStorage.setItem('cc-session',JSON.stringify(auth));else sessionStorage.removeItem('cc-session');$('#account').textContent=auth?(walletName(auth.wallet)||short(auth.wallet)):'Open workspace'}
save(config.preview?null:auth);
$('#network').textContent=config.live?'Shardeum testnet':config.preview?'Read-only demo':'Local EVM';
if(config.preview){
 $('#account').hidden=true;
 document.querySelectorAll('nav a:not([href="#verify"])').forEach(link=>link.remove());
}
function hero(page,k,title,sub){
 return '<section class="hero" data-page="'+page+'"><div><span class="eyebrow">'+k+'</span><h1>'+title+'</h1><p>'+sub+'</p></div></section>';
}
function panel(inner){return '<section class="panel">'+inner+'</section>'}
function authView(){
 const dialog=$('#dialog');if(!dialog.open)dialog.showModal();
 const a=$('#auth');a.innerHTML=auth?'<p>Connected wallet</p><p class="mono">'+esc(walletLine(auth.wallet))+'</p><button id="logout">Sign out</button>':
 config.live?'<p>Confirm your email, then connect and sign with MetaMask.</p>'+(config.supabase.google?'<button id="google">Continue with Google</button>':'')+'<form id="email">'+field('Email address','email','type="email"')+submit('Send email code')+'</form><div id="otp"></div>':
 '<p>Choose a local demonstration wallet. Each wallet has its own registry permissions.</p><div class="demo">'+config.demo.map((d,i)=>'<button id="demo'+i+'">'+d.name+'</button>').join('')+'</div>';
 a.insertAdjacentHTML('beforeend','<p id="authStatus" role="status"></p>');
 wire('#logout','click',async()=>{try{await api('logout')}finally{save(null);dialog.close();await render()}});
 config.demo.forEach((d,i)=>wire('#demo'+i,'click',async()=>{save(await api('demo',{index:i}));dialog.close();await render()}));
 wire('#google','click',startGoogleSignIn);
 wire('#email','submit',async e=>{
  const email=data(e.target).email;
  await supa('otp',{email,create_user:true});
  $('#otp').innerHTML='<form id="code">'+field('Code from your email','code','autocomplete="one-time-code"')+submit('Connect wallet')+'</form>';
  status('Check your inbox for the sign-in code.',false,$('#authStatus'));
  wire('#code','submit',async e=>{
   const {access_token}=await supa('verify',{email,token:data(e.target).code,type:'email'});
   await connectVerifiedWallet(access_token);
  })
 });
}
async function connectVerifiedWallet(accessToken){
 const signer=await walletSigner(),wallet=await signer.getAddress();
 const challenge=await api('challenge',{wallet,accessToken});
 const signature=await signer.signMessage(challenge.message);
 save(await api('login',{nonce:challenge.nonce,signature}));
 $('#dialog').close();
 await render();
}
const oauthKey='cc-google-pkce';
async function startGoogleSignIn(){
 const verifier=hexlify(randomBytes(32)).slice(2);
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
 const challenge=btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/=+$/,'').replaceAll('+','-').replaceAll('/','_');
 sessionStorage.setItem(oauthKey,verifier);
 const url=new URL('/auth/v1/authorize',config.supabase.url);
 url.search=new URLSearchParams({provider:'google',redirect_to:location.origin+'/?oauth=google',code_challenge:challenge,code_challenge_method:'s256'});
 location.assign(url);
}
async function resumeGoogleSignIn(){
 const url=new URL(location.href);
 if(url.searchParams.get('oauth')!=='google')return;
 const code=url.searchParams.get('code');
 const verifier=sessionStorage.getItem(oauthKey);
 sessionStorage.removeItem(oauthKey);
 history.replaceState(null,'','/#verify');
 if(!config.supabase?.google || auth)return;
 authView();
 if(!code||!verifier){status('Google sign-in could not be completed. Try again.',true,$('#authStatus'));return}
 try{
  const {access_token}=await supa('token?grant_type=pkce',{auth_code:code,code_verifier:verifier});
  const google=$('#google');
  google.textContent='Connect MetaMask';
  const button=google.cloneNode(true);google.replaceWith(button);
  wire('#google','click',()=>connectVerifiedWallet(access_token));
  status('Email sign-in complete. Connect MetaMask to verify your wallet.',false,$('#authStatus'));
 }catch(e){status(e.message,true,$('#authStatus'))}
}
async function supa(method,body){
 const r=await fetch(config.supabase.url+'/auth/v1/'+method,{method:'POST',headers:{apikey:config.supabase.key,'Content-Type':'application/json'},body:JSON.stringify(body)});
 const v=await r.json();if(!r.ok)throw Error(v.msg||v.message||'Email authentication failed.');return v;
}
async function walletSigner(){
 const ethereum=window.ethereum?.providers?.find(p=>p.isMetaMask)||window.ethereum;
 if(!ethereum?.isMetaMask)throw Error('Open CredChain in a browser with the MetaMask extension.');
 await ethereum.request({method:'eth_requestAccounts'});
 if(Number(await ethereum.request({method:'eth_chainId'}))!==8119){
  try{await ethereum.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x1fb7'}]})}
  catch(e){if(e.code!==4902)throw e;await ethereum.request({method:'wallet_addEthereumChain',params:[{chainId:'0x1fb7',chainName:'Shardeum EVM Testnet',nativeCurrency:{name:'Shardeum',symbol:'SHM',decimals:18},rpcUrls:['https://api-mezame.shardeum.org'],blockExplorerUrls:['https://explorer-mezame.shardeum.org']}]})}
 }
 if(Number(await ethereum.request({method:'eth_chainId'}))!==8119)throw Error('Select Shardeum EVM testnet in your wallet.');
 return new BrowserProvider(ethereum).getSigner();
}
async function send(contract,method,args){
 if(!config.live)return (await api('transaction',{to:contract.target,data:contract.interface.encodeFunctionData(method,args)})).hash;
 const signer=await walletSigner();if((await signer.getAddress()).toLowerCase()!==auth.wallet.toLowerCase())throw Error('Select the wallet used to sign in.');
 const tx=await contract.connect(signer)[method](...args);await tx.wait();return tx.hash;
}
function verifyForm(){
 const names={digest:'Credential ID',wallet:'Student wallet',file:'Proof file',batch:'Batch check'};
 return panel('<h2>Look up a record</h2><div class="tabs">'+Object.entries(names).map(([k,n])=>'<button class="'+(tab===k?'on':'')+'" data-tab="'+k+'" aria-label="'+n+'" aria-pressed="'+(tab===k)+'">'+n+'</button>').join('')+'</div><form id="lookup"><div class="row">'+
 (tab==='batch'?'<label>Credential IDs<textarea name="ids" required maxlength="4000" placeholder="Paste up to 50 IDs, one per line"></textarea></label>':tab==='file'?field('Credential proof or transcript bundle','file','type="file" accept=".json,application/json"'):field(names[tab], 'query','spellcheck="false" placeholder="'+(tab==='wallet'?'0x… student address':'0x… credential digest')+'"'))+submit('Verify')+'</div></form>'+
 (config.example?'<button class="link" id="example">Verify a sample credential →</button>':'') );
}
async function record(digest,provided){
 if(!/^0x[0-9a-fA-F]{64}$/.test(digest))throw Error('Enter a 32-byte credential ID beginning with 0x.');
 digest=digest.toLowerCase();const r=await creds.records(digest);
 if(r.issuer===ZeroAddress)throw Error('No credential with this ID exists in this registry.');
 const proof=provided||(auth?await api('details',{digest}):null);
 if(proof && (hashProof(proof)!==digest||proof.student!==r.student.toLowerCase()||proof.issuer!==r.issuer.toLowerCase()||proof.registry!==creds.target.toLowerCase()||proof.chainId!==String(config.chainId)))throw Error('Credential details do not match the on-chain record.');
 return {digest,proof,issuerLabel:walletLine(r.issuer),studentLabel:walletLine(r.student),issued:new Date(Number(r.issuedAt)*1000).toUTCString(),html:'<article class="item"><span class="tag">'+(proof?'Proof matched':'On-chain record')+'</span><h3 style="margin-top:12px">'+esc(proof?.title||'Credential provenance')+'</h3>'+
 (proof?'<p>'+esc(proof.category)+' · '+esc(proof.organization)+'</p><p>'+esc(proof.description)+'</p>':'<p>Upload the holder’s proof file to match its private details.</p>')+
 '<dl>'+[['Issued',new Date(Number(r.issuedAt)*1000).toLocaleString()],['Issuer',walletLine(r.issuer)],['Student',walletLine(r.student)],['Credential ID',digest]].map(([k,v])=>'<dt>'+k+'</dt><dd class="mono">'+esc(v)+'</dd>').join('')+'</dl><div class="actions"><button data-share="'+digest+'">Copy verification link</button><button data-evidence="'+digest+'">View block and transaction</button>'+(proof?'<button data-download="'+digest+'">Download proof</button><button data-print="'+digest+'">View certificate</button>':'')+'</div><div class="chain-evidence" aria-live="polite"></div></article>'};
}
const shardeumExplorer='https://explorer-mezame.shardeum.org';
async function showEvidence(button,transactionHash){
 const target=button.closest('.item').querySelector('.chain-evidence');
 button.disabled=true;
 target.textContent='Reading block and transaction…';
 try{
  const digest=button.dataset.evidence;
  const receipt=await api('evidence',{digest,transactionHash});
  if(!receipt)throw Error('The issuing transaction is unavailable from this registry.');
  const localLink='/?credential='+digest+'&evidence=1#verify';
  const links=config.live
    ? '<a class="button" href="'+shardeumExplorer+'/block/'+receipt.blockNumber+'" target="_blank" rel="noopener noreferrer">Open block '+receipt.blockNumber+'</a><a class="button" href="'+shardeumExplorer+'/tx/'+receipt.transactionHash+'" target="_blank" rel="noopener noreferrer">Open transaction</a>'
    : '<a class="button" href="'+localLink+'">Link to local block details</a>';
  target.innerHTML='<h4>'+ (config.live?'Shardeum testnet':'Local demo chain')+'</h4><dl><dt>Block</dt><dd>'+receipt.blockNumber+'</dd><dt>Block hash</dt><dd class="mono">'+esc(receipt.blockHash)+'</dd><dt>Transaction</dt><dd class="mono">'+esc(receipt.transactionHash)+'</dd></dl><div class="actions">'+links+'</div>';
  button.hidden=true;
 }catch(e){target.textContent=e.message;button.disabled=false}
}
function display(records,title,more=''){
 $('#results').innerHTML=panel('<h2>'+esc(title)+'</h2>'+records.map(r=>r.html).join('')+more);
 document.querySelectorAll('[data-evidence]').forEach(b=>b.onclick=()=>showEvidence(b));
 document.querySelectorAll('[data-print]').forEach(b=>b.onclick=()=>previewCertificate(records.find(r=>r.digest===b.dataset.print),esc));
 document.querySelectorAll('[data-share]').forEach(b=>b.onclick=async()=>{
  const link=new URL('/',location.origin);link.searchParams.set('credential',b.dataset.share);link.hash='verify';
  try{await navigator.clipboard.writeText(link.href);status((config.live||config.preview)?'Verification link copied.':'Link copied. This local registry link opens on this laptop.')}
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
 const gen=++generation;const route=location.hash.slice(1)||'verify';
 const pages={verify:['PUBLIC VERIFIER','Verify a credential','Check academic records against the registry and trace them to the issuing wallet.'],portfolio:['STUDENT WORKSPACE','My portfolio','Manage your enrollment and download proofs to share with evaluators.'],issue:['ISSUER WORKSPACE','Issue a credential','Record a course, internship or certification for an enrolled student.'],review:['ADMINISTRATION','Review applications','Check identities and evidence before granting registry permissions.']};
 if(!pages[route] || (config.preview && route!=='verify')){location.hash='verify';return}
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.hash===('#'+route)));
 $('#main').innerHTML=hero(route,...pages[route])+'<div id="body"></div><p id="status" role="status"></p><div id="results" aria-live="polite"></div>';
 const body=$('#body');
 if(route==='verify'){
  body.innerHTML='<div class="verify-layout">'+verifyForm()+'<section class="ledger"><h2>Registry details</h2><dl><dt>Network</dt><dd>'+ (config.live?'Shardeum testnet':config.preview?'Hosted demo chain':'Local demonstration')+'</dd><dt>Chain ID</dt><dd>'+config.chainId+'</dd><dt>Credential registry</dt><dd title="'+esc(creds.target)+'">'+short(creds.target)+'</dd></dl></section></div>';
  if(config.preview)body.insertAdjacentHTML('afterbegin','<p class="notice">Read-only preview with sample credentials on a hosted demo chain. Sign-in and issuance require a live Shardeum registry.</p>');
  const incoming=new URL(location.href).searchParams.get('credential');
  if(incoming){
   const showBlock=new URL(location.href).searchParams.get('evidence')==='1';
   try{
    const row=await record(incoming);
    if(gen===generation){
     display([row],'Verification result');
     if(showBlock)void showEvidence($('[data-evidence]'));
    }
   }catch(e){if(gen===generation)status(e.message,true)}
  }
  document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;render()});
  wire('#example','click',async()=>{status('');display([await record(config.example)],'Verification result')});
  wire('#lookup','submit',async e=>{
   $('#results').innerHTML='';status('Reading registry…');
   const v=data(e.target);if(tab==='batch')await verifyBatch(v.ids,creds,esc);else if(tab==='wallet')await portfolio(v.query.trim());
   else if(tab==='file'){const verified=await readProofFile(v.file,record,hashProof);display(verified.rows,verified.title)}
   else display([await record(v.query.trim())],'Verification result');status('');
  });return;
 }
 if(!auth){body.innerHTML=panel('<h2>Connect your workspace</h2><p>Sign in to access your wallet’s records and permissions.</p><button class="primary" id="open">Open workspace</button>');wire('#open','click',authView);return}
 try{
  const {profile,roles:{student:enrolled,issuer,administrator:admin}}=await api('me');
  if(gen!==generation)return;
  ownName=profile?.name||null;
  $('#account').textContent=walletName(auth.wallet)||short(auth.wallet);
  if(route==='portfolio'){
   body.innerHTML=panel('<h2>'+esc(profile?.name||'Wallet profile')+'</h2><p class="mono">'+esc(auth.wallet)+'</p><span class="tag">'+(admin?'Administrator':enrolled?'Enrolled student':issuer?'Authorized issuer':profile?'Application on file':'Unregistered')+'</span>');
   if(!profile&&!enrolled&&!issuer&&!admin) application(body);if(profile&&!enrolled&&!issuer)body.insertAdjacentHTML('beforeend',panel('<h2>Application on file</h2><p>'+esc(profile.name)+' · '+esc(profile.organization)+' · '+esc(profile.kind)+'</p><p>An administrator manages your enrollment or issuer access.</p>'));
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
  if(!issuer){body.innerHTML=panel('<h2>Issuer approval required</h2><p>Apply with your institutional identity. An administrator reviews issuer eligibility before enabling issuance.</p>');if(!profile)application(body,'Issuer');return}
  body.innerHTML=panel('<h2>Credential details</h2><form id="issue">'+field('Enrolled student wallet','student','placeholder="0x…"')+'<label>Category<select name="category"><option>Course</option><option>Internship</option><option>Certification</option></select></label>'+field('Credential title','title','maxlength="180"')+field('Issuing organization','organization','maxlength="180" value="'+esc(profile?.organization||'')+'"')+'<label>Description<textarea maxlength="2000" name="description"></textarea></label>'+submit('Issue credential')+'</form>');
  wire('#issue','submit',async e=>{
   const v=data(e.target);v.student=getAddress(v.student.trim()).toLowerCase();
   const core={version:'1',chainId:String(config.chainId),registry:creds.target.toLowerCase(),issuer:auth.wallet.toLowerCase(),...v};
   if(!queuedProof||Object.keys(core).some(k=>core[k]!==queuedProof[k]))queuedProof={...core,salt:hexlify(randomBytes(32))};
   const {digest}=await api('draft',{proof:queuedProof});status('Confirming issuance…');
   const transactionHash=(await creds.records(digest)).issuer===ZeroAddress
     ? await send(creds,'issue',[v.student,digest])
     : undefined;
   display([await record(digest,queuedProof)],'Credential issued');queuedProof=null;e.target.reset();status('');
   void showEvidence($('[data-evidence]'),transactionHash);
  });
 }catch(e){if(gen===generation)status(e.shortMessage||e.message,true)}
}
function application(body,kind='Student'){
 body.insertAdjacentHTML('beforeend',panel('<h2>Apply for registry access</h2><form id="apply"><label>Application type<select name="kind">'+[kind,kind==='Student'?'Issuer':'Student'].map(x=>'<option>'+x+'</option>').join('')+'</select></label>'+field('Full name','name','maxlength="120"')+field('Institution or employer','organization','maxlength="180"')+'<label>Enrollment or issuer eligibility evidence<textarea required maxlength="1000" name="evidence" placeholder="Provide a reference the administrator can check."></textarea></label>'+submit('Submit application')+'</form>'));
 wire('#apply','submit',async e=>{await api('apply',data(e.target));location.hash='portfolio';await render()});
}
$('#account').onclick=authView;$('#close').onclick=()=>$('#dialog').close();window.addEventListener('hashchange',render);await render();
await resumeGoogleSignIn();
