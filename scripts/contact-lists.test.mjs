import test from 'node:test';
import assert from 'node:assert/strict';
import {operationalRecord} from '../lib/core.js';
import {buildWorkflow} from '../lib/workflow.js';
import {updatePatient} from '../lib/workflow-repository.js';

const record = () => ({id:'00000000-0000-4000-8000-000000000001',person_id:'00000000-0000-4000-8000-000000000002',source_id:'maintenance-source',source_row:12,cells:['Em andamento','Cliente de teste','31987654321','Prefere conversar à tarde','','Botox'],original_cells:['Não iniciada','Cliente de teste','31987654321','Anotação importada','','Botox'],version:1,archived:false,next_action:'Retomar conversa',next_action_on:null,next_action_done:false,updated_at:'2026-10-24T12:00:00Z'});
test('contatos anteriores conservam sua lista enquanto não houver troca explícita', () => {
  const row=record();assert.equal(operationalRecord(row),row);
  assert.deepEqual(operationalRecord({...row,list_assignment:null}),{...row,list_assignment:null});
});
test('trocar lista preserva origem, linha, anotações, identificadores e ação', () => {
  const row={...record(),list_assignment:{source_id:'future-source'}},before=structuredClone(row),result=operationalRecord(row);
  assert.equal(result.source_id,'future-source');assert.equal(result.source_row,null);
  assert.equal(result.original_source_id,'maintenance-source');assert.equal(result.original_source_row,12);
  for(const key of ['id','person_id','cells','original_cells','next_action','next_action_on','next_action_done'])assert.deepEqual(result[key],row[key]);
  assert.deepEqual(row,before);
});
test('a lista manual é uma escolha explícita e não reativa a lista de origem', () => {
  const moved=operationalRecord({...record(),list_assignment:{source_id:null}});
  assert.equal(moved.source_id,null);assert.equal(moved.original_source_id,'maintenance-source');
});
test('a lista atual aparece no Kanban e no vínculo da cliente sem alterar o status importado', () => {
  const row={...record(),list_assignment:{source_id:'future-source'}},sources=[{id:'maintenance-source',sheet_name:'Lista manutenção',file_kind:'csv'},{id:'future-source',sheet_name:'Ação futura',file_kind:'xlsx'}],person={id:row.person_id,version:1,primary_record_id:row.id,action_record_id:row.id,pipeline_stage:'Concluído'};
  const state=buildWorkflow({records:[row],sources,people:[person],conversations:[]},'2026-10-26');
  assert.deepEqual(state.profiles[0].lists,[{id:'future-source',name:'Ação futura'}]);
  assert.equal(state.records[0].source_id,'future-source');assert.equal(state.records[0].pipeline_stage,'Concluído');
  assert.equal(state.records[0].cells[0],'Em andamento');assert.equal(state.profiles.length,1);
});
test('troca de lista exige a versão atual da cliente e um identificador de lista válido', async () => {
  const row=record(),base={id:row.id,version:1,cells:row.cells,archived:false},db={transaction(){throw Error('A validação deve ocorrer antes da consulta.');}};
  for(const extra of [{sourceId:null},{sourceId:'future-source'},{sourceId:27,personVersion:1},{sourceId:'',personVersion:1},{sourceId:{id:'future-source'},personVersion:1}])await assert.rejects(updatePatient(db,{...base,...extra}),error=>error.status===400);
});
