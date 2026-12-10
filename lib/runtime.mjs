import fs from 'node:fs';
import { BrowserProvider, JsonRpcProvider, Wallet, Contract, id, hexlify, randomBytes } from 'ethers';
import { compile, deploy, role } from './chain.mjs';
import { canonical } from '../public/proof.js';
import { identityStore } from './identity.mjs';

export async function startRuntime() {
  const live=process.env.CREDCHAIN_MODE==='shardeum';
  const preview=process.env.CREDCHAIN_MODE==='preview';
  if(process.env.CREDCHAIN_MODE && !['local','preview','shardeum'].includes(process.env.CREDCHAIN_MODE)) throw Error('Unknown CREDCHAIN_MODE');
  const dir=process.env.DATA_DIR||'data';
  fs.mkdirSync(dir,{recursive:true});
  const {artifacts}=compile();
  let provider, evm, wallets=[], addresses;
  const chainId=live?8119:1337;
  if(live) {
    for(const k of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ANON_KEY']) if(!process.env[k]) throw Error('Set '+k+' before starting testnet mode.');
    provider=new JsonRpcProvider(process.env.RPC_URL||'https://api-mezame.shardeum.org');
    if(Number((await provider.getNetwork()).chainId)!==chainId) throw Error('Expected Shardeum testnet chain 8119.');
    const {STUDENT_REGISTRY_ADDRESS:students,CREDENTIAL_REGISTRY_ADDRESS:credentials}=process.env;
    if(students || credentials){
      if(!students||!credentials)throw Error('Set both Shardeum registry addresses.');
      addresses={students,credentials};
    }else if(fs.existsSync('deployment.shardeum.json')){
      addresses=JSON.parse(fs.readFileSync('deployment.shardeum.json'));
    }else{
      throw Error('Deploy the Shardeum contracts and set both registry addresses.');
    }
  } else {
    const {default:ganache}=await import('ganache');
    const keyfile=dir+'/local-wallets.json';
    if(!fs.existsSync(keyfile)) fs.writeFileSync(keyfile,JSON.stringify(Array.from({length:4},()=>Wallet.createRandom().privateKey)),{flag:'wx',mode:0o600});
    const keys=JSON.parse(fs.readFileSync(keyfile));
    evm=ganache.provider({logging:{quiet:true},database:{dbPath:dir+'/chain'},chain:{chainId},wallet:{accounts:keys.map(secretKey=>({secretKey,balance:'0x3635c9adc5dea00000'}))}});
    provider=new BrowserProvider(evm,undefined,{cacheTimeout:-1,pollingInterval:100});
    wallets=keys.map(k=>new Wallet(k));
    const config=dir+'/deployment.json';
    if(!fs.existsSync(config)) fs.writeFileSync(config,JSON.stringify(await deploy(artifacts,await provider.getSigner(0))));
    addresses=JSON.parse(fs.readFileSync(config));
  }
  const students=new Contract(addresses.students,artifacts.StudentRegistry.abi,provider);
  const credentials=new Contract(addresses.credentials,artifacts.CredentialRegistry.abi,provider);
  if((await credentials.students()).toLowerCase()!==students.target.toLowerCase()) throw Error('Registry deployment mismatch.');
  const store=identityStore(live,dir+'/private.sqlite');
  const sampleNames={issuer:'Morgan Reed',student:'Alex Rivera'};
  let example=null;
  if(!live) {
    const [admin,issuer,student]=wallets.map(w=>w.address.toLowerCase());
    if(!fs.existsSync(dir+'/seeded')) {
      const signer=await provider.getSigner(0);
      await (await students.connect(signer).setEnrollment(student,true)).wait();
      await (await credentials.connect(signer).grantRole(role,issuer)).wait();
      for(const [wallet,kind,name,organization] of [[student,'Student',sampleNames.student,'Northfield University'],[issuer,'Issuer',sampleNames.issuer,'Northfield University']]) {
        if(!store.profile(wallet)) store.addProfile({wallet,kind,name,organization,email:kind.toLowerCase()+'@northfield.example',evidence:'Local demonstration identity',user_id:wallet});
      }
      if(await credentials.count(student)===0n){
        const proof={version:'1',chainId:'1337',registry:credentials.target.toLowerCase(),student,issuer,category:'Course',title:'Applied Data Science',organization:'Northfield University',description:'Completed the applied data science studio.',salt:hexlify(randomBytes(32))};
        const digest=id(canonical(proof));
        store.addProof(digest,proof);
        await (await credentials.connect(await provider.getSigner(1)).issue(student,digest)).wait();
      }
      fs.writeFileSync(dir+'/seeded','1');
    }
    example=await credentials.at(student,0);
  }
  return {live,evm,wallets,store,students,credentials,config:{live,preview,chainId,addresses,example,
    demo:wallets.map((w,i)=>({name:['Administrator','Issuer','Student','Applicant'][i],wallet:w.address,displayName:[null,sampleNames.issuer,sampleNames.student,null][i]})),
    abis:{students:artifacts.StudentRegistry.abi,credentials:artifacts.CredentialRegistry.abi},
    supabase:live?{url:process.env.SUPABASE_URL,key:process.env.SUPABASE_ANON_KEY,google:process.env.SUPABASE_GOOGLE_OAUTH==='true'}:null}};
}
