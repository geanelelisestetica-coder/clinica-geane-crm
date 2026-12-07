import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {RECOVERY_TABLES,validateBackup,createBackup,decryptBackup,captureSnapshot,restoreDryRun} from '../lib/recovery.js';

const keys=['relationshipProfiles','relationshipProcedures','relationshipQuotes','relationshipCadences','relationshipTasks','relationshipEvents','relationshipAppointments','relationshipRequests'];
const cells=['Em andamento','Contato sintético','31900000000','Observação preservada\nsegunda linha','','Botox'];
function fixture(){
 return {
  format:'clinica-geane-v7',sources:[],records:[{id:'r',person_id:'p',source_id:null,cells:[...cells]},{id:'r2',person_id:'p2',source_id:null,cells:[...cells]}],people:[{id:'p',primary_record_id:'r'},{id:'p2',primary_record_id:'r2'}],events:[],conversations:[],workflowEvents:[],settings:[],accessUsers:[{id:'u',password_hash:'a'.repeat(128)}],accessEvents:[],
  relationshipProfiles:[{id:'p',person_id:'p',version:4,category_override:null,total_spent:19000,spent_procedure_total_at_override:0,club_botox:true}],
  relationshipProcedures:[{id:'pr',person_id:'p',procedure_key:'botox',performed_on:'2026-10-01',maintenance_on:'2027-02-01',amount:1000,manual_steps:[]},{id:'pr2',person_id:'p2',procedure_key:'filler',performed_on:'2026-10-02',amount:2000}],
  relationshipQuotes:[{id:'q',person_id:'p',procedure_name:'Peeling',amount:500,presented_on:'2026-10-26',presented_at:'2026-10-26T15:00:00Z'},{id:'q2',person_id:'p2',procedure_name:'Preenchimento',amount:2000,presented_on:'2026-10-25'}],
  relationshipCadences:[{id:'c',person_id:'p',kind:'procedure',procedure_id:'pr',status:'active'},{id:'c2',person_id:'p2',kind:'quote',quote_id:'q2',status:'active'}],
  relationshipTasks:[{id:'t',person_id:'p',cadence_id:'c',procedure_id:'pr',step_key:'D1',status:'sent',scheduled_on:'2026-10-02',sent_on:'2026-10-02',message:'Mensagem realmente registrada',legacy_record_id:'r',legacy_signature:'assinatura'},{id:'t2',person_id:'p2',cadence_id:'c2',quote_id:'q2',step_key:'D1',status:'pending',scheduled_at:'2026-10-26T20:00:00Z',payload:{manual_schedule:true}}],
  relationshipEvents:[{id:'e',person_id:'p',kind:'task:sent',task_id:'t',cadence_id:'c',procedure_id:'pr',actor_id:'u',actor_name:'Atendente',payload:{before:{status:'pending'},after:{status:'sent'}}}],
  relationshipAppointments:[{id:'a',person_id:'p',procedure_id:'pr',quote_id:'q',scheduled_on:'2026-11-01',status:'scheduled'}],
  relationshipRequests:[{id:'request',person_id:'p',operation:'task',fingerprint:'sha-factual',result:{id:'t',version:2}}],
 };
}
const rejected=value=>assert.throws(()=>validateBackup(value),/Backup inválido/);

test('all eight relationship tables are included in the public recovery contract and verified counts',()=>{
 const expected=['relationship_profiles','relationship_procedures','relationship_quotes','relationship_cadences','relationship_tasks','relationship_events','relationship_appointments','relationship_requests'];
 assert.deepEqual(expected.map(table=>RECOVERY_TABLES[table]),keys);
 const value=fixture(),copy=structuredClone(value),result=validateBackup(value);
 for(const key of keys)assert.equal(result.counts[key],value[key].length);
 assert(result.relationshipsVerified);assert.deepEqual(value,copy);
});

test('v6 and v7 backups without any relationship keys remain valid unchanged',()=>{
 for(const format of ['clinica-geane-v6','clinica-geane-v7']){
  const value=fixture();value.format=format;for(const key of keys)delete value[key];
  assert.equal(validateBackup(value).format,format);assert(!Object.hasOwn(validateBackup(value).counts,'relationshipTasks'));
 }
});

test('empty relationship module is valid but a partial or malformed module never is',()=>{
 const empty=fixture();for(const key of keys)empty[key]=[];assert(validateBackup(empty).valid);
 for(const key of keys){
  const missing=fixture();delete missing[key];assert.throws(()=>validateBackup(missing),new RegExp(key));
  for(const invalid of [undefined,null,{},'[]']){const value=fixture();value[key]=invalid;rejected(value);}
 }
 const one=fixture();for(const key of keys)delete one[key];one.relationshipTasks=[];rejected(one);
});

test('every relationship table requires unique nonempty identifiers and an existing patient',()=>{
 for(const key of keys){
  const duplicate=fixture();duplicate[key].push({...duplicate[key][0]});rejected(duplicate);
  for(const field of ['id','person_id'])for(const invalid of [undefined,null,'','missing']){
   const value=fixture();value[key][0][field]=invalid;
   if(field==='id'&&invalid==='missing')continue;
   rejected(value);
  }
 }
});

test('relationship profile identity must be its own patient identity',()=>{
 const value=fixture();value.relationshipProfiles[0].id='p2';assert.throws(()=>validateBackup(value),/perfil de relacionamento/);
});

test('cadences cannot reference missing procedures or quotes or another patient children',()=>{
 for(const [field,other]of [['procedure_id','pr2'],['quote_id','q2']])for(const target of ['missing',other]){
  const value=fixture();value.relationshipCadences[0][field]=target;assert.throws(()=>validateBackup(value),/Cadência/);
 }
});

