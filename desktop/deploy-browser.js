import { BrowserProvider, ContractFactory } from '/ethers.js';
const deployButton=document.querySelector('#deploy');
const saveButton=document.querySelector('#save');
const status=document.querySelector('#status');
const explorer='https://explorer-mezame.shardeum.org';
const key='credchain-shardeum-deployment';
const hashes=JSON.parse(localStorage.getItem(key)||'{}');
const persist=()=>localStorage.setItem(key,JSON.stringify(hashes));
saveButton.disabled=!hashes.credentials;

deployButton.onclick=async()=>{
  deployButton.disabled=true;
  saveButton.disabled=true;
  try{
    const wallet=window.ethereum?.providers?.find(p=>p.isMetaMask)||window.ethereum;
    if(!wallet?.isMetaMask)throw Error('Open this page with MetaMask.');
    if(BigInt(await wallet.request({method:'eth_chainId'}))!==8119n)throw Error('Select Shardeum EVM Testnet (8119) in MetaMask.');
    await wallet.request({method:'eth_requestAccounts'});
    const provider=new BrowserProvider(wallet);
    const signer=await provider.getSigner();
    const address=await signer.getAddress();
    if(hashes.owner && hashes.owner!==address)throw Error('Select the wallet that started this deployment.');
    if(!hashes.students && !hashes.credentials){
      hashes.owner=address;persist();
    }
    const artifactResponse=await fetch('/artifacts');
    const {artifacts,error}=await artifactResponse.json();
    if(!artifactResponse.ok)throw Error(error);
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
  finally{deployButton.disabled=false;saveButton.disabled=!hashes.credentials}
};
async function save(){
  const response=await fetch('/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({students:hashes.students,credentials:hashes.credentials})});
  const result=await response.json();
  if(!response.ok)throw Error(result.error);
  status.textContent='Deployment confirmed and saved to deployment.shardeum.json.';
  const links=document.querySelector('#links');
  links.replaceChildren();
  for(const [name,hash] of Object.entries(result.transactions)){
    const link=document.createElement('a');
    link.href=explorer+'/tx/'+hash;link.textContent=name+' deployment transaction';link.target='_blank';link.rel='noopener noreferrer';
    links.append(link,document.createElement('br'));
  }
  localStorage.removeItem(key);
}
saveButton.onclick=async()=>{try{await save()}catch(e){status.textContent=e.message}};

