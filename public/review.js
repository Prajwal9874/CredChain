// Applications: applicants register or reapply; administrators approve on-chain or reject with a note.
import {$,esc,data,field,submit,panel,status,wire,api,forgetAccount,hooks,students,creds,issuerRole,send} from '/core.js';

const statusLabel={pending:'Awaiting review',approved:'Approved',rejected:'Rejected'};

function applicationForm(profile,heading){
  const kinds=['Student','Issuer'].map(k=>'<option'+(profile?.kind===k?' selected':'')+'>'+k+'</option>').join('');
  const value=key=>profile?'value="'+esc(profile[key])+'"':'';
  return panel('<h2>'+heading+'</h2><form id="apply"><label>Application type<select name="kind">'+kinds+'</select></label>'+
    field('Full name','name','maxlength="120" '+value('name'))+field('Institution or employer','organization','maxlength="180" '+value('organization'))+
    '<label>Enrollment or issuer eligibility evidence<textarea required maxlength="1000" name="evidence" placeholder="Provide a reference the administrator can check.">'+esc(profile?.evidence||'')+'</textarea></label>'+
    '<p class="form-note">Issuers: once you are approved, the institution name above is shown to anyone who verifies a credential you issue.</p>'+
    submit(profile?'Resubmit application':'Submit application')+'</form>');
}

const day=value=>value?new Date(value).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'}):'';
// Where an application stands: submitted, reviewed, and access switched on by the administrator.
function timeline(profile){
  const issuer=profile.kind==='Issuer',state=profile.status||'pending';
  const step=(cls,title,text)=>'<li class="'+cls+'"><b>'+title+'</b>'+esc(text)+'</li>';
  const access=issuer?'Issuing access':'Enrollment';
  return '<ol class="history">'+step('done','Submitted',day(profile.submitted_at)||'Application received')+
    (state==='rejected'?step('alarm','Not approved',day(profile.reviewed_at)||'See the note below'):
     state==='approved'?step('done','Approved',day(profile.reviewed_at)):step('now','In review','An administrator checks your evidence'))+
    (state==='approved'?step('off',access+' not active','Contact the registry administrator'):
     state==='rejected'?step('off','Resubmit','Correct the details and apply again'):step('off',access+' on-chain',issuer?'Then the Issue page opens':'Then credentials can be issued to you'))+'</ol>';
}

export function registerPage(body,profile){
  if(!profile){
    body.innerHTML=applicationForm(null,'Apply for registry access');
  }else if(profile.status==='rejected'){
    body.innerHTML=panel('<h2>Application not approved</h2><p>'+esc(profile.name)+' · '+esc(profile.organization)+' · '+esc(profile.kind)+'</p>'+timeline(profile)+'<div class="review-note"><strong>Administrator note</strong><p>'+esc(profile.review_note||'No note given.')+'</p></div>')+applicationForm(profile,'Resubmit your application');
  }else{
    body.innerHTML=panel('<h2>Your application</h2><p>'+esc(profile.name)+' · '+esc(profile.organization)+' · '+esc(profile.kind)+'</p>'+timeline(profile)+
      (profile.review_note?'<div class="review-note"><strong>Administrator note</strong><p>'+esc(profile.review_note)+'</p></div>':'')+
      '<p>'+(profile.status==='approved'?'Your application was approved, but access is not active on the registry right now.':'This page updates by itself once access is switched on; you do not need to apply again.')+'</p>');
  }
  wire('#apply','submit',async e=>{await api('apply',data(e.target));forgetAccount();await hooks.render()});
}

export async function reviewPage(body){
  const list=await api('applications');
  const order={pending:0,rejected:1,approved:2};
  list.sort((a,b)=>(order[a.status||'pending']-order[b.status||'pending'])||String(b.submitted_at).localeCompare(String(a.submitted_at)));
  body.innerHTML=panel('<h2>Registry applications</h2><div id="list"></div>');
  if(!list.length){$('#list').textContent='No applications yet.';return}
  const active=await Promise.all(list.map(p=>p.kind==='Student'?students.enrolled(p.wallet):creds.hasRole(issuerRole,p.wallet)));
  list.forEach((p,i)=>$('#list').append(applicationCard(p,active[i])));
}

function applicationCard(p,active){
  const student=p.kind==='Student',what=student?'enrollment':'issuer';
  const item=document.createElement('article');
  item.className='item application state-'+(p.status||'pending');
  item.innerHTML='<span class="tag">'+esc(p.kind)+' · '+(active?'Active on-chain':'Inactive')+'</span> <span class="tag review-'+(p.status||'pending')+'">'+statusLabel[p.status||'pending']+'</span>'+
    '<h3>'+esc(p.name)+'</h3><p>'+esc(p.organization)+' · '+esc(p.email)+'</p>'+
    (p.emailKind?'<p class="email-kind'+(p.emailKind.personal?' personal':'')+'">'+(p.emailKind.personal?'Personal email provider. Check the evidence before approving.':'Signed in with an address at '+esc(p.emailKind.domain)+'. Check it belongs to '+esc(p.organization)+'.')+'</p>':'')+
    '<p>'+esc(p.evidence)+'</p><p class="mono">'+esc(p.wallet)+'</p>'+
    (p.review_note?'<div class="review-note"><strong>Note to applicant</strong><p>'+esc(p.review_note)+'</p></div>':'')+
    '<div class="actions">'+(active?'<button data-act="toggle">Deactivate '+what+'</button>':'<button class="primary" data-act="toggle">Approve '+what+'</button>'+(p.status!=='rejected'?'<button data-act="reject">Reject</button>':''))+'</div><div class="record-action"></div>';
  const area=item.querySelector('.record-action');
  wire(item.querySelector('[data-act="toggle"]'),'click',async()=>{
    status((active?'Deactivating':'Approving')+' '+what+' · confirm in MetaMask…',false,area);
    try{
      await send(student?students:creds,student?'setEnrollment':active?'revokeRole':'grantRole',student?[p.wallet,!active]:[issuerRole,p.wallet]);
      const result=active?null:await api('review',{wallet:p.wallet,decision:'approved'});
      await hooks.render();
      const funding=result?.funding;
      if(funding?.transactionHash)status('Issuer approved. Sent '+funding.amount+' test ETH for fees in transaction '+funding.transactionHash+'.');
      else if(funding?.skipped)status('Issuer approved. '+funding.skipped);
    }catch(e){status(e.shortMessage||e.message,true,area)}
  });
  const reject=item.querySelector('[data-act="reject"]');
  if(reject)reject.onclick=()=>{
    area.innerHTML='<form class="reject-form"><label>Reason shown to the applicant<textarea name="note" required maxlength="1000" placeholder="Explain what to correct before resubmitting."></textarea></label><div class="actions"><button class="danger" type="submit">Reject application</button><button type="button" data-cancel>Cancel</button></div></form>';
    area.querySelector('[data-cancel]').onclick=()=>{area.innerHTML=''};
    wire(area.querySelector('form'),'submit',async e=>{
      try{await api('review',{wallet:p.wallet,decision:'rejected',note:data(e.target).note})}
      catch(err){status(err.message,true,area);return}
      await hooks.render();
    });
  };
  return item;
}
