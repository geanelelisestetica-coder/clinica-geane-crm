import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {financeCommercialRows} from '../lib/integration.js';

const rel=readFileSync(new URL('../public/relationship-ui.js',import.meta.url),'utf8');
const chart=readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
const patients=[{id:'p',name:'Paciente teste'}],today='2026-12-30';
const budget=(id,created_at,total,items)=>({id,person_id:'p',kind:'budget',archived:false,created_at,data:{mode:'proposal',status:'presented',presentedOn:'2026-12-30',planId:'plan1',title:'Rejuvenescimento global',items:items||[{id:id+'-item',quantity:1,unitPrice:total}]}});

test('orçamentos do mesmo planejamento não somam: vale o mais recente',()=>{
 const rows=financeCommercialRows([],{entries:[budget('b1','2026-12-30T10:00:00',17180),budget('b2','2026-12-30T11:00:00',8890)],patients,today});
 assert.equal(rows.length,1);
 assert.equal(rows[0].id,'b2');
 assert.equal(rows[0].quoted,8890);
 assert.equal(rows[0].budgetCount,2);
});

test('venda fechada em orçamento anterior do mesmo planejamento continua contando',()=>{
 const old=budget('b1','2026-12-30T10:00:00',17180,[{id:'one',quantity:1,unitPrice:17180,contractId:'c1'}]);
 const contract={id:'c1',kind:'contract',person_id:'p',data:{amount:4400,status:'active',proposalSource:{entryId:'b1',itemId:'one'}}};
 const rows=financeCommercialRows([],{entries:[old,budget('b2','2026-12-30T11:00:00',8890)],contracts:[contract],patients,today});
 assert.equal(rows.length,1);
 assert.equal(rows[0].quoted,8890);
 assert.equal(rows[0].sale,4400);
});

test('planejamentos diferentes continuam separados',()=>{
 const other=budget('b3','2026-12-30T12:00:00',1000);other.data.planId='plan2';
 const rows=financeCommercialRows([],{entries:[budget('b1','2026-12-30T10:00:00',17180),other],patients,today});
 assert.equal(rows.length,2);
});

test('visão geral agrupa por planejamento e histórico organiza orçamentos',()=>{
 assert.match(rel,/openByPlan/);
 assert.match(rel,/conta só o mais recente, não soma/);
 assert.match(rel,/Planejado ainda não contratado/);
 assert.doesNotMatch(rel,/budgetKey/);
 assert.match(chart,/Orçamentos deste planejamento/);
 assert.match(chart,/É 1 planejamento só/);
 assert.match(chart,/valores não somam/);
 assert.doesNotMatch(chart,/Baixar PDF · '\+\(proposal\.data\.title/);
});
