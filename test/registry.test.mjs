import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {id} from 'ethers';
import {startRuntime} from '../lib/runtime.mjs';
import {canonical} from '../public/proof.js';
import {role} from '../lib/chain.mjs';
test('enrollment, issuer controls, immutable proofs and persisted private metadata', async()=>{
 process.env.CREDCHAIN_MODE='local';process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'credchain-test-'));
 const rt=await startRuntime();
 try {
 const {credentials:c,students:s,wallets,store,config}=rt;
 const [admin,issuer,student,applicant]=await Promise.all(wallets.map(w=>c.runner.getSigner(w.address)));
 const proof=store.proof(config.example),digest=id(canonical(proof));
 assert.equal(digest,config.example);assert.notEqual(id(canonical({...proof,title:'Changed title'})),digest);
 assert.equal((await c.records(digest)).issuer,wallets[1].address);
 await assert.rejects(c.connect(student).issue(wallets[2].address,id('denied')));
 await assert.rejects(c.connect(issuer).issue(wallets[3].address,id('unenrolled')));
 await assert.rejects(s.connect(applicant).setEnrollment(wallets[3].address,true));
 await assert.rejects(c.connect(applicant).grantRole(role,wallets[3].address));
 await assert.rejects(c.connect(issuer).issue(wallets[2].address,digest));
 await (await s.connect(admin).setEnrollment(wallets[3].address,true)).wait();
 await (await c.connect(issuer).issue(wallets[3].address,id('second'))).wait();
 assert.equal(await c.at(wallets[3].address,0),id('second'));
 await (await c.connect(admin).revokeRole(role,wallets[1].address)).wait();
 await assert.rejects(c.connect(issuer).issue(wallets[3].address,id('revoked')));
 assert.ok((await c.records(id('second'))).issuedAt>0n);
 } finally {await rt.evm.disconnect()}
});
