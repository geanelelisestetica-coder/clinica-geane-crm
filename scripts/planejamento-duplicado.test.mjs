import test from 'node:test';import assert from 'node:assert/strict';
import {findDuplicateProcedurePlan,procedurePlanSignature} from '../lib/patient-chart-planning.js';
const glow={mode:'procedure-plan',title:'Glow up',scheduledOn:'2026-12-14',items:[{name:'Preenchimento',quantity:4,unit:'mL',region:'Terço médio e inferior'}]};
test('mesmo Glow up salvo de novo casa com o existente',()=>{
 const entries=[{id:'a',kind:'planning',created_at:'2026-12-15',data:glow},{id:'b',kind:'planning',created_at:'2026-12-16',data:{...glow,title:' glow UP '}}];
 assert.equal(findDuplicateProcedurePlan(entries,glow).id,'b');
});
test('planejamento diferente não casa',()=>{
 assert.equal(findDuplicateProcedurePlan([{id:'a',kind:'planning',data:glow}],{...glow,items:[{name:'Preenchimento',quantity:2,unit:'mL'}]}),null);
 assert.equal(procedurePlanSignature({mode:'other'}),null);
});
