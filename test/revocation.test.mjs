import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BrowserProvider, Contract, id } from 'ethers';
import ganache from 'ganache';
import { compile, deploy, deployAddon, role } from '../lib/chain.mjs';

test('issuers and administrators revoke credentials permanently with a reason code', async () => {
  const evm=ganache.provider({logging:{quiet:true},chain:{chainId:11155111}});
  const provider=new BrowserProvider(evm,undefined,{cacheTimeout:-1,pollingInterval:100});
  try {
    const [admin,issuer,otherIssuer,student]=await Promise.all([0,1,2,3].map(index=>provider.getSigner(index)));
    const {artifacts}=compile();
    const addresses=await deploy(artifacts,admin);
    const r=new Contract(await deployAddon(artifacts,admin,'RevocationRegistry',addresses.credentials),artifacts.RevocationRegistry.abi,provider);
    const s=new Contract(addresses.students,artifacts.StudentRegistry.abi,admin);
    const c=new Contract(addresses.credentials,artifacts.CredentialRegistry.abi,admin);
    assert.equal(await r.credentials(),addresses.credentials);
    await (await s.setEnrollment(student.address,true)).wait();
    for(const wallet of [issuer,otherIssuer])await (await c.grantRole(role,wallet.address)).wait();
    const [first,second,third]=[id('first'),id('second'),id('third')];
    for(const digest of [first,second,third])await (await c.connect(issuer).issue(student.address,digest)).wait();

    await assert.rejects(r.connect(issuer).revoke(id('unknown'),1),'unknown credential');
    await assert.rejects(r.connect(otherIssuer).revoke(first,1),'another issuer');
    await assert.rejects(r.connect(student).revoke(first,1),'the student');
    await assert.rejects(r.connect(issuer).revoke(first,0),'reason 0');
    await assert.rejects(r.connect(issuer).revoke(first,5),'reason 5');

    await (await r.connect(issuer).revoke(first,2)).wait();
    const stored=await r.revocations(first);
    assert.ok(stored.revokedAt>0n);
    assert.equal(stored.reason,2n);
    assert.equal(stored.revokedBy,issuer.address);
    await assert.rejects(r.connect(issuer).revoke(first,1),'already revoked');
    assert.equal((await r.revocations(second)).revokedAt,0n);

    await (await r.connect(admin).revoke(second,4)).wait();
    assert.equal((await r.revocations(second)).revokedBy,admin.address);

    await (await c.revokeRole(role,issuer.address)).wait();
    await assert.rejects(r.connect(issuer).revoke(third,1),'issuer without the role');
    assert.ok((await c.records(first)).issuedAt>0n,'the credential record itself is unchanged');
  } finally {
    await evm.disconnect();
  }
});
