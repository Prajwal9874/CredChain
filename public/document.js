// Certificate PDFs are displayed only when their SHA-256 hash matches the DocumentRegistry.
const dialog=document.querySelector('#pdfViewer');
const check=dialog.querySelector('.pdf-check');
const details=dialog.querySelector('.pdf-proof');
const frame=dialog.querySelector('iframe');
const actions=dialog.querySelector('.pdf-actions');
let objectUrl=null,opened=0;
export const maxPdfBytes=2*1024*1024;

export async function sha256(buffer){
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',buffer));
  return '0x'+Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
}
export function documentLink(digest){
  const link=new URL('/',location.origin);
  link.searchParams.set('credential',digest);link.searchParams.set('pdf','1');link.hash='verify';
  return link.href;
}
function reset(){
  if(objectUrl)URL.revokeObjectURL(objectUrl);
  objectUrl=null;frame.removeAttribute('src');frame.hidden=true;actions.hidden=true;details.replaceChildren();
}
dialog.querySelector('[data-close]').onclick=()=>dialog.close();
// The close event is queued, so ignore it if the viewer was reopened in the meantime.
dialog.addEventListener('close',()=>{if(!dialog.open){opened++;reset()}});

export async function openDocument(digest,{documents,revocations=null,network,evidence,escape}){
  const run=++opened;
  reset();
  check.className='pdf-check notice';check.textContent='Reading the certificate hash from '+network.name+'…';
  if(dialog.open)dialog.close();
  dialog.showModal();
  const row=(name,value)=>'<dt>'+name+'</dt><dd class="mono">'+value+'</dd>';
  try{
    const stored=await documents.documents(digest);
    if(/^0x0{64}$/.test(stored.sha256Hash))throw Error('No certificate PDF is attached to this credential.');
    const expected=stored.sha256Hash.toLowerCase(),block=Number(stored.blockNumber);
    const blockLink='<a href="'+escape(network.explorerUrl)+'/block/'+block+'" target="_blank" rel="noopener noreferrer">'+block+'</a>';
    details.innerHTML=row('Credential ID',escape(digest))+row('On-chain SHA-256',escape(expected))+row('Recorded in block',blockLink);
    if(run!==opened)return;
    check.textContent='Downloading the PDF and checking its hash…';
    const response=await fetch('/documents/'+expected.slice(2)+'.pdf');
    if(!response.ok)throw Error('The certificate PDF is unavailable from storage.');
    const buffer=await response.arrayBuffer();
    if(buffer.byteLength>maxPdfBytes)throw Error('The stored file is larger than a CredChain certificate.');
    const actual=await sha256(buffer);
    if(run!==opened)return;
    details.insertAdjacentHTML('beforeend',row('Downloaded SHA-256',escape(actual)));
    if(actual!==expected)throw Error('The stored PDF does not match the hash recorded on-chain. It has not been displayed.');
    objectUrl=URL.createObjectURL(new Blob([buffer],{type:'application/pdf'}));
    frame.src=objectUrl;frame.hidden=false;
    actions.hidden=false;
    actions.querySelector('[data-download]').href=objectUrl;
    actions.querySelector('[data-download]').download='CredChain-certificate-'+digest.slice(2,14)+'.pdf';
    actions.querySelector('[data-tab]').href=objectUrl;
    actions.querySelector('[data-copy]').onclick=async()=>{
      try{await navigator.clipboard.writeText(documentLink(digest));check.textContent='Certificate link copied.'}
      catch{check.textContent='Certificate link: '+documentLink(digest)}
    };
    const revoked=revocations&&(await revocations.revocations(digest)).revokedAt>0n;
    check.className='pdf-check notice '+(revoked?'error':'verified');
    check.textContent=revoked?'This PDF matches the hash recorded in block '+block+', but the credential has been revoked. Do not accept it.':'Verified · this PDF matches the SHA-256 hash recorded in block '+block+'.';
    const tx=await evidence(digest).catch(()=>null);
    if(run===opened&&tx?.transactionHash)details.insertAdjacentHTML('beforeend',row('Transaction','<a href="'+escape(network.explorerUrl)+'/tx/'+escape(tx.transactionHash)+'" target="_blank" rel="noopener noreferrer">'+escape(tx.transactionHash)+'</a>'));
  }catch(e){
    if(run!==opened)return;
    check.className='pdf-check notice error';check.textContent=e.shortMessage||e.message;
  }
}