test('tasks require their cadence and all optional child and legacy-contact links must belong to the patient',()=>{
 for(const [field,other]of [['cadence_id','c2'],['procedure_id','pr2'],['quote_id','q2'],['legacy_record_id','r2']])for(const target of ['missing',other]){
  const value=fixture();value.relationshipTasks[0][field]=target;assert.throws(()=>validateBackup(value),/Tarefa de relacionamento/);
 }
 for(const target of [undefined,null]){const value=fixture();value.relationshipTasks[0].cadence_id=target;rejected(value);}
});

test('a task cannot silently attach a different procedure from its cadence, even for the same patient',()=>{
 const value=fixture();value.relationshipProcedures.push({...value.relationshipProcedures[0],id:'alternative'});value.relationshipTasks[0].procedure_id='alternative';assert.throws(()=>validateBackup(value),/diverge/);
});

test('appointments and events reject orphaned or cross-patient children',()=>{
 for(const [key,fields]of [['relationshipAppointments',[['procedure_id','pr2'],['quote_id','q2']]],['relationshipEvents',[['task_id','t2'],['cadence_id','c2'],['procedure_id','pr2'],['quote_id','q2']]]]){
  for(const [field,other]of fields)for(const target of ['missing',other]){const value=fixture();value[key][0][field]=target;rejected(value);}
 }
});

test('events keep their actual task and cadence context instead of another context of the same patient',()=>{
 const value=fixture();value.relationshipCadences.push({id:'other-cadence',person_id:'p',kind:'manual'});value.relationshipEvents[0].cadence_id='other-cadence';assert.throws(()=>validateBackup(value),/diverge/);
 const other=fixture();other.relationshipProcedures.push({...other.relationshipProcedures[0],id:'other-procedure'});other.relationshipEvents[0].procedure_id='other-procedure';assert.throws(()=>validateBackup(other),/diverge/);
});

test('relationship authors must exist, and nullable actors still support the open workspace',()=>{
 const value=fixture();value.relationshipEvents[0].actor_id='missing';assert.throws(()=>validateBackup(value),/autor do relacionamento/);
 value.relationshipEvents[0].actor_id=null;assert(validateBackup(value).valid);
 delete value.relationshipEvents[0].actor_id;assert(validateBackup(value).valid);
});

test('duplicate steps and duplicate legacy confirmations are refused before SQL restore',()=>{
 const steps=fixture();steps.relationshipTasks.push({...steps.relationshipTasks[0],id:'duplicate-step'});assert.throws(()=>validateBackup(steps),/etapa repetida/);
 const legacy=fixture();legacy.relationshipTasks.push({...legacy.relationshipTasks[0],id:'duplicate-legacy',step_key:'D3'});assert.throws(()=>validateBackup(legacy),/ação original/);
 for(const invalid of [undefined,null,'']){const value=fixture();value.relationshipTasks[0].step_key=invalid;assert.throws(()=>validateBackup(value),/sem etapa/);}
});

test('a single recorded procedure or quote cannot restore with duplicate dedicated cadences',()=>{
 const procedure=fixture();procedure.relationshipCadences.push({...procedure.relationshipCadences[0],id:'duplicate-procedure'});assert.throws(()=>validateBackup(procedure),/cadência repetida/);
 const quote=fixture();quote.relationshipCadences.push({...quote.relationshipCadences[1],id:'duplicate-quote'});assert.throws(()=>validateBackup(quote),/cadência repetida/);
});

test('authenticated encryption round trip preserves messages, manual dates, spending snapshots and request results',()=>{
 const value=fixture(),key=randomBytes(32).toString('hex'),made=createBackup(value,{key}),decoded=decryptBackup(made.bytes,{key,expectedSha256:made.manifest.cipherSha256});
 assert.deepEqual(decoded.snapshot,value);assert.equal(decoded.verification.counts.relationshipRequests,1);
 assert(!made.bytes.toString().includes('Mensagem realmente registrada'));assert(!made.bytes.toString().includes('Atendente'));
});

test('capture validates the full relationship snapshot returned by SQL before accepting it',async()=>{
 const original=fixture(),captured=await captureSnapshot(async()=>[{snapshot:original}]);assert.deepEqual(captured,original);assert.notEqual(captured,original);
 const incomplete=fixture();delete incomplete.relationshipEvents;await assert.rejects(captureSnapshot(async()=>[{snapshot:incomplete}]),/relationshipEvents/);
});

test('isolated recovery receives the exact complete snapshot and rejects broken links before any SQL call',async()=>{
 const value=fixture(),schema='geane_restore_'+'a'.repeat(24),calls=[];
 const db=async(strings,...args)=>{calls.push({query:strings.join('?'),args});return [{result:{isolated:true,schema,retained:false,counts:validateBackup(value).counts}}];};
 const result=await restoreDryRun(db,value,{schema});assert(result.isolated);assert.equal(result.sessionsRestored,false);assert.equal(result.counts.relationshipTasks,2);
 assert.equal(calls.length,1);assert.deepEqual(JSON.parse(calls[0].args[0]),value);assert.equal(calls[0].args[1],schema);assert(calls[0].query.includes('geane_sheet.recovery_dry_run'));
 const broken=fixture();broken.relationshipTasks[0].person_id='p2';await assert.rejects(restoreDryRun(db,broken,{schema}),/Tarefa de relacionamento/);assert.equal(calls.length,1);
});
