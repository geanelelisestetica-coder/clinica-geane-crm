import test from 'node:test';
import assert from 'node:assert/strict';
import {resolvePatientId,patientAliasIds} from '../lib/patient-deduplication.js';
import {validDay,addDays,workingDate} from '../lib/workflow.js';
import {displayClinicPayload} from '../lib/display-content.js';

const uuid=i=>`00000000-0000-4000-8000-${String(i).padStart(12,'0')}`;

test('aliases indexados: cadeia, grupo ordenado, desconhecido e ciclo',()=>{
 const people=[{id:uuid(1)},{id:uuid(2),merged_into:uuid(1)},{id:uuid(3),merged_into:uuid(2)},{id:uuid(4)}];
 assert.equal(resolvePatientId(people,uuid(3)),uuid(1));
 assert.equal(resolvePatientId(people,uuid(4)),uuid(4));
 assert.equal(resolvePatientId(people,uuid(99)),null);
 assert.equal(resolvePatientId(people,'não-uuid'),null);
 assert.deepEqual(patientAliasIds(people,uuid(2)),[uuid(1),uuid(2),uuid(3)]);
 assert.deepEqual(patientAliasIds(people,uuid(99)),[]);
 const cycle=[{id:uuid(1),merged_into:uuid(2)},{id:uuid(2),merged_into:uuid(1)}];
 assert.throws(()=>resolvePatientId(cycle,uuid(1)),/Ciclo/);
 const dangling=[{id:uuid(1),merged_into:uuid(9)}];
 assert.throws(()=>resolvePatientId(dangling,uuid(1)),/sem destino/);
});

test('validDay/addDays/workingDate sem new Date por chamada mantêm a semântica',()=>{
 assert.equal(validDay('2026-12-19'),true);
 assert.equal(validDay('2026-02-29'),false);
 assert.equal(validDay('2028-02-29'),true);
 assert.equal(validDay('2026-13-01'),false);
 assert.equal(validDay('19/12/2026'),false);
 assert.equal(addDays('2026-12-31',1),'2027-01-01');
 assert.equal(addDays('2026-01-01',-1),'2025-12-31');
 // 2026-12-19 é sábado; próximo dia útil seg–sex é 2026-12-21 (segunda).
 assert.equal(workingDate('2026-12-19',[1,2,3,4,5]),'2026-12-21');
 assert.equal(workingDate('2026-12-21',[1,2,3,4,5],-1),'2026-12-21');
});

test('displayClinicPayload devolve a mesma referência quando nada muda',()=>{
 const payload={records:[{id:uuid(1),cells:['Agendados','Paciente Fictícia']}],total:1};
 assert.equal(displayClinicPayload(payload),payload);
 const dirty={records:[{id:uuid(1),cells:['Agendados','Importado da planilha'],source_row:3}]};
 const cleaned=displayClinicPayload(dirty);
 assert.notEqual(cleaned,dirty);
 assert.equal(cleaned.records[0].source_row,undefined);
});
