import { DatabaseSync } from 'node:sqlite';

export function verifyEmail(user,allowedDomains='') {
  const email=typeof user.email==='string' ? user.email.trim() : '';
  if(!user.email_confirmed_at || !/^[^@\s]+@[^@\s]+$/.test(email)) throw Error('Confirm your email before connecting your wallet.');
  const domains=allowedDomains.toLowerCase().split(',').map(domain=>domain.trim()).filter(Boolean);
  if(domains.length && !domains.includes(email.split('@')[1].toLowerCase())) {
    throw Error('Sign in with a confirmed email from an approved domain.');
  }
  return email;
}

export function identityStore(live, file) {
  if(live) {
    async function rest(table,query='',data) {
      const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
      const res=await fetch(process.env.SUPABASE_URL+'/rest/v1/credchain_'+table+query,{
        method:data?'POST':'GET',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:data&&JSON.stringify(data)
      });
      if(!res.ok) throw Error(res.status===409?'This wallet or identity already has an application.':'Private store unavailable. Check the Supabase schema and server configuration.');
      return data || await res.json();
    }
    async function linkWallet(account,address,email) {
      const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
      const response=await fetch(process.env.SUPABASE_URL+'/rest/v1/rpc/credchain_link_wallet',{
        method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
        body:JSON.stringify({account,address,email})
      });
      if(!response.ok)throw Error('Wallet verification store is unavailable.');
      return await response.json()===true;
    }
    return {linkWallet,profiles:()=>rest('profiles','?order=submitted_at.desc'),profile:async w=>(await rest('profiles','?wallet=eq.'+w))[0],addProfile:p=>rest('profiles','',p),
      proof:async d=>(await rest('proofs','?digest=eq.'+d))[0]?.proof,addProof:(digest,proof)=>rest('proofs','',{digest,student:proof.student,issuer:proof.issuer,proof})};
  }
  const db=new DatabaseSync(file);
  db.exec('CREATE TABLE IF NOT EXISTS profiles(wallet TEXT PRIMARY KEY, user_id TEXT UNIQUE, data TEXT); CREATE TABLE IF NOT EXISTS proofs(digest TEXT PRIMARY KEY,data TEXT)');
  return {profiles:()=>db.prepare('SELECT data FROM profiles ORDER BY rowid DESC').all().map(x=>JSON.parse(x.data)),
    profile:w=>JSON.parse(db.prepare('SELECT data FROM profiles WHERE wallet=?').get(w)?.data||'null'),
    addProfile:p=>db.prepare('INSERT INTO profiles VALUES(?,?,?)').run(p.wallet,p.user_id,JSON.stringify(p)),
    proof:d=>JSON.parse(db.prepare('SELECT data FROM proofs WHERE digest=?').get(d)?.data||'null'),
    addProof:(d,p)=>db.prepare('INSERT OR IGNORE INTO proofs VALUES(?,?)').run(d,JSON.stringify(p))};
}
