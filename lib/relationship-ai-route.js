import {readRelationship,relationshipContactPolicy} from './relationship-repository.js';
import {personalizeMessage} from './relationship-engine.js';
import {refineRelationshipMessage} from './relationship-ai.js';

const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
export async function relationshipAiRoute(db,request,options={}){
  if(request.method!=='POST')fail('Método não permitido.',405);
  const body=await request.json();
  if(!body||typeof body.personId!=='string'||typeof body.taskId!=='string'||body.personId.length>100||body.taskId.length>200||body.currentMessage!==undefined&&(typeof body.currentMessage!=='string'||body.currentMessage.length>8000))fail('Escolha uma tarefa válida para preparar a mensagem.');
  const readState=options.readState||readRelationship,refine=options.refine||refineRelationshipMessage;
  const state=await readState(db),patient=state.patients.find(patient=>patient.id===body.personId),task=state.tasks.find(task=>task.id===body.taskId&&task.person_id===body.personId);
  if(!patient||!task)fail('A tarefa mudou. Atualize a tela antes de preparar a mensagem.',409);
  if(!task.can_message||patient.category_id==='lost'||task.status!=='pending')fail('A preferência de contato ou a situação desta tarefa não permite preparar uma nova mensagem.',403);
  const history=state._data?.tasks?.filter(row=>row.person_id===patient.id&&row.status==='sent')||[],draft=task.draft||personalizeMessage(patient,task,{history}),current=body.currentMessage??task.message??draft.text;
  // User wording is never replaced by a newly generated generic template.
  if(current!==draft.text)return {text:current,source:'template',available:true,reason:'Seu texto editado foi preservado. A IA não substitui informações que você escreveu.',editable:true,automaticSending:false};
  const result=await refine({patient,task,draft,history});
  // A preference, task, or fact may change while the external model responds.
  const latest=await readState(db),latestPatient=latest.patients.find(row=>row.id===patient.id),latestTask=latest.tasks.find(row=>row.id===task.id&&row.person_id===patient.id);
  if(!latestPatient||!latestTask||!latestTask.can_message||latestPatient.category_id==='lost'||latestTask.status!=='pending')fail('A preferência de contato ou a situação desta tarefa mudou. Atualize a tela.',403);
  const facts=person=>JSON.stringify([person.name,person.phone,person.interest,person.notes,person.last_contact_on,person.category_id]);
  if(latestPatient.profile_version!==patient.profile_version||latestTask.version!==task.version||facts(latestPatient)!==facts(patient)||latestTask.draft?.text!==task.draft?.text)fail('Os dados mudaram enquanto a mensagem era preparada. Atualize a tela para usar as informações atuais.',409);
  return result;
}

export async function legacyContactGuard(db,action,request,url){
  if(action==='workflow-message'){
    const policy=await relationshipContactPolicy(db,url.searchParams.get('id'));
    if(policy.lost||policy.no_interest)return {blocked:true,text:'',reason:policy.lost?'Esta paciente pediu para não receber contato.':'Esta negociação foi encerrada sem interesse. Use apenas campanhas específicas autorizadas no novo acompanhamento.'};
  }
  if(request.method==='POST'&&['update','workflow-stage'].includes(action)){
    const body=await request.clone().json();
    if(action==='update'&&body.nextAction?.description?.trim()&&!body.nextAction.done){
      const policy=await relationshipContactPolicy(db,body.id);
      if(policy.lost){
        const [current]=await db`SELECT next_action,next_action_on::text AS next_action_on,next_action_done FROM geane_sheet.records WHERE id=${body.id}::uuid`;
        const unchanged=current&&!current.next_action_done&&current.next_action===body.nextAction.description&&(current.next_action_on||null)===(body.nextAction.date||null);
        if(!unchanged)fail('Esta paciente não aceita novas mensagens. O histórico e a edição dos dados continuam disponíveis.',403);
      }
    }
  }
  return null;
}

export async function restrictLegacyDrafts(db,payload){
  const rows=await db`SELECT person_id,lost,contact_preference FROM geane_sheet.relationship_profiles WHERE lost OR contact_preference IN('do_not_contact','no_interest')`;
  const policies=new Map(rows.map(row=>[row.person_id,row]));
  for(const record of payload.records||[]){const policy=policies.get(record.person_id);if(policy)record.whatsapp_draft={blocked:true,text:'',reason:policy.lost||policy.contact_preference==='do_not_contact'?'Paciente sem autorização de contato.':'Use o novo acompanhamento para respeitar os procedimentos e as campanhas específicas.'};}
  return payload;
}
