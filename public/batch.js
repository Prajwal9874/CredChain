export async function verifyBatch(input,registry,escape,revocations=null){
 const ids=[...new Set(input.trim().split(/[\s,]+/).map(x=>x.toLowerCase()))];
 if(ids.length>50||!input.trim())throw Error('Enter between 1 and 50 credential IDs.');
 const rows=[];
 for(let start=0;start<ids.length;start+=5){
   const chunk=await Promise.all(ids.slice(start,start+5).map(async digest=>{
     if(!/^0x[0-9a-f]{64}$/.test(digest))return {digest,state:'Invalid ID'};
     try{
       const r=await registry.records(digest);
       if(/^0x0{40}$/.test(r.issuer))return {digest,state:'No record'};
       const revoked=revocations?(await revocations.revocations(digest)).revokedAt>0n:false;
       return {digest,state:revoked?'Revoked':'On-chain record',student:r.student,issuer:r.issuer,issued:new Date(Number(r.issuedAt)*1000).toISOString()};
     }catch{return {digest,state:'Read failed'}}
   }));
   rows.push(...chunk);
 }
 const results=document.querySelector('#results');
 const found=rows.filter(r=>r.state==='On-chain record'||r.state==='Revoked').length;
 results.innerHTML='<section class="panel"><h2>Batch results</h2><p>'+found+' of '+rows.length+' IDs found in this registry'+(rows.some(r=>r.state==='Revoked')?' · '+rows.filter(r=>r.state==='Revoked').length+' revoked':'')+'.</p><div class="batch-list">'+rows.map(r=>'<div class="batch-row'+(r.state==='Revoked'?' revoked':'')+'"><code>'+escape(r.digest)+'</code><strong>'+r.state+'</strong></div>').join('')+'</div><button id="exportBatch">Export CSV</button></section>';
 document.querySelector('#exportBatch').onclick=()=>{
   const cols=['digest','state','student','issuer','issued'];
   const csvCell=v=>{let s=String(v||'');if(/^[=+\-@]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};
   const csv=[cols.join(','),...rows.map(row=>cols.map(c=>csvCell(row[c])).join(','))].join('\r\n');
   const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
   const a=document.createElement('a');a.href=url;a.download='CredChain-verification.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
}
