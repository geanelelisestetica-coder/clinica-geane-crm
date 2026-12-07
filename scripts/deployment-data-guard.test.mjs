import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,relative} from 'node:path';
import {RECOVERY_TABLES,createBackup} from '../lib/recovery.js';
import {compareDeploymentSnapshots,dataStoreFingerprint,captureDeploymentState,prepareDeploymentGuard,verifyDeploymentGuard} from './deployment-data-guard.mjs';

const connection='postgresql://app:private-password@ep-test-pooler.example.invalid/geane';
const fixture=()=>({format:'clinica-geane-v7',sessionsExcluded:true,...Object.fromEntries(Object.values(RECOVERY_TABLES).map(key=>[key,[]]))});
const now='2026-10-31T20:00:00.000Z';
const row=(patch={})=>({id:'row-1',version:1,data:{notes:'Manual original'},created_at:now,updated_at:now,...patch});
const clone=value=>structuredClone(value);

test('credentials and pooled/direct host spelling do not alter the data store identity',()=>{
 const before=dataStoreFingerprint(connection);
 assert.equal(before,dataStoreFingerprint('postgres://other:changed@ep-test.example.invalid:5432/geane'));
 assert.notEqual(before,dataStoreFingerprint('postgres://app:x@ep-other.example.invalid/geane'));
 assert.notEqual(before,dataStoreFingerprint('postgres://app:x@ep-test.example.invalid/other'));
 assert.match(before,/^[a-f0-9]{64}$/);assert(!before.includes('password'));
});

test('all original rows and new manual inserts are retained without requiring whole database equality',()=>{
 const before=fixture();before.financeItems=[row()];before.events=[{id:1,payload:'historic event'}];
 const after=clone(before);after.financeItems.push(row({id:'new-manual-record'}));after.events.push({id:2,payload:'new event'});
 const result=compareDeploymentSnapshots(before,after);
 assert.equal(result.retained,2);assert.equal(result.added,2);assert.equal(result.concurrentUpdates,0);
 assert.deepEqual(before.financeItems,[row()]);
});

test('newer concurrent manual versions are accepted and counted',()=>{
 const before=fixture();before.financeItems=[row()];
 const after=clone(before);after.financeItems[0]={...after.financeItems[0],version:2,data:{notes:'Updated by Geane during deployment'},updated_at:'2026-10-31T20:01:00Z'};
 assert.equal(compareDeploymentSnapshots(before,after).concurrentUpdates,1);
});

test('missing rows cannot be disguised by equal or larger table counts',()=>{
 const before=fixture();before.financeItems=[row()];
 const after=clone(before);after.financeItems=[row({id:'replacement-a'}),row({id:'replacement-b'})];
 assert.throws(()=>compareDeploymentSnapshots(before,after),failure=>failure.report.violations[0].reason==='previous row missing');
});

test('restored older versions and changed same-version payloads fail',()=>{
 const before=fixture();before.records=[row({version:4,cells:['a']})];
 for(const patch of [{version:3},{cells:['rolled back']}]){
  const after=clone(before);Object.assign(after.records[0],patch);
  assert.throws(()=>compareDeploymentSnapshots(before,after),/preservation verification failed/);
 }
});

test('immutable history, request idempotency and original source files remain byte-equivalent',()=>{
 for(const table of ['events','conversations','workflowEvents','relationshipEvents','relationshipRequests','financeEvents','financeRequests','sources','financeSources']){
  const before=fixture();before[table]=[{id:'historic',payload:{value:'original'}}];const after=clone(before);after[table][0].payload.value='changed';
  assert.throws(()=>compareDeploymentSnapshots(before,after),failure=>failure.report.violations.some(v=>v.reason==='immutable source or history changed'));
 }
});

test('version increments cannot overwrite source cells or provenance',()=>{
 const before=fixture();before.financeItems=[row({source_id:'sheet',source_sheet:'Revenue',source_row:4,data:{sourceValues:{A4:'original'},extraCells:{Q4:1}}})];
 const after=clone(before);after.financeItems[0].version++;after.financeItems[0].data.sourceValues.A4='changed';
 assert.throws(()=>compareDeploymentSnapshots(before,after),failure=>failure.report.violations.some(v=>v.reason.includes('original financial cells')));
});

test('version increments cannot backdate an updated row or rewrite its creation date',()=>{
 for(const patch of [{created_at:'2020-01-01T00:00:00Z'},{updated_at:'2020-01-01T00:00:00Z'}]){
  const before=fixture();before.financeItems=[row()];const after=clone(before);Object.assign(after.financeItems[0],patch,{version:2});
  assert.throws(()=>compareDeploymentSnapshots(before,after));
 }
});

test('unversioned mutable rows require an advancing update timestamp',()=>{
 const before=fixture();before.accessUsers=[{id:'user',name:'Name',updated_at:now}];const after=clone(before);after.accessUsers[0].name='Updated name';
 assert.throws(()=>compareDeploymentSnapshots(before,after));after.accessUsers[0].updated_at='2026-10-31T20:01:00Z';
 assert.equal(compareDeploymentSnapshots(before,after).concurrentUpdates,1);
});

test('unknown database identity, missing tables and repeated identifiers refuse verification',()=>{
 const before=fixture();assert.throws(()=>compareDeploymentSnapshots(before,clone(before),{beforeFingerprint:'a',afterFingerprint:'b'}),/different data store/);
 const after=clone(before);delete after.financeItems;assert.throws(()=>compareDeploymentSnapshots(before,after),/table missing/);
 const repeat=clone(before);repeat.financeItems=[row(),row()];assert.throws(()=>compareDeploymentSnapshots(before,repeat),/repeated identifier/);
});

