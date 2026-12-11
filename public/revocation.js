// Revocation reasons match the codes accepted by RevocationRegistry.revoke.
export const reasons={1:'Issued in error',2:'Superseded by a new credential',3:'Withdrawn by the institution',4:'Fraud or misconduct'};

// Reads a credential's revocation, or null when it stands or revocation is not configured.
export async function readRevocation(revocations,digest){
  if(!revocations)return null;
  const r=await revocations.revocations(digest);
  if(!r.revokedAt)return null;
  return {revokedAt:new Date(Number(r.revokedAt)*1000),reason:reasons[Number(r.reason)]||'Unknown reason',revokedBy:r.revokedBy};
}

export function revocationNotice(revocation,escape,line=w=>w){
  return '<div class="revoked-notice" role="alert"><strong>Revoked · do not accept this credential</strong><span>'+escape(revocation.reason)+'</span><span class="mono">'+escape(revocation.revokedAt.toUTCString())+' by '+escape(line(revocation.revokedBy))+'</span></div>';
}

export function revokeForm(digest){
  return '<form class="revoke-form" data-revoke-form="'+digest+'"><p><strong>Revoke this credential permanently.</strong> Revocation cannot be undone, and the reason is public on-chain.</p><label>Reason<select name="reason">'+Object.entries(reasons).map(([code,label])=>'<option value="'+code+'">'+label+'</option>').join('')+'</select></label><div class="actions"><button class="danger" type="submit">Revoke permanently</button><button type="button" data-cancel>Cancel</button></div></form>';
}
