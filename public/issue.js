// Issuer workspace: one credential at a time, or a reviewed batch from a CSV file.
import {ZeroAddress,ZeroHash,getAddress,randomBytes,hexlify,formatEther} from '/ethers.js';
import {$,esc,data,field,submit,panel,status,wire,api,accountDetails,config,state,creds,docs,students,send,uploadPdf,short} from '/core.js';
import {record,display,showEvidence} from '/records.js';
import {sha256,maxPdfBytes} from '/document.js';
import {parseCsv,downloadCsv} from '/csv.js';

const categories=['Course','Internship','Certification'];
const batchLimit=50;
let queuedProof=null,mode='single';

// A retry with unchanged details reuses the same salt, so it reconciles with the first attempt.
function proofFor(details,previous){
  const core={version:'1',chainId:String(config.chainId),registry:creds.target.toLowerCase(),issuer:state.auth.wallet.toLowerCase(),...details};
  if(previous&&Object.keys(core).every(k=>core[k]===previous[k]))return previous;
  return {...core,salt:hexlify(randomBytes(32))};
}
// Saves the proof, then sends issue() only if the credential is not already on-chain.
async function issueProof(proof){
  const {digest}=await api('draft',{proof});
  const existing=(await creds.records(digest)).issuer!==ZeroAddress;
  const transactionHash=existing?undefined:await send(creds,'issue',[proof.student,digest]);
  return {digest,transactionHash};
}

// The issuer's setup at a glance: wallet, access and what the fee balance covers.
const faucet=config.chainId===11155111?'https://cloud.google.com/application/web3/faucet/ethereum/sepolia':null;
async function setupChecklist(target,profile){
  const me=await accountDetails().catch(()=>null),fees=me?.fees;
  let money='<li class="off"><b>Fee balance</b>Unavailable right now. Each credential is a small '+esc(config.network.name)+' transaction.</li>';
  if(fees){
    const balance=BigInt(fees.balance),each=BigInt(fees.perCredential)||1n,withPdf=each+BigInt(fees.perAttachment);
    const eth=Number(formatEther(balance)).toLocaleString(undefined,{maximumFractionDigits:4});
    const help=faucet?' Get free test ETH from a <a href="'+faucet+'" target="_blank" rel="noopener noreferrer">Sepolia faucet</a> for this wallet.':'';
    money=balance<each
      ?'<li class="alarm"><b>Not enough test ETH for fees</b>'+eth+' '+esc(config.network.name)+' ETH in this wallet.'+help+'</li>'
      :'<li class="done"><b>'+eth+' test ETH for fees</b>Enough for about '+(balance/each).toLocaleString()+' credentials, or '+(balance/withPdf).toLocaleString()+' with PDFs.'+(balance<each*10n?help:'')+'</li>';
  }
  target.innerHTML='<ol class="history setup-check">'+
    '<li class="done"><b>Wallet linked</b><span class="mono">'+esc(short(state.auth.wallet))+'</span></li>'+
    '<li class="done"><b>Issuing access</b>'+esc(profile?.organization||'Approved issuer')+'</li>'+money+'</ol>';
}

export function issuePage(body,profile){
  body.innerHTML='<div id="setupCheck"></div><div class="tabs issue-tabs"><button data-mode="single" class="'+(mode==='single'?'on':'')+'" aria-pressed="'+(mode==='single')+'">One credential</button><button data-mode="batch" class="'+(mode==='batch'?'on':'')+'" aria-pressed="'+(mode==='batch')+'">Batch from CSV</button></div><div id="issueBody"></div>';
  body.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;issuePage(body,profile)});
  void setupChecklist($('#setupCheck'),profile);
  if(mode==='batch')batchForm($('#issueBody'),profile);
  else singleForm($('#issueBody'),profile);
}

