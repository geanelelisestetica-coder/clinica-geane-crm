/** Read-only release guard. This module has no restore, import or write query. */
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,relative,isAbsolute,dirname} from 'node:path';
import {database as neon} from '../lib/database.js';
import {RECOVERY_TABLES,validateBackup,createBackup,decryptBackup} from '../lib/recovery.js';
import {dataStoreFingerprint as fingerprintDataStore} from '../lib/data-store.js';

export const GUARD_FORMAT='clinica-geane-deployment-data-guard-v1';
const tables=Object.values(RECOVERY_TABLES);
const immutableTables=new Set(['sources','financeSources','events','conversations','workflowEvents','accessEvents','relationshipEvents','relationshipRequests','financeEvents','financeRequests','patientChartRequests','campaignEvents','campaignRequests','patientMerges','clinicCatalogEvents','clinicCatalogRequests']);
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const canonical=value=>JSON.stringify(stable(value));
const hash=value=>createHash('sha256').update(value).digest('hex');
const same=(a,b)=>canonical(a??null)===canonical(b??null);
const integer=value=>Number.isInteger(value)&&value>=0;
const timestamp=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?Date.parse(value):null;
const error=message=>{throw Error(message);};

/** Never include credentials, role names or raw database hostnames in reports. */
export function dataStoreFingerprint(connectionString){
 const url=new URL(connectionString);
 assert(['postgres:','postgresql:'].includes(url.protocol),'Use a PostgreSQL connection for the data guard.');
 return fingerprintDataStore(connectionString);
}

function rowsById(rows,key){
 if(!Array.isArray(rows))error('Snapshot table missing: '+key);
 const map=new Map();
 for(const row of rows){if(!row||typeof row!=='object'||row.id===undefined||row.id===null||map.has(String(row.id)))error('Invalid or repeated identifier in '+key);map.set(String(row.id),row);}
 return map;
}

/**
 * Concurrency is allowed: additions and newer manual versions are retained.
 * No previous row, source file, immutable event or confirmed version may vanish.
 */
export function compareDeploymentSnapshots(before,after,{beforeFingerprint,afterFingerprint}={}){
 if(beforeFingerprint&&afterFingerprint&&beforeFingerprint!==afterFingerprint)error('The deployment points to a different data store. Do not restore any previous snapshot.');
 const report={passed:true,retained:0,added:0,concurrentUpdates:0,tables:{},violations:[]};
 const fail=(table,id,reason)=>{report.passed=false;report.violations.push({table,idHash:hash(String(id)).slice(0,16),reason});};
 for(const key of tables){
  const newChartTable=['patientChartEntries','patientChartRequests','campaigns','campaignRecipients','campaignEvents','campaignRequests','patientMerges','clinicCatalog','clinicCatalogEvents','clinicCatalogRequests'].includes(key);
  const oldRows=rowsById(before[key]??(newChartTable?[]:undefined),key),newRows=rowsById(after[key]??(newChartTable&&!Object.hasOwn(before,key)?[]:undefined),key),counts={before:oldRows.size,after:newRows.size,retained:0,added:0,concurrentUpdates:0};
  for(const [id,old]of oldRows){
   const current=newRows.get(id);if(!current){fail(key,id,'previous row missing');continue;}counts.retained++;
   if(immutableTables.has(key)){if(!same(old,current))fail(key,id,'immutable source or history changed');continue;}
   if(old.created_at!==undefined&&!same(old.created_at,current.created_at))fail(key,id,'original creation date changed');
   if(key==='records')for(const field of ['source_id','source_row','original_cells'])if(old[field]!==undefined&&!same(old[field],current[field]))fail(key,id,'original record provenance changed: '+field);
   if(key==='financeItems'){
    for(const field of ['source_id','source_sheet','source_row'])if(old[field]!==undefined&&!same(old[field],current[field]))fail(key,id,'original financial provenance changed: '+field);
    for(const field of ['sourceValues','extraCells'])if(old.data?.[field]!==undefined&&!same(old.data[field],current.data?.[field]))fail(key,id,'original financial cells changed: '+field);
   }
   if(integer(old.version)){
    if(!integer(current.version)||current.version<old.version)fail(key,id,'version regressed');
    else if(current.version===old.version){if(!same(old,current))fail(key,id,'payload changed without a newer version');}
    else{
     if(timestamp(old.updated_at)!==null&&(timestamp(current.updated_at)===null||timestamp(current.updated_at)<timestamp(old.updated_at)))fail(key,id,'update timestamp regressed');
     counts.concurrentUpdates++;
    }
   }else if(!same(old,current)){
    const oldTime=timestamp(old.updated_at),newTime=timestamp(current.updated_at);
    if(oldTime===null||newTime===null||newTime<=oldTime)fail(key,id,'unversioned row changed without a newer update timestamp');
    else counts.concurrentUpdates++;
   }
  }
  counts.added=[...newRows.keys()].filter(id=>!oldRows.has(id)).length;
  report.tables[key]=counts;for(const field of ['retained','added','concurrentUpdates'])report[field]+=counts[field];
 }
 if(!report.passed){const failure=new Error('Data preservation verification failed; '+report.violations.length+' invariant(s) failed. Do not restore or replace the current database.');failure.report=report;throw failure;}
 return report;
}