function fakeDb(snapshot){
 const calls=[],db=(parts,...values)=>({sql:parts.join('?'),values});
 db.transaction=async(queries,options)=>{calls.push({queries,options});assert.equal(options.readOnly,true);assert.equal(options.isolationLevel,'RepeatableRead');assert(queries.every(query=>/^SELECT /.test(query.sql)));return [[{snapshot:clone(snapshot)}],[{database_name:'geane',captured_at:now}]];};
 return {db,calls};
}

test('capture uses only SELECT in a consistent read-only repeatable-read transaction',async()=>{
 const store=fakeDb(fixture()),result=await captureDeploymentState(store.db,connection);
 assert.equal(result.dataStoreFingerprint,dataStoreFingerprint(connection));assert.equal(store.calls.length,1);assert.deepEqual(result.snapshot,fixture());
});

async function temporaryWorkdir(run){
 const prefix=resolve(tmpdir(),'geane-deployment-guard-tests-'),folder=await mkdtemp(prefix);
 try{return await run(folder);}finally{const resolved=resolve(folder);assert(resolved.startsWith(prefix)&&relative(tmpdir(),resolved).startsWith('geane-deployment-guard-tests-'));await rm(resolved,{recursive:true,force:true});}
}

test('encrypted baseline and manifest remain unchanged while repeat verification creates separate reports',async()=>temporaryWorkdir(async workdir=>{
 const key=randomBytes(32).toString('hex'),before=fixture(),store=fakeDb(before);
 const prepared=await prepareDeploymentGuard({workdir,key,connectionString:connection,db:store.db,verifyLive:false,now});
 const manifestPath=join(workdir,prepared.manifestPath),manifest=await readFile(manifestPath),beforePath=join(manifestPath,'..','before.json.enc'),bytes=await readFile(beforePath);
 assert(!bytes.toString().includes('records'));assert(prepared.encryptedBackupVerified);
 const first=await verifyDeploymentGuard({manifestPath,workdir,key,connectionString:connection,db:store.db,verifyLive:false,now});
 const second=await verifyDeploymentGuard({manifestPath,workdir,key,connectionString:connection,db:store.db,verifyLive:false,now});
 assert(first.passed&&second.passed);assert.notEqual(first.reportPath,second.reportPath);assert.equal(first.productionWrites,0);assert.equal(first.restores,0);
 assert.deepEqual(await readFile(manifestPath),manifest);assert.deepEqual(await readFile(beforePath),bytes);
}));

test('baseline tampering and a switched data store stop verification before capturing anything else',async()=>temporaryWorkdir(async workdir=>{
 const key=randomBytes(32).toString('hex'),store=fakeDb(fixture()),prepared=await prepareDeploymentGuard({workdir,key,connectionString:connection,db:store.db,verifyLive:false,now}),manifestPath=join(workdir,prepared.manifestPath);
 await assert.rejects(verifyDeploymentGuard({manifestPath,workdir,key,connectionString:connection.replace('/geane','/other'),db:store.db,verifyLive:false}),/data store changed/);
 assert.equal(store.calls.length,1);
 const backupPath=join(manifestPath,'..','before.json.enc');await writeFile(backupPath,Buffer.concat([await readFile(backupPath),Buffer.from('tampered')]));
 await assert.rejects(verifyDeploymentGuard({manifestPath,workdir,key,connectionString:connection,db:store.db,verifyLive:false}),/SHA-256/);
 assert.equal(store.calls.length,1);
}));

test('postdeploy validation reads the actual deployed encrypted snapshot and verifies its datastore fingerprint',async()=>temporaryWorkdir(async workdir=>{
 const originalFetch=globalThis.fetch,key=randomBytes(32).toString('hex'),snapshot=fixture(),store=fakeDb(snapshot),requests=[];
 globalThis.fetch=async url=>{requests.push(String(url));return String(url).includes('action=health')?Response.json({status:'ok',dataStoreFingerprint:dataStoreFingerprint(connection)}):new Response(createBackup(snapshot,{key}).bytes);};
 try{
  const prepared=await prepareDeploymentGuard({workdir,key,connectionString:connection,db:store.db,now});
  const verified=await verifyDeploymentGuard({manifestPath:prepared.manifestPath,workdir,key,connectionString:connection,db:store.db,now});
  assert(verified.liveIdentityChecked);assert(verified.deployed.passed);assert.equal(requests.length,4);assert(requests.every(url=>url.startsWith('https://clinica-geane.vercel.app/api/data?action=')));
 }finally{globalThis.fetch=originalFetch;}
}));

test('missing live identity or a failed live database endpoint is never reported as a full postdeploy success',async()=>temporaryWorkdir(async workdir=>{
 const originalFetch=globalThis.fetch,key=randomBytes(32).toString('hex'),snapshot=fixture(),store=fakeDb(snapshot);
 try{
  const prepared=await prepareDeploymentGuard({workdir,key,connectionString:connection,db:store.db,verifyLive:false,now});
  globalThis.fetch=async url=>String(url).includes('action=health')?Response.json({status:'ok'}):new Response(createBackup(snapshot,{key}).bytes);
  await assert.rejects(verifyDeploymentGuard({manifestPath:prepared.manifestPath,workdir,key,connectionString:connection,db:store.db,now}),/no data store fingerprint/);
  globalThis.fetch=async()=>new Response('Unavailable',{status:503});
  await assert.rejects(verifyDeploymentGuard({manifestPath:prepared.manifestPath,workdir,key,connectionString:connection,db:store.db,now}),/health check failed/);
 }finally{globalThis.fetch=originalFetch;}
}));
