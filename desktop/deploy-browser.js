import { switchWalletNetwork } from '/wallet-network.js';
import { BrowserProvider, ContractFactory } from '/ethers.js';
const deployButton=document.querySelector('#deploy');
const saveButton=document.querySelector('#save');
const status=document.querySelector('#status');
const response=await fetch('./artifacts');
const {artifacts,network,deployment,registry,addons,error}=await response.json();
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

// Add-on contracts link to the existing CredentialRegistry, so existing credentials are kept.
const addonList=document.querySelector('#addons');
for(const addon of addons){
  const section=document.createElement('section');
  const heading=document.createElement('h3');heading.textContent=addon.label;
  const button=document.createElement('button');button.textContent='Deploy '+addon.name;
  const state=document.createElement('pre');state.setAttribute('role','status');
  const links=document.createElement('div');
  section.append(heading,button,state,links);addonList.append(section);
  const storageKey='credchain-addon-'+addon.key+'-'+chainId;
  let done=addon.saved;
  const refresh=()=>{button.disabled=Boolean(done)||!(registry||completed?.credentials)};
  const show=result=>{
    state.textContent=addon.name+' saved. Set '+addon.env+'='+result[addon.key]+' on the CredChain server.';
    links.replaceChildren();
    for(const [label,href] of [[addon.name+' deployment transaction',explorer+'/tx/'+result.transaction],[addon.name+' contract',explorer+'/address/'+result[addon.key]]]){
      const link=document.createElement('a');
      link.href=href;link.textContent=label;link.target='_blank';link.rel='noopener noreferrer';
      links.append(link,document.createElement('br'));
    }
  };
  if(done)show(done);
  else if(!registry)state.textContent='Deploy the main registries first, or set CREDENTIAL_REGISTRY_ADDRESS to your live CredentialRegistry.';
  refresh();
  button.onclick=async()=>{
    button.disabled=true;
    try{
      const credentials=registry||completed.credentials;
      const wallet=window.ethereum?.providers?.find(p=>p.isMetaMask)||window.ethereum;
      if(!wallet?.isMetaMask)throw Error('Open this page with MetaMask.');
      await switchWalletNetwork(wallet,network);
      await wallet.request({method:'eth_requestAccounts'});
      const provider=new BrowserProvider(wallet);
      const signer=await provider.getSigner();
      let hash=localStorage.getItem(storageKey);
      if(!hash){
        state.textContent='Confirm '+addon.name+' in MetaMask. Use the registry administrator wallet.';
        const artifact=artifacts[addon.name];
        const contract=await new ContractFactory(artifact.abi,artifact.bytecode,signer).deploy(credentials);
        hash=contract.deploymentTransaction().hash;
        localStorage.setItem(storageKey,hash);
      }
      state.textContent='Waiting for '+addon.name+' · '+hash;
      let receipt=await provider.getTransactionReceipt(hash);
      if(!receipt)receipt=await provider.waitForTransaction(hash,1,120000);
      if(receipt?.status===0){localStorage.removeItem(storageKey);throw Error(addon.name+' reverted. You can retry.')}
      if(!receipt?.contractAddress)throw Error('The transaction is still pending. Reopen this screen to resume.');
      const response=await fetch('/save-addon',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:addon.name,transaction:hash})});
      const result=await response.json();
      if(!response.ok)throw Error(result.error);
      localStorage.removeItem(storageKey);
      done=result;show(result);
    }catch(e){state.textContent=e.shortMessage||e.message}
    finally{refresh()}
  };
}
