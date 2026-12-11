// Fixed-window rate limits held in memory. CredChain runs as one instance, so this is enough.
export function rateLimiter(now=()=>Date.now()) {
  const windows=new Map();
  return function allow(key,max,windowMs) {
    const time=now();
    if(windows.size>50000) for(const [k,w] of windows) if(w.reset<=time) windows.delete(k);
    let w=windows.get(key);
    if(!w||w.reset<=time){w={count:0,reset:time+windowMs};windows.set(key,w)}
    return ++w.count<=max;
  };
}

// Per-client limits and global ceilings. The global ceilings cap RPC use even if client IPs are spoofed.
export const defaultLimits={
  rpc:{client:[240,60000],global:[3000,60000]},
  evidence:{client:[20,60000],global:[120,60000]},
  documents:{client:[60,60000],global:[600,60000]},
  auth:{client:[30,60000],global:[600,60000]},
  write:{client:[60,60000],global:[1200,60000]}
};

// Behind a proxy, set CLIENT_IP_HEADER to the header carrying the client address.
export function clientIp(req,header) {
  if(header){
    const value=req.headers[header.toLowerCase()];
    if(typeof value==='string'&&value.trim())return value.split(',')[0].trim();
  }
  return req.socket.remoteAddress||'unknown';
}

// Small cache for immutable chain lookups, also sharing in-flight requests.
export function memo(max=1000) {
  const entries=new Map();
  return async function cached(key,load) {
    if(entries.has(key)){const value=entries.get(key);entries.delete(key);entries.set(key,value);return value}
    const pending=load();
    entries.set(key,pending);
    if(entries.size>max)entries.delete(entries.keys().next().value);
    try{
      const value=await pending;
      if(value==null)entries.delete(key);
      return value;
    }catch(error){entries.delete(key);throw error}
  };
}
