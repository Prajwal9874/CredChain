import fs from 'node:fs';
import solc from 'solc';
import { ContractFactory, keccak256, toUtf8Bytes } from 'ethers';

const contractNames=['StudentRegistry','CredentialRegistry','DocumentRegistry','RevocationRegistry'];
export function compile() {
  const sources = {};
  for (const name of contractNames) {
    sources[name+'.sol'] = {content: fs.readFileSync('contracts/'+name+'.sol','utf8')};
  }
  const input = {language:'Solidity',sources,settings:{evmVersion:'paris',optimizer:{enabled:true,runs:200},outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}}};
  const dependencies={};
  const output = JSON.parse(solc.compile(JSON.stringify(input), {import: name => {
    const content=fs.readFileSync('node_modules/'+name,'utf8');
    dependencies[name]={content};
    return {contents:content};
  }}));
  Object.assign(input.sources,dependencies);
  const errors = output.errors?.filter(x=>x.severity==='error') || [];
  if(errors.length) throw Error(errors.map(x=>x.formattedMessage).join('\n'));
  const artifacts = {};
  for(const name of contractNames) {
    const c = output.contracts[name+'.sol'][name];
    artifacts[name] = {abi:c.abi,bytecode:'0x'+c.evm.bytecode.object};
  }
  return {artifacts,input};
}
export async function deploy(artifacts, signer) {
  const make = async (name,...args) => {
    const a=artifacts[name];
    const c=await new ContractFactory(a.abi,a.bytecode,signer).deploy(...args);
    await c.waitForDeployment();
    return c;
  };
  const students=await make('StudentRegistry');
  const credentials=await make('CredentialRegistry',students.target);
  return {students:students.target,credentials:credentials.target};
}
// Deploys an add-on contract (DocumentRegistry, RevocationRegistry) linked to the CredentialRegistry.
export async function deployAddon(artifacts, signer, name, credentials) {
  const a=artifacts[name];
  const c=await new ContractFactory(a.abi,a.bytecode,signer).deploy(credentials);
  await c.waitForDeployment();
  return c.target;
}
export const role = keccak256(toUtf8Bytes('ISSUER_ROLE'));
