import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Extrai planCompareRows/planCompareHtml do patient-chart-ui e testa a
// conta com stubs (sem jsdom, ausente neste ambiente).
const src=await readFile('public/patient-chart-ui.js','utf8');
const start=src.indexOf(' function planCompareRows');
const end=src.indexOf(' function planningLanding(){');
assert(start>0&&end>start);
const code=src.slice(start,end);
const plan={id:'plan1',data:{items:[
 {id:'a',name:'Preenchimento',region:'Malar',unit:'mL',quantity:10},
 {id:'b',name:'Botox',unit:'aplicações',quantity:1},
 {id:'c',name:'Microagulhamento',unit:'sessões',quantity:4},
]}};
const entry=id=>id==='plan1'?plan:null;
const planSummary=()=>({rows:[
 {id:'a',name:'Preenchimento',region:'Malar',unit:'mL',planned:10,contracted:0},
 {id:'b',name:'Botox',region:'',unit:'aplicações',planned:1,contracted:0},
 {id:'c',name:'Microagulhamento',region:'',unit:'sessões',planned:4,contracted:0},
]});
const planItemUnit=item=>item.unit||'sessões';
const qtyText=(v,u)=>v+' '+u;
const esc=v=>String(v??'');
const isPackageItem=()=>false;
const {planCompareRows,planCompareHtml}=new Function('entry','planSummary','planItemUnit','qtyText','esc','isPackageItem',code+';return {planCompareRows,planCompareHtml};')(entry,planSummary,planItemUnit,qtyText,esc,isPackageItem);
const proposal={id:'prop1',data:{planId:'plan1',items:[
 {id:'i1',planItemId:'a',name:'Preenchimento',unit:'mL',quantity:6},
 {id:'i2',planItemId:'b',name:'Botox',unit:'aplicações',quantity:1,selected:false},
]}};

test('planejado, nesta proposta, já contratado e restante por item, incluindo fora da proposta',()=>{
 const rows=planCompareRows({proposal});
 const a=rows.find(r=>r.key==='a'),b=rows.find(r=>r.key==='b'),c=rows.find(r=>r.key==='c');
 assert.deepEqual([a.planned,a.inProposal,a.contracted,a.remaining],[10,6,0,4]);
 assert.deepEqual([b.planned,b.inProposal,b.remaining],[1,0,1]);
 assert.deepEqual([c.planned,c.inProposal,c.remaining],[4,0,4]);
 const html=planCompareHtml({proposal});
 assert.match(html,/O que está nesta proposta/);
 assert.match(html,/Nesta proposta/);
 assert.match(html,/Fora desta proposta/);
 assert.match(html,/Registrar no atendimento/);
 assert.equal(html.includes('Total ·'),false);
});

test('selecionado no Escolher procedimentos atualiza nesta e restante',()=>{
 const rows=planCompareRows({proposal,items:proposal.data.items,selectedIds:['i1']});
 assert.equal(rows.find(r=>r.key==='a').remaining,4);
 const none=planCompareRows({proposal,items:proposal.data.items,selectedIds:[]});
 assert.equal(none.find(r=>r.key==='a').inProposal,0);
 assert.equal(none.find(r=>r.key==='a').remaining,10);
});

test('resumo presente nas quatro telas e transição sem descarte',async()=>{
 const proposalUi=await readFile('public/proposal-ui.js','utf8');
 assert.match(src,/data-neg-compare/); // Negociar
 assert.match(src,/planCompareHtml\(\{proposal\}\)/); // Personalizar
 assert.match(proposalUi,/data-edit-compare/); // Editar
 assert.match(proposalUi,/data-choose-compare/); // Escolher procedimentos
 assert.match(proposalUi,/forceModal:true/);
 assert.match(src,/force:Boolean\(defaults\.forceModal\)/);
 assert.match(src,/force:Boolean\(selection\?\.forceModal\)/);
 assert.match(src,/Os dados mudaram em outra janela/); // retry Apresentar
});
