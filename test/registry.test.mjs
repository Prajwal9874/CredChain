import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BrowserProvider, Contract, id } from 'ethers';
import ganache from 'ganache';
import { canonical } from '../public/proof.js';
import { compile, deploy, role } from '../lib/chain.mjs';

test('enrollment, issuer access, and immutable credential proofs', async () => {
  const evm=ganache.provider({logging:{quiet:true},chain:{chainId:11155111}});
  const provider=new BrowserProvider(evm,undefined,{cacheTimeout:-1,pollingInterval:100});
  try {
    const [admin,issuer,student,applicant]=await Promise.all([0,1,2,3].map(index=>provider.getSigner(index)));
    const {artifacts}=compile();
    const addresses=await deploy(artifacts,admin);
    const s=new Contract(addresses.students,artifacts.StudentRegistry.abi,admin);
    const c=new Contract(addresses.credentials,artifacts.CredentialRegistry.abi,provider);
    await (await s.setEnrollment(student.address,true)).wait();
    await (await c.connect(admin).grantRole(role,issuer.address)).wait();

    const proof={
      version:'1',chainId:'11155111',registry:addresses.credentials.toLowerCase(),
      student:student.address.toLowerCase(),issuer:issuer.address.toLowerCase(),
      category:'Course',title:'Credential verification test',organization:'Test',description:'',
      salt:'0x'+'1'.repeat(64)
    };
    const digest=id(canonical(proof));
    assert.notEqual(id(canonical({...proof,title:'Changed title'})),digest);
    await (await c.connect(issuer).issue(student.address,digest)).wait();
    assert.equal((await c.records(digest)).issuer,issuer.address);
    await assert.rejects(c.connect(student).issue(student.address,id('denied')));
    await assert.rejects(c.connect(issuer).issue(applicant.address,id('unenrolled')));
    await assert.rejects(s.connect(applicant).setEnrollment(applicant.address,true));
    await assert.rejects(c.connect(applicant).grantRole(role,applicant.address));
    await assert.rejects(c.connect(issuer).issue(student.address,digest));

    await (await s.setEnrollment(applicant.address,true)).wait();
    await (await c.connect(issuer).issue(applicant.address,id('second'))).wait();
    assert.equal(await c.at(applicant.address,0),id('second'));
    await (await c.connect(admin).revokeRole(role,issuer.address)).wait();
    await assert.rejects(c.connect(issuer).issue(applicant.address,id('revoked')));
    assert.ok((await c.records(id('second'))).issuedAt>0n);
  } finally {
    await evm.disconnect();
  }
});

