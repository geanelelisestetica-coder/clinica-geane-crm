import test from 'node:test';import assert from 'node:assert/strict';import {messageDraft,buildWorkflow,DEFAULT_ROUTINE} from '../lib/workflow.js';
const p={id:'p',name:'Ana Silva',phone:'31987654321',lists:[],action:{rule:'start_conversation',state:'today'}};
const draft=extra=>messageDraft({...p,...extra},{});
test('textos refletem orçamento, ausência de resposta, agendamento, manutenção e avaliação',()=>{
 assert.match(draft({action:{rule:'follow_up_quote'}}).text,/orçamento/);
 assert.match(draft({controlling_conversation:{outcome:'no_response'}}).text,/última mensagem/);
 assert.match(draft({action:{rule:'conversation_confirm_appointment'},controlling_conversation:{outcome:'scheduled',appointment_on:'2026-12-10'}}).text,/10\/12\/2026/);
 assert.match(draft({action:{rule:'review_maintenance'}}).text,/retomar seu acompanhamento/);
 assert.match(draft({action:{rule:'offer_scheduling'}}).text,/avaliação/);
 assert.match(draft({action:{rule:'follow_up_open_treatment'}}).text,/próximo atendimento/);
});
test('revisão de agendamento sugere pergunta sem presumir que a paciente faltou',()=>{const d=draft({action:{rule:'past_appointment',state:'review'}});assert(!d.blocked);assert.match(d.text,/confirmar se o atendimento/);assert(!/faltou|não compareceu/.test(d.text));});
test('preferência atual da conversa tem prioridade sobre listas antigas',()=>{const d=draft({lists:[{name:'Orçamentos parciais'}],controlling_conversation:{outcome:'no_response'}});assert.match(d.text,/última mensagem/);assert(!d.text.includes('orçamento'));});
test('telefones incorretos, arquivados e pausas não recebem atalho para abordagem',()=>{assert(draft({phone:'123'}).blocked);assert(draft({archived:true}).blocked);assert(draft({action:{rule:'update_contact',state:'today'}}).blocked);for(const state of ['waiting','snoozed','dismissed'])assert(draft({action:{state}}).blocked);});
test('link pré-preenchido usa dados atuais, sem alterar nenhum campo',()=>{const record={id:'r',person_id:'p',source_id:'s',cells:['Não iniciada','Ana Silva','31987654321','Quer avaliação','',''],archived:false,version:1,next_action:''},before=structuredClone(record);const s=buildWorkflow({records:[record],sources:[{id:'s',file_kind:'xlsx',sheet_name:'Lista de pacientes que não marc'}],people:[{id:'p',primary_record_id:'r',version:1}],conversations:[],setting:{value:DEFAULT_ROUTINE}},'2026-10-24');assert(!s.records[0].whatsapp_draft.blocked);assert.match(s.records[0].whatsapp_draft.text,/Ana/);assert.equal(s.records[0].whatsapp_draft.phone,'5531987654321');assert.deepEqual(record,before);});
