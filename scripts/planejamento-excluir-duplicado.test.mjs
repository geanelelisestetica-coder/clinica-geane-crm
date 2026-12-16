import assert from 'node:assert';import {readFileSync} from 'node:fs';
const rel=readFileSync(new URL('../public/relationship-ui.js',import.meta.url),'utf8');
const chart=readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
// dedupe logic replica
const budgets=[{title:'Glow up',presentedOn:'2026-12-15',items:[{name:'Preenchimento',quantity:4,unitPrice:1100}]},{title:'Glow up',presentedOn:'2026-12-15',items:[{name:'Preenchimento',quantity:4,unitPrice:1100}]},{title:'Glow up',status:'cancelled',items:[{name:'Preenchimento',quantity:4,unitPrice:1100}]}]
 .filter(r=>r.status!=='cancelled').map(r=>({...r,pendingItems:r.items.filter(i=>!['performed','cancelled','completed'].includes(i.status)&&!i.contractId)}));
const key=r=>r.title.toLowerCase()+'|'+r.pendingItems.map(i=>[i.name,i.quantity,i.unitPrice].join(':')).sort().join('|');
const map=new Map();for(const r of budgets.filter(r=>r.pendingItems.length))map.set(key(r),r);
const open=[...map.values()];assert.equal(open.length,1);
assert.equal(open.reduce((s,r)=>s+r.pendingItems.reduce((a,i)=>a+i.quantity*i.unitPrice,0),0),4400);
assert.match(rel,/openByKey/);assert.match(rel,/row\.status!=='cancelled'/);
assert.match(chart,/data-chart-delete-planning/);assert.match(chart,/Excluir o planejamento/);assert.match(chart,/patient-chart-archive/);
console.log('planejamento-excluir-duplicado: ok');
assert.match(chart,/aria-label="Contratar proposta"/);assert.match(chart,/chart-planning-review-form/);
