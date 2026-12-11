import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BrowserProvider, Contract, ZeroHash, id } from 'ethers';
import ganache from 'ganache';
import { compile, deploy, deployAddon, role } from '../lib/chain.mjs';
import { pdfHash } from '../lib/document.mjs';

test('certificate PDF hashes attach only through the issuing wallet', async () => {
  const evm=ganache.provider({logging:{quiet:true},chain:{chainId:11155111}});
  const provider=new BrowserProvider(evm,undefined,{cacheTimeout:-1,pollingInterval:100});
  try {
    const [admin,issuer,student,other]=await Promise.all([0,1,2,3].map(index=>provider.getSigner(index)));
    const {artifacts}=compile();
    const addresses=await deploy(artifacts,admin);
    const documentsAddress=await deployAddon(artifacts,admin,'DocumentRegistry',addresses.credentials);
    const s=new Contract(addresses.students,artifacts.StudentRegistry.abi,admin);
    const c=new Contract(addresses.credentials,artifacts.CredentialRegistry.abi,admin);
    const d=new Contract(documentsAddress,artifacts.DocumentRegistry.abi,provider);
    assert.equal(await d.credentials(),addresses.credentials);
    await (await s.setEnrollment(student.address,true)).wait();
    await (await c.grantRole(role,issuer.address)).wait();
    await (await c.grantRole(role,other.address)).wait();

    const digest=id('credential'),hash=pdfHash(Buffer.from('%PDF-1.7 test certificate'));
    await assert.rejects(d.connect(issuer).attachDocument(digest,hash),'no credential yet');
    await (await c.connect(issuer).issue(student.address,digest)).wait();
    await assert.rejects(d.connect(other).attachDocument(digest,hash),'another issuer');
    await assert.rejects(d.connect(student).attachDocument(digest,hash),'the student');
    await assert.rejects(d.connect(issuer).attachDocument(digest,ZeroHash),'empty hash');

    const receipt=await (await d.connect(issuer).attachDocument(digest,hash)).wait();
    const stored=await d.documents(digest);
    assert.equal(stored.sha256Hash,hash);
    assert.equal(stored.blockNumber,BigInt(receipt.blockNumber));
    await assert.rejects(d.connect(issuer).attachDocument(digest,pdfHash(Buffer.from('%PDF-other'))),'duplicate');

    const second=id('second');
    await (await c.connect(issuer).issue(student.address,second)).wait();
    await (await c.revokeRole(role,issuer.address)).wait();
    await assert.rejects(d.connect(issuer).attachDocument(second,hash),'revoked issuer');
  } finally {
    await evm.disconnect();
  }
});

test('PDF uploads are checked before hashing', () => {
  assert.match(pdfHash(Buffer.from('%PDF-1.4')),/^0x[0-9a-f]{64}$/);
  assert.throws(()=>pdfHash(Buffer.from('hello')),/PDF/);
  assert.throws(()=>pdfHash(Buffer.alloc(0)),/PDF/);
  assert.throws(()=>pdfHash(Buffer.concat([Buffer.from('%PDF-'),Buffer.alloc(2*1024*1024)])),/2 MB/);
});
