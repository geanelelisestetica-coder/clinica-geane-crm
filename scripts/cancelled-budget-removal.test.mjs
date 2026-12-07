import test from 'node:test';
import assert from 'node:assert/strict';
import {isRemovedBudget,isRemovedBudgetEvent} from '../lib/proposals.js';
import {validateChartRequest,mutatePatientChart} from '../lib/patient-chart.js';
const id='ac4d07e9-c0f6-46b4-b2c3-00ed8cb43215',personId='8bb3fa44-2d4f-4907-ae21-b842ad60cef5',requestId='ee7f88a7-1e67-4a24-ac20-e0a06d414231',action='patient-chart-remove-budget';
const entry={id,kind:'budget',version:2,archived:false,data:{status:'cancelled',items:[{status:'pending'}]}};
const body={id,personId,requestId,version:2};
test('history projection hides only events of removed budgets',()=>{
 const ids=new Set([{...entry,archived:true},entry,{...entry,kind:'planning',id:personId,archived:true}].filter(isRemovedBudget).map(x=>x.id));
 assert.deepEqual([...ids],[id]);
 for(const side of ['before','after'])assert(isRemovedBudgetEvent({kind:'chart:patient-chart-archive',payload:{[side]:{id}}},ids));
 assert(!isRemovedBudgetEvent({kind:'chart:other',payload:{after:{id:personId}}},ids));
 assert(!isRemovedBudgetEvent({kind:'financial',payload:{after:{id}}},ids));
});
test('server rejects a linked contract before any write',async()=>{
 const db=async(p)=>{const s=p.join('');if(s.includes('patient_chart_requests'))return [];if(s.includes('remove_chart_budget'))throw Object.assign(Error('linked'),{code:'23503'});throw Error('Unexpected write: '+s);};
 await assert.rejects(mutatePatientChart(db,action,body),{status:409});
});
test('server uses atomic deletion and returns a clean projection',async()=>{
 let wrote=0;
 const ev={kind:'chart:patient-chart-save',payload:{after:{id}}};
 const db=(p,...vals)=>{const s=p.join('');if(s.includes('patient_chart_requests'))return Promise.resolve([]);if(s.includes("'proposalSource'"))return Promise.resolve([]);if(s.includes('remove_chart_budget')){const row=JSON.parse(vals[0]);assert.deepEqual([row.id,row.version,row.personId],[id,2,personId]);wrote++;return Promise.resolve([{result:{id,deleted:true}}]);}
 if(s.includes('merged_into AS')||s.includes("->>'merged_into' AS merged_into"))return Promise.resolve([{id:personId}]);
 if(s.includes('kind LIKE'))return Promise.resolve([...(wrote?[]:[ev]),{kind:'chart:other',payload:{after:{id:personId}}}]);
 if(s.includes('patient_chart_entries'))return Promise.resolve(wrote?[]:[entry]);
 if(s.includes('relationship_procedures')||s.includes('finance_items')||s.includes('relationship_appointments'))return Promise.resolve([]);
 throw Error(s);};
 db.transaction=(q)=>Promise.all(q);
 const r=await mutatePatientChart(db,action,body);
 assert.equal(wrote,1);assert.equal(r.chart.entries.length,0);assert.equal(r.chart.history.length,1);assert.equal(r.chart.history[0].kind,'chart:other');
});
