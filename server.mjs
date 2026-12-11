import http from 'node:http';
import { createApp } from './lib/app.mjs';
import { documentStore, cleanupDocuments } from './lib/document.mjs';
import { cleanupDrafts } from './lib/drafts.mjs';
import { startRuntime } from './lib/runtime.mjs';
import { fundingWallet } from './lib/funding.mjs';

const runtime=await startRuntime();
const port=Number(process.env.PORT||4387);
const origin=new URL(process.env.APP_ORIGIN||process.env.RENDER_EXTERNAL_URL||'http://127.0.0.1:'+port).origin;
const bindAddress=process.env.BIND_ADDRESS||'127.0.0.1';
if(bindAddress!=='127.0.0.1'&&new URL(origin).protocol!=='https:')throw Error('Public deployments require an HTTPS APP_ORIGIN.');

const pdfStore=documentStore();
const server=http.createServer(createApp({...runtime,pdfStore,origin,funder:fundingWallet(process.env,runtime.credentials.runner,runtime.config.chainId)}));
server.listen(port,bindAddress,()=>console.log('CredChain ready at '+origin+' ('+runtime.config.network.name+')'));

// Hourly housekeeping: expired sessions and challenges, drafts never issued, and PDFs never attached on-chain.
async function housekeeping(){
  try{
    await runtime.store.purgeExpired();
    const drafts=await cleanupDrafts({store:runtime.store,credentials:runtime.credentials});
    if(drafts.removed)console.log('Removed '+drafts.removed+' unissued credential draft(s).');
    if(runtime.documents){
      const {removed}=await cleanupDocuments({store:runtime.store,pdfStore,documents:runtime.documents});
      if(removed)console.log('Removed '+removed+' unattached certificate PDF upload(s).');
    }
  }catch(error){console.error('Housekeeping failed: '+error.message)}
}
setTimeout(housekeeping,60000).unref();
setInterval(housekeeping,3600000).unref();
