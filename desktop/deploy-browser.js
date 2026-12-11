import { switchWalletNetwork } from '/wallet-network.js';
import { BrowserProvider, Contract, ContractFactory, Interface, ZeroHash } from '/ethers.js';
const deployButton=document.querySelector('#deploy');
const saveButton=document.querySelector('#save');
const status=document.querySelector('#status');
const response=await fetch('./artifacts');
const {artifacts,network,deployment,hosted,error}=await response.json();
if(!response.ok){
 status.textContent=error||'Could not load the deployment configuration.';
 throw Error(status.textContent);
}
const {explorerUrl:explorer,chainId,name,currencySymbol}=network;
document.querySelector('#networkDescription').textContent='Open this page in Chrome or Edge with MetaMask. Use '+name+' ('+chainId+') and a wallet funded with test '+currencySymbol+'. Approve both contract deployments in MetaMask.';
const studentTx=new URLSearchParams(location.search).get('studentTx')?.toLowerCase();
const resumeHosted=Boolean(hosted && /^0x[0-9a-f]{64}$/.test(studentTx||''));
if(hosted){
 document.querySelector('#networkDescription').textContent='Connect the MetaMask wallet that deployed StudentRegistry. This page checks the first transaction and asks you to approve only CredentialRegistry.';
 deployButton.textContent='Deploy CredentialRegistry';
 if(!resumeHosted)status.textContent='Open the setup link with the existing StudentRegistry transaction hash.';
 saveButton.hidden=true;
}
const key='credchain-deployment-'+chainId+(resumeHosted?'-'+studentTx:'');
const hashes=JSON.parse(localStorage.getItem(key)||'{}');
const persist=()=>localStorage.setItem(key,JSON.stringify(hashes));
deployButton.disabled=Boolean(deployment)||(hosted&&!resumeHosted);
saveButton.disabled=Boolean(deployment)||!hashes.credentials;
let completed=deployment;
if(deployment)showDeployment(deployment);

deployButton.onclick=async()=>{
  deployButton.disabled=true;
  saveButton.disabled=true;
  try{
    const wallet=window.ethereum?.providers?.find(p=>p.isMetaMask)||window.ethereum;
    if(!wallet?.isMetaMask)throw Error('Open this page with MetaMask.');
    await switchWalletNetwork(wallet,network);
    await wallet.request({method:'eth_requestAccounts'});
    const provider=new BrowserProvider(wallet);
    const signer=await provider.getSigner();
    const address=await signer.getAddress();
    if(hashes.owner && hashes.owner!==address)throw Error('Select the wallet that started this deployment.');
    if(resumeHosted){
      const [tx,receipt]=await Promise.all([provider.getTransaction(studentTx),provider.getTransactionReceipt(studentTx)]);
      if(!tx||!receipt?.contractAddress||receipt.status!==1||tx.to!==null||tx.data.toLowerCase()!==artifacts.StudentRegistry.bytecode.toLowerCase())throw Error('The first transaction is not a confirmed CredChain StudentRegistry deployment.');
      const registry=new Contract(receipt.contractAddress,artifacts.StudentRegistry.abi,provider);
      if(tx.from.toLowerCase()!==address.toLowerCase()||!await registry.hasRole(ZeroHash,address))throw Error('Select the original StudentRegistry deployer wallet in MetaMask.');
      hashes.students=studentTx;hashes.owner=address;persist();
    }
    if(!hashes.students && !hashes.credentials){
      hashes.owner=address;persist();
    }
    async function deploy(name,label,args){
      if(!hashes[label]){
        status.textContent='Confirm '+name+' in MetaMask.';
        const artifact=artifacts[name];
        const contract=await new ContractFactory(artifact.abi,artifact.bytecode,signer).deploy(...args);
        hashes[label]=contract.deploymentTransaction().hash;
        persist();
      }
      status.textContent='Waiting for '+name+' · '+hashes[label];
      let receipt=await provider.getTransactionReceipt(hashes[label]);
      if(!receipt)receipt=await provider.waitForTransaction(hashes[label],1,120000);
      if(receipt?.status===0){
        delete hashes[label];persist();
        throw Error(name+' reverted. You can retry.');
      }
      if(!receipt?.contractAddress)throw Error('The transaction is still pending. Check MetaMask and reopen this screen to resume.');
      return receipt.contractAddress;
    }
    const students=await deploy('StudentRegistry','students',[]);
    const credentials=await deploy('CredentialRegistry','credentials',[students]);
    if(hosted){
      const tx=await provider.getTransaction(hashes.credentials);
      const contract=new Contract(credentials,artifacts.CredentialRegistry.abi,provider);
      const args=new Interface(artifacts.CredentialRegistry.abi).encodeDeploy([students]).slice(2);
      if(!tx||tx.to!==null||tx.from.toLowerCase()!==address.toLowerCase()||
         tx.data.toLowerCase()!==(artifacts.CredentialRegistry.bytecode+args).toLowerCase()||
         (await contract.students()).toLowerCase()!==students.toLowerCase())throw Error('Could not verify the CredentialRegistry deployment.');
      completed={students,credentials,transactions:{students:hashes.students,credentials:hashes.credentials}};
      showDeployment(completed);
    }else await save();
  }catch(e){status.textContent=e.shortMessage||e.message}
  finally{deployButton.disabled=Boolean(completed)||(hosted&&!resumeHosted);saveButton.disabled=Boolean(completed)||!hashes.credentials}
};
async function save(){
  const response=await fetch('/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({students:hashes.students,credentials:hashes.credentials})});
  const result=await response.json();
  if(!response.ok)throw Error(result.error);
  completed=result;
  showDeployment(result);
}
function showDeployment(result){
  status.textContent=hosted?'Deployment confirmed on '+name+'. Share the CredentialRegistry transaction link to activate the public app.':'Deployment confirmed and saved to deployment.'+chainId+'.json.';
  deployButton.disabled=true;
  saveButton.disabled=true;
  const links=document.querySelector('#links');
  links.replaceChildren();
  for(const [name,hash] of Object.entries(result.transactions||{})){
    const link=document.createElement('a');
    link.href=explorer+'/tx/'+hash;link.textContent=name+' deployment transaction';link.target='_blank';link.rel='noopener noreferrer';
    links.append(link,document.createElement('br'));
  }
  for(const [name,address] of [['StudentRegistry',result.students],['CredentialRegistry',result.credentials]]){
    const link=document.createElement('a');
    link.href=explorer+'/address/'+address;link.textContent=name+' contract';link.target='_blank';link.rel='noopener noreferrer';
    links.append(link,document.createElement('br'));
  }
  if(!hosted)localStorage.removeItem(key);
}
saveButton.onclick=async()=>{try{await save()}catch(e){status.textContent=e.message}};

