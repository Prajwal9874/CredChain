import fs from 'node:fs';
import { JsonRpcProvider, Contract, getAddress } from 'ethers';
import { compile } from './chain.mjs';
import { chainConfig } from './network.mjs';
import { identityStore } from './identity.mjs';
import { addons, addonAddress } from './addons.mjs';

export async function startRuntime() {
  for (const name of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ANON_KEY']) {
    if (!process.env[name]) throw Error('Set '+name+' before starting CredChain.');
  }
  const network=chainConfig();
  const {chainId,name}=network.publicNetwork;
  const provider=new JsonRpcProvider(network.rpcUrl);
  if ((await provider.getNetwork()).chainId!==BigInt(chainId)) {
    throw Error('RPC does not match '+name+' ('+chainId+').');
  }
  const {artifacts}=compile();
  const addresses=registryAddresses(network.deploymentFile,chainId);
  const students=new Contract(addresses.students,artifacts.StudentRegistry.abi,provider);
  const credentials=new Contract(addresses.credentials,artifacts.CredentialRegistry.abi,provider);
  const [studentCode, linkedStudent]=await Promise.all([
    provider.getCode(students.target),
    credentials.students()
  ]);
  if (studentCode==='0x'||getAddress(linkedStudent)!==addresses.students) {
    throw Error('Registry deployment mismatch.');
  }
  // Optional add-ons; each feature stays off until its contract is configured.
  const extras={};
  for (const addon of addons) {
    addresses[addon.key]=addonAddress(addon,chainId);
    if (!addresses[addon.key]) { extras[addon.key]=null; continue; }
    extras[addon.key]=new Contract(addresses[addon.key],artifacts[addon.name].abi,provider);
    if (getAddress(await extras[addon.key].credentials())!==addresses.credentials) {
      throw Error(addon.name+' is not linked to this CredentialRegistry.');
    }
  }
  const abis={students:artifacts.StudentRegistry.abi,credentials:artifacts.CredentialRegistry.abi};
  for (const addon of addons) abis[addon.key]=artifacts[addon.name].abi;
  return {store:identityStore(),students,credentials,...extras,config:{
    live:true,chainId,network:network.publicNetwork,addresses,abis,
    supabase:{url:process.env.SUPABASE_URL,key:process.env.SUPABASE_ANON_KEY,google:process.env.SUPABASE_GOOGLE_OAUTH==='true'}
  }};
}

function registryAddresses(file,chainId) {
  const {STUDENT_REGISTRY_ADDRESS:students,CREDENTIAL_REGISTRY_ADDRESS:credentials}=process.env;
  if (students||credentials) {
    if (!students||!credentials) throw Error('Set both registry addresses.');
    return {students:getAddress(students),credentials:getAddress(credentials)};
  }
  if (!fs.existsSync(file)) throw Error('Deploy both contracts and set their addresses.');
  const saved=JSON.parse(fs.readFileSync(file,'utf8'));
  if (saved.chainId!==chainId) throw Error('Saved deployment chain mismatch.');
  return {students:getAddress(saved.students),credentials:getAddress(saved.credentials)};
}
