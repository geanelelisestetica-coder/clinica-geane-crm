globalThis.GeaneBotoxClubUI={install(C){
 'use strict';
 const {B,esc,field,input,textarea,button,section,fmt,today,request,entry,appointmentEditor}=C,$=id=>document.getElementById(id);
 const club=()=>C.state()?.botoxClub,ledgerRows=()=>C.finance()?.installments?.filter(r=>!r.archived&&(r.data?.personId||r.integration?.personId)===C.person()?.id)||[];
 const paid=r=>Number(r?.data?.collectionPlan?.entitlementPaidCount??r?.entitlementPaidCount??r?.data?.paidCount??0)+Number(r?.data?.installmentNumberOffset||0);
 // Fim da vigência padrão: 12 meses após o início, com a mesma âncora de
 // addFinanceMonths (31/01 -> 31/01; 29/02 -> 28/02). Usado só na dica do
 // formulário; o valor salvo passa por validateBotoxClub no servidor.
 const addMonths12=value=>{const date=new Date(value+'T12:00:00Z');if(!Number.isFinite(+date)||date.toISOString().slice(0,10)!==value)return '';const anchor=date.getUTCDate();date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+12);const last=new Date(+date);last.setUTCMonth(last.getUTCMonth()+1);last.setUTCDate(0);date.setUTCDate(Math.min(anchor,last.getUTCDate()));return date.toISOString().slice(0,10);};
 // Progresso de sessões no formato pedido pela Geane ("1/3 sessões realizadas").
 // O formatador vive em session-progress-lib.js (carregado antes deste
 // arquivo); o fallback de uma linha mantém os testes que avaliam só este
 // arquivo funcionando sem ele.
 const sessionProgressText=(done,total)=>globalThis.GeaneSessionProgress?.formatSessionProgress?.(done,total)??(Number.isInteger(total)&&total>0&&Number.isInteger(done)&&done>=0?done+'/'+total+' '+(total===1?'sessão realizada':'sessões realizadas'):null);
 const botoxProgress=d=>{const cycles=d?.cycles||[];return sessionProgressText(cycles.filter(c=>c.attended).length,cycles.length);};
 const sessionProgressLine=(done,total)=>{const text=sessionProgressText(done,total);return text?`<p class="chart-contract-progress"><strong>${esc(text)}</strong><progress class="rel-session-progress" value="${done}" max="${total}" aria-label="${esc(text)}"></progress></p>`:'';};
 function render({compact=false}={}){
  const d=club(),member=C.person()?.club_botox||d||C.entries('procedure-detail').some(e=>e.data.protocol?.clubKind==='botox');if(!member)return '';
  if(!d)return section('Glow 365 · Clube do Botox',button('Configurar plano','data-chart-botox-club',true),'');
  const progress=botoxProgress(d);
  if(compact)return section('Glow 365 · Clube do Botox',button('Ver plano e atendimentos','data-rel-detail-tab="clubs"'),`<p><strong>${Number(d.paidCount)} de 12 parcelas pagas</strong>${progress?' · <strong>'+esc(progress)+'</strong>':''} · ${Number(d.available)} atendimento${Number(d.available)===1?'':'s'} disponível${Number(d.available)===1?'':'s'}</p>${(d.cycles||[]).some(c=>c.paymentCorrection)?'<p class="rel-muted">Pagamento corrigido. O histórico dos atendimentos realizados foi preservado.</p>':''}`);
  return section('Glow 365 · Clube do Botox',button('Editar plano e parcelas pagas','data-chart-botox-club'),`<div class="chart-club-overview"><strong>${d.plan==='4-month'?'3 aplicações · a cada 4 meses':'2 aplicações · semestral'}</strong>${progress?`<p><strong>${esc(progress)}</strong></p>`:''}<p>${Number(d.paidCount)} de 12 parcelas pagas · ${Number(d.available)} atendimento${Number(d.available)===1?'':'s'} disponível${Number(d.available)===1?'':'s'}</p><p>Vigência: ${fmt(d.startOn)} a ${fmt(d.endOn)}</p></div><div class="chart-club-cycles">${(d.cycles||[]).map(c=>`<article><div><strong>${c.cycle}º atendimento</strong>${c.financialHold?'<p class="rel-notice">Pagamento pendente após correção financeira.</p>':''}${c.paymentCorrection?'<p class="rel-muted">Pagamento corrigido. Histórico do atendimento preservado.</p>':''}</div>${c.status==='available'?button('Agendar na data desejada',`data-chart-botox-schedule="${c.cycle}"`,true):c.status==='booked'?`<div><span>${c.financialHold?'Pagamento pendente · ':''}Agendado: ${fmt(c.scheduledOn)}</span>${c.paymentCorrection?'<small>Pagamento corrigido · atendimento preservado</small>':''}${button('Ver / editar',`data-chart-appointment="${esc(c.appointmentId)}"`)}</div>`:`<div><span class="chart-status pending">Faltam ${Math.max(0,c.requiredPaid-d.paidCount)} parcelas</span>${button('Registrar atendimento',`data-chart-botox-register="${c.cycle}"`)}</div>`}</article>`).join('')}</div>${d.notes?`<details class="chart-card-details"><summary>Observações do plano</summary><div><p class="rel-preserved-notes">${esc(d.notes)}</p></div></details>`:''}`);
 }
 function renewalLabel(row){
  const label=row.renewal?.label;if(label)return label;
  if(!row.endOn)return 'Vigência a confirmar';
  const days=Math.round((Date.parse(row.endOn+'T12:00:00Z')-Date.parse(today()+'T12:00:00Z'))/86400000);
  if(days<0)return 'Vigência encerrada';
  if(days<=45)return days===0?'Renovação pendente · vence hoje':days===1?'Renovação pendente · vence amanhã':'Renovação pendente · '+days+' dias restantes';
  return 'Ativo · '+days+' dias restantes';
 }
 const brl=value=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(value)||0);
 function clubVigenciaLines(row){
  // Sem datas, "Vigência: ... a ..." + "Vigência a confirmar" repetiam
  // o mesmo texto duas vezes. Mostra uma vez só.
  const renewal=renewalLabel(row);
  if(!row.startOn&&!row.endOn)return '<p>Vigência a confirmar</p>';
  return `<p>Vigência: ${fmt(row.startOn)} a ${fmt(row.endOn)}</p>${renewal==='Vigência a confirmar'?'':`<p>${esc(renewal)}</p>`}`;
 }
 /** Cartão unificado dos clubes (doc §9): o Clube do Botox mantém o
  * controle por ciclos; o Clube Pele em Dia passa a aparecer no mesmo
  * padrão (vigência, parcelas pagas, sessões, renovação). Benefícios,
  * descontos e brindes ainda não têm registro no sistema. */
 function renderClubs(){
  const botox=render();
  const controls=C.state?.()?.contractControl?.contracts||[];
  const skin=controls.filter(row=>row.club==='skin');
  const cards=skin.map(row=>section(row.title||'Clube Pele em Dia',button('Ver pagamentos','data-chart-action="payments"'),`<div class="chart-club-overview"><strong>${row.count??'—'} sessões no ano · ${row.used??0} utilizadas · ${row.available??'—'} disponíveis</strong>${sessionProgressLine(row.used,row.count)}<p>${Number(row.paidInstallments??0)} parcelas pagas · Valor: ${brl(row.total)} · Saldo: ${brl(row.balance)}</p>${clubVigenciaLines(row)}</div>`)).join('');
  return [botox,cards].filter(Boolean).join('')||'<p class="rel-muted">Nenhum clube vinculado a esta ficha.</p>';
 }
 function edit(){
  const summary=club(),row=summary?entry(summary.id):C.entries('planning').find(r=>r.data.mode==='botox-club'),d=row?.data||{},ledgers=ledgerRows(),selected=ledgers.find(r=>r.id===d.installmentId),count=summary?.paidCount??d.paidBaseline??0;
  if(B.modal('Plano do Clube do Botox',`<form id="chart-botox-club-form">${field('Plano do clube *',`<select name="clubPlan" required><option value="4-month" ${d.plan!=='6-month'?'selected':''}>A cada 4 meses</option><option value="6-month" ${d.plan==='6-month'?'selected':''}>Semestral</option></select>`)}<div class="chart-form-grid">${field('Início do contrato *',input('clubStartOn',d.startOn||today(),'date',`required max="${today()}"`))}${field('Total de parcelas já pagas *',input('clubPaidCount',count,'number','required min="0" max="12" step="1"'))}${field('Fim da vigência',input('clubEndOn',d.endOnExplicit?d.endOn:'','date'))}</div><p class="rel-muted" data-club-end-preview aria-live="polite"></p>${field('Parcelamento vinculado',`<select name="clubInstallmentId"><option value="">Informar os pagamentos anteriores manualmente</option>${ledgers.map(r=>`<option value="${esc(r.id)}" ${r.id===d.installmentId?'selected':''}>${esc(r.data.description||'Parcelamento')} · ${paid(r)} parcelas pagas</option>`).join('')}</select>`)}<p class="rel-notice" data-club-paid-preview aria-live="polite"></p>${field('Observações do plano',textarea('clubNotes',d.notes||''))}<div class="rel-form-actions"><button class="btn primary">Salvar plano do clube</button></div></form>`)===false)return;
  const form=$('chart-botox-club-form'),preview=()=>{const interval=form.elements.clubPlan.value==='4-month'?4:6,n=Number(form.elements.clubPaidCount.value||0);form.querySelector('[data-club-paid-preview]').textContent=n+' parcelas pagas: '+Math.floor(n/interval)+' de '+(12/interval)+' atendimentos liberados no ano.';const start=form.elements.clubStartOn.value,end=form.elements.clubEndOn.value,fallback=addMonths12(start);form.querySelector('[data-club-end-preview]').textContent=end?('Vigência até '+fmt(end)+'.'):('Em branco, a vigência termina 12 meses após o início'+(fallback?(' ('+fmt(fallback)+').'):'.'));};
  form.elements.clubInstallmentId.addEventListener('change',()=>{const source=ledgers.find(r=>r.id===form.elements.clubInstallmentId.value);if(source&&source.id!==selected?.id)form.elements.clubPaidCount.value=String(Math.min(12,paid(source)));preview();});form.addEventListener('input',preview);form.addEventListener('change',preview);preview();
  form.onsubmit=e=>{e.preventDefault();if(!form.reportValidity())return;const f=new FormData(form),source=ledgers.find(r=>r.id===f.get('clubInstallmentId')),data={mode:'botox-club',plan:f.get('clubPlan'),startOn:f.get('clubStartOn'),endOn:f.get('clubEndOn')||'',paidBaseline:Number(f.get('clubPaidCount')),installmentId:source?.id||null,linkedPaidBaseline:source?paid(source):0,status:'in_progress',notes:f.get('clubNotes')};B.submit(form,'patient-chart-save',request(row,'planning',data),'Plano do Clube do Botox atualizado.');};
 }
 function schedule(cycle){const d=club(),c=d?.cycles?.find(c=>c.cycle===Number(cycle));if(!c||!['available','locked'].includes(c.status))return B.toast('Este atendimento ainda não está disponível. Confira as parcelas do clube.');appointmentEditor(null,{title:'Botox · '+c.cycle+'º atendimento do clube',scheduledOn:'',scheduledTime:'',status:'scheduled',botoxClubId:d.id,botoxClubCycle:c.cycle,notes:''});}
 return {render,renderClubs,edit,schedule};
}};