export async function captureDeploymentState(db,connectionString){
 const [[row],[identity]]=await db.transaction([
  db`SELECT geane_sheet.recovery_capture() AS snapshot`,
  db`SELECT current_database() AS database_name,now() AS captured_at`,
 ],{readOnly:true,isolationLevel:'RepeatableRead'});
 const snapshot=JSON.parse(JSON.stringify(row.snapshot));validateBackup(snapshot);
 const url=new URL(connectionString);assert.equal(identity.database_name,decodeURIComponent(url.pathname.replace(/^\//,'')),'The connected database differs from the configured database.');
 return {snapshot,dataStoreFingerprint:dataStoreFingerprint(connectionString),capturedAt:new Date(identity.captured_at).toISOString()};
}

function guardRoot(workdir){return resolve(workdir,'private/deployment-guards');}
function inside(root,path){const rel=relative(root,path);return rel!==''&&!rel.startsWith('..')&&!isAbsolute(rel);}
function publicCounts(snapshot){return Object.fromEntries(tables.map(key=>[key,(snapshot[key]||[]).length]));}
function normalizeSiteUrl(value){const url=new URL(value);if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['127.0.0.1','localhost'].includes(url.hostname)))error('Use HTTPS for the live deployment check.');return url.origin;}
async function liveSnapshot(siteUrl,key,expectedFingerprint){
 const root=normalizeSiteUrl(siteUrl),healthResponse=await fetch(root+'/api/data?action=health',{cache:'no-store',signal:AbortSignal.timeout(30000)});
 if(!healthResponse.ok)error('The deployed database health check failed.');
 const health=await healthResponse.json();
 if(health.dataStoreFingerprint!==undefined&&health.dataStoreFingerprint!==expectedFingerprint)error('The live deployment points to a different data store.');
 const response=await fetch(root+'/api/data?action=backup',{cache:'no-store',signal:AbortSignal.timeout(45000)});
 if(!response.ok)error('The live deployment snapshot could not be read.');
 const opened=decryptBackup(Buffer.from(await response.arrayBuffer()),{key});
 return {snapshot:opened.snapshot,liveDataStoreFingerprint:health.dataStoreFingerprint??null,liveIdentityCheck:health.dataStoreFingerprint!==undefined};
}

export async function prepareDeploymentGuard({workdir=process.cwd(),connectionString,key,db=neon(connectionString),siteUrl='https://clinica-geane.vercel.app',deploymentId=null,verifyLive=true,now=new Date()}={}){
 const current=await captureDeploymentState(db,connectionString);
 const live=verifyLive?await liveSnapshot(siteUrl,key,current.dataStoreFingerprint):null;
 if(live)compareDeploymentSnapshots(current.snapshot,live.snapshot);
 const backup=createBackup(current.snapshot,{key,now});
 // Authenticate the newly written baseline before it can guard a release.
 decryptBackup(backup.bytes,{key,expectedSha256:backup.manifest.cipherSha256});
 const root=guardRoot(workdir),folder=resolve(root,new Date(now).toISOString().replace(/[:.]/g,'-')+'-'+randomUUID());
 await mkdir(folder,{recursive:true});
 const manifest={format:GUARD_FORMAT,preparedAt:new Date(now).toISOString(),capturedAt:current.capturedAt,dataStoreFingerprint:current.dataStoreFingerprint,siteUrl:normalizeSiteUrl(siteUrl),baseDeploymentId:deploymentId,encryptedSnapshot:'before.json.enc',cipherSha256:backup.manifest.cipherSha256,payloadSha256:backup.manifest.payloadSha256,counts:publicCounts(current.snapshot),liveBaselineVerified:Boolean(live),liveBaselineIdentityChecked:live?.liveIdentityCheck??false,readOnly:true,policy:'preserve all existing rows, append-only history and versions; allow concurrent additions and newer edits; never restore'};
 await writeFile(resolve(folder,manifest.encryptedSnapshot),backup.bytes,{flag:'wx'});
 await writeFile(resolve(folder,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
 return {prepared:true,manifestPath:relative(workdir,resolve(folder,'manifest.json')).replaceAll('\\','/'),dataStoreFingerprint:manifest.dataStoreFingerprint,counts:manifest.counts,encryptedBackupVerified:true,productionWrites:0};
}

export async function verifyDeploymentGuard({manifestPath,workdir=process.cwd(),connectionString,key,db=neon(connectionString),deploymentId=null,verifyLive=true,now=new Date()}={}){
 const root=guardRoot(workdir),path=resolve(workdir,manifestPath||'');
 if(!inside(root,path)||!path.endsWith('manifest.json'))error('Choose a deployment guard manifest under private/deployment-guards.');
 const manifestBytes=await readFile(path),manifest=JSON.parse(manifestBytes.toString('utf8'));
 if(manifest.format!==GUARD_FORMAT||manifest.encryptedSnapshot!=='before.json.enc'||!manifest.readOnly)error('Invalid deployment guard manifest.');
 const beforeBytes=await readFile(resolve(dirname(path),manifest.encryptedSnapshot));
 const opened=decryptBackup(beforeBytes,{key,expectedSha256:manifest.cipherSha256});
 if(opened.payloadSha256!==manifest.payloadSha256)error('The guard baseline was replaced.');
 if(manifest.dataStoreFingerprint!==dataStoreFingerprint(connectionString))error('The configured data store changed after preparing the guard.');
 const current=await captureDeploymentState(db,connectionString),local=compareDeploymentSnapshots(opened.snapshot,current.snapshot,{beforeFingerprint:manifest.dataStoreFingerprint,afterFingerprint:current.dataStoreFingerprint});
 const live=verifyLive?await liveSnapshot(manifest.siteUrl,key,manifest.dataStoreFingerprint):null;
 const deployed=live?compareDeploymentSnapshots(opened.snapshot,live.snapshot):null;
 if(live&&!live.liveIdentityCheck)error('The deployed health response has no data store fingerprint. Verification is incomplete.');
 // Never rewrite a baseline or manifest, even after a successful verification.
 if(!manifestBytes.equals(await readFile(path))||!beforeBytes.equals(await readFile(resolve(dirname(path),manifest.encryptedSnapshot))))error('The guard baseline changed during verification.');
 const report={format:GUARD_FORMAT,passed:true,verifiedAt:new Date(now).toISOString(),deploymentId,baseDeploymentId:manifest.baseDeploymentId,dataStoreFingerprint:current.dataStoreFingerprint,encryptedBackupVerified:true,baselineUnchanged:true,local,deployed,liveIdentityChecked:live?.liveIdentityCheck??false,productionWrites:0,restores:0};
 const reportPath=resolve(dirname(path),'verify-'+new Date(now).toISOString().replace(/[:.]/g,'-')+'-'+randomUUID()+'.json');
 await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 return {...report,reportPath:relative(workdir,reportPath).replaceAll('\\','/')};
}

function option(args,name){const index=args.indexOf(name);return index<0?null:args[index+1];}
async function main(){
 const [mode,...args]=process.argv.slice(2);if(!['prepare','verify'].includes(mode))error('Usage: node scripts/deployment-data-guard.mjs prepare [--deployment ID] | verify <manifest.json> [--deployment ID]');
 const connectionString=process.env.DATABASE_URL, key=process.env.BACKUP_ENCRYPTION_KEY;
 if(!connectionString||!key) throw Error('Configure DATABASE_URL e BACKUP_ENCRYPTION_KEY no ambiente protegido.');
 const options={connectionString,key,deploymentId:option(args,'--deployment')};
 const result=mode==='prepare'?await prepareDeploymentGuard({...options,siteUrl:option(args,'--url')||'https://clinica-geane.vercel.app'}):await verifyDeploymentGuard({...options,manifestPath:args[0]});
 // Output aggregate counts only: no names, phones, raw IDs, rows or secrets.
 console.log(JSON.stringify(mode==='prepare'?result:{passed:result.passed,reportPath:result.reportPath,retained:result.local.retained,added:result.local.added,concurrentUpdates:result.local.concurrentUpdates,liveRetained:result.deployed?.retained,liveIdentityChecked:result.liveIdentityChecked,productionWrites:0,restores:0}));
}
if(process.argv[1]?.replaceAll('\\','/').endsWith('/deployment-data-guard.mjs'))main().catch(failure=>{console.error(failure.message);if(failure.report)console.error(JSON.stringify({passed:false,violations:failure.report.violations}));process.exitCode=1;});
