import { switchWalletNetwork } from '/wallet-network.js';
import { BrowserProvider, ContractFactory } from '/ethers.js';
const deployButton=document.querySelector('#deploy');
const saveButton=document.querySelector('#save');
const status=document.querySelector('#status');
const response=await fetch('./artifacts');
const {artifacts,network,deployment,registry,documents,error}=await response.json();
if(!response.ok){
 status.textContent=error||'Could not load the deployment configuration.';
 throw Error(status.textContent);
}
const {explorerUrl:explorer,chainId,name,currencySymbol}=network;
document.querySelector('#networkDescription').textContent='Open this page in Chrome or Edge with MetaMask. Use '+name+' ('+chainId+') and a wallet funded with test '+currencySymbol+'. Approve both contract deployments in MetaMask.';
const key='credchain-deployment-'+chainId;
const hashes=JSON.parse(localStorage.getItem(key)||'{}');
const persist=()=>localStorage.setItem(key,JSON.stringify(hashes));
// A configured live registry must not be replaced by an accidental second deployment.
const existing=deployment||(registry&&{credentials:registry});
deployButton.disabled=Boolean(existing);
saveButton.disabled=Boolean(existing)||!hashes.credentials;
let completed=existing;
if(!deployment&&registry)status.textContent='Using the existing CredentialRegistry '+registry+'. The main registries are already deployed.';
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
    await deploy('CredentialRegistry','credentials',[students]);
    await save();
  }catch(e){status.textContent=e.shortMessage||e.message}
  finally{deployButton.disabled=Boolean(completed);saveButton.disabled=Boolean(completed)||!hashes.credentials}
};
async function save(){
  const response=await fetch('/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({students:hashes.students,credentials:hashes.credentials})});
  const result=await response.json();
  if(!response.ok)throw Error(result.error);
  completed=result;
  showDeployment(result);
}
function showDeployment(result){
  status.textContent='Deployment confirmed and saved to deployment.'+chainId+'.json.';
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
  localStorage.removeItem(key);
}
saveButton.onclick=async()=>{try{await save()}catch(e){status.textContent=e.message}};

// DocumentRegistry links to the existing CredentialRegistry, so existing credentials are kept.
const documentsButton=document.querySelector('#deployDocuments');
const documentsStatus=document.querySelector('#documentsStatus');
const documentsKey='credchain-documents-'+chainId;
let documentsDone=documents;
const refreshDocuments=()=>{documentsButton.disabled=Boolean(documentsDone)||!(registry||completed?.credentials)};
if(documents)showDocuments(documents);
else if(!registry)documentsStatus.textContent='Deploy the main registries first, or set CREDENTIAL_REGISTRY_ADDRESS to your live CredentialRegistry.';
refreshDocuments();
documentsButton.onclick=async()=>{
  documentsButton.disabled=true;
  try{
    const credentials=registry||completed.credentials;
    const wallet=window.ethereum?.providers?.find(p=>p.isMetaMask)||window.ethereum;
    if(!wallet?.isMetaMask)throw Error('Open this page with MetaMask.');
    await switchWalletNetwork(wallet,network);
    await wallet.request({method:'eth_requestAccounts'});
    const provider=new BrowserProvider(wallet);
    const signer=await provider.getSigner();
    let hash=localStorage.getItem(documentsKey);
    if(!hash){
      documentsStatus.textContent='Confirm DocumentRegistry in MetaMask. Use the registry administrator wallet.';
      const artifact=artifacts.DocumentRegistry;
      const contract=await new ContractFactory(artifact.abi,artifact.bytecode,signer).deploy(credentials);
      hash=contract.deploymentTransaction().hash;
      localStorage.setItem(documentsKey,hash);
    }
    documentsStatus.textContent='Waiting for DocumentRegistry · '+hash;
    let receipt=await provider.getTransactionReceipt(hash);
    if(!receipt)receipt=await provider.waitForTransaction(hash,1,120000);
    if(receipt?.status===0){localStorage.removeItem(documentsKey);throw Error('DocumentRegistry reverted. You can retry.')}
    if(!receipt?.contractAddress)throw Error('The transaction is still pending. Reopen this screen to resume.');
    const response=await fetch('/save-documents',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({documents:hash})});
    const result=await response.json();
    if(!response.ok)throw Error(result.error);
    localStorage.removeItem(documentsKey);
    documentsDone=result;showDocuments(result);
  }catch(e){documentsStatus.textContent=e.shortMessage||e.message}
  finally{refreshDocuments()}
};
function showDocuments(result){
  documentsStatus.textContent='DocumentRegistry saved to document-registry.'+chainId+'.json. Set DOCUMENT_REGISTRY_ADDRESS='+result.documents+' on the CredChain server.';
  const links=document.querySelector('#documentsLinks');
  links.replaceChildren();
  for(const [label,href] of [['DocumentRegistry deployment transaction',explorer+'/tx/'+result.transaction],['DocumentRegistry contract',explorer+'/address/'+result.documents]]){
    const link=document.createElement('a');
    link.href=href;link.textContent=label;link.target='_blank';link.rel='noopener noreferrer';
    links.append(link,document.createElement('br'));
  }
}