function singleForm(target,profile){
  target.innerHTML=panel('<h2>Credential details</h2><form id="issue">'+field('Enrolled student wallet','student','placeholder="0x…"')+
    '<label>Category<select name="category">'+categories.map(c=>'<option>'+c+'</option>').join('')+'</select></label>'+
    field('Credential title','title','maxlength="180"')+field('Issuing organization','organization','maxlength="180" value="'+esc(profile?.organization||'')+'"')+
    '<label>Description<textarea maxlength="2000" name="description"></textarea></label>'+
    (docs?'<label>Certificate PDF (optional, up to 2 MB)<input type="file" name="pdf" accept="application/pdf,.pdf"></label><small>The PDF is stored by its SHA-256 hash, and the hash is recorded on-chain. Anyone with the credential ID can open it.</small>':'')+
    submit('Issue credential')+'</form>');
  wire('#issue','submit',async e=>{
    const {pdf:file,...v}=data(e.target);
    v.student=getAddress(v.student.trim()).toLowerCase();
    let pdfBytes=null,pdfHash=null;
    if(file?.size){
      if(file.size>maxPdfBytes)throw Error('Choose a PDF under 2 MB.');
      pdfBytes=await file.arrayBuffer();
      if(new TextDecoder().decode(pdfBytes.slice(0,5))!=='%PDF-')throw Error('The certificate must be a PDF file.');
      pdfHash=await sha256(pdfBytes);
    }
    queuedProof=proofFor(v,queuedProof);
    const {digest}=await api('draft',{proof:queuedProof});
    const attached=pdfHash?(await docs.documents(digest)).sha256Hash:ZeroHash;
    if(pdfHash&&attached!==ZeroHash&&attached!==pdfHash)throw Error('A different certificate PDF is already attached to this credential.');
    const attachPdf=pdfHash&&attached===ZeroHash;
    if(attachPdf){
      status('Uploading certificate PDF…');
      if(await uploadPdf(digest,pdfBytes)!==pdfHash)throw Error('The uploaded PDF hash did not match. Try again.');
    }
    status('Confirming issuance…');
    const {transactionHash}=await issueProof(queuedProof);
    if(attachPdf){status('Confirm the certificate PDF hash in MetaMask…');await send(docs,'attachDocument',[digest,pdfHash])}
    display([await record(digest,queuedProof)],'Credential issued');
    queuedProof=null;e.target.reset();status('');
    void showEvidence($('[data-evidence]'),transactionHash);
  });
}

// Batch progress, including each row's salted proof, survives a reload so an interrupted batch resumes
// without issuing duplicates. It is kept in this browser only and cleared when the batch finishes.
const batchKey=()=>'cc-batch-'+state.auth.wallet.toLowerCase();
const loadBatch=()=>{try{return JSON.parse(localStorage.getItem(batchKey())||'null')}catch{return null}};
const saveBatch=batch=>batch?localStorage.setItem(batchKey(),JSON.stringify(batch)):localStorage.removeItem(batchKey());

function batchForm(target,profile){
  const template=[['student','category','title','organization','description'],['0x0000000000000000000000000000000000000000','Course','Example course title',profile?.organization||'Example University','Optional description']];
  target.innerHTML=panel('<h2>Issue from a CSV file</h2><p>Columns: <code>student</code>, <code>category</code> (Course, Internship or Certification), <code>title</code>, <code>organization</code> and <code>description</code>. Up to '+batchLimit+' rows. Each credential needs its own MetaMask confirmation. If the batch is interrupted, reopen this tab to resume where it stopped.</p>'+
    '<form id="batchFile"><div class="row">'+field('CSV file','file','type="file" accept=".csv,text/csv"')+submit('Check rows')+'</div></form><div class="actions"><button id="batchTemplate" type="button">Download template</button></div>')+'<div id="batchRows"></div>';
  $('#batchTemplate').onclick=()=>downloadCsv(template,'CredChain-batch-template.csv');
  wire('#batchFile','submit',async e=>{
    const file=data(e.target).file;
    if(!file?.size)throw Error('Choose a CSV file.');
    if(file.size>512*1024)throw Error('Choose a CSV file under 512 KB.');
    status('Checking rows against the registry…');
    const batch={rows:await checkRows(await file.text(),profile)};
    saveBatch(batch);status('');
    showBatch(batch);
  });
  const saved=loadBatch();
  if(saved){showBatch(saved);status('A batch from this browser is waiting. Continue it, or check a new file to replace it.')}
}

