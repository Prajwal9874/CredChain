const limit = 50;
const format = 'credchain.transcript.v1';
const dialog = document.querySelector('#transcript');
const content = dialog.querySelector('.transcript-body');
const countLabel = dialog.querySelector('output');
const actions = [...dialog.querySelectorAll('[data-export]')];
let records = [];

function selected() {
  return [...content.querySelectorAll('input:checked')].map(input=>records[Number(input.value)]);
}
function updateSelection() {
  const size=selected().length;
  countLabel.textContent=size+' selected · maximum '+limit;
  actions.forEach(button=>button.disabled=size===0||size>limit);
}
dialog.querySelector('[data-close]').onclick=()=>dialog.close();
dialog.addEventListener('close',()=>{records=[];content.replaceChildren();});
content.onchange=updateSelection;
dialog.querySelector('[data-export="print"]').onclick=()=>window.print();
dialog.querySelector('[data-export="file"]').onclick=()=>{
  const bundle={format,proofs:selected().map(r=>r.proof)};
  const url=URL.createObjectURL(new Blob([JSON.stringify(bundle,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='CredChain-transcript.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
export function openTranscript(rows,wallet,escape) {
  records=rows.filter(row=>row.proof);
  if(!records.length)throw Error('No matched proof files are available for this wallet.');
  dialog.querySelector('.subject').textContent=wallet;
  const missing=rows.length-records.length;
  dialog.querySelector('.instructions').textContent='Choose up to 50 credentials to print or share. The proof bundle includes the selected credential details.'+(missing?' '+missing+' on-chain record(s) lack a matching private proof.':'');
  content.innerHTML=records.map((row,i)=>{
    const p=row.proof;
    // Revoked credentials are listed but left unselected.
    return '<label class="transcript-entry'+(row.revocation?' revoked':'')+'"><input type="checkbox" value="'+i+'" '+(i<limit&&!row.revocation?'checked':'')+'><span><small>'+escape(p.category)+' · '+escape(row.issued)+(row.revocation?' · REVOKED':'')+'</small><strong>'+escape(p.title)+'</strong><span>'+escape(p.organization)+'</span><span class="transcript-evidence">Issuer '+escape(row.issuerLabel)+'<br>Credential ID '+escape(row.digest)+'</span></span></label>';
  }).join('');
  updateSelection();dialog.showModal();
}
export async function readProofFile(file,record,hashProof){
  if(file.size>2*1024*1024)throw Error('Choose a proof or transcript file under 2 MB.');
  const document=JSON.parse(await file.text());
  if(document?.format!==format)return {rows:[await record(hashProof(document),document)],title:'Verification result'};
  const proofs=document.proofs;
  if(!Array.isArray(proofs)||!proofs.length||proofs.length>limit)throw Error('A transcript must include 1–50 credentials.');
  const ids=proofs.map(hashProof);
  if(new Set(ids).size!==ids.length||proofs.some(p=>p.student!==proofs[0].student))throw Error('The transcript must contain distinct credentials for one student.');
  const rows=[];
  for(let i=0;i<proofs.length;i+=5){
    rows.push(...await Promise.all(proofs.slice(i,i+5).map((proof,j)=>record(ids[i+j],proof))));
  }
  const revoked=rows.filter(r=>r.revocation).length;
  return {rows,title:'Transcript checked · '+rows.length+' credential'+(rows.length===1?'':'s')+(revoked?' · '+revoked+' revoked':' · all valid')};
}
