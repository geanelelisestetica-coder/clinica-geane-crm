import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {relationshipRoute} from '../lib/relationship-repository.js';
import {relationshipAiRoute,legacyContactGuard,restrictLegacyDrafts} from '../lib/relationship-ai-route.js';

const personId=randomUUID(),taskId=randomUUID(),recordId=randomUUID();
const request=body=>new Request('https://clinica.test/api/data?action=relationship-ai',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
function state(){return {patients:[{id:personId,profile_version:3,category_id:'interested'}],tasks:[{id:taskId,person_id:personId,version:2,can_message:true,status:'pending',message:'Modelo exibido.',draft:{text:'Modelo exibido.',body:'Corpo preservado.'}}],_data:{tasks:[{id:randomUUID(),person_id:personId,status:'pending',message:'Edição ainda não enviada.'},{id:randomUUID(),person_id:personId,status:'sent',message:'Histórico enviado.'}]}};}
const body={personId,taskId,currentMessage:'Modelo exibido.'};
test('IA usa o mesmo rascunho exibido e somente histórico de mensagens enviadas',async()=>{
  const initial=state();let called=0;
  const result=await relationshipAiRoute(null,request(body),{readState:async()=>initial,refine:async input=>{called++;assert.deepEqual(input.draft,initial.tasks[0].draft);assert.equal(input.history.length,1);assert.equal(input.history[0].status,'sent');return {text:'Alternativa aprovada.',source:'ai'};}});
  assert.equal(called,1);assert.equal(result.text,'Alternativa aprovada.');
});
test('IA preserva exatamente o texto editado sem chamar o serviço externo',async()=>{
  const result=await relationshipAiRoute(null,request({...body,currentMessage:'Texto que Geane escreveu.'}),{readState:async()=>state(),refine:()=>{throw Error('Não deve chamar IA');}});
  assert.equal(result.text,'Texto que Geane escreveu.');assert.equal(result.source,'template');
});
test('opt-out registrado durante a resposta da IA impede devolver nova mensagem',async()=>{
  const first=state(),latest=state();latest.tasks[0].can_message=false;latest.patients[0].category_id='lost';let reads=0;
  await assert.rejects(relationshipAiRoute(null,request(body),{readState:async()=>reads++?latest:first,refine:async()=>({text:'Resposta tardia'})}),error=>error.status===403);
});
test('mudança simultânea de versão da tarefa ou dos fatos rejeita sugestão obsoleta',async()=>{
  for(const change of [value=>value.tasks[0].version++,value=>value.patients[0].profile_version++,value=>value.patients[0].name='Nome corrigido no cadastro original',value=>value.tasks[0].draft.text='Contexto atualizado']){
    const first=state(),latest=state();change(latest);let reads=0;
    await assert.rejects(relationshipAiRoute(null,request(body),{readState:async()=>reads++?latest:first,refine:async()=>({text:'Sugestão antiga'})}),error=>error.status===409);
  }
});
test('IA rejeita tarefa bloqueada antes de consultar o modelo',async()=>{
  const current=state();current.tasks[0].can_message=false;
  await assert.rejects(relationshipAiRoute(null,request(body),{readState:async()=>current,refine:()=>{throw Error('Não deve chamar IA');}}),error=>error.status===403);
});
function guardDb(policy,current=null){let calls=0;const db=async()=>{calls++;return calls===1?[{id:personId,...policy}]:current?[current]:[];};return db;}
test('rotas antigas não fornecem mensagem para perdido ou sem interesse',async()=>{
  for(const policy of [{lost:true,contact_preference:'do_not_contact'},{lost:false,contact_preference:'no_interest'}]){
    const value=await legacyContactGuard(guardDb(policy),'workflow-message',new Request('https://clinica.test'),new URL('https://clinica.test?id='+recordId));assert(value.blocked);assert.equal(value.text,'');
  }
});
test('edição básica legada mantém possível salvar os mesmos campos de ação de um perdido',async()=>{
  const nextAction={description:'Combinar avaliação',date:'2026-11-03',done:false},old={next_action:nextAction.description,next_action_on:nextAction.date,next_action_done:false};
  const posted=request({id:recordId,nextAction,cells:['Nome atualizado']});
  assert.equal(await legacyContactGuard(guardDb({lost:true},old),'update',posted,new URL(posted.url)),null);
  assert.equal((await posted.json()).nextAction.description,nextAction.description,'O guard usa clone e preserva o corpo para a atualização com CAS');
  await assert.rejects(legacyContactGuard(guardDb({lost:true},old),'update',request({id:recordId,nextAction:{...nextAction,description:'Nova mensagem'}}),new URL(posted.url)),error=>error.status===403);
  await assert.rejects(legacyContactGuard(guardDb({lost:true},{...old,next_action_done:true}),'update',request({id:recordId,nextAction}),new URL(posted.url)),error=>error.status===403);
});
test('payload legado remove apenas rascunhos de quem restringiu o contato',async()=>{
  const other=randomUUID(),payload={records:[{person_id:personId,whatsapp_draft:{text:'Antigo'}},{person_id:other,whatsapp_draft:{text:'Permitido'}}]};
  await restrictLegacyDrafts(async()=>[{person_id:personId,lost:true,contact_preference:'do_not_contact'}],payload);
  assert(payload.records[0].whatsapp_draft.blocked);assert.equal(payload.records[0].whatsapp_draft.text,'');assert.equal(payload.records[1].whatsapp_draft.text,'Permitido');
});

test('a exclusão definitiva exige a chave da proprietária e a origem do app antes de consultar o banco',async t=>{
  const key='test-only-owner-key';
  const old=process.env.PATIENT_DELETION_KEY_HASH;
  process.env.PATIENT_DELETION_KEY_HASH=createHash('sha256').update(key).digest('hex');
  t.after(()=>{if(old===undefined)delete process.env.PATIENT_DELETION_KEY_HASH;else process.env.PATIENT_DELETION_KEY_HASH=old;});
  const url=new URL('https://clinica.test/api/data?action=relationship-delete-patient'),action='relationship-delete-patient';
  const post=(value,origin=url.origin)=>new Request(url,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(value)});
  const calls=[];
  const db=async (parts,...values)=>{calls.push(values);assert.match(parts.join(''),/delete_patient_with_links/);return [{result:{deleted:calls.length===1}}];};
  const input={personId,personVersion:7,key};
  await assert.rejects(relationshipRoute(db,action,new Request(url),url),e=>e.status===405);
  await assert.rejects(relationshipRoute(db,action,post(input,'https://other.test'),url),e=>e.status===403);
  await assert.rejects(relationshipRoute(db,action,post({...input,key:'wrong'}),url),e=>e.status===403);
  await assert.rejects(relationshipRoute(db,action,post({...input,personVersion:0}),url),e=>e.status===400);
  assert.equal(calls.length,0);
  assert.deepEqual(await relationshipRoute(db,action,post(input),url),{ok:true,deleted:true});
  assert.deepEqual(await relationshipRoute(db,action,post(input),url),{ok:true,deleted:false});
  assert.deepEqual(calls,[[personId,7],[personId,7]]);
});