async function checkRows(text,profile){
  const [header,...lines]=parseCsv(text);
  const columns=(header||[]).map(h=>h.trim().toLowerCase());
  for(const required of ['student','category','title'])if(!columns.includes(required))throw Error('The CSV needs a "'+required+'" column.');
  if(!lines.length)throw Error('The CSV has no credential rows.');
  if(lines.length>batchLimit)throw Error('Issue at most '+batchLimit+' credentials per batch.');
  const value=(line,name)=>(line[columns.indexOf(name)]??'').trim();
  return Promise.all(lines.map(async(line,i)=>{
    const details={student:value(line,'student'),category:value(line,'category'),title:value(line,'title'),organization:value(line,'organization')||profile?.organization||'',description:value(line,'description')};
    const row={line:i+2,details,state:'ready',message:''};
    try{
      try{details.student=getAddress(details.student).toLowerCase()}catch{throw Error('Invalid student wallet')}
      const category=categories.find(c=>c.toLowerCase()===details.category.toLowerCase());
      if(!category)throw Error('Category must be Course, Internship or Certification');
      details.category=category;
      if(!details.title||details.title.length>180)throw Error('Title is required, up to 180 characters');
      if(!details.organization||details.organization.length>180)throw Error('Organization is required, up to 180 characters');
      if(details.description.length>2000)throw Error('Description is over 2000 characters');
      if(!await students.enrolled(details.student))throw Error('Student is not enrolled');
    }catch(e){row.state='invalid';row.message=e.message}
    return row;
  }));
}

function showBatch(batch){
  const counts=s=>batch.rows.filter(r=>r.state===s).length;
  const pending=batch.rows.filter(r=>r.state==='ready'||r.state==='failed');
  const label={ready:'Ready',invalid:'Fix and re-upload',issued:'Issued',failed:'Not issued'};
  $('#batchRows').innerHTML=panel('<h2>Batch · '+batch.rows.length+' row'+(batch.rows.length===1?'':'s')+'</h2><p>'+counts('issued')+' issued · '+pending.length+' to issue · '+counts('invalid')+' with problems</p>'+
    '<div class="batch-table" role="table"><div class="batch-head" role="row"><span>Row</span><span>Student</span><span>Title</span><span>Status</span></div>'+
    batch.rows.map(r=>'<div class="batch-entry state-'+r.state+'" role="row"><span>'+r.line+'</span><span class="mono" title="'+esc(r.details.student)+'">'+esc(/^0x[0-9a-f]{40}$/.test(r.details.student)?short(r.details.student):r.details.student)+'</span><span>'+esc(r.details.title)+'</span><span><strong>'+label[r.state]+'</strong>'+(r.message?'<small>'+esc(r.message)+'</small>':'')+(r.digest?'<small class="mono">'+esc(r.digest)+'</small>':'')+'</span></div>').join('')+'</div>'+
    '<div class="actions">'+(pending.length?'<button class="primary" id="runBatch">'+(counts('issued')?'Continue':'Issue')+' '+pending.length+' credential'+(pending.length===1?'':'s')+'</button>':'')+
    (counts('issued')?'<button id="batchResults">Download results CSV</button>':'')+'<button id="clearBatch">'+(pending.length?'Discard batch':'Finish')+'</button></div>');
  wire('#runBatch','click',()=>runBatch(batch));
  const results=$('#batchResults');
  if(results)results.onclick=()=>downloadCsv([['row','student','title','status','credential_id'],...batch.rows.map(r=>[r.line,r.details.student,r.details.title,label[r.state],r.digest||''])],'CredChain-batch-results.csv');
  $('#clearBatch').onclick=()=>{saveBatch(null);$('#batchRows').innerHTML='';status('')};
}

async function runBatch(batch){
  const todo=batch.rows.filter(r=>r.state==='ready'||r.state==='failed');
  for(const [i,row] of todo.entries()){
    status('Issuing '+(i+1)+' of '+todo.length+' · confirm in MetaMask…');
    try{
      row.proof=proofFor(row.details,row.proof);
      saveBatch(batch);
      const {digest}=await issueProof(row.proof);
      Object.assign(row,{state:'issued',digest,message:''});
      delete row.proof;
    }catch(e){
      Object.assign(row,{state:'failed',message:e.shortMessage||e.message});
      saveBatch(batch);showBatch(batch);
      status('The batch stopped at row '+row.line+'. Continue to retry it; rows already issued are kept.',true);
      return;
    }
    saveBatch(batch);showBatch(batch);
  }
  status('Batch complete. Download the results to keep each credential ID.');
}
