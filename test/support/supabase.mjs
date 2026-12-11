import http from 'node:http';

// An in-memory stand-in for the parts of Supabase CredChain uses: PostgREST tables,
// the credchain_link_wallet function, Auth's /user endpoint and Storage objects.
const keys={profiles:['wallet'],proofs:['digest'],wallet_links:['user_id'],sessions:['token_hash'],challenges:['nonce'],documents:['sha256','digest']};
const unique={profiles:[['user_id']],wallet_links:[['wallet'],['verified_email']]};
const defaults={
  profiles:()=>({status:'pending',review_note:null,reviewed_at:null,reviewed_by:null,submitted_at:new Date().toISOString()}),
  proofs:()=>({created_at:new Date().toISOString(),confirmed:false}),
  documents:()=>({uploaded_at:new Date().toISOString(),attached:false})
};

function compare(actual,op,expected){
  if(op==='eq')return String(actual)===expected;
  const a=Date.parse(actual),b=Date.parse(expected);
  if(op==='gt')return a>b;
  if(op==='lt')return a<b;
  throw Error('Unsupported filter '+op);
}

export async function startSupabase(port=0) {
  const tables=Object.fromEntries(Object.keys(keys).map(name=>[name,[]]));
  const files=new Map(),users=new Map();
  const conflicts=(name,row)=>[keys[name],...(unique[name]||[])].some(cols=>tables[name].some(r=>cols.every(c=>r[c]===row[c])));
  const server=http.createServer(async(req,res)=>{
    const chunks=[];for await(const c of req)chunks.push(c);
    const body=Buffer.concat(chunks);
    const url=new URL(req.url,'http://mock');
    const send=(code,value,type='application/json')=>{res.writeHead(code,{'Content-Type':type});res.end(value===undefined?'':type==='application/json'?JSON.stringify(value):value)};
    try{
      if(url.pathname==='/auth/v1/user'){
        const user=users.get(req.headers.authorization?.replace('Bearer ',''));
        return user?send(200,user):send(401,{msg:'invalid token'});
      }
      const object=/^\/storage\/v1\/object\/credchain-documents(?:\/(.+))?$/.exec(url.pathname);
      if(object){
        if(req.method==='POST'){files.set(object[1],body);return send(200,{Key:object[1]})}
        if(req.method==='GET')return files.has(object[1])?send(200,files.get(object[1]),'application/pdf'):send(400,{statusCode:'404',error:'not_found'});
        if(req.method==='DELETE'){for(const name of JSON.parse(body).prefixes)files.delete(name);return send(200,[])}
      }
      if(url.pathname==='/rest/v1/rpc/credchain_link_wallet'){
        const {account,address,email}=JSON.parse(body);
        if(tables.profiles.some(p=>(p.user_id===account&&p.wallet!==address)||(p.wallet===address&&p.user_id!==account)))return send(200,false);
        const link=tables.wallet_links.find(l=>l.user_id===account);
        if(link){if(link.wallet!==address)return send(200,false);link.verified_email=email.toLowerCase();return send(200,true)}
        const row={user_id:account,wallet:address,verified_email:email.toLowerCase()};
        if(conflicts('wallet_links',row))return send(200,false);
        tables.wallet_links.push(row);return send(200,true);
      }
      const table=/^\/rest\/v1\/credchain_(\w+)$/.exec(url.pathname)?.[1];
      if(!table||!tables[table])return send(404,{message:'unknown '+url.pathname});
      const filters=[...url.searchParams].filter(([k])=>!['select','order','limit','on_conflict'].includes(k)).map(([k,v])=>{const i=v.indexOf('.');return [k,v.slice(0,i),v.slice(i+1)]});
      const matches=r=>filters.every(([k,op,v])=>compare(r[k],op,v));
      const prefer=req.headers.prefer||'';
      if(req.method==='GET'){
        let rows=tables[table].filter(matches);
        const order=url.searchParams.get('order');
        if(order){const [col,dir]=order.split('.');rows=[...rows].sort((a,b)=>String(a[col]).localeCompare(String(b[col]))*(dir==='desc'?-1:1))}
        if(url.searchParams.get('limit'))rows=rows.slice(0,Number(url.searchParams.get('limit')));
        const select=url.searchParams.get('select');
        if(select)rows=rows.map(r=>Object.fromEntries(select.split(',').map(c=>[c,r[c]])));
        return send(200,rows);
      }
      if(req.method==='POST'){
        const row={...(defaults[table]?.()||{}),...JSON.parse(body)};
        if(conflicts(table,row))return prefer.includes('ignore-duplicates')?send(201):send(409,{message:'duplicate key'});
        tables[table].push(row);return send(201);
      }
      if(req.method==='PATCH'){
        const changes=JSON.parse(body);
        for(const r of tables[table].filter(matches))Object.assign(r,changes);
        return send(204);
      }
      if(req.method==='DELETE'){
        const removed=tables[table].filter(matches);
        tables[table]=tables[table].filter(r=>!matches(r));
        return prefer.includes('return=representation')?send(200,removed):send(204);
      }
      send(405,{message:'unsupported'});
    }catch(e){send(500,{message:e.message})}
  });
  await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
  return {
    url:'http://127.0.0.1:'+server.address().port,tables,files,
    // Registers a confirmed Supabase user and returns an access token for it.
    user(id,email){const token='token-'+id;users.set(token,{id,email,email_confirmed_at:'2026-01-01T00:00:00Z'});return token},
    close:()=>new Promise(resolve=>server.close(resolve))
  };
}
