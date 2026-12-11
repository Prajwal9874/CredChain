export function verifyEmail(user,allowedDomains='') {
  const email=typeof user.email==='string' ? user.email.trim() : '';
  if(!user.email_confirmed_at || !/^[^@\s]+@[^@\s]+$/.test(email)) throw Error('Confirm your email before connecting your wallet.');
  const domains=allowedDomains.toLowerCase().split(',').map(domain=>domain.trim()).filter(Boolean);
  if(domains.length && !domains.includes(email.split('@')[1].toLowerCase())) {
    throw Error('Sign in with a confirmed email from an approved domain.');
  }
  return email;
}

// Private data in Supabase, reached only with the server's service-role key.
// Every filter value is a wallet, hash, UUID or timestamp checked by the caller.
export function identityStore(env=process.env) {
  async function request(path,{method='GET',body,prefer}={}) {
    const key=env.SUPABASE_SERVICE_ROLE_KEY;
    const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
    if(prefer)headers.Prefer=prefer;
    const res=await fetch(env.SUPABASE_URL+'/rest/v1/'+path,{method,headers,body:body&&JSON.stringify(body)});
    if(!res.ok) throw Error(res.status===409?'This wallet or identity already has an application.':'Private store unavailable. Check the Supabase schema and server configuration.');
    const text=await res.text();
    return text?JSON.parse(text):null;
  }
  const table=(name,query)=>'credchain_'+name+(query?'?'+new URLSearchParams(query):'');
  const first=async(name,query)=>(await request(table(name,{...query,limit:'1'})))?.[0]||null;
  const now=()=>new Date().toISOString();
  return {
    async linkWallet(account,address,email) {
      return await request('rpc/credchain_link_wallet',{method:'POST',body:{account,address,email}})===true;
    },
    linkedWallet:userId=>first('wallet_links',{user_id:'eq.'+userId,select:'wallet,verified_email'}),

    profiles:()=>request(table('profiles',{order:'submitted_at.desc'})),
    profile:wallet=>first('profiles',{wallet:'eq.'+wallet}),
    addProfile:profile=>request(table('profiles'),{method:'POST',body:profile}),
    updateProfile:(wallet,fields)=>request(table('profiles',{wallet:'eq.'+wallet}),{method:'PATCH',body:fields}),

    proof:async digest=>(await first('proofs',{digest:'eq.'+digest}))?.proof,
    addProof:(digest,proof)=>request(table('proofs'),{method:'POST',body:{digest,student:proof.student,issuer:proof.issuer,proof}}),
    unconfirmedProofs:before=>request(table('proofs',{confirmed:'eq.false',created_at:'lt.'+before,select:'digest',limit:'200'})),
    markProofConfirmed:digest=>request(table('proofs',{digest:'eq.'+digest}),{method:'PATCH',body:{confirmed:true}}),
    dropProof:digest=>request(table('proofs',{digest:'eq.'+digest}),{method:'DELETE'}),

    // Sessions are stored by the SHA-256 of their token, so a database leak exposes no usable tokens.
    addSession:session=>request(table('sessions'),{method:'POST',body:session}),
    session:tokenHash=>first('sessions',{token_hash:'eq.'+tokenHash,expires_at:'gt.'+now()}),
    deleteSession:tokenHash=>request(table('sessions',{token_hash:'eq.'+tokenHash}),{method:'DELETE'}),
    addChallenge:challenge=>request(table('challenges'),{method:'POST',body:challenge}),
    // Deleting and returning in one request makes each challenge single-use.
    async takeChallenge(nonce) {
      const [challenge]=await request(table('challenges',{nonce:'eq.'+nonce}),{method:'DELETE',prefer:'return=representation'})||[];
      return challenge && Date.parse(challenge.expires_at)>Date.now() ? challenge : null;
    },
    async purgeExpired() {
      await request(table('sessions',{expires_at:'lt.'+now()}),{method:'DELETE'});
      await request(table('challenges',{expires_at:'lt.'+now()}),{method:'DELETE'});
    },

    // Uploaded PDFs, tracked until their hash is attached on-chain.
    trackDocument:(sha256,digest)=>request(table('documents',{on_conflict:'sha256,digest'}),{method:'POST',body:{sha256,digest},prefer:'resolution=ignore-duplicates'}),
    unattachedDocuments:before=>request(table('documents',{attached:'eq.false',uploaded_at:'lt.'+before,limit:'200'})),
    documentUses:sha256=>request(table('documents',{sha256:'eq.'+sha256,select:'digest'})),
    markAttached:(sha256,digest)=>request(table('documents',{sha256:'eq.'+sha256,digest:'eq.'+digest}),{method:'PATCH',body:{attached:true}}),
    dropDocument:(sha256,digest)=>request(table('documents',{sha256:'eq.'+sha256,digest:'eq.'+digest}),{method:'DELETE'})
  };
}
