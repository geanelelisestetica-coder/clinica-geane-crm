/* Patient chart extensions. Clinical records and financial receipts keep their stable IDs. */
globalThis.GeanePatientChartUI={install(B){
 'use strict';
 const $=id=>document.getElementById(id),esc=value=>B.esc(String(value??'')),R=globalThis.GeaneReceiptUI;
 let state=null,finance=null,loadedId=null,loadToken=0,loadError='',planningMode='landing',planningView={mode:'landing'},financeView={mode:'overview'};
 const detail=()=>B.detail(),person=()=>detail()?.patient,entries=(kind)=>state?.entries?.filter(row=>!row.archived&&row.kind===kind)||[],entry=id=>state?.entries?.find(row=>row.id===id),identity=()=>entries('identity')[0];
 const money=B.money,fmt=B.fmt,today=B.today,field=B.field,uuid=()=>crypto.randomUUID();
 const input=(name,value='',type='text',extra='')=>`<input name="${name}" type="${type}" value="${esc(value??'')}" ${extra}>`;
 const number=(name,value='',extra='')=>input(name,value,'number',(extra.includes('min=')?'':'min="0" ')+(extra.includes('step=')?'':'step="0.01" ')+'inputmode="decimal" '+extra);
 const textarea=(name,value='',rows=3)=>`<textarea name="${name}" rows="${rows}" maxlength="5000">${esc(value)}</textarea>`;
 const options=(values,selected)=>values.map(([value,label])=>`<option value="${value}" ${value===selected?'selected':''}>${label}</option>`).join('');
 const APPOINTMENT=[['scheduled','Agendado'],['confirmed','Confirmado'],['completed','Concluído'],['cancelled','Cancelado'],['missed','Não compareceu']],PLANNING=[['planned','Planejado'],['in_progress','Em andamento'],['awaiting-decision','Aguardando decisão'],['future','Futuro'],['completed','Concluído'],['cancelled','Cancelado']];
 const PLAN_ITEM_UNITS=['mL','sessões','aplicações','frascos','unidades'],PLAN_ITEM_PRIORITIES=[['alta','Alta'],['média','Média'],['baixa','Baixa']];
 const label=(values,value)=>values.find(row=>row[0]===value)?.[1]||value;
 const actions=(kind,row)=>`<div class="chart-row-actions"><button type="button" class="rel-link" data-chart-${kind}="${esc(row.id)}">Editar</button>${kind==='budget'&&row.data.items?.some(item=>item.status==='performed')?'':`<button type="button" class="rel-link chart-danger" data-chart-archive="${esc(row.id)}">Excluir</button>`}</div>`;
 const status=(value,text)=>`<span class="chart-status ${esc(value)}">${esc(text||value)}</span>`;
 const section=(title,action,body)=>`<section class="chart-section"><div class="rel-section-title"><h3>${title}</h3>${action||''}</div>${body}</section>`;
 const cardDetails=(label,body)=>body?`<details class="chart-card-details"><summary>${label}</summary><div>${body}</div></details>`:'';
 const empty=text=>`<p class="chart-empty">${text}</p>`;
 function cardPaymentRow(row){
  const card=row.cardSettlement,confirmed=card.receipts.filter(receipt=>receipt.receivedOn).length;
  return `<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(card.data.procedure||'Compra no cartão')}</h4>${status(confirmed===card.receipts.length?'completed':'pending',row.statusLabel)}</div>${button('Repasses do cartão',`data-chart-card-receipts="${esc(row.id)}"`,true)}</header><p>Compra em ${fmt(card.data.date)} · ${money(card.data.gross)} · ${confirmed} de ${card.receipts.length} repasses confirmados</p><p>Líquido recebido ${money(row.totalReceived)}${row.nextDueOn?' · Próxima previsão '+fmt(row.nextDueOn):''}</p></article>`;
 }
 function cardPaymentsEditor(id){
  const row=(finance?.installments||detail()?.financial?.installments||[]).find(item=>item.id===id)?.cardSettlement;
  if(!row)return B.toast('Atualize a ficha para consultar os repasses.');
  if(B.modal('Repasses do cartão',R.renderCardSettlements(row))===false)return;
  R.bindCardSettlements(B.editor,row,(form,body)=>B.submit(form,'finance-card-settlement',body,'Controle de repasses atualizado.'),message=>{$('rel-editor-error').textContent=message;});
 }
 const contractControls=()=>state?.patientOverview?.contracts||state?.contractControl?.contracts||[];
 const controlScope=row=>({targetType:row.targetType,targetId:row.targetId});
 const controlCount=value=>value==null?'A conferir':String(value);
 const controlMoney=value=>value==null?'A conferir':money(value);
 // Progresso de sessões no formato pedido pela Geane ("1/3 sessões realizadas").
 // O formatador vive em session-progress-lib.js (carregado antes deste
 // arquivo); o fallback de uma linha mantém os testes que avaliam só este
 // arquivo funcionando sem ele.
 const sessionProgressText=(done,total)=>globalThis.GeaneSessionProgress?.formatSessionProgress?.(done,total)??(Number.isInteger(total)&&total>0&&Number.isInteger(done)&&done>=0?done+'/'+total+' '+(total===1?'sessão realizada':'sessões realizadas'):null);
 const sessionProgressLine=(done,total)=>{const text=sessionProgressText(done,total);return text?`<p class="chart-contract-progress"><strong>${esc(text)}</strong><progress class="rel-session-progress" value="${done}" max="${total}" aria-label="${esc(text)}"></progress></p>`:'';};
 const isSimplePlanning=row=>!['procedure-plan','botox-club','custom-protocol','contract-control','contract-use','contract-history','contract-movement'].includes(row.data.mode);
 const availabilityChecks=row=>row.checks??(row.historyReviewed?[]:[{message:'Confirme as utilizações anteriores deste contrato.'}]);
 const knownAvailability=row=>availabilityChecks(row).length?null:row.confirmedAvailable??row.available;
 const contractTypeLabels={single:'Procedimento avulso',items:'Procedimentos do planejamento',package:'Pacote / protocolo',continuity:'Plano de continuidade',other:'Outro (curso, acerto…)'};
 const bookableCount=row=>row.items.reduce((sum,item)=>sum+(item.bookable??0),0);
 const availabilityLabel=row=>row.active===false?'Vigência encerrada':knownAvailability(row)==null?'Disponibilidade a conferir':knownAvailability(row)+' disponíveis';
 const releaseLabel=row=>row.releaseHold==='awaiting-payment'?'Aguardando confirmação do pagamento.':'';
 const reviewReasons=row=>availabilityChecks(row).length?`<ul class="chart-review-reasons">${availabilityChecks(row).map(check=>`<li>${esc(check.message)}</li>`).join('')}</ul>`:'';
 function contractDebt(row){
  const due=row.patientDue,operator=row.operatorDue,parts=[];
  if(due?.overdue>0)parts.push(`<span class="chart-contract-chip overdue">Paciente · ${money(due.overdue)} vencidos</span>`);
  if(due?.today>0)parts.push(`<span class="chart-contract-chip pending">Paciente · ${money(due.today)} vence hoje</span>`);
  if(due?.future>0)parts.push(`<span class="chart-contract-chip">Paciente · ${money(due.future)} a vencer</span>`);
  if(due?.undated>0)parts.push(`<span class="chart-contract-chip pending">Paciente · ${money(due.undated)} sem vencimento informado</span>`);
  if(!due&&row.balance>0)parts.push(`<span class="chart-contract-chip ${row.overdue?'overdue':''}">Paciente · ${row.overdue?'há parcelas vencidas':'saldo em aberto'}</span>`);
  if(operator?.count>0)parts.push(`<span class="chart-contract-chip operator">Operadora · ${operator.amount==null?'Repasses pendentes, valor a conferir':money(operator.amount)+' em repasses pendentes'}</span>`);
  if(row.balance===0)parts.push('<span class="chart-contract-chip settled">Paciente em dia · quitado</span>');
  return parts.length?`<div class="chart-contract-chips">${parts.join('')}</div>`:'';
 }
 function contractPaymentDetails(row,index){
  const debt=row.patientDue?.entries||[],history=row.paymentHistory||[],receipts=row.linkedReceipts||[],repasses=row.operatorDue?.entries||[];
  const itemList=(title,list)=>list.length?`<div class="chart-payment-list"><h5>${title}</h5><ul>${list.join('')}</ul></div>`:'';
  const calendar=itemList('Parcelas da paciente',debt.filter(item=>(item.remaining??item.amount)>0).map(item=>`<li>${item.number?`Parcela ${esc(item.number)} · `:''}${esc(item.dueOn?fmt(item.dueOn):'Sem data definida')} · <strong>${money(item.remaining??item.amount)}</strong> · ${!item.dueOn?'A conferir':item.dueOn<today()?'Vencida':item.dueOn===today()?'Vence hoje':'A vencer'}</li>`));
  const historical=history.filter(payment=>payment.historical&&!payment.reversedOn);
  const credited=historical.length?`<p>Quitação histórica reconhecida: <strong>${money(row.historicalPaid??0)}</strong>. Os recebimentos vinculados do período detalham esse histórico.</p>`:'';
  const posted=itemList('Recebimentos vinculados',receipts.map(item=>`<li>${esc(item.on?fmt(item.on):'Data não informada')} · <strong>${controlMoney(item.amount)}</strong>${item.method?' · '+esc(item.method):''}${item.net==null?' · Líquido a conferir':' · Líquido '+money(item.net)}${Number.isFinite(item.amount)&&Number.isFinite(item.net)&&item.amount>item.net?' · Taxas/descontos '+money((chartMoneyCents(item.amount)-chartMoneyCents(item.net))/100):''}</li>`));
  const deposits=itemList('Repasses pendentes da operadora',repasses.map(item=>`<li>${esc(item.dueOn?fmt(item.dueOn):'Data a conferir')} · Bruto ${controlMoney(item.gross)} · Taxa ${controlMoney(item.fee)} · Líquido ${controlMoney(item.net)}</li>`));
  const charges=(row.recurringCharges??[]).length?`<p>Cobranças recorrentes da paciente: ${row.recurringCharges.length} pendentes · ${row.recurringCharges.filter(item=>item.chargeStatus==='declined').length} recusadas.</p>`:'';
  return `<details class="chart-card-details" data-detail-section="contract-payments-${esc(row.targetId)}"><summary>Parcelas, repasses, taxas e permutas</summary><div>${calendar}${credited}${posted}${deposits}${charges}${row.receipts.length?`<p>Caixa confirmado neste contrato: <strong>${money(row.cash)}</strong></p>`:''}${contractSettlementSummary(row,index)}<div class="chart-row-actions">${button('Conferir no Financeiro',`data-chart-finance-focus="${index}"`)}</div></div></details>`;
 }
 function viewInstallments(index){
  const row=contractControls()[index],timeline=row?.installmentTimeline;
  if(!timeline?.parcelled)return;
  const list=(title,rows,render)=>`<section class="chart-payment-list"><h4>${title}</h4>${rows.length?`<ul>${rows.map(render).join('')}</ul>`:empty('Nenhum registro nesta seção.')}</section>`;
  const schedule=list('Calendário da paciente',timeline.schedule,item=>item.downPayment?`<li><strong>Entrada · ${controlMoney(item.amount)}</strong><p>${item.dueOn?'Paga na venda em '+esc(fmt(item.dueOn)):'Paga na venda'} · Quitada</p></li>`:`<li><strong>Parcela ${esc(item.number)} · ${controlMoney(item.amount)}</strong><p>Vencimento ${esc(item.dueOn?fmt(item.dueOn):'a conferir')} · ${item.remaining===0?'Quitada':item.remaining==null?'Saldo a conferir':controlMoney(item.remaining)+' em aberto'+(item.dueOn&&item.dueOn<today()?' · Vencida':'')}</p></li>`);
  const payments=list('Pagamentos registrados',timeline.payments,item=>`<li><strong>${controlMoney(item.amount)}</strong> · ${esc(item.on?fmt(item.on):'Data não informada')} · ${esc(item.method||'Forma não informada')}${item.number?' · Parcela '+esc(item.number):''}${item.cardInstallments>1?' · Compra em '+esc(item.cardInstallments)+' parcelas':''}</li>`);
  const card=timeline.card.length?list('Repasses do cartão',timeline.card,item=>`<li><strong>Repasse ${esc(item.number)} · ${controlMoney(item.amount)} bruto</strong><p>Previsão ${esc(item.dueOn?fmt(item.dueOn):'a conferir')} · ${item.receivedOn?'Recebido em '+esc(fmt(item.receivedOn)):'Pendente'} · Líquido ${controlMoney(item.net)}</p></li>`):'';
  const ledger=finance?.installments?.find(item=>item.id===row.ledgerId),history=ledger?.data?.termHistory?.length?`<section class="chart-payment-list"><h4>Histórico de alterações</h4>${globalThis.GeaneReceiptUI?.termHistoryMarkup(ledger.data.termHistory)||''}</section>`:'';
  B.modal('Parcelas · '+row.title,`<div class="chart-installments-view"><p>Saldo em aberto da paciente <strong>${controlMoney(row.balance)}</strong>${row.plannedPaymentMethod?' · '+esc(row.plannedPaymentMethod):''}</p>${schedule}${payments}${card}${history}</div>`);
 }
 function contractDeleteButton(row){
  return !row||B.canWrite?.()===false?'':`<button type="button" class="btn chart-delete-budget" data-chart-delete-contract="${esc(row.id)}" aria-label="Excluir contratação: ${esc(row.data.title||'contratação')}">Excluir</button>`;
 }
 function deleteContractEditor(id){
  const row=entry(id);
  if(!row||row.kind!=='contract')return;
  if(B.modal('Excluir contratação?',`<form id="chart-delete-contract-form"><p>Tem certeza que deseja excluir <strong>${esc(row.data.title||'esta contratação')}</strong>?</p><div class="rel-form-actions"><button type="submit" class="btn chart-delete-budget">Excluir</button></div></form>`)===false)return;
  const form=$('chart-delete-contract-form'),requestId=uuid();
  form.onsubmit=event=>{event.preventDefault();B.submit(form,'patient-chart-remove-contract',{personId:person().id,id:row.id,requestId},'Contratação excluída.');};
 }
 function contractControlPanel(){
  const rows=contractControls(),unlinked=state?.contractControl?.unlinkedVisits||[];
  if(!rows.length)return '';
  return section('Contratos ativos','',rows.map((row,index)=>{
   const card=row.paidInFullByCard?'<p>Compra integral aprovada no cartão. Os depósitos são acompanhados separadamente.</p>':'';
   const schedule=[row.purchaseOn?'Compra em '+fmt(row.purchaseOn):'',row.startOn?'Início '+fmt(row.startOn):'',row.endOn?'Vigência até '+fmt(row.endOn):''].filter(Boolean).join(' · ');
   const uses=row.uses.map(use=>`<li>${esc(row.items.find(item=>item.id===use.itemId)?.name||row.title)} · ${use.quantity} · ${use.historical?'Histórico informado, datas a conferir':esc(fmt(use.on))}${use.linkId?' '+button('Desvincular',`data-chart-control-unlink="${esc(use.linkId)}"`):use.sessionId?' '+button('Cancelar utilização',`data-chart-control-cancel="${esc(use.sessionId)}" data-control-index="${index}"`):''}</li>`).join('');
   const agreement=row.targetType==='contract'?entry(row.targetId):null;
   const d=agreement?.data;
   const canWrite=B.canWrite?.()!==false;
   const active=d?.status==='active';
   const blockedByOpenInstallment=row.active!==false&&availabilityChecks(row).length===0&&(row.available===0||row.available==null)&&row.items.some(item=>openInstallmentContractBlocked(row,item));
   const recordActions=active&&canWrite&&!row.contractType?button('Registrar atendimento realizado',`data-chart-contract-perform="${esc(row.targetId)}"`,true)+button('Agendar atendimento',`data-chart-contract-schedule="${esc(row.targetId)}"`):'';
   const notes=d?.notes?`<p class="rel-preserved-notes">${esc(d.notes)}</p>`:'';
   const ledgerActions=row.ledgerId&&canWrite?button('Editar parcelamento',`data-chart-installment="${esc(row.ledgerId)}"`)+(finance?.installments?.find(item=>item.id===row.ledgerId)?.data?.termHistory?.length?`<button type="button" class="icon-btn" data-chart-term-history="${esc(row.ledgerId)}" aria-label="Histórico de alterações do parcelamento" title="Histórico de alterações">${B.icon('clock')}</button>`:''):'';
   const agreementActions=d&&canWrite?button('Editar contratação',`data-chart-contract="${esc(row.targetId)}"`):'';
   return `<article class="chart-contract-overview" data-contract-control="${esc(row.targetId)}" tabindex="-1" ${agreement?`data-chart-contract-record="${esc(agreement.id)}"`:''}>
    <header><div><h4>${esc(row.title)}</h4>${active?'<span class="chart-contract-chip contratado">Contratado</span>':''}${row.contractType?`<p class="rel-muted">${esc(contractTypeLabels[row.contractType])}${row.plannedPaymentMethod?' · '+esc(row.plannedPaymentMethod):''}</p>`:''}</div>${contractDeleteButton(agreement)}${contractDebt(row)}${row.installmentTimeline?.parcelled?button('Ver parcelas',`data-chart-view-installments="${index}" aria-label="Ver parcelas de ${esc(row.title)}"`):''}</header>
    ${['other','items'].includes(row.contractType)?'':sessionProgressLine(row.used,row.count)}
    <dl class="chart-contract-metrics"><div><dt>Valor contratado</dt><dd>${controlMoney(row.total)}</dd></div><div><dt>Quitado pela paciente</dt><dd>${controlMoney(row.paid)}</dd></div><div><dt>Saldo da paciente</dt><dd>${controlMoney(row.balance)}</dd></div>${row.contractType==='other'?'':`${row.contractType==='items'?'':`<div><dt>Sessões registradas</dt><dd>${row.used}${row.count==null?'':' de '+row.count}</dd></div>`}`}</dl>
    <div class="chart-contract-status"><strong>${esc(availabilityLabel(row))}</strong>${releaseLabel(row)?`<span>${esc(releaseLabel(row))}</span>`:''}</div>${reviewReasons(row)}
    ${recordActions?`<div class="chart-row-actions">${recordActions}</div>`:''}
    ${contractPaymentDetails(row,index)}
    ${ledgerActions?`<div class="chart-row-actions">${ledgerActions}</div>`:''}
    <details class="chart-card-details" data-detail-section="contract-sessions-${esc(row.targetId)}"><summary>${row.contractType==='other'?'Detalhes e ajustes':'Sessões, vigência e ajustes'}</summary><div>
    ${schedule?`<p>${esc(schedule)}</p>`:''}${row.paidInstallments!=null&&!row.paidInFullByCard?`<p>${row.paidInstallments} parcelas integralmente quitadas</p>`:''}${card}${notes}
    <ul>${row.items.map(item=>`<li>${esc(item.name)} · ${sessionProgressText(item.used,item.quantity)||controlCount(item.quantity)+' contratados · '+item.used+' utilizações registradas'}${knownAvailability(row)!=null&&row.active!==false?' · '+controlCount(item.available)+' disponíveis':''}</li>`).join('')}</ul>${uses?`<ul>${uses}</ul>`:''}
    <div class="chart-row-actions">${agreementActions}${canWrite?button('Configurar contratação',`data-chart-control-config="${index}"`)+button('Histórico sem data',`data-chart-control-history="${index}"`)+(unlinked.length?button('Vincular atendimento antigo',`data-chart-control-link="${index}"`):'')+(knownAvailability(row)>0&&row.active!==false?button('Registrar utilização',`data-chart-control-use="${index}"`,true):blockedByOpenInstallment?button('Registrar mesmo assim',`data-chart-control-use-open="${index}"`):'')+(row.targetType==='contract'?button('Cancelar venda',`data-chart-cancel-contract="${esc(row.targetId)}"`):''):''}</div></div></details>
    </article>`;
  }).join('')); }
 function contractSettlementSummary(row,index){
  const credits=row.serviceCredits??[],components=row.paymentComponents??[];
  const actions=row.acceptsSettlement&&row.ledgerVersion!==null?`<div class="chart-row-actions">${row.ledgerBalance>0?button('Registrar pagamento ou permuta',`data-chart-control-settlement="${index}"`,true):''}${button('Registrar crédito de serviço',`data-chart-control-credit="${index}"`)}${row.canOpenBalance&&row.ledgerBalance>0?button(row.openBalance?'Ajustar vencimento do saldo livre':'Configurar saldo livre',`data-chart-control-open="${index}"`):''}</div>`:'';
  const creditHistory=credits.length?`<details><summary>Créditos de serviços</summary><ul>${credits.map(credit=>`<li><strong>${esc(credit.label)}</strong> · ${money(credit.amount)} · ${credit.recordedOn?esc(fmt(credit.recordedOn)):'Data histórica não informada'} · ${money(credit.used)} consumidos · ${money(credit.available)} disponíveis${credit.reversedOn?` · Crédito corrigido: ${esc(credit.reason)}`:credit.used===0&&row.acceptsSettlement&&row.ledgerVersion!==null?' '+button('Cancelar crédito',`data-chart-control-credit="${index}" data-credit-id="${esc(credit.id)}"`):''}</li>`).join('')}</ul></details>`:'';
  const history=components.length?`<details><summary>Componentes dos pagamentos</summary><ul>${components.map(part=>`<li>${esc(part.kind==='barter'?'Permuta · '+(credits.find(credit=>credit.id===part.creditId)?.label||'Serviço'):part.method||'Pagamento monetário')} · ${money(part.amount)} · ${part.paidOn?esc(fmt(part.paidOn)):'Data histórica não informada'}${part.reversedOn?` · Corrigido: ${esc(part.reason||'')}`:part.kind==='barter'&&row.acceptsSettlement&&row.ledgerVersion!==null?' '+button('Corrigir compensação',`data-chart-control-barter-reverse="${index}" data-payment-id="${esc(part.id)}"`):''}</li>`).join('')}</ul></details>`:'';
  return `<p>Quitado por pagamentos monetários: ${controlMoney(row.paidMoney??row.paid)} · Quitado em permuta: ${money(row.barterPaid??0)} · Crédito de serviços disponível: ${money(row.availableServiceCredit??0)}</p>${row.openBalance?`<p>Saldo livre · ${row.ledgerDueOn?'Vencimento acordado '+esc(fmt(row.ledgerDueOn)):'Sem vencimento acordado'}</p>`:''}${creditHistory}${history}${actions}`;
 }
 function openBalancePaymentRow(row){
  const data=row.data,progress=row.computed||row,index=contractControls().findIndex(item=>item.ledgerId===row.id),pending=progress.balance>0;
  const actions=button('Editar parcelamento',`data-chart-installment="${esc(row.id)}"`)+(index>=0&&pending?button('Registrar pagamento ou permuta',`data-chart-control-settlement="${index}"`,true):'');
  return `<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(data.description||'Saldo livre')}</h4>${status(pending?'pending':'completed',progress.statusLabel)}</div></header>
   <p>Saldo livre · ${progress.nextDueOn?'Vencimento acordado '+esc(fmt(progress.nextDueOn)):'Sem vencimento acordado'}</p>
   <div class="chart-totals"><div><span>Valor combinado</span><strong>${money(progress.total)}</strong></div><div><span>Saldo da paciente</span><strong>${money(progress.balance)}</strong></div><div><span>Compensado em serviços</span><strong>${money(progress.barterPaid??0)}</strong></div></div>
   <div class="chart-row-actions">${actions}</div></article>`;
 }
 function settlementBody(row,requestId){return {id:row.ledgerId,version:row.ledgerVersion,requestId};}
 function contractOpenBalanceEditor(index){
  const row=contractControls()[index];if(!row?.canOpenBalance||!(row.ledgerBalance>0))return;
  if(B.modal('Saldo livre da contratação',`<form id="chart-control-open-form"><p><strong>${esc(row.title)}</strong> · Saldo ${money(row.ledgerBalance)}</p><p>O saldo poderá ser pago em valores livres. Deixe a data em branco se o acordo não tiver vencimento. O calendário anterior e os pagamentos ficam no histórico.</p>${field('Vencimento acordado',input('dueOn',row.openBalance?row.ledgerDueOn||'':'','date'))}<div class="rel-form-actions"><button class="btn primary">Salvar vencimento e saldo livre</button></div></form>`)===false)return;
  const form=$('chart-control-open-form'),requestId=uuid();
  form.onsubmit=event=>{event.preventDefault();B.submit(form,'finance-contract-open',{...settlementBody(row,requestId),dueOn:form.elements.dueOn.value||null},'Saldo livre atualizado.');};
 }
 function contractCreditEditor(index,creditId=null){
  const row=contractControls()[index];if(!row?.acceptsSettlement)return;
  const credit=creditId?row.serviceCredits.find(item=>item.id===creditId):null;
  if(creditId&&(!credit||credit.used>0||credit.reversedOn))return;
  const fields=credit?`<p>${esc(credit.label)} · ${money(credit.available)} de crédito disponível será cancelado. O saldo da paciente e o caixa não mudam.</p>${field('Motivo da correção','<textarea name="reason" rows="3" maxlength="300" required></textarea>')}`:
   `${field('Descrição do serviço',input('label','','text','maxlength="300" required'))}${field('Valor do crédito',number('amount','','required min="0.01"'))}${field('Data real do crédito',input('recordedOn','','date',`required max="${today()}"`))}`;
  if(B.modal(credit?'Cancelar crédito de serviço':'Registrar crédito de serviço',`<form id="chart-control-credit-form"><p><strong>${esc(row.title)}</strong></p>${fields}<div class="rel-form-actions"><button class="btn primary">${credit?'Confirmar cancelamento':'Registrar crédito'}</button></div></form>`)===false)return;
  const form=$('chart-control-credit-form'),requestId=uuid();
  form.onsubmit=event=>{
   event.preventDefault();const values=new FormData(form),body=settlementBody(row,requestId);
   if(credit){body.cancelCreditId=credit.id;body.reason=values.get('reason');}else body.credit={label:values.get('label'),amount:Number(values.get('amount')),recordedOn:values.get('recordedOn')};
   B.submit(form,'finance-contract-credit',body,credit?'Crédito corrigido.':'Crédito de serviço registrado.');
  };
 }
 function contractBarterReverseEditor(index,paymentId){
  const row=contractControls()[index],part=row?.paymentComponents.find(item=>item.id===paymentId&&item.kind==='barter'&&!item.reversedOn);
  if(!row?.acceptsSettlement||!part)return;
  const reason='<textarea name="reason" rows="3" maxlength="300" required></textarea>';
  if(B.modal('Corrigir compensação de permuta',`<form id="chart-control-barter-reverse"><p><strong>${esc(row.title)}</strong></p><p>${money(part.amount)} volta ao saldo da contratação e ao crédito disponível. O caixa não muda.</p>${field('Motivo da correção',reason)}<div class="rel-form-actions"><button class="btn primary">Confirmar correção</button></div></form>`)===false)return;
  const form=$('chart-control-barter-reverse'),requestId=uuid();
  form.onsubmit=event=>{event.preventDefault();B.submit(form,'finance-payment-reverse',{...settlementBody(row,requestId),paymentId,reason:form.elements.reason.value},'Compensação corrigida.');};
 }
 function contractSettlementEditor(index){
  const row=contractControls()[index];if(!row?.acceptsSettlement||!(row.ledgerBalance>0))return;
  const credits=(row.serviceCredits||[]).filter(credit=>credit.available>0),creditOptions=credits.map(credit=>`<option value="${esc(credit.id)}">${esc(credit.label)} · ${money(credit.available)} disponíveis</option>`).join('');
  const partFields=()=>`<fieldset data-settlement-part><legend>Componente do pagamento</legend>
   ${field('Modalidade',`<select name="kind">${options([['cash','Pagamento à vista'],['card','Compra já aprovada no cartão convencional'],['barter','Serviço de permuta consumido']],'cash')}</select>`)}
   <div class="finance-form-grid">${field('Valor bruto ou valor do serviço',number('amount','','required min="0.01"'))}${field('Data real do pagamento, da compra ou do serviço',input('paidOn','','date',`required max="${today()}"`))}</div>
   <div data-settlement-cash>${field('Forma de pagamento',`<select name="method">${options(['Pix','Dinheiro','Transferência','Boleto','Cartão de débito'].map(method=>[method,method]),'Pix')}</select>`)}</div>
   <div data-settlement-money>${field('Valor líquido',number('net','','min="0"'))}</div>
   <div data-settlement-card hidden>${field('Repasse da operadora',`<select name="mode">${options([['monthly','Sem antecipação'],['advance','Com antecipação']],'monthly')}</select>`)}${field('Parcelas da compra',number('installments',1,'required min="1" max="1200" step="1"'))}${field('Primeira previsão de repasse',input('firstDueOn','','date'))}</div>
   <div data-settlement-barter hidden>${field('Crédito de serviço',`<select name="creditId"><option value="">Registrar um serviço novo já consumido</option>${creditOptions}</select>`)}<div data-settlement-label>${field('Descrição do serviço',input('label','','text','required maxlength="300"'))}</div></div>
   <button type="button" class="rel-link" data-remove-settlement>Remover componente</button></fieldset>`;
  if(B.modal('Registrar pagamento ou permuta',`<form id="chart-control-settlement-form"><p><strong>${esc(row.title)}</strong> · Saldo ${money(row.ledgerBalance)}</p><p>Inclua cada parte do pagamento. Confirme as entradas à vista só depois de recebê-las. Compras no cartão aguardam confirmação dos repasses e permutas baixam apenas o saldo.</p><div data-settlement-parts>${partFields()}</div><button type="button" class="rel-link" data-add-settlement>Adicionar outro componente</button><p data-settlement-preview aria-live="polite"></p><div class="rel-form-actions"><button class="btn primary">Confirmar componentes</button></div></form>`)===false)return;
  const form=$('chart-control-settlement-form'),parts=form.querySelector('[data-settlement-parts]'),requestId=uuid();
  function show(block,visible){block.hidden=!visible;for(const control of block.querySelectorAll('input,select'))control.disabled=!visible;}
  function update(){
   let total=0;
   for(const part of parts.children){
    const kind=part.querySelector('[name="kind"]').value,card=kind==='card',barter=kind==='barter',credit=part.querySelector('[name="creditId"]').value;
    show(part.querySelector('[data-settlement-cash]'),kind==='cash');show(part.querySelector('[data-settlement-money]'),!barter);show(part.querySelector('[data-settlement-card]'),card);show(part.querySelector('[data-settlement-barter]'),barter);show(part.querySelector('[data-settlement-label]'),barter&&!credit);
    part.querySelector('[name="net"]').required=card;
    total+=Math.round(Number(part.querySelector('[name="amount"]').value)*100);
   }
   const remaining=Math.round(row.ledgerBalance*100)-total;
   form.querySelector('[data-settlement-preview]').textContent=remaining<0?'O total ultrapassa o saldo.':'Baixa no saldo: '+money(total/100)+' · Saldo após a baixa: '+money(remaining/100);
   form.querySelector('button[type="submit"],.rel-form-actions button').disabled=remaining<0;
  }
  form.querySelector('[data-add-settlement]').onclick=()=>{if(parts.children.length<20){parts.insertAdjacentHTML('beforeend',partFields());update();}};
  parts.onclick=event=>{const remove=event.target.closest('[data-remove-settlement]');if(remove&&parts.children.length>1){remove.closest('[data-settlement-part]').remove();update();}};
  parts.oninput=update;parts.onchange=update;update();
  form.onsubmit=event=>{
   event.preventDefault();
   const components=[...parts.children].map(part=>{
    const get=name=>part.querySelector(`[name="${name}"]`).value,kind=get('kind'),amount=Number(get('amount')),base={kind,amount,paidOn:get('paidOn')};
    if(kind==='barter')return {...base,creditId:get('creditId')||null,label:get('label')};
    if(kind==='card')return {...base,net:Number(get('net')),installments:Number(get('installments')),mode:get('mode'),firstDueOn:get('firstDueOn')||null};
    return {...base,method:get('method'),net:get('net')===''?amount:Number(get('net'))};
   });
   B.submit(form,'finance-contract-settlement',{...settlementBody(row,requestId),components},'Pagamento e saldo atualizados.');
  };
 }
 function contractControlEditor(index){
  const row=contractControls()[index];if(!row)return;
  const itemFields=item=>`<div data-contract-control-item="${esc(item.id)}" class="finance-form-grid">${field('Procedimento',input('itemName',item.name,'text','required maxlength="200"'))}${field('Quantidade contratada',number('itemQuantity',item.quantity??'','required min="1" max="1000" step="1"'))}<button type="button" class="rel-link" data-remove-control-item>Remover item</button></div>`;
  if(B.modal('Configurar contratação',`<form id="chart-contract-control-form"><p><strong>${esc(row.title)}</strong> · ${controlMoney(row.total)}</p><div data-contract-control-items>${row.items.map(itemFields).join('')}</div>
   <button type="button" class="rel-link" data-add-control-item>Adicionar procedimento</button>
   ${field('Liberação financeira',`<select name="release">${options([['unconfirmed','A conferir'],['immediate','Na vigência, sem condição de pagamento'],['full-payment','Após quitação integral'],['installments','Por parcelas integralmente quitadas']],row.release)}</select>`)}
   ${field('Parcelas quitadas para liberar um procedimento',number('every',row.every??'','min="1" max="1000" step="1"'))}
   ${field('Início real do contrato',input('startOn',row.startOn||'','date'))}${field('Vigência até',input('endOn',row.endOn||'','date'))}
   <label class="finance-check"><input type="checkbox" name="historyReviewed" ${row.historyReviewed?'checked':''}> Conferi as utilizações anteriores</label>
   <div class="rel-form-actions">${row.ledgerId?'<button type="button" class="btn secondary" data-edit-control-payment>Editar pagamento e taxas</button>':''}<button class="btn primary">Salvar configuração</button></div></form>`)===false)return;
  const form=$('chart-contract-control-form'),items=form.querySelector('[data-contract-control-items]');
  const editPayment=form.querySelector('[data-edit-control-payment]');if(editPayment)editPayment.onclick=()=>installmentEditor(row.ledgerId);
  form.querySelector('[data-add-control-item]').onclick=()=>{if(items.children.length<40)items.insertAdjacentHTML('beforeend',itemFields({id:uuid(),name:'',quantity:''}));};
  items.onclick=event=>{if(event.target.closest('[data-remove-control-item]')&&items.children.length>1)event.target.closest('[data-contract-control-item]').remove();};
  form.onsubmit=event=>{
   event.preventDefault();const values=new FormData(form),release=values.get('release');
   const data={mode:'contract-control',...controlScope(row),release,every:Number(values.get('every')),startOn:values.get('startOn')||null,endOn:values.get('endOn')||null,historyReviewed:values.has('historyReviewed'),
    items:[...items.children].map(item=>({id:item.dataset.contractControlItem,name:item.querySelector('[name="itemName"]').value,quantity:Number(item.querySelector('[name="itemQuantity"]').value)}))};
   B.submit(form,'patient-chart-save',request(row.controlId?{id:row.controlId,version:row.controlVersion}:null,'planning',data),'Configuração da contratação salva.');
  };
 }
 function contractHistoryEditor(index){
  const row=contractControls()[index];if(!row?.items.length)return;
  const initial=row.items.find(item=>item.historyQuantity>0)||row.items[0];
  if(B.modal('Histórico de utilizações sem data',`<form id="chart-contract-history-form"><p><strong>${esc(row.title)}</strong></p>
   ${field('Procedimento',`<select name="itemId">${row.items.map(item=>`<option value="${esc(item.id)}" ${item.id===initial.id?'selected':''}>${esc(item.name)}</option>`).join('')}</select>`)}
   ${field('Quantidade de utilizações anteriores sem data',number('quantity',initial.historyQuantity??'','required min="0" max="1000" step="1"'))}
   <div class="rel-form-actions"><button class="btn primary">Salvar histórico</button></div></form>`)===false)return;
  const form=$('chart-contract-history-form');
  const selectedItem=()=>row.items.find(item=>item.id===form.elements.itemId.value);
  form.elements.itemId.onchange=()=>{form.elements.quantity.value=selectedItem()?.historyQuantity??'';};
  form.onsubmit=event=>{
   event.preventDefault();const item=selectedItem();if(!item||!form.reportValidity())return;
   const previous=item.historyId?{id:item.historyId,version:item.historyVersion}:null;
   const scope=item.historyTargetId?{targetId:item.historyTargetId,targetType:item.historyTargetType}:controlScope(row);
   B.submit(form,'patient-chart-save',request(previous,'planning',{mode:'contract-history',...scope,itemId:item.id,quantity:form.elements.quantity.valueAsNumber}),'Histórico de utilizações salvo.');
  };
 }
 function contractUsageEditor(index){
  const row=contractControls()[index],visits=state?.contractControl?.unlinkedVisits||[];if(!row||!visits.length)return;
  if(B.modal('Vincular atendimento antigo',`<form id="chart-contract-use-form"><p>O atendimento passará a contar como utilização de <strong>${esc(row.title)}</strong>. Os valores e registros financeiros permanecem no lançamento original.</p>
   ${field('Atendimento realizado',`<select name="procedureId" required><option value="">Escolha pela data</option>${visits.map(visit=>`<option value="${esc(visit.id)}">${esc(fmt(visit.on)+' · '+(visit.name||(B.data()?.procedure_catalog||[]).find(item=>item.id===visit.procedureKey)?.label||'Procedimento'))}</option>`).join('')}</select>`)}
   ${field('Item contratado',`<select name="itemId">${row.items.map(item=>`<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('')}</select>`)}
   ${field('Quantidade utilizada',number('quantity',1,'required min="1" max="1000" step="1"'))}
   <div class="rel-form-actions"><button class="btn primary">Confirmar vínculo</button></div></form>`)===false)return;
  const form=$('chart-contract-use-form');
  form.onsubmit=event=>{
   event.preventDefault();const values=new FormData(form),procedureId=values.get('procedureId');
   const previous=entries('planning').find(item=>item.data.mode==='contract-use'&&item.data.procedureId===procedureId);
   B.submit(form,'patient-chart-save',request(previous,'planning',{mode:'contract-use',...controlScope(row),procedureId,itemId:values.get('itemId'),quantity:Number(values.get('quantity'))}),'Atendimento vinculado à contratação.');
  };
 }
 function contractSessionEditor(index,itemId,procedureId=null,cancel=false){
  const row=contractControls()[index],item=row?.items.find(item=>item.id===itemId),current=(detail()?.procedures||[]).find(proc=>proc.id===procedureId);
  const blockedByRelease=!current&&openInstallmentContractBlocked(row,item);
  if(!row||!item)return B.toast('Atualize a contratação antes de registrar a sessão.');
  const meta=current?metadata(current):{},link=entries('planning').find(entry=>entry.data.mode==='contract-use'&&entry.data.procedureId===procedureId&&entry.data.linked!==false);
  const visits=(state?.contractControl?.unlinkedVisits||[]).map(visit=>({...visit,procedure:(detail()?.procedures||[]).find(proc=>proc.id===visit.id)}));
  const source=entries('planning').filter(entry=>entry.data.mode==='custom-protocol'&&entry.data.installmentId===row.ledgerId).flatMap(entry=>entry.data.items||[]).find(source=>source.id===item.id);
  const clinicalKey=current?.procedure_key||item.procedureKey||source?.procedureKey||'other';
  const kinds=B.data()?.procedure_catalog||[];
  const typeOptions=[...new Map([['botox','Botox'],['filler','Preenchimento'],['biostimulator','Bioestimulador'],['cleansing','Limpeza de pele'],['peeling','Peeling'],['microneedling','Microagulhamento'],['hair','Terapia capilar'],['other','Outro procedimento'],...kinds.map(kind=>[kind.id,kind.label])]).entries()];
  if(B.modal(current?'Editar sessão realizada':'Registrar sessão',`<form id="chart-contract-session-form">
   ${field('Contrato',input('contractTitle',row.title,'text','readonly'))}${field('Procedimento',input('itemName',item.name,'text','readonly'))}
   ${current?'':field('Como deseja registrar?',`<select name="mode"><option value="record">Registrar uma nova sessão realizada</option>${visits.length?'<option value="link">Vincular um atendimento já registrado na ficha</option>':''}</select>`)}
   <div data-session-existing hidden>${field('Atendimento já registrado',`<select name="procedureId"><option value="">Escolha o atendimento pela data</option>${visits.map(visit=>`<option value="${esc(visit.id)}">${esc(fmt(visit.on)+' · '+(visit.name||visit.procedure?.procedure_name||visit.procedureKey))}</option>`).join('')}</select>`)}</div>
   <div class="chart-form-grid">${field('Data real do atendimento *',input('performedOn',current?.performed_on||'','date',`required max="${today()}"`))}${field('Volume aplicado (mL), quando couber',number('volumeMl',meta.volumeMl??'','min="0.001" max="1000000" step="0.001"'))}</div>
   ${`<section class="chart-clinical-record"><h4>Registro clínico</h4>${field('Produtos e materiais utilizados',textarea('product',meta.product||'',2))}<div class="chart-form-grid">${field('Lote',input('lot',meta.lot||'','text','maxlength="240"'))}${field('Executor',input('executor',meta.professional||'','text','maxlength="240" placeholder="Ex.: Dra. Geane Lelis"'))}</div>${field('Orientações entregues',textarea('guidanceDelivered',meta.guidanceDelivered||'',2))}</section>`}
   ${field('Descrição do procedimento realizado *',textarea('notes',current?.notes||'',5))}
   <details><summary>Detalhes do registro</summary>${field('Tipo do procedimento',`<select name="procedureKey">${options(typeOptions,clinicalKey)}</select>`)}${current?field('Situação',`<select name="status">${options([['active','Realizado'],['cancelled','Cancelado · manter histórico']],cancel?'cancelled':current.status)}</select>`):''}</details>
   ${!current&&item.historyQuantity>0?`<label class="finance-check"><input type="checkbox" name="replaceHistorical"> Esta sessão já está incluída nas ${item.historyQuantity} utilizações anteriores sem data deste item.</label>`:''}
   <p class="rel-muted" data-session-count>Contagem atual: ${item.used} realizada(s)${item.pending!=null?' · '+item.pending+' a realizar':''}.</p>
   <div class="rel-form-actions">${current&&current.status!=='cancelled'?'<button type="button" class="btn danger" data-chart-delete-session>Excluir registro</button>':''}<button class="btn primary">${current?'Salvar sessão':'Salvar sessão realizada'}</button></div></form>`)===false)return;
  const form=$('chart-contract-session-form'),existing=form.querySelector('[data-session-existing]'),mode=()=>current?'edit':form.elements.mode.value;
  let draft={performedOn:form.elements.performedOn.value,notes:form.elements.notes.value,volumeMl:form.elements.volumeMl.value,product:form.elements.product.value,lot:form.elements.lot.value,executor:form.elements.executor.value,guidanceDelivered:form.elements.guidanceDelivered.value},linkMode=false;
  function update(){
   const linking=mode()==='link';
   if(linking&&!linkMode)draft={performedOn:form.elements.performedOn.value,notes:form.elements.notes.value,volumeMl:form.elements.volumeMl.value,product:form.elements.product.value,lot:form.elements.lot.value,executor:form.elements.executor.value,guidanceDelivered:form.elements.guidanceDelivered.value};
   existing.hidden=!linking;form.elements.procedureId.disabled=!linking;form.elements.procedureId.required=linking;
   if(linking){const visit=visits.find(visit=>visit.id===form.elements.procedureId.value),visitMeta=visit?metadata(visit.procedure||{}):{};form.elements.performedOn.value=visit?.on||'';form.elements.notes.value=visit?.procedure?.notes||'';form.elements.volumeMl.value=visitMeta.volumeMl??'';form.elements.product.value=visitMeta.product||'';form.elements.lot.value=visitMeta.lot||'';form.elements.executor.value=visitMeta.professional||'';form.elements.guidanceDelivered.value=visitMeta.guidanceDelivered||'';}
   else if(linkMode)for(const [name,value]of Object.entries(draft))form.elements[name].value=value;
   for(const name of ['performedOn','notes','volumeMl','product','lot','executor','guidanceDelivered']){form.elements[name].readOnly=linking;form.elements[name].required=!linking&&['performedOn','notes'].includes(name);}
   form.elements.procedureKey.disabled=linking;
   linkMode=linking;
  }
  form.elements.mode?.addEventListener('change',update);form.elements.procedureId.addEventListener('change',update);update();
  form.onsubmit=async event=>{
   event.preventDefault();if(!form.reportValidity())return;
   const requestId=form.dataset.chartRequestId||(form.dataset.chartRequestId=uuid()),values=new FormData(form),method=mode();
   if(blockedByRelease&&!(await askConfirmFn(openInstallmentContractMessage(row))))return;
   const body={personId:person().id,personVersion:person().profile_version,requestId,...controlScope(row),itemId:item.id,controlVersion:row.controlVersion,targetVersion:row.targetVersion,mode:method,replaceHistorical:values.has('replaceHistorical'),...(blockedByRelease?{confirmOpenInstallment:true}:{})};
   if(method==='link')body.procedureId=values.get('procedureId');
   else Object.assign(body,{performedOn:values.get('performedOn'),notes:values.get('notes'),procedureKey:values.get('procedureKey'),volumeMl:values.get('volumeMl')===''?null:Number(values.get('volumeMl')),product:values.get('product'),lot:values.get('lot'),executor:values.get('executor'),guidanceDelivered:values.get('guidanceDelivered'),status:values.get('status')||'active'});
   if(current)Object.assign(body,{procedureId:current.id,procedureVersion:current.version,metadataVersion:entries('procedure-detail').find(entry=>entry.data.procedureId===current.id)?.version,linkVersion:link?.version});
   B.submit(form,'patient-chart-contract-session',body,method==='link'?'Atendimento vinculado. Contagem de sessões atualizada.':'Sessão salva na ficha e no contrato.');
  };
  form.querySelector('[data-chart-delete-session]')?.addEventListener('click',async()=>{if(!(await askConfirmFn('Excluir este registro clínico? Ele sai da contagem de sessões e do executado, com histórico preservado.')))return;form.elements.status.value='cancelled';form.requestSubmit();});
  form.elements.performedOn.focus();
 }
 function editContractSession(id,cancel=false){
  const proc=(detail()?.procedures||[]).find(proc=>proc.id===id),scope=proc&&metadata(proc).contractSession;
  const index=contractControls().findIndex(row=>row.targetType===scope?.targetType&&row.targetId===scope?.targetId);
  if(index<0)return B.toast('Atualize a ficha antes de editar esta sessão.');
  contractSessionEditor(index,scope.itemId,id,cancel);
 }
 function unlinkContractUsage(id){
  const link=entry(id),control=contractControls().find(row=>row.targetId===link?.data.targetId&&row.targetType===link.data.targetType);
  const use=control?.uses.find(item=>item.linkId===id);if(!use)return;
  if(B.modal('Desvincular atendimento',`<form id="chart-contract-unlink-form"><p>${esc(control.title)} · ${esc(fmt(use.on))}</p><p>${use.quantity} utilização(ões) será(ão) retirada(s) da contagem deste contrato. Impacto financeiro: ${money(0)}.</p><div class="rel-form-actions"><button class="btn primary">Confirmar desvinculação</button></div></form>`)===false)return;
  const form=$('chart-contract-unlink-form');form.onsubmit=event=>{event.preventDefault();B.submit(form,'patient-chart-save',request(link,'planning',{...link.data,linked:false}),'Vínculo removido.');};
 }
 function recordContractUsage(index,sessionId=null){
  const row=contractControls()[index];
  if(!sessionId)return contractSessionEditor(index,row?.items.find(item=>item.available>0)?.id||row?.items.find(item=>openInstallmentContractBlocked(row,item))?.id||row?.items[0]?.id);
  const control=entry(row?.controlId);if(!control)return;
  const use=sessionId?row.uses.find(item=>item.sessionId===sessionId):null;
  if(sessionId&&!use)return;
  const items=row.items.filter(item=>item.available>0);
  const fields=use?`<p>${use.quantity} utilização(ões) em ${esc(fmt(use.on))} voltará(ão) à disponibilidade. Impacto financeiro: ${money(0)}.</p>`:
   field('Procedimento utilizado',`<select name="itemId">${items.map(item=>`<option value="${esc(item.id)}">${esc(item.name)} · ${item.available} disponível(is)</option>`).join('')}</select>`)+field('Data real do atendimento',input('on','','date',`required max="${today()}"`))+field('Quantidade utilizada',number('quantity',1,'required min="1" step="1"'));
  if(B.modal(use?'Cancelar utilização':'Registrar utilização',`<form id="chart-control-session-form"><p><strong>${esc(row.title)}</strong></p>${fields}<div class="rel-form-actions"><button class="btn primary">${use?'Confirmar cancelamento':'Registrar no contrato'}</button></div></form>`)===false)return;
  const form=$('chart-control-session-form');
  form.onsubmit=event=>{
   event.preventDefault();const values=new FormData(form),body=request(control,'planning',control.data);
   if(use)body.cancelUsageId=sessionId;else body.recordUsage={itemId:values.get('itemId'),on:values.get('on'),quantity:Number(values.get('quantity'))};
   B.submit(form,'patient-chart-save',body,use?'Utilização cancelada.':'Utilização registrada na contratação.');
  };
 }
 const button=(label,attr,primary=false)=>`<button type="button" class="btn ${primary?'primary':'secondary'}" ${attr}>${label}</button>`;
 function cancelContractEditor(id){
  const agreement=entry(id),control=contractControls().find(row=>row.targetType==='contract'&&row.targetId===id);
  if(!agreement||!control)return B.toast('Atualize a ficha antes de cancelar a venda.');
  const impact={total:control.total,balance:control.balance,cash:control.cash,used:control.used,
   pendingDeposits:control.receipts.filter(row=>!row.receivedOn&&(!row.chargeStatus||row.chargeStatus==='approved')).length,
   scheduled:entries('appointment').filter(row=>row.data.contractId===id&&['scheduled','confirmed'].includes(row.data.status)).length};
  if(B.modal('Cancelar venda',`<form id="chart-cancel-contract-form"><p><strong>${esc(control.title)}</strong></p><div class="chart-totals"><div><span>Venda retirada do faturamento</span><strong>${controlMoney(impact.total)}</strong></div><div><span>Saldo retirado da cobrança</span><strong>${controlMoney(impact.balance)}</strong></div><div><span>Depósitos confirmados preservados</span><strong>${money(impact.cash)}</strong></div></div><p>${impact.used} utilização(ões) no histórico e ${impact.pendingDeposits} repasse(s) em conferência. Repasses já aprovados ficam disponíveis para conciliação. Eventuais estornos são registrados separadamente.</p>${impact.scheduled?`<p>${impact.scheduled} agendamento(s) permanece(m) na agenda para revisão.</p>`:''}${field('Motivo do cancelamento','<textarea name="reason" rows="3" required maxlength="1000"></textarea>')}<div class="rel-form-actions"><button class="btn primary">Confirmar cancelamento da venda</button></div></form>`)===false)return;
  const form=$('chart-cancel-contract-form'),requestId=uuid();
  form.onsubmit=event=>{event.preventDefault();B.submit(form,'patient-chart-cancel-contract',{id,personId:person().id,version:agreement.version,requestId,impact,reason:form.elements.reason.value},'Venda cancelada. Histórico preservado.');};
 }
 const proposalUI=globalThis.GeaneProposalUI?.install({esc,money,fmt,field,today,api:B.api,person,entries:()=>state?.entries?.filter(row=>!row.archived)||[],entry,request,modal:B.modal,submit:B.submit,toast:B.toast,startContract:defaults=>contractEditor(null,defaults),compareSummary:planCompareHtml});
 const documentsUI=globalThis.GeanePatientDocumentsUI?.install({esc,field,input,textarea,options,button,section,status,cardDetails,empty,money,fmt,today,icon:B.icon,modal:B.modal,submit:B.submit,saved:B.saved,api:B.api,setTab:B.setTab,toast:B.toast,askConfirm:B.askConfirm,canWrite:()=>B.canWrite?.()!==false,editor:B.editor,person,identityData:()=>({...identity()?.data,version:identity()?.version??0}),entries,entry,request,contractControls,financeInstallments:()=>finance?.installments||[]});
 const relUI=globalThis.GeanePatientRelationshipUI?.install({esc,field,input,textarea,options,button,section,status,cardDetails,empty,money,fmt,today,icon:B.icon,modal:B.modal,submit:B.submit,saved:B.saved,api:B.api,setTab:B.setTab,toast:B.toast,canWrite:()=>B.canWrite?.()!==false,editor:B.editor,person,procedureName,identityData:()=>({...identity()?.data,version:identity()?.version??0}),entries,entry,request,contractControls,financeInstallments:()=>finance?.installments||[],walletLedger,walletCredits,financialSummary,overviewData:()=>({botoxClub:state?.botoxClub||null,patientOverview:state?.patientOverview||null,budgets:entries('budget').map(row=>({id:row.id,created_at:row.created_at,...row.data})),planning:entries('planning').map(row=>({id:row.id,...row.data}))}),history:()=>state?.history||[],detail});
 function bindDocuments(){documentsUI?.bind();}
 function relationshipPanel(){return relUI?.render()||empty('Atualize a página para carregar o relacionamento.');}
 function bindRelationship(){relUI?.bind();}
 const proposalsPanel=(compact=false)=>proposalUI?.render(compact)||empty('Atualize a página para carregar os orçamentos e planos.');
 // Match the database's decimal, half-up rounding before summing money.
 function decimalParts(value){const numeric=Number(value);if(!Number.isFinite(numeric)||numeric<0)return {units:0n,scale:0};const [base,exponent='0']=String(numeric).toLowerCase().split('e'),[whole,fraction='']=base.split('.');return {units:BigInt(whole+fraction),scale:fraction.length-Number(exponent)};}
 function roundedCents({units,scale}){const places=scale-2;if(places>0){const divisor=10n**BigInt(places);units=(units+divisor/2n)/divisor;}else if(places<0)units*=10n**BigInt(-places);return Number(units);}
 const chartMoneyCents=value=>roundedCents(decimalParts(value));
 function chartLineCents(quantity,unitPrice){const a=decimalParts(quantity),b=decimalParts(unitPrice);return roundedCents({units:a.units*b.units,scale:a.scale+b.scale});}
 const chartLineAmount=(quantity,unitPrice)=>chartLineCents(quantity,unitPrice)/100;
 function request(row,kind,data){const form=B.editor.querySelector('form'),requestId=form?(form.dataset.chartRequestId||(form.dataset.chartRequestId=uuid())):uuid();return {personId:person().id,id:row?.id,version:row?.version||0,kind,data,requestId};}
 async function load(id){const token=++loadToken;if(id!==loadedId){state=null;finance=null;planningMode='landing';financeView={mode:'overview'};documentsUI?.reset();}loadedId=id;loadError='';const results=await Promise.allSettled([B.api('patient-chart&personId='+encodeURIComponent(id)),B.api('finance-state')]);if(token!==loadToken)return;
  if(results[0].status==='fulfilled')state=results[0].value;else{state=null;if(![400,404].includes(results[0].reason?.status))loadError=results[0].reason?.message||'Não foi possível carregar as seções da ficha.';}
  finance=results[1].status==='fulfilled'?results[1].value:null;if(finance?.settings?.paymentSettings)R?.setPaymentSettings?.(finance.settings.paymentSettings);
 }
 function metadata(proc){
  const saved=entries('procedure-detail').find(row=>row.data.procedureId===proc.id)?.data||proc.chartData||{};
  if(!proc.catalogItem)return saved;
  return {...saved,name:saved.name||proc.catalogItem.name,catalogId:saved.catalogId||saved.pricing?.catalogId||proc.catalogItem.id};
 }
 function header(){
  const d=identity()?.data||{};
  return `<details class="routine-profile-menu"><summary>Dados e ações da ficha</summary><div class="chart-identity"><span>CPF: <strong>${esc(d.cpf||'Não informado')}</strong></span><span>${status(d.status||'active',d.status==='inactive'?'Cadastro inativo':'Cadastro ativo')}</span>${B.canWrite?.()===false?'':'<button type="button" class="rel-link" data-chart-action="identity">Dados da ficha</button><button type="button" class="rel-link" data-rel-edit-patient>Editar paciente</button><button type="button" class="rel-link chart-danger" data-chart-action="archive-patient">Arquivar paciente</button>'}</div></details>`;
 }
 function quickActions(tab){
  if(tab!=='dados')return '';
  const p=person(),digits=String(p?.phone||'').replace(/\D/g,''),phone=[10,11].includes(digits.length)?'55'+digits:digits;
  const allowed=p?.contact_preference!=='do_not_contact'&&/^55\d{10,11}$/.test(phone);
  const href='https://wa.me/'+phone+'?text='+encodeURIComponent('Olá, '+(p?.name||'')+'! Aqui é da clínica da Geane. Tudo bem?');
  return allowed?`<div class="chart-quick-actions"><a class="btn secondary chart-whatsapp" data-chart-action="whatsapp" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${B.icon('chat')}WhatsApp</a></div>`:'';
 }
 function focusAppointment(id){
  const row=[...B.dialog.querySelectorAll('[data-chart-appointment-record]')].find(element=>element.dataset.chartAppointmentRecord===id);
  row?.scrollIntoView?.({block:'nearest'});
  row?.focus({preventScroll:true});
 }
 function appointmentAction(row){
  const d=row.data;
  if(B.canWrite?.()===false||person()?.archived||!['scheduled','confirmed'].includes(d.status)||d.scheduledOn>today()||d.botoxClubId)return '';
  if(d.contractSession)return button('Registrar realização',`data-chart-appointment-perform="${esc(row.id)}"`);
  const agreement=entry(d.contractId);
  if(d.contractId)return agreement?.data?.status==='active'?button('Registrar atendimento',`data-chart-appointment-perform="${esc(row.id)}"`):'';
  return button('Registrar atendimento',`data-chart-appointment-perform="${esc(row.id)}"`);
 }
 function chartAppointments(){
  return state?.patientOverview?.appointments||[...entries('appointment').map(row=>({id:row.id,source:'chart',on:row.data.scheduledOn,time:row.data.scheduledTime,title:row.data.title,status:row.data.status,procedureId:row.data.procedureId,contractTitle:entry(row.data.contractId)?.data?.title})),...(detail()?.appointments||[]).map(row=>({id:row.id,source:'relationship',on:row.scheduled_on,time:row.scheduled_time,title:row.title||row.procedure_name,status:row.status,procedureId:row.procedure_id}))].sort((a,b)=>String(a.on).localeCompare(String(b.on))||String(a.time||'99').localeCompare(String(b.time||'99')));
 }
 function contractSessionProgress(row){
  if(row.sessionProgress)return row.sessionProgress;
  const known=row.items.length>0&&row.items.every(item=>Number.isFinite(item.quantity));
  const pending=known?row.items.reduce((total,item)=>total+Math.max(0,item.quantity-item.used),0):null;
  return {contracted:known?row.items.reduce((total,item)=>total+item.quantity,0):null,performed:row.used,pending,completed:pending===0};
 }
 function contractSessionDate(row){
  if(row.purchaseOn)return 'Contratação em '+fmt(row.purchaseOn);
  const procedure=row.targetType==='procedure'?(detail()?.procedures||[]).find(procedure=>procedure.id===row.targetId):null;
  if(procedure?.performed_on)return 'Atendimento em '+fmt(procedure.performed_on);
  return row.startOn?'Início em '+fmt(row.startOn):'Data da contratação a conferir';
 }
 function contractSessionHeading(row,completed=false){
  const progress=contractSessionProgress(row);
  return `<header class="chart-session-contract-heading"><div><h4>${esc(row.title)}</h4><p>${esc(contractSessionDate(row))}</p></div><div class="chart-session-contract-value"><span>Valor contratado</span><strong>${controlMoney(row.total)}</strong>${completed?status('completed','Concluída'):''}</div></header>
   ${sessionProgressLine(progress.performed,progress.contracted)}
   <dl class="chart-session-progress">${[['Contratadas',progress.contracted],['Realizadas',progress.performed],['Pendentes',progress.pending]].map(([label,value])=>`<div><dt>${label}</dt><dd>${controlCount(value)}</dd></div>`).join('')}</dl>`;
 }
 function sessionItemCounts(item){
  const pending=item.pending??(Number.isFinite(item.quantity)?Math.max(0,item.quantity-item.used):null);
  return `<p class="chart-session-item-counts"><span>Contratadas <strong>${controlCount(item.quantity)}</strong></span><span>Realizadas <strong>${controlCount(item.used)}</strong></span><span>Pendentes <strong>${controlCount(pending)}</strong></span></p>`;
 }
 function legacySessionContracts(){
  const controlled=new Set(contractControls().flatMap(row=>[...(row.procedureIds||[]),...row.uses.map(use=>use.procedureId).filter(Boolean)]));
  return comboGroups().filter(group=>group.procedures.every(procedure=>!controlled.has(procedure.id))).flatMap(group=>{
   const procedures=group.procedures.filter(procedure=>procedure.status!=='cancelled');
   if(!procedures.length)return [];
   const items=procedures.map(procedure=>({id:procedure.id,name:procedureName(procedure),quantity:sessionCapacity(procedure),used:consumed(group.id,procedure.id)}));
   const uses=sessionsFor(group.id).filter(session=>session.data.status==='completed').flatMap(session=>session.data.items.map(item=>({procedureId:item.procedureId,on:session.data.performedOn,quantity:item.quantity,itemId:item.procedureId})));
   return [{targetType:'combo',targetId:group.id,title:group.name,
    startOn:procedures.map(procedure=>procedure.performed_on).filter(Boolean).sort()[0]||null,
    total:procedures.every(procedure=>procedure.amount!=null)?procedures.reduce((total,procedure)=>total+Number(procedure.amount),0):null,
    count:items.reduce((total,item)=>total+item.quantity,0),used:items.reduce((total,item)=>total+item.used,0),
    items,uses,procedureIds:procedures.map(procedure=>procedure.id),checks:[],legacyGroup:group}];
  });
 }
 function contractProcedures(){
  const rows=[...contractControls(),...legacySessionContracts()].filter(row=>!contractSessionProgress(row).completed);
  const canWrite=B.canWrite?.()!==false&&!person()?.archived;
  const action=canWrite?button('Registrar procedimento','data-chart-action="procedure"',true):'';
  return section('Sessões pendentes',action,rows.map(row=>{
   if(row.legacyGroup)return `<article class="chart-contract-overview" data-pending-contract="combo:${esc(row.targetId)}">${contractSessionHeading(row)}${sessionChecklist(row.legacyGroup,true)}</article>`;
   const index=contractControls().indexOf(row);
   const items=row.items.filter(item=>item.quantity==null||item.used<item.quantity).map(item=>{
    const club=state?.botoxClub;
    const existingClub=row.club==='botox'&&club&&club.installmentId===row.ledgerId;
    const clubCycle=existingClub&&club.cycles.find(cycle=>cycle.status==='available');
    const canBook=canWrite&&item.bookable>0;
    const attrs=`data-contract-index="${index}" data-contract-item="${esc(item.id)}"`;
    const schedule=canBook&&existingClub?(clubCycle?button('Agendar pelo Clube do Botox','data-chart-botox-schedule="'+clubCycle.cycle+'"'):''):canBook?button('Agendar sessão','data-chart-book-session '+attrs):'';
    const repeatedName=row.items.length===1&&item.name.trim().localeCompare(row.title.trim(),'pt-BR',{sensitivity:'base'})===0;
    return `<li data-session-item="${esc(item.id)}"><div class="chart-session-item-heading"><strong${repeatedName?' class="sr-only"':''}>${esc(item.name)}</strong> <span class="chart-session-tag">A executar</span>${canWrite?button('Registrar sessão','data-chart-record-session '+attrs):''}</div>${row.items.length>1?sessionItemCounts(item):''}${item.scheduled?`<p class="chart-session-scheduled">${item.scheduled} ${item.scheduled===1?'sessão agendada':'sessões agendadas'}</p>`:''}${schedule?`<div class="chart-row-actions">${schedule}</div>`:''}</li>`;
   }).join('');
   const review=reviewReasons(row)+(releaseLabel(row)?`<p>${esc(releaseLabel(row))}</p>`:'');
   return `<article class="chart-contract-overview" data-pending-contract="${esc(row.targetType+':'+row.targetId)}">${contractSessionHeading(row)}<ul class="chart-session-items">${items}</ul>${cardDetails('Conferir contratação',review)}</article>`;
  }).join('')||empty('Nenhuma sessão pendente.'));
 }
 const appointmentUpcoming=item=>item.on>=today()&&['scheduled','confirmed'].includes(item.status);
 function appointmentRecord(item){
  const row=item.source==='chart'?entry(item.id):null,conflict=contractControls().some(contract=>contract.conflictingRecordIds?.includes(item.id));
  const performedOn=item.contractSession?.performedOn;
  return `<article class="chart-appointment" data-chart-appointment-record="${esc(item.id)}" tabindex="-1"><header class="chart-record-header"><div><strong>${esc(item.title||'Atendimento')}</strong><p>${esc(fmt(performedOn||item.on))}${!performedOn&&item.time?' às '+esc(item.time):''}</p>${item.contractTitle?`<p class="chart-contract-linkage">Contrato: <strong>${esc(item.contractTitle)}</strong></p>`:''}${item.source==='relationship'?'<span class="chart-origin-tag">Registro de relacionamento</span>':''}${conflict?'<p class="chart-record-review">Conferir: há um procedimento cancelado na mesma referência.</p>':''}</div><div class="chart-record-actions">${status(item.status,label(APPOINTMENT,row?.data.status||item.status))}${row&&B.canWrite?.()!==false?actions('appointment',row)+appointmentAction(row):''}</div></header>${row?.data.contractSession&&(row.data.contractSession.product||row.data.contractSession.lot||row.data.contractSession.executor||row.data.contractSession.guidanceDelivered)?cardDetails('Registro clínico da realização',`${row.data.contractSession.product?`<p>Produtos / materiais: ${esc(row.data.contractSession.product)}</p>`:''}${row.data.contractSession.lot?`<p>Lote: ${esc(row.data.contractSession.lot)}</p>`:''}${row.data.contractSession.executor?`<p>Executor: ${esc(row.data.contractSession.executor)}</p>`:''}${row.data.contractSession.guidanceDelivered?`<p>Orientações entregues: ${esc(row.data.contractSession.guidanceDelivered)}</p>`:''}`):''}${row?.data.notes?cardDetails('Anotações do agendamento',`<p class="rel-preserved-notes">${esc(row.data.notes)}</p>`):''}</article>`;
 }
 function appointmentPanel(){
  const upcoming=chartAppointments().filter(appointmentUpcoming);
  return section('Próximos agendamentos',B.canWrite?.()===false?'':button('Agendar','data-chart-appointment',true),upcoming.map(appointmentRecord).join('')||empty('Nenhum próximo agendamento cadastrado.'));
 }
 function budgetsPanel(compact=false){return proposalsPanel(compact);}
 function procedureName(proc){return metadata(proc).name||proc.procedure_name||B.data()?.procedure_catalog?.find(row=>row.id===proc.procedure_key)?.label||proc.procedure_key;}
 function procedureReceipts(proc){const contractId=metadata(proc).contractId,rows=[proc.financeReceipt,...(detail()?.financial?.items||[]),...(finance?.revenue||[])].filter(row=>row&&!row.archived&&(row.id===proc.financeReceipt?.id||row.data?.chartProcedureId===proc.id||contractId&&row.data?.chartContractId===contractId)),unique=new Map();for(const row of rows){const previous=unique.get(row.id);if(!previous||Number(row.version||0)>=Number(previous.version||0))unique.set(row.id,row);}return [...unique.values()];}
 function procedureConfirmedGross(proc){return procedureReceipts(proc).reduce((total,receipt)=>{const rows=(detail()?.financial?.receipts||[]).filter(row=>row.rootId===receipt.id&&row.receivedOn);return total+(rows.length?rows.reduce((sum,row)=>sum+Number(row.gross||0),0):String(receipt.data?.status).toLowerCase()==='recebido'?Number(receipt.data.gross||0):0);},0);}
 function financialSnapshot(){return globalThis.GeaneChartFinancialSummary?.build(detail()||{},state?.entries||[],finance)||{rows:[],count:0,total:0,paid:0,balance:0,unknownTotalCount:0,unknownPaidCount:0,unknownBalanceCount:0,paidPercentage:null,cashReceived:0};}
 function patientQuickSummary(){
  const snapshot=financialSnapshot(),controls=contractControls();
  const procedures=(detail()?.procedures||[]).filter(row=>row.status!=='cancelled');
  const methods=[...new Set([...controls.flatMap(row=>row.paymentMethods||[]),...(detail()?.financial?.items||[]).map(row=>row.data?.paymentMethod),...procedures.map(row=>row.financeReceipt?.data?.paymentMethod)].filter(Boolean))];
  const pendingSessions=controls.map(row=>row.sessionProgress?.pending).filter(value=>value!=null);
  const pendingTotal=pendingSessions.length?pendingSessions.reduce((sum,value)=>sum+value,0):null;
  const scheduled=controls.reduce((sum,row)=>sum+(row.sessionProgress?.scheduled||0),0);
  const overdue=controls.reduce((sum,row)=>sum+(row.patientDue?.overdue||0),0);
  const operatorDue=controls.reduce((sum,row)=>sum+(row.operatorDue?.amount||0),0);
  const operatorCount=controls.reduce((sum,row)=>sum+(row.operatorDue?.count||0),0);
  const unknown=snapshot.unknownTotalCount||snapshot.unknownPaidCount||snapshot.unknownBalanceCount;
  const pendingLines=controls.filter(row=>(row.sessionProgress?.pending||0)>0||(row.patientDue?.overdue||0)>0||row.releaseHold).map(row=>{
   const parts=[];
   if((row.sessionProgress?.pending||0)>0)parts.push(row.sessionProgress.pending+' '+(row.sessionProgress.pending===1?'sessão restante':'sessões restantes'));
   if((row.sessionProgress?.pending||0)>0&&(row.balance===0||row.paidInFullByCard)){
    const nextScheduled=(row.appointments||[]).filter(item=>['scheduled','confirmed'].includes(item.status)).sort((a,b)=>String(a.on||'').localeCompare(String(b.on||'')))[0];
    parts.push('Pago — a executar'+(nextScheduled?.on?' · previsto para '+fmt(nextScheduled.on):''));
   }
   if((row.sessionProgress?.scheduled||0)>0)parts.push(row.sessionProgress.scheduled+' agendada(s)');
   if((row.balance||0)>0)parts.push('saldo '+money(row.balance));
   if((row.patientDue?.overdue||0)>0)parts.push(money(row.patientDue.overdue)+' vencido');
   if(row.releaseHold==='awaiting-payment')parts.push('aguardando confirmação do pagamento');
   return `<li><strong>${esc(row.title)}</strong> · ${esc(parts.join(' · ')||'em dia')}</li>`;
  }).join('');
  const intake=identity()?.data?.intake||{};
  const originLine=`Origem: ${esc(intake.origin||'Não informada')}${intake.city?' · '+esc(intake.city):''}`;
  return section('Resumo da paciente','',`<div class="chart-totals"><div><span>Compras</span><strong>${money(snapshot.total||0)}</strong><span>${snapshot.count} ${snapshot.count===1?'lançamento':'lançamentos'}</span></div><div><span>Pago</span><strong>${money(snapshot.paid||0)}</strong><span>${methods.length?'Como pagou: '+esc(methods.join(', ')):'Forma de pagamento a confirmar'}</span></div><div><span>Feito</span><strong>${procedures.length} ${procedures.length===1?'procedimento realizado':'procedimentos realizados'}</strong><span>${controls.reduce((sum,row)=>sum+(row.used||0),0)} sessões utilizadas em contratos</span></div><div><span>Falta fazer</span><strong>${pendingTotal===null?'A confirmar':pendingTotal+' '+(pendingTotal===1?'sessão restante':'sessões restantes')}</strong><span>${scheduled?scheduled+' agendada(s)':''}</span></div><div><span>Falta receber</span><strong>${money(snapshot.balance||0)}</strong><span>${overdue>0?money(overdue)+' vencido · ':''}${operatorCount?money(operatorDue)+' a receber da operadora':'da paciente'}</span></div></div><p class="rel-muted">${originLine}</p>${unknown?'<p class="rel-muted">Alguns valores estão a confirmar na ficha.</p>':''}${pendingLines?`<details class="chart-card-details" open><summary>Pendências</summary><ul>${pendingLines}</ul></details>`:'<p class="rel-muted">Nada pendente: sessões e pagamentos em dia.</p>'}`);
 }
 function chartOverview(){
  const next=chartAppointments().find(appointmentUpcoming);
  const available=contractControls().find(row=>row.active!==false&&bookableCount(row)>0);
  const action=next?button('Ver agendamento',`data-rel-detail-tab="execucao" data-focus-appointment="${esc(next.id)}"`,true):available?button('Ver procedimentos','data-rel-detail-tab="execucao"',true):button('Ver agenda da paciente','data-rel-detail-tab="execucao"');
  const content=next?`<p><strong>${esc(next.title||'Atendimento')}</strong> · ${esc(fmt(next.on))}${next.time?' às '+esc(next.time):' · Sem horário'}</p>`:available?`<p>Agendar sessão de <strong>${esc(available.title)}</strong> · ${bookableCount(available)} disponível(is)</p>`:'<p>Nenhum compromisso futuro cadastrado.</p>';
  return `<section class="chart-summary-next"><div><h3>Próxima ação</h3>${content}</div>${action}</section>`+patientQuickSummary();
 }
 // Aba Execução: o que foi comprado, o que falta executar e o que já foi
 // feito. Itens pagos e ainda não executados ganham destaque próprio
 // ("Pago — a executar") para não serem esquecidos; o registro usa os
 // mesmos fluxos de "Registrar sessão" e "Registrar atendimento" da ficha.
 function paidExecutionItems(){
  const found=[];
  for(const row of [...contractControls(),...legacySessionContracts()]){
   if(!(row.balance===0||row.paidInFullByCard))continue;
   for(const item of row.items||[]){
    const pending=item.pending??(Number.isFinite(item.quantity)?Math.max(0,item.quantity-item.used):null);
    if(!pending)continue;
    const scheduled=(row.appointments||[]).filter(appointment=>['scheduled','confirmed'].includes(appointment.status)
     &&(appointment.contractSession?.itemId===item.id||!appointment.contractSession&&row.items.length===1))
     .sort((a,b)=>String(a.on||'').localeCompare(String(b.on||'')))[0];
    found.push({row,item,pending,scheduledOn:scheduled?.on||null});
   }
  }
  return found;
 }
 function executionPanel(){
  const rows=[...contractControls(),...legacySessionContracts()];
  const controls=contractControls();
  const paid=paidExecutionItems();
  const highlight=paid.length?section('Pago — a executar','',paid.map(({row,item,scheduledOn})=>{
   const progress=contractSessionProgress(row),index=controls.indexOf(row);
   const action=index>=0?button('Registrar atendimento',`data-chart-record-session data-contract-index="${index}" data-contract-item="${esc(item.id)}"`,true):'';
   return `<article class="chart-execution-paid"><div><h4>${esc(item.name)}</h4><p>${esc(row.title)}</p>${sessionProgressLine(progress.performed,progress.contracted)}<p><strong>Pago — a executar</strong>${scheduledOn?' · Previsto para '+esc(fmt(scheduledOn)):''}</p></div>${action}</article>`;
  }).join('')):'';
  const completed=rows.filter(row=>{const progress=contractSessionProgress(row);return progress.completed&&progress.contracted;});
  const done=completed.length?section('Concluídos','',completed.map(row=>{
   const progress=contractSessionProgress(row);
   return `<article class="chart-execution-done"><div><h4>${esc(row.title)}</h4>${sessionProgressLine(progress.performed,progress.contracted)}<p>${progress.performed} de ${progress.contracted} sessões realizadas · Concluído</p></div></article>`;
  }).join('')):'';
  return highlight+contractProcedures()+done;
 }
 function editSection(area){
  const contractRows=entries('contract').filter(row=>row.data.status!=='cancelled');
  const procedures=(detail()?.procedures||[]).filter(row=>row.status!=='cancelled');
  const line=(title,description,actions)=>`<article class="chart-edit-record"><div><strong>${esc(title)}</strong><p>${esc(description)}</p></div><div class="chart-edit-record-actions">${actions}</div></article>`;
  const price=amount=>amount==null?'Valor a informar':money(amount);
  if(area==='care'){
   const scheduled=entries('appointment').map(row=>line(row.data.title,fmt(row.data.scheduledOn)+' · '+label(APPOINTMENT,row.data.status),button('Editar agendamento',`data-chart-appointment="${esc(row.id)}"`))).join('');
   const performed=procedures.map(row=>line(procedureName(row),fmt(row.performed_on)+' · '+price(row.amount),button('Editar atendimento',`data-rel-procedure="${esc(row.id)}"`))).join('');
   return section('Agendamentos',button('Novo agendamento','data-chart-appointment'),scheduled||empty('Nenhum agendamento editável.'))+
    section('Atendimentos realizados',button('Registrar atendimento','data-chart-action="procedure"'),performed||empty('Nenhum atendimento registrado.'));
  }
  if(area==='financial'){
   const contractIds=new Set(contractRows.map(row=>row.id));
   const controls=contractControls();
   const contracts=contractRows.map(row=>{
    const index=controls.findIndex(control=>control.targetType==='contract'&&control.targetId===row.id);
    const progress=controls[index];
    const ledger=(finance?.installments||[]).find(item=>item.id===progress?.ledgerId);
    const payments=ledger?.cardSettlement?button('Cobranças e repasses',`data-chart-card-receipts="${esc(ledger.id)}"`):Number(ledger?.balance??ledger?.computed?.balance)>0?button('Registrar pagamento',`data-chart-edit-contract-payments="${esc(ledger.id)}"`):'';
    const editLedger=ledger&&!ledger.cardSettlement?button('Editar parcelamento',`data-chart-installment="${esc(ledger.id)}"`):'';
    return line(row.data.title,'Contratado em '+fmt(row.data.contractedOn)+' · '+price(row.data.amount),
     button('Editar contratação',`data-chart-contract="${esc(row.id)}"`)+editLedger+payments+(index>=0?button('Conferir pagamentos',`data-chart-finance-focus="${index}"`):''));
   }).join('');
   const standalone=procedures.filter(row=>!metadata(row).contractId).map(row=>line(procedureName(row),fmt(row.performed_on)+' · '+price(row.amount),button('Editar valor',`data-rel-procedure="${esc(row.id)}" data-rel-focus-amount`))).join('');
   const ledgers=(finance?.installments||[]).filter(row=>!row.archived&&(row.data?.personId||row.integration?.personId)===person()?.id&&!contractIds.has(row.data?.chartContractId));
   const installments=ledgers.map(row=>{
    if(row.cardSettlement)return cardPaymentRow(row);
    if(row.data?.collectionPlan?.mode==='open')return openBalancePaymentRow(row);
    const actions=button('Editar parcelamento',`data-chart-installment="${esc(row.id)}"`)+(Number(row.balance??row.computed?.balance)>0?button('Registrar pagamento',`data-chart-pay="${esc(row.id)}"`):'');
    return line(row.data?.description||'Parcelamento','Total '+price(row.data?.total)+' · Saldo '+price(row.balance??row.computed?.balance),actions);
   }).join('');
   return section('Valores contratados',button('Nova contratação','data-chart-contract'),contracts||empty('Nenhuma contratação registrada.'))+
    (standalone?section('Valores dos atendimentos','',standalone):'')+
    section('Outros parcelamentos',button('Novo parcelamento','data-chart-installment'),installments||empty('Nenhum outro parcelamento vinculado.'));
  }
  if(area==='documents')return documentsPanel()+proposalsPanel()+(entries('planning').some(isSimplePlanning)?simplePlanningPanel():'');
  return '';
 }
 function installmentContextField(optional=false){return field('Vincular a um procedimento, clube ou campanha'+(optional?'':' *'),'<select name="contextId" required disabled><option value="">Carregando opções desta paciente…</option></select>');}
 function customProtocolsPanel(){const rows=entries('planning').filter(row=>row.data.mode==='custom-protocol');return section('Protocolos individuais',button('Criar protocolo individual','data-chart-custom-protocol'),rows.map(row=>{const d=row.data,ledger=(finance?.installments||[]).find(item=>item.id===d.installmentId||item.data?.context?.type==='protocol'&&item.data.context.id===row.id);return `<article class="chart-treatment-plan" data-custom-protocol="${esc(row.id)}"><header class="chart-record-header"><div><h4>${esc(d.title||'Protocolo personalizado')}</h4><p>${d.items?.length?(d.items.length+' procedimento'+(d.items.length===1?'':'s')):'Preencher protocolo'}${d.sessionCount?' · '+d.sessionCount+' sessões previstas':''}</p></div><button type="button" class="rel-link chart-edit" data-chart-custom-protocol="${esc(row.id)}">${d.items?.length?'Editar protocolo':'Preencher protocolo'}</button></header>${d.startOn||d.endOn?`<p>Período previsto: ${fmt(d.startOn)}${d.endOn?' a '+fmt(d.endOn):''}</p>`:''}${ledger?`<p>Valor: ${money(ledger.data.total)} · Saldo: ${money(ledger.balance??ledger.computed?.balance)}</p><button type="button" class="rel-link" data-chart-installment="${esc(ledger.id)}">Ver pagamento e condições</button>`:''}${cardDetails('Procedimentos e produtos planejados',`${(d.items||[]).map(item=>`<p><strong>${esc(item.name)}</strong> · Qtd: ${esc(item.quantity)}${item.sessionCount?' · '+item.sessionCount+' sessões':''}${item.product?' · '+esc(item.product):''}</p>`).join('')}${d.notes?`<p class="rel-preserved-notes">${esc(d.notes)}</p>`:''}`)}</article>`;}).join('')||'');}
 function customProtocolEditor(id){
  const row=entry(id),d=row?.data||{},items=d.items?.length?d.items:[],O=globalThis.GeaneOfferEditorUI;if(!O)return B.toast('Atualize a página para carregar o catálogo de procedimentos.');
  if(B.modal(row?'Editar protocolo individual':'Criar protocolo individual',`<form id="chart-custom-protocol-form" class="chart-custom-protocol-form"><div class="chart-proposal-heading">${field('Nome do protocolo *',input('title',d.title||'Protocolo personalizado','text','required maxlength="240"'))}${field('Situação',`<select name="status">${options([['draft','Rascunho — preencher protocolo'],['planned','Planejamento definido'],['in_progress','Em acompanhamento'],['completed','Planejamento concluído'],['cancelled','Cancelado']],d.status||'draft')}</select>`)}${field('Sessões previstas',input('sessionCount',d.sessionCount??'','number','min="1" max="1000" step="1"'))}</div><div class="chart-custom-dates">${field('Início previsto',input('startOn',d.startOn||'','date'))}${field('Término previsto',input('endOn',d.endOn||'','date'))}</div><div id="custom-protocol-items" class="chart-proposal-items"></div><button type="button" class="btn secondary chart-proposal-add" data-custom-add-item>Adicionar procedimento / produto</button>${field('Anotações do protocolo',textarea('protocolNotes',d.notes||'',2))}   <div class="rel-form-actions"><button class="btn primary">Salvar protocolo</button></div></form>`)===false)return;
  const form=$('chart-custom-protocol-form'),box=$('custom-protocol-items'),controllers=new Map();
  const add=item=>{const holder=document.createElement('section');holder.className='chart-custom-editor-item';holder.dataset.customItem=item.id||uuid();holder.innerHTML=O.renderLine({...item,id:holder.dataset.customItem},{prices:false})+`<div class="chart-custom-item-fields">${field('Sessões previstas',input('itemSessions',item.sessionCount??'','number','min="1" max="1000" step="1"'))}${field('Data prevista',input('itemScheduled',item.scheduledOn||'','date'))}${field('Intervalo (dias)',input('itemFrequency',item.frequencyDays??'','number','min="1" max="3650" step="1"'))}${field('Produtos e materiais planejados',input('itemProduct',item.product||'','text','maxlength="8000"'))}</div><button type="button" class="rel-link chart-danger offer-line-remove" data-custom-remove-item>Remover etapa</button>`;holder.querySelector('[data-custom-remove-item]').onclick=()=>{controllers.delete(holder);holder.remove();form.dispatchEvent(new Event('input',{bubbles:true}));};box.append(holder);controllers.set(holder,O.bindLine(holder.querySelector('[data-offer-line]'),{api:B.api,prices:false,onChange:()=>{}}));};
  items.forEach(add);form.querySelector('[data-custom-add-item]').onclick=()=>{if(box.children.length<60){add({});form.dispatchEvent(new Event('input',{bubbles:true}));}};form._offerReady=Promise.all([...controllers.values()].map(controller=>controller.ready));
  form.onsubmit=event=>{event.preventDefault();if(!form.reportValidity())return;const data={mode:'custom-protocol',title:form.elements.title.value,status:form.elements.status.value,procedureKey:'other',sessionCount:form.elements.sessionCount.value===''?null:Number(form.elements.sessionCount.value),startOn:form.elements.startOn.value||null,endOn:form.elements.endOn.value||null,installmentId:d.installmentId||null,notes:form.elements.protocolNotes.value,items:[...box.children].map(holder=>{const get=name=>holder.querySelector('[name="'+name+'"]')?.value||'',read=controllers.get(holder).read();return {id:holder.dataset.customItem,name:read.name,procedureKey:read.procedureKey||'other',quantity:read.quantity,...(read.catalogId?{catalogId:read.catalogId}:{}),...(read.pricing?{pricing:read.pricing}:{}),sessionCount:get('itemSessions')?Number(get('itemSessions')):null,scheduledOn:get('itemScheduled')||null,frequencyDays:get('itemFrequency')?Number(get('itemFrequency')):null,product:get('itemProduct'),notes:read.notes||''};})};B.submit(form,'patient-chart-save',request(row,'planning',data),'Protocolo individual salvo. Os pagamentos e atendimentos registrados foram preservados.');};
 }
 function bindInstallmentContext(form,data={},existing=false){const control=form.elements.contextId,patientId=person().id;const canKeepUnlinked=existing&&!data.context&&!data.chartContractId&&!data.chartProcedureId;control.required=!canKeepUnlinked;let candidates=[];B.api('finance-contexts&personId='+encodeURIComponent(patientId)).then(value=>{if(!form.isConnected||person().id!==patientId)return;candidates=(value.contexts||[]).filter(row=>row.personId===patientId);const current=data.context||data.chartContractId&&{type:'contract',id:data.chartContractId}||data.chartProcedureId&&{type:'procedure',id:data.chartProcedureId};control.innerHTML='<option value="">'+(canKeepUnlinked?'Manter sem vínculo':'Escolha o vínculo desta paciente')+'</option>'+candidates.map(item=>`<option value="${esc(item.type+':'+item.id)}">${esc(item.label)}${item.active===false?' · Encerrado':''}</option>`).join('');control.disabled=false;if(current)control.value=current.type+':'+current.id;if(!candidates.length&&!canKeepUnlinked)control.setCustomValidity('Cadastre um procedimento ou pacote nas Configurações, ou uma contratação nesta ficha.');}).catch(error=>{if(form.isConnected){control.disabled=false;control.innerHTML='<option value="">Não foi possível carregar os vínculos</option>';control.setCustomValidity(error.message);$('rel-editor-error').textContent=error.message;}});return ()=>{if(canKeepUnlinked&&!control.value)return null;const match=candidates.find(item=>item.type+':'+item.id===control.value);if(!match)throw Error('Escolha o procedimento, clube ou campanha a que este parcelamento pertence.');return {type:match.type,id:match.id};};}
 function procedurePaid(proc){const calculated=globalThis.GeaneChartFinancialSummary?financialSnapshot().rows.find(row=>row.id===proc.id||row.procedureId===proc.id):null;if(calculated)return calculated.paid;const value=metadata(proc).patientPaidAmount;return value!==null&&value!==undefined?Number(value):procedureConfirmedGross(proc);}
 function procedureCash(proc){const calculated=globalThis.GeaneChartFinancialSummary?financialSnapshot().rows.find(row=>row.id===proc.id||row.procedureId===proc.id):null;if(calculated)return calculated.cashReceived;return procedureReceipts(proc).reduce((total,receipt)=>{const rows=(detail()?.financial?.receipts||[]).filter(row=>row.rootId===receipt.id&&row.receivedOn);return total+(rows.length?rows.reduce((sum,row)=>sum+Number(row.net||0),0):String(receipt.data?.status).toLowerCase()==='recebido'?Number(receipt.data.net??receipt.data.gross??0):0);},0);}
 function procedureNetSummary(proc){const row=financialSnapshot().rows.find(row=>row.id===proc.id||row.procedureId===proc.id),value=row?.registeredNet;return `<p class="chart-net-summary" data-chart-net-procedure="${esc(proc.id)}"><span>Valor líquido registrado</span><strong>${value===null||value===undefined?'A confirmar':money(value)}</strong></p>`;}
 function procedureTotals(procs){const snapshot=financialSnapshot(),rows=procs.map(proc=>snapshot.rows.find(row=>row.id===proc.id||row.procedureId===proc.id)||{total:proc.amount==null?null:Number(proc.amount),paid:procedurePaid(proc),balance:proc.amount==null||procedurePaid(proc)===null?null:Math.max(0,(chartMoneyCents(proc.amount)-chartMoneyCents(procedurePaid(proc)))/100)}),sum=key=>rows.reduce((total,row)=>total+(row[key]===null?0:chartMoneyCents(row[key]||0)),0)/100,unknown=key=>rows.filter(row=>row[key]===null).length;return `<div class="chart-totals">${[['total','Total'],['paid','Pago pela paciente'],['balance','Saldo']].map(([key,title])=>`<div><span>${title}</span><strong>${rows.length===unknown(key)?'A confirmar':money(sum(key))}</strong>${unknown(key)?`<small>${unknown(key)} ${key==='total'?'sem valor informado':'a confirmar'}</small>`:''}</div>`).join('')}</div>`;}
 function procedureBody(proc,inGroup=false){const meta=metadata(proc),visit=state?.patientOverview?.visits?.find(row=>row.id===proc.id),owner=visit?.contractTitle||contractControls().find(row=>row.procedureIds?.includes(proc.id)||row.uses?.some(use=>use.procedureId===proc.id))?.title,hasSessions=entries('combo-session').some(row=>(row.data.items||[]).some(item=>item.procedureId===proc.id)),pay=procedureReceipts(proc)[0]?.data,secondary=`${meta.quantity||meta.applicationUnits?`<p>Quantidade contratada: ${esc(meta.quantity??1)}${meta.applicationUnits&&!hasSessions?' · '+esc(meta.applicationUnits)+' U de aplicação':''}</p>`:''}${hasSessions?'':meta.product||meta.lot?`<p class="chart-product">${meta.product?'Produto: '+esc(meta.product):''}${meta.lot?' · Lote: '+esc(meta.lot):''}</p>`:''}<p>Recebido em caixa: <strong>${procedureCash(proc)===null?'A confirmar':money(procedureCash(proc))}</strong></p>${pay?`<p>Forma de pagamento: <strong>${procedureReceipts(proc).map(paymentDescription).join(' + ')}</strong></p>`:'<p class="chart-empty">Nenhum recebimento financeiro vinculado.</p>'}${meta.guidanceDelivered?`<p>Orientações entregues: ${esc(meta.guidanceDelivered)}</p>`:''}${proc.notes?`<div class="chart-notes"><span>Descrição do procedimento realizado</span><p class="rel-preserved-notes">${esc(proc.notes)}</p></div>`:''}<footer><span class="chart-return">${meta.returnOn?'Retorno: '+fmt(meta.returnOn):'Manutenção: '+(proc.computed_maintenance_on||proc.maintenance_on?fmt(proc.computed_maintenance_on||proc.maintenance_on):'conforme avaliação')}</span><div class="chart-row-actions"><button type="button" class="rel-link" data-chart-schedule-return="${esc(proc.id)}">Agendar retorno</button></div></footer>`;return `<article class="chart-procedure ${proc.status==='cancelled'?'cancelled':''}"><header class="chart-record-header"><div><h4>${esc(procedureName(proc))}</h4>${proc.catalogItem&&proc.catalogItem.name!==procedureName(proc)?`<p>Item do catálogo: ${esc(proc.catalogItem.name)}</p>`:''}<p>${fmt(proc.performed_on)}${meta.performedTime?' às '+esc(meta.performedTime):''}</p>${meta.professional?`<p>Executor: ${esc(meta.professional)}</p>`:''}${meta.volumeMl!=null?`<p class="chart-session-volume">Quantidade aplicada: <strong>${esc(Number(meta.volumeMl).toLocaleString('pt-BR'))} ${proc.procedure_key==='botox'||/botox|toxina/i.test(procedureName(proc))?'U':'mL'}</strong></p>`:''}<p class="chart-contract-linkage">${owner?`Contrato: <strong>${esc(owner)}</strong>`:'Sem contrato vinculado'}</p>${visit?.imported?'<span class="chart-origin-tag">Importado da planilha</span>':''}</div><div class="chart-record-actions"><button type="button" class="rel-link chart-edit" ${meta.contractSession?'data-chart-edit-session':'data-rel-procedure'}="${esc(proc.id)}">Editar</button>${proc.status==='cancelled'?'':`<button type="button" class="rel-link chart-danger" ${meta.contractSession?'data-chart-cancel-session-visit':'data-chart-cancel-procedure'}="${esc(proc.id)}">${meta.contractSession?'Cancelar sessão':'Excluir'}</button>`}${status(proc.status==='cancelled'?'cancelled':proc.amount==null||procedurePaid(proc)===null?'neutral':Number(proc.amount)<=procedurePaid(proc)?'completed':'pending',proc.status==='cancelled'?'Cancelado':proc.amount==null?'Valor não informado':procedurePaid(proc)===null?'Pagamento a confirmar':Number(proc.amount)<=procedurePaid(proc)?'Pago':'Saldo pendente')}</div></header>${meta.contractSession?'':`${inGroup?`<p><strong>${proc.amount==null?'Valor não informado':money(proc.amount)}</strong></p>`:procedureTotals([proc])}${procedureNetSummary(proc)}`}${cardDetails('Detalhes clínicos e financeiros',secondary)}</article>`;}
 function proceduresPanel(rows=[...(detail()?.procedures||[])]){rows=[...rows].sort((a,b)=>String(b.performed_on).localeCompare(String(a.performed_on)));const groups=new Map();for(const row of rows){const meta=metadata(row),key=meta.groupId||row.id;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}return section('Procedimentos realizados',B.canWrite?.()===false?'':button('Registrar procedimento','data-chart-action="procedure"',true),[...groups].map(([key,procs])=>procs.length===1&&!metadata(procs[0]).groupId?procedureBody(procs[0]):`<article class="chart-combo"><header><h4>${esc(metadata(procs[0]).groupName||'Combo de procedimentos')} <small>· ${procs.length} procedimentos</small></h4><button class="rel-link" type="button" data-chart-add-combo="${esc(key)}">Adicionar procedimento</button></header>${protocolSummary(procs)}${sessionChecklist({id:key,procedures:procs})}<div class="chart-combo-details">${procs.map(proc=>procedureBody(proc,true)).join('')}${procedureTotals(procs.filter(proc=>proc.status!=='cancelled'))}${comboPaymentSummary(procs.filter(proc=>proc.status!=='cancelled'))}</div></article>`).join('')||empty('Ainda não há procedimentos cadastrados.'));}
 function completedSessionHistory(performed,completedAppointments){
  const contracts=[...contractControls(),...legacySessionContracts()],shownVisits=new Set(),shownAppointments=new Set(),shownCombos=new Set();
  function contractHistory(row,compact=false){
   const key=row.targetType+':'+row.targetId;
   const procedureIds=new Set([...(row.procedureIds||[]),...row.uses.map(use=>use.procedureId).filter(Boolean)]);
   const visits=performed.filter(visit=>procedureIds.has(visit.id)&&!shownVisits.has(visit.id));
   visits.forEach(visit=>shownVisits.add(visit.id));
   const appointments=completedAppointments.filter(appointment=>!shownAppointments.has(appointment.id)&&(appointment.contractKey===key||row.uses.some(use=>use.appointmentId===appointment.id)));
   appointments.forEach(appointment=>shownAppointments.add(appointment.id));
   const comboSessions=entries('combo-session').filter(session=>session.data.status==='completed'&&!shownCombos.has(session.id)&&(session.data.items||[]).some(item=>procedureIds.has(item.procedureId)));
   comboSessions.forEach(session=>shownCombos.add(session.id));
   const comboProcedureIds=new Set(comboSessions.flatMap(session=>session.data.items.map(item=>item.procedureId)));
   const records=visits.filter(visit=>!comboProcedureIds.has(visit.id)).map(visit=>procedureBody(visit)).join('');
   const combos=comboSessions.map(session=>{
    const group=comboGroups().find(group=>group.id===session.data.groupId)||{id:session.data.groupId,procedures:visits};
    return sessionRecord(session,group,session.data.sessionNumber?'Sessão '+session.data.sessionNumber:'Sessão realizada');
   }).join('');
   const procedureDetails=visits.filter(visit=>comboProcedureIds.has(visit.id)).map(visit=>procedureBody(visit)).join('');
   const otherUses=row.uses.filter(use=>use.historical||use.sessionId||use.procedureId&&!performed.some(visit=>visit.id===use.procedureId)&&!use.appointmentId);
   const uses=otherUses.map(use=>{
    const name=row.items.find(item=>item.id===use.itemId)?.name||row.title;
    const when=use.on?fmt(use.on):'Utilização anterior sem data';
    const cancel=use.sessionId&&B.canWrite?.()!==false?button('Cancelar utilização',`data-chart-control-cancel="${esc(use.sessionId)}" data-control-index="${contracts.indexOf(row)}"`):'';
    return `<li>${esc(name)} · ${use.quantity} ${use.quantity===1?'sessão':'sessões'} · ${esc(when)}${cancel}</li>`;
   }).join('');
   const items=row.items.filter(item=>item.used>0).map(item=>`<li data-history-item="${esc(item.id)}"><strong>${esc(item.name)}</strong>${sessionItemCounts(item)}</li>`).join('');
   return `<article class="chart-contract-overview" data-history-contract="${esc(key)}">${compact?`<h4>${esc(row.title)}</h4>`:contractSessionHeading(row,true)}${!compact&&row.items.length>1?`<ul class="chart-session-items">${items}</ul>`:''}${records}${combos}${appointments.map(appointmentRecord).join('')}${uses?`<ul class="chart-session-dates">${uses}</ul>`:''}${cardDetails('Dados dos procedimentos do protocolo',procedureDetails)}${cardDetails('Conferir contratação',reviewReasons(row))}</article>`;
  }
  const finished=contracts.filter(row=>contractSessionProgress(row).completed);
  const ongoing=contracts.filter(row=>!contractSessionProgress(row).completed&&row.used>0);
  const finishedSection=finished.length?section('Concluídas','',finished.map(row=>contractHistory(row)).join('')):'';
  const ongoingSection=ongoing.length?section('Sessões realizadas de contratações em andamento','',ongoing.map(row=>contractHistory(row,true)).join('')):'';
  const standalone=performed.filter(visit=>!shownVisits.has(visit.id));
  const appointments=completedAppointments.filter(appointment=>!shownAppointments.has(appointment.id));
  const otherRecords=standalone.map(visit=>procedureBody(visit)).join('')+appointments.map(appointmentRecord).join('');
  return finishedSection+ongoingSection+(otherRecords?section('Atendimentos avulsos ou a vincular','',otherRecords):'');
 }
 function careHistory(includePending=true){
  const appointments=chartAppointments(),visits=detail()?.procedures||[],sources=new Map((state?.patientOverview?.visits||[]).map(row=>[row.id,row]));
  const linked=new Set(contractControls().flatMap(contract=>contract.uses.filter(use=>use.linkId).map(use=>use.procedureId)));
  const imported=row=>!linked.has(row.id)&&(sources.get(row.id)?.imported===true||/importad[oa] da planilha/i.test(row.notes||''));
  const cancelled=visits.filter(row=>row.status==='cancelled'),performed=visits.filter(row=>!['cancelled','superseded'].includes(row.status)&&!imported(row)&&row.performed_on&&row.performed_on.slice(0,10)<=today());
  const importedRows=visits.filter(row=>row.status!=='cancelled'&&imported(row));
  const represented=new Set(performed.map(row=>row.id));
  const completed=appointments.filter(row=>['completed','attended'].includes(row.status)&&row.source==='chart'&&!represented.has(row.procedureId));
  const past=appointments.filter(row=>['scheduled','confirmed'].includes(row.status)&&!appointmentUpcoming(row));
  const inactiveAppointments=appointments.filter(row=>['cancelled','missed'].includes(row.status));
  const cancelledSessions=entries('combo-session').filter(session=>session.data.status==='cancelled');
  const legacy=appointments.filter(row=>row.source==='relationship'&&!appointmentUpcoming(row)&&!['cancelled','missed','scheduled','confirmed'].includes(row.status));
  const conflicts=contractControls().flatMap(row=>(row.conflictingRecordIds||[]).map(()=>row.title));
  const notice=conflicts.length?`<p class="chart-record-review" role="status">Conferir registros de ${esc([...new Set(conflicts)].join(', '))}: há agendamento concluído e procedimento cancelado na mesma referência. A disponibilidade permanece a conferir.</p>`:'';
  const history=completedSessionHistory(performed,completed);
  const historyOpen=B.dialog.querySelector('[data-chart-session-history]')?.open===true;
  const finished=[...contractControls(),...legacySessionContracts()].filter(row=>contractSessionProgress(row).completed).length;
  return notice+(includePending?contractProcedures():'')+`<details class="chart-card-details chart-session-history" data-chart-session-history ${historyOpen?'open':''}><summary>Ver histórico${finished?'<span>'+finished+' '+(finished===1?'contratação concluída':'contratações concluídas')+'</span>':''}</summary><div>${history||empty('Nenhuma sessão realizada registrada.')}`
   +cardDetails('Cancelados e faltas · '+(cancelled.length+inactiveAppointments.length+cancelledSessions.length),cancelled.map(row=>procedureBody(row)).join('')+inactiveAppointments.map(appointmentRecord).join('')+cancelledSessions.map(session=>sessionRecord(session,comboGroups().find(group=>group.id===session.data.groupId)||{id:session.data.groupId,procedures:visits},'Sessão cancelada')).join('')||empty('Nenhum cancelamento ou falta registrada.'))
   +cardDetails('Registros importados e anteriores · '+(importedRows.length+legacy.length),importedRows.map(row=>procedureBody(row)).join('')+legacy.map(appointmentRecord).join('')||empty('Nenhum registro importado ou anterior nesta seção.'))
   +(past.length?cardDetails('Agendamentos anteriores a conferir · '+past.length,past.map(appointmentRecord).join('')):'')
   +'</div></details>';
 }
 function documentsPanel(){return documentsUI?.render()||empty('Atualize a página para carregar os documentos.');}
 function simplePlanningPanel(){return section('Etapas e anotações do tratamento',button('Nova etapa avulsa','data-chart-planning',true),entries('planning').filter(isSimplePlanning).map(row=>`<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(row.data.title)}</h4><p>${row.data.scheduledOn?'Data prevista: '+fmt(row.data.scheduledOn):'Sem data definida'}</p></div><div class="chart-record-actions">${actions('planning',row)}${status(row.data.status,label(PLANNING,row.data.status))}</div></header>${row.data.followUpOn||row.data.followUpNote?`<p class="chart-plan-followup">Follow-up: ${row.data.followUpOn?fmt(row.data.followUpOn):'sem data definida'}${row.data.followUpNote?` · ${esc(row.data.followUpNote)}`:''}</p>`:''}${cardDetails('Anotações desta etapa',row.data.notes?`<p class="rel-preserved-notes">${esc(row.data.notes)}</p>`:'')}<div class="chart-row-actions">${B.canWrite?.()===false?'':`<button type="button" class="btn secondary" data-chart-plan-followup data-plan-title="${esc(row.data.title)}" data-plan-date="${esc(row.data.followUpOn||row.data.scheduledOn||'')}">Planejar contato</button>`}</div></article>`).join('')||'');}
 function financialCounts(snapshot){const contractCount=snapshot.contractCount||0,installmentCount=snapshot.installmentCount??snapshot.rows.filter(row=>row.sourceType==='installment').length,procedureCount=snapshot.procedureCount??snapshot.rows.filter(row=>row.sourceType!=='installment').length;return {contractCount,installmentCount,procedureCount,label:[contractCount?contractCount+' '+(contractCount===1?'contratação':'contratações'):'',procedureCount?procedureCount+' procedimento'+(procedureCount===1?'':'s'):'',installmentCount?installmentCount+' parcelamento'+(installmentCount===1?'':'s'):''].filter(Boolean).join(' · ')||'Nenhum procedimento ou parcelamento vinculado'};}
 function chartHistoryTitle(event){
  if(!event?.kind?.startsWith('chart:'))return event?.title||'Registro da ficha';
  const byKind={'patient-chart-save':({identity:'Geane salvou a ficha',contract:'Venda cancelada',appointment:'Agendamento atualizado',budget:'Orçamento atualizado',planning:'Planejamento atualizado','combo-session':'Sessão do combo atualizada','patient-document':'Documento atualizado','image-authorization':'Autorização de uso de imagem atualizada','signature-session':'Sessão de assinatura atualizada',document:'Documento adicionado','relationship-preferences':'Preferências de relacionamento atualizadas','relationship-tag':'Etiqueta atualizada','relationship-loyalty':'Fidelidade atualizada','relationship-referral':'Indicação atualizada','relationship-survey':'Pesquisa de satisfação atualizada','relationship-automation':'Automação atualizada','relationship-cashback':'Cashback atualizado','relationship-complaint':'Intercorrência atualizada','relationship-interaction':'Interação registrada','relationship-opportunity':'Oportunidade atualizada'}[event.payload?.after?.kind]||'Geane salvou a ficha'),'patient-chart-archive':'Registro da ficha excluído','patient-chart-procedure':'Detalhes do procedimento registrados','patient-chart-perform':'Item do orçamento realizado','proposal-contract':'Item do orçamento contratado','patient-chart-contract':'Contratação registrada','patient-chart-contract-price':'Valor da contratação corrigido','patient-chart-contract-perform':'Atendimento contratado realizado'};
  return byKind[event.kind.slice(6)]||'Ficha atualizada';
 }
 function financialSummary(){const s=financialSnapshot(),scope=financialCounts(s),percent=s.paidPercentage===null?'Percentual a confirmar':new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1}).format(s.paidPercentage)+'% do total conhecido',cards=[['total',scope.contractCount?'Valor contratado':scope.installmentCount?'Procedimentos e parcelamentos':'Total em Procedimentos',s.total,scope.label+(s.unknownTotalCount?' · '+s.unknownTotalCount+' sem valor informado':'')],['paid','Total Pago',s.paid,percent+(s.unknownPaidCount?' · '+s.unknownPaidCount+' pagamento'+(s.unknownPaidCount===1?'':'s')+' a confirmar':'')],['balance','Saldo Restante',s.balance,!s.count?'Sem valores vinculados':s.unknownBalanceCount?s.unknownBalanceCount+' saldo'+(s.unknownBalanceCount===1?'':'s')+' a confirmar':s.balance===0?'Tudo pago':'Saldo das contratações registradas'],['net','Valor líquido registrado',s.count&&s.unknownRegisteredNetCount===s.count?null:s.registeredNet??null,'Inclui recebimentos pendentes · Caixa confirmado: '+(s.count&&s.unknownCashCount===s.count?'A confirmar':money(s.cashReceived))+(s.unknownRegisteredNetCount?' · '+s.unknownRegisteredNetCount+' valor'+(s.unknownRegisteredNetCount===1?'':'es')+' a confirmar':'')]];return section('Resumo financeiro','',`<div class="chart-financial-cards">${cards.map(([key,title,value,note])=>`<button type="button" class="chart-financial-card ${key}" data-chart-financial-detail="${key}" aria-label="Ver detalhes: ${title}"><span>${title}</span><strong>${value===null?'A confirmar':money(value)}</strong><small>${esc(note)}</small><span class="chart-card-link">Ver detalhes ${B.icon('arrow')}</span></button>`).join('')}</div>`);}
 function financialBreakdown(mode){
  const s=financialSnapshot(),scope=financialCounts(s),data=financeStatementData(null,null);
  const titles={total:scope.contractCount?'Contratações e procedimentos':'Procedimentos contratados',paid:'Pagamentos da paciente',balance:'Saldo em aberto',net:'Líquido registrado e caixa'};
  const rowName=row=>row.sourceType==='installment'?row.name||'Parcelamento':procedureName((detail()?.procedures||[]).find(proc=>proc.id===row.id)||{id:row.id,procedure_name:row.name});
  const head=(label,value,note)=>`<div class="fin-detail-head"><div><span>${label}</span><strong>${value===null||value===undefined?'A confirmar':money(value)}</strong></div><p>${esc(note)}</p></div>`;
  const line=(main,sub,value,extra='')=>`<li class="fin-detail-row"><div><strong>${esc(main)}</strong>${sub?`<small>${esc(sub)}</small>`:''}</div><b>${value===null||value===undefined?'A confirmar':money(value)}</b>${extra}</li>`;
  let body='';
  if(mode==='paid'){
   const events=data.payments;
   body=head('Total pago pela paciente',s.paid,(s.paidPercentage===null?'Percentual a confirmar':new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1}).format(s.paidPercentage)+'% do total contratado')+' · '+scope.label)
    +`<ul class="fin-detail-list">${events.map(payment=>line(payment.source,(payment.on?fmt(payment.on):'Data não detalhada')+' · '+(payment.method||'Forma não informada')+(payment.payerName?' · Pago por '+payment.payerName:''),payment.amount)).join('')||'<li class="fin-detail-empty">Nenhum pagamento detalhado registrado.</li>'}</ul>`
    +(data.undocumentedPaid>0.004?`<p class="fin-detail-note">Inclui ${money(data.undocumentedPaid)} reconhecidos no total pago, sem data ou forma detalhadas na ficha.</p>`:'');
  }else if(mode==='balance'){
   const overdue=data.open.filter(item=>item.dueOn&&item.dueOn<today()).reduce((sum,item)=>sum+item.amount,0);
   body=head('Saldo restante',s.balance,s.balance===0?'Tudo pago':overdue>0?money(overdue)+' vencido':'Saldo das contratações registradas')
    +`<ul class="fin-detail-list">${data.open.map(item=>line(item.label,(item.dueOn?fmt(item.dueOn):'Sem vencimento detalhado')+' · '+(!item.dueOn?'A conferir':item.dueOn<today()?'Vencida':item.dueOn===today()?'Vence hoje':'A vencer'),item.amount,item.ledgerId?`<button type="button" class="rel-link" data-chart-finance-ledger="${esc(item.ledgerId)}">Ver parcelas</button>`:'')).join('')||'<li class="fin-detail-empty">Tudo pago. Nenhuma parcela em aberto.</li>'}</ul>`;
  }else if(mode==='net'){
   const rows=s.rows.filter(row=>row.registeredNet!==null&&row.registeredNet!==undefined||row.cashReceived);
   body=head('Valor líquido registrado',s.unknownRegisteredNetCount===s.count&&s.count?null:s.registeredNet,'Caixa confirmado: '+(s.unknownCashCount===s.count&&s.count?'a confirmar':money(s.cashReceived))+' · o restante depende de repasse/confirmação')
    +`<ul class="fin-detail-list">${rows.map(row=>line(rowName(row),'Caixa confirmado '+(row.cashReceived===null?'a confirmar':money(row.cashReceived))+(row.registeredNet!==null&&row.cashReceived!==null&&row.registeredNet>row.cashReceived?' · A confirmar/repassar '+money(row.registeredNet-row.cashReceived):'')+(row.paymentLabel?' · '+row.paymentLabel:''),row.registeredNet)).join('')||'<li class="fin-detail-empty">Nenhum líquido registrado.</li>'}</ul>`;
  }else{
   body=head(scope.contractCount?'Valor contratado':'Total em procedimentos',s.total,scope.label+(s.unknownTotalCount?' · '+s.unknownTotalCount+' sem valor informado':''))
    +`<ul class="fin-detail-list">${s.rows.map(row=>line(rowName(row),(row.sourceType==='contract'?'Contratação':row.sourceType==='installment'?'Parcelamento':'Procedimento')+(row.performedOn?' · '+fmt(row.performedOn):'')+' · Pago '+(row.paid===null?'a confirmar':money(row.paid))+' · Saldo '+(row.balance===null?'a confirmar':money(row.balance)),row.total,(row.installmentIds||[]).map(id=>`<button type="button" class="rel-link" data-chart-finance-ledger="${esc(id)}">Ver parcelas</button>`).join(''))).join('')||'<li class="fin-detail-empty">Nada contratado ainda.</li>'}</ul>`;
  }
  B.modal(titles[mode]||'Detalhamento financeiro',`<div id="chart-financial-breakdown" class="fin-detail" data-mode="${esc(mode)}">${body}</div>`,{compact:'sheet'});
  for(const btn of B.editor.querySelectorAll('[data-chart-finance-ledger]'))btn.addEventListener('click',event=>{event.stopPropagation();financeLedgerModal(btn.dataset.chartFinanceLedger);});
 }
 function comboGroups(){const groups=new Map();for(const proc of detail()?.procedures||[]){const meta=metadata(proc);if(!meta.groupId||proc.status==='cancelled'&&!sessionsFor(meta.groupId).length)continue;if(!groups.has(meta.groupId))groups.set(meta.groupId,{id:meta.groupId,name:meta.groupName||'Combo de procedimentos',procedures:[]});groups.get(meta.groupId).procedures.push(proc);}return [...groups.values()];}
 function sessionsFor(groupId){return entries('combo-session').filter(row=>row.data.groupId===groupId).sort((a,b)=>String(b.data.performedOn).localeCompare(String(a.data.performedOn)));}
 function consumed(groupId,procedureId,excludeId){return sessionsFor(groupId).filter(row=>row.id!==excludeId&&row.data.status==='completed').reduce((sum,row)=>sum+(row.data.items||[]).filter(item=>item.procedureId===procedureId).reduce((n,item)=>n+Number(item.quantity||0),0),0);}
 function sessionCapacity(proc){const meta=metadata(proc),quantity=Number(meta.quantity);return Number(meta.sessionCount??(meta.protocol?.type==='annual-club'?1000:Number.isInteger(quantity)&&quantity>0?quantity:1));}
 function paymentDescription(receipt){const d=receipt.data||{},count=d.receiptForecastLedgerId?1:Number(d.receiptPlan?.installments||1);return `${money(d.receiptForecastLedgerId?receipt.gross:d.gross)} ${esc(d.paymentMethod||'Forma não informada')}${R.isCredit(d.paymentMethod)&&count>1?' · '+count+'x':''}`;}
 function comboPaymentSummary(procs){const receipts=[...new Map(procs.flatMap(procedureReceipts).filter(row=>!row.archived).map(row=>[row.id,row])).values()];return receipts.length?`<p class="chart-combo-payment"><span>Pagamento via:</span> ${receipts.map(paymentDescription).join(' + ')}</p>`:'';}
 function protocolSummary(procs){const d=procs.map(metadata).find(meta=>meta.protocol)?.protocol;if(!d)return '';const method={pix:'Pix',card:'Cartão sem antecipação','card-anticipated':'Cartão com antecipação',cash:'Dinheiro',other:'Outra forma'}[d.paymentMethod]||d.paymentMethod;return `<div class="chart-protocol-summary">${status(d.type==='annual-club'?'active':'neutral',d.type==='annual-club'?'Clube anual de continuidade':'Combo com sessões definidas')}<p>${d.type==='annual-club'?'Vigência: '+fmt(d.startOn)+' a '+fmt(d.endOn):'Contratação: '+fmt(d.startOn)}</p><p>${esc(method)} · ${esc(d.installments)}${Number(d.installments)===1?' pagamento':' parcelas mensais'}${d.firstDueOn?' · Início: '+fmt(d.firstDueOn):''}</p></div>`;}
 function sessionSlots(group){const openEnded=group.procedures.some(proc=>metadata(proc).protocol?.type==='annual-club'&&metadata(proc).sessionCount==null),total=openEnded?1000:Math.max(1,...group.procedures.map(sessionCapacity)),records=sessionsFor(group.id).filter(row=>row.data.status==='completed').sort((a,b)=>String(a.data.performedOn+' '+a.created_at).localeCompare(String(b.data.performedOn+' '+b.created_at))),slots=new Map();for(const row of records)if(Number.isInteger(row.data.sessionNumber))slots.set(row.data.sessionNumber,row);for(const row of records.filter(row=>!Number.isInteger(row.data.sessionNumber))){let slot=1;while(slots.has(slot))slot++;slots.set(slot,row);}return {total,slots,openEnded};}
 function sessionRecord(row,group,title){const items=row.data.items||[],sessionNote=String(row.data.notes||''),sharedNote=items.length===1&&sessionNote.trim()&&sessionNote.trim()===String(items[0].notes||'').trim();return `<article class="chart-session-record ${row.data.status==='cancelled'?'cancelled':''}" data-chart-session-record="${esc(row.id)}"><header class="chart-record-header"><div><strong>${esc(title||'Sessão registrada')}</strong><p>${fmt(row.data.performedOn)}${row.data.performedTime?' às '+esc(row.data.performedTime):''}</p></div><div class="chart-record-actions"><button type="button" class="rel-link chart-edit" data-chart-session="${esc(row.id)}" data-group-id="${esc(group.id)}">Editar sessão</button>${row.data.status==='completed'?`<button type="button" class="rel-link chart-danger" data-chart-cancel-session="${esc(row.id)}">Cancelar sessão</button>`:''}${status(row.data.status==='cancelled'?'cancelled':'completed',row.data.status==='cancelled'?'Cancelada':'Realizada')}</div></header><p>${(row.data.items||[]).map(item=>esc(item.procedureName||procedureName(group.procedures.find(proc=>proc.id===item.procedureId)||{id:item.procedureId,procedure_name:'Procedimento preservado'}))+(Number(item.quantity)>1?' · '+esc(item.quantity)+' sessões registradas':'')).join(' · ')}</p>${cardDetails('Produtos, executor e evolução da sessão',`${(row.data.items||[]).map(item=>`<div class="chart-session-delivery"><p><strong>${esc(item.procedureName||procedureName(group.procedures.find(proc=>proc.id===item.procedureId)||{id:item.procedureId,procedure_name:'Procedimento preservado'}))}</strong></p>${item.product?`<p>Produtos / materiais: ${esc(item.product)}</p>`:''}${item.lot||item.applicationUnits!=null?`<p>${item.lot?'Lote: '+esc(item.lot):''}${item.applicationUnits!=null?' · Quantidade aplicada: '+esc(item.applicationUnits):''}</p>`:''}${item.executor?`<p>Executor: ${esc(item.executor)}</p>`:''}${item.guidanceDelivered?`<p>Orientações entregues: ${esc(item.guidanceDelivered)}</p>`:''}${item.notes?`<p class="rel-preserved-notes">${esc(item.notes)}</p>`:''}</div>`).join('')}${row.data.notes&&!sharedNote?`<p class="rel-preserved-notes">${esc(row.data.notes)}</p>`:''}`)}</article>`;}
 function sessionChecklist(group,pendingOnly=false){const {total,slots,openEnded}=sessionSlots(group),available=group.procedures.some(proc=>proc.status!=='cancelled'&&consumed(group.id,proc.id)<sessionCapacity(proc)),configured=openEnded||group.procedures.every(proc=>Number.isInteger(metadata(proc).sessionCount)),cancelled=sessionsFor(group.id).filter(row=>row.data.status==='cancelled'),displayTotal=openEnded?Math.min(total,Math.max(0,...slots.keys())+1):total,slotHTML=Array.from({length:displayTotal},(_,index)=>{const n=index+1,row=slots.get(n),title='Sessão '+n+(openEnded?'':'/'+total);return row?(pendingOnly?'':sessionRecord(row,group,title)):`<article class="chart-session-pending"><div><strong>${title}</strong><span> Pendente</span></div>${available?button('Marcar como realizada',`data-chart-session="" data-group-id="${esc(group.id)}" data-session-number="${n}"`):'<span class="rel-muted">Sem saldo disponível</span>'}</article>`;});return `<section class="chart-session-checklist" aria-label="Sessões do protocolo"><div class="rel-section-title"><h5>Sessões do protocolo</h5><span>${openEnded?slots.size+' sessões realizadas':sessionProgressText(slots.size,total)||slots.size+' de '+total+' registros realizados'}</span></div>${!configured?`<p class="chart-session-configure"><button type="button" class="rel-link" data-rel-procedure="${esc(group.procedures[0]?.id)}">Definir quantidade de sessões</button></p>`:''}${group.procedures.filter(proc=>!pendingOnly||proc.status!=='cancelled'&&consumed(group.id,proc.id)<sessionCapacity(proc)).map(proc=>`<p class="chart-session-balance">${esc(procedureName(proc))}: ${openEnded?consumed(group.id,proc.id)+' sessões realizadas':sessionProgressText(consumed(group.id,proc.id),sessionCapacity(proc))||consumed(group.id,proc.id)+' de '+sessionCapacity(proc)+' sessões utilizadas'}${proc.status==='cancelled'?' · Cancelado':''}</p>`).join('')}${slotHTML.slice(0,24).join('')}${slotHTML.length>24?`<details class="chart-more-sessions"><summary>Ver as ${slotHTML.length-24} sessões seguintes</summary>${slotHTML.slice(24).join('')}</details>`:''}${!pendingOnly&&cancelled.length?`<details class="chart-more-sessions"><summary>Sessões canceladas · ${cancelled.length}</summary>${cancelled.map(row=>sessionRecord(row,group,row.data.sessionNumber?'Sessão '+row.data.sessionNumber+(openEnded?'':'/'+total):'Sessão anterior')).join('')}</details>`:''}</section>`;}
 function comboPanel(){const groups=comboGroups();return section('Sessões de combos e clubes',button('Voltar ao planejamento','data-chart-planning-mode="landing"'),`${groups.map(group=>`<article class="chart-session-combo" data-chart-combo="${esc(group.id)}"><header class="rel-section-title"><h4>${esc(group.name)}</h4></header>${protocolSummary(group.procedures)}${sessionChecklist(group)}${procedureTotals(group.procedures.filter(proc=>proc.status!=='cancelled'))}${comboPaymentSummary(group.procedures.filter(proc=>proc.status!=='cancelled'))}</article>`).join('')||''}`);}
 function planTotals(data){if(globalThis.GeaneOfferEditorUI)return globalThis.GeaneOfferEditorUI.totals(data);const subtotal=(data.items||[]).reduce((sum,item)=>sum+chartLineCents(item.quantity||0,item.unitPrice||0),0)/100,discount=chartMoneyCents(data.discount||0)/100;return {subtotal,discount,total:Math.max(0,chartMoneyCents(subtotal)-chartMoneyCents(discount))/100};}
 function planInstallments(data){const total=planTotals(data).total,count=Math.max(1,Number(data.installments)||1),remaining=Math.max(0,chartMoneyCents(total)-chartMoneyCents(data.downPayment||0)),base=Math.floor(remaining/count),extra=remaining%count;return Array.from({length:count},(_,index)=>(base+(index<extra?1:0))/100);}
 function planInstallmentLabel(data){const counts=new Map();for(const value of planInstallments(data)){const cents=chartMoneyCents(value);counts.set(cents,(counts.get(cents)||0)+1);}return [...counts].map(([cents,count])=>count+' parcela'+(count===1?'':'s')+' de '+money(cents/100)).join(' + ');}
 function planPayment(data){return `${esc(data.paymentMethod||'Forma de pagamento a definir')}${Number(data.downPayment)>0?' · Entrada prevista: '+money(data.downPayment):''} · ${planInstallmentLabel(data)}`;}
 /** Novo Planejamento Clínico (§03, Geane 10/12/2026). Planejamento,
  * proposta, contratação, pagamento, execução e saldo ficam independentes:
  * a proposta nunca gera venda ou saldo; só a confirmação da contratação
  * registra o comercial e o financeiro. Saldos nunca somam unidades
  * incompatíveis (mL, sessões, aplicações, frascos, unidades). */
 const planningRequest=(row,kind,data)=>({personId:person().id,id:row?.id,version:row?.version||0,kind,data,requestId:uuid()});
 const savePlanningView=async(action,body,message)=>{if(typeof B.saved!=='function')throw Error('Atualize a ficha para salvar.');return B.saved(action,body,message);};
 const planRows=()=>entries('planning').filter(row=>row.data?.mode==='procedure-plan');
 const proposalRows=()=>entries('budget');
 const movementRows=()=>entries('planning').filter(row=>row.data?.mode==='contract-movement');
 const currentPlan=()=>[...planRows()].sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')))[0]||null;
 const viewPlan=()=>entry(planningView.planId)||currentPlan();
 const planProposals=plan=>proposalRows().filter(row=>row.data?.planId===plan?.id);
 const fmtQty=value=>{const n=Number(value)||0;return Number.isInteger(n)?String(n):n.toLocaleString('pt-BR',{maximumFractionDigits:2});};
 const planItemUnit=item=>item.unit||(item.procedureKey==='filler'?'mL':item.procedureKey==='botox'?'aplicações':'sessões');
 const qtyText=(value,unit)=>{const n=Number(value)||0;const label=unit==='mL'?'mL':unit==='sessões'?(n===1?'sessão':'sessões'):unit==='aplicações'?(n===1?'aplicação':'aplicações'):unit==='frascos'?(n===1?'frasco':'frascos'):'unidades';return fmtQty(n)+' '+label;};
 const contractSuspended=targetId=>{const moves=movementRows().filter(row=>row.data?.targetId===targetId&&['suspend','reactivate'].includes(row.data.movementType)).sort((a,b)=>String(b.data.recordedOn||'').localeCompare(String(a.data.recordedOn||'')));return moves[0]?.data.movementType==='suspend'?moves[0]:null;};
 const serviceCredits=()=>contractControls().flatMap(row=>(row.serviceCredits||[]).map(credit=>({...credit,contractTitle:row.title,targetId:row.targetId,ledgerId:row.ledgerId,ledgerVersion:row.ledgerVersion})));
 const availableCredits=()=>serviceCredits().filter(credit=>!credit.reversedOn&&Number(credit.available)>0);
 const proposalTotals=row=>{try{return planTotals(row.data);}catch{return {subtotal:0,discount:0,total:0,lines:[]};}};
 const proposalLineTotal=(proposal,itemId)=>{const t=proposalTotals(proposal),index=(proposal.data.items||[]).findIndex(item=>item.id===itemId);return t.lines?.[index]?.total??chartLineAmount(Number(proposal.data.items?.[index]?.quantity||0),Number(proposal.data.items?.[index]?.unitPrice||0));};
 const proposalStatusLabel=row=>({draft:'Rascunho',presented:'Apresentado',approved:'Aprovado',contracted:'Contratada',cancelled:'Cancelado',planned:'Planejado',in_progress:'Em andamento',completed:'Concluído'}[row.data?.status||'']||row.data?.status||'—');
 const PLAN_STAGES=[['avaliacao','Avaliação'],['proposta','Proposta'],['contratacao','Contratado'],['execucao','Fazendo'],['concluido','Concluído']];
 const MOVEMENT_LABELS={transfer:'Passar para outra paciente','convert-credit':'Virar crédito',replace:'Trocar tratamento','cancel-balance':'Cancelar o que falta','cancel-refund':'Cancelar e devolver',suspend:'Pausar',reactivate:'Voltar a valer'};
 function planSummary(plan){
  const items=(plan?.data.items||[]).map(item=>({...item,unit:planItemUnit(item)}));
  const proposals=planProposals(plan),controls=contractControls(),movements=movementRows();
  const proposalItems=new Map();
  for(const proposal of proposals)for(const item of proposal.data.items||[])proposalItems.set(item.id,{proposal,item});
  const controlByTarget=new Map(controls.map(row=>[row.targetId,row]));
  const contractEntryById=new Map(entries('contract').map(row=>[row.id,row]));
  const rows=items.map(planItem=>{
   let contracted=0,performed=0,contractedValue=0;const contractIds=new Set(),proposalItemIds=[];
   for(const [proposalItemId,{item}] of proposalItems){
    if(item.planItemId!==planItem.id||!item.contractId)continue;
    proposalItemIds.push(proposalItemId);contractIds.add(item.contractId);
    contracted+=Number(item.quantity)||0;contractedValue+=chartLineAmount(Number(item.quantity)||0,Number(item.unitPrice)||0);
    const control=controlByTarget.get(item.contractId);
    if(control){
     const isSingle=contractEntryById.get(item.contractId)?.data?.terms?.type==='single';
     const controlItem=isSingle?control.items[0]:control.items.find(row=>row.id===proposalItemId);
     performed+=Number(controlItem?.used)||0;
    }
   }
   let movedOut=0,movedLabel='';
   for(const movement of movements){
    if(!proposalItemIds.includes(movement.data.itemId))continue;
    if(!['convert-credit','cancel-balance','cancel-refund','replace','transfer'].includes(movement.data.movementType))continue;
    movedOut+=Number(movement.data.quantity)||0;
    movedLabel={ 'convert-credit':'Virou crédito','cancel-balance':'Restante cancelado','cancel-refund':'Cancelado e devolvido',replace:'Trocado',transfer:'Transferido'}[movement.data.movementType]||'Mudou';
   }
   const planned=Number(planItem.quantity)||0,toPerform=Math.max(0,contracted-performed-movedOut),toContract=Math.max(0,planned-contracted);
   const suspended=[...contractIds].some(id=>contractSuspended(id));
   let status='planejado';
   if(contracted===0)status='planejado';
   else if(suspended)status='suspenso';
   else if(toPerform===0&&performed>0)status=movedOut>0?'movido':'concluido';
   else if(toPerform===0&&movedOut>0)status='movido';
   else if(performed>0)status='parcial';
   else status='contratado';
   const unitPrice=Number(planItem.unitPrice)||0;return {id:planItem.id,name:planItem.name,region:planItem.region||'',unit:planItem.unit,procedureKey:planItem.procedureKey,isPackage:isPackageItem(planItem),sessions:isPackageItem(planItem)?(Number(planItem.pricing?.sessions)||Number(planItem.quantity)||0):0,planned,contracted,performed,movedOut,toPerform,toContract,unitPrice,plannedValue:chartLineAmount(planned,unitPrice),contractedValue,remainingValue:chartLineAmount(toContract,unitPrice),contractIds:[...contractIds],proposalItemIds,status,movedLabel};
  });
  const totalsByUnit=new Map();
  for(const row of rows){const t=totalsByUnit.get(row.unit)||{unit:row.unit,planned:0,contracted:0,performed:0,toPerform:0,toContract:0};for(const key of ['planned','contracted','performed','toPerform','toContract'])t[key]+=row[key];totalsByUnit.set(row.unit,t);}
  return {rows,totals:[...totalsByUnit.values()],proposals,controls};
 }
 function planStage(plan,summary){
  if(plan?.data.draft)return {id:'rascunho',label:'Rascunho',index:0};
  const anyContracted=summary.rows.some(row=>row.contracted>0),anyPerformed=summary.rows.some(row=>row.performed>0);
  const allDone=summary.rows.length>0&&summary.rows.every(row=>row.toPerform===0&&row.toContract===0);
  if(allDone)return {id:'concluido',label:'Concluído',index:4};
  if(anyPerformed)return {id:'execucao',label:'Fazendo',index:3};
  if(anyContracted)return {id:'contratacao',label:'Contratado',index:2};
  if(summary.proposals.length)return {id:'proposta',label:'Proposta',index:1};
  return {id:'avaliacao',label:'Avaliação',index:0};
 }
 const stageStepper=stage=>`<ol class="planning-stages">${PLAN_STAGES.map(([,label],index)=>`<li class="${index<stage.index?'done':index===stage.index?'current':''}"><span>${index+1}</span>${label}</li>`).join('')}</ol>`;
 const planItemStatusLabel=row=>({planejado:'Ainda não contratado',contratado:'Contratado, falta fazer',parcial:'Feito em parte',concluido:'Feito',movido:row.movedLabel||'Mudou',suspenso:'Pausado'}[row.status]||row.status);
 // Geane 30/12: sem barra de cima (redundante); só a barra de baixo
 // Novo/Editar/Negociar/Consultar histórico/Consultar propostas salvas.
 const planningNav=active=>'';
 const planningBack=(label='Voltar')=>`<div class="chart-row-actions"><button type="button" class="btn secondary" data-chart-planning-view="landing">${B.icon('arrow')}${label}</button></div>`;
 const isPackageItem=item=>{const type=item?.catalogType||item?.pricing?.catalogType;return type==='annual-club'||type==='combo'||type==='package'||Boolean(item?.pricing?.isCombo);};
 function planTable(summary){
  // Geane 30/12 18:23: no planejamento ela vê o contratado parcial
  // (ex.: planejou 10 mL, contratou 7, faltam 3). Quantidade é interna
  // da Geane; para a paciente continua sem mL/sessões/unidades.
  // O que falta é o orçamento em aberto, para vender depois.
  const qty=(value,unit)=>value>0?qtyText(value,unit):'—';
  const moneyOrDash=value=>value>0?money(value):'—';
  const totalPlanned=summary.rows.reduce((sum,row)=>sum+row.plannedValue,0);
  const totalContracted=summary.rows.reduce((sum,row)=>sum+row.contractedValue,0);
  const totalRemaining=summary.rows.reduce((sum,row)=>sum+row.remainingValue,0);
  return `<div class="planning-table-wrap"><table class="planning-table plan-partial-table"><thead><tr><th>Procedimento e região</th><th>Planejado</th><th>Já contratado</th><th>Falta contratar</th><th>Situação</th></tr></thead><tbody>${summary.rows.map(row=>`<tr><td><strong>${esc(row.name)}</strong>${row.region?`<br><span class="rel-muted">${esc(row.region)}</span>`:''}${row.isPackage?`<br><span class="rel-muted">${esc(row.performed)} de ${esc(row.sessions||row.planned)} sessões feitas</span>`:''}</td><td>${qty(row.planned,row.unit)}<br><span class="rel-muted">${moneyOrDash(row.plannedValue)}</span></td><td>${qty(row.contracted,row.unit)}<br><span class="rel-muted">${moneyOrDash(row.contractedValue)}</span></td><td>${row.toContract>0?`<strong>${qty(row.toContract,row.unit)}</strong><br><span class="rel-muted">${moneyOrDash(row.remainingValue)}</span>`:'Nada, fechou tudo'}</td><td>${status(row.status==='concluido'?'completed':row.status==='planejado'?'pending':row.status==='suspenso'?'cancelled':'in_progress',planItemStatusLabel(row))}</td></tr>`).join('')||`<tr><td colspan="5">${empty('Nenhum procedimento neste planejamento.')}</td></tr>`}</tbody>${summary.rows.length?`<tfoot><tr><td><strong>Total</strong></td><td><strong>${money(totalPlanned)}</strong></td><td><strong>${money(totalContracted)}</strong></td><td><strong>${money(totalRemaining)}</strong></td><td></td></tr></tfoot>`:''}</table></div>`;
 }

 // Resumo fixo planejado x contratado (Geane, 30/12/2026): aparece em
 // Editar, Negociar, Personalizar e Escolher procedimentos, incluindo
 // item planejado fora da proposta. "Nesta proposta" conta só o que
 // ainda vai contratar; restante = planejado - já contratado - nesta.
 function planCompareRows({proposal=null,plan=null,items=null,selectedIds=null}={}){
  const thePlan=plan||(proposal?.data.planId?entry(proposal.data.planId):null);
  const current=items||proposal?.data.items||[];
  const summary=thePlan?planSummary(thePlan):null;
  const rows=new Map();
  for(const row of summary?.rows||[])rows.set(row.id,{key:row.id,name:row.name,region:row.region,unit:row.unit,planned:row.planned,inProposal:0,contracted:row.contracted,isPackage:row.isPackage,sessions:row.sessions});
  for(const item of current){
   const key=item.planItemId||item.id;
   if(!rows.has(key))rows.set(key,{key,name:item.name,region:item.region||'',unit:planItemUnit(item),planned:0,inProposal:0,contracted:0,extra:true,isPackage:isPackageItem(item),sessions:isPackageItem(item)?(Number(item.pricing?.sessions)||Number(item.quantity)||0):0});
   const row=rows.get(key),qty=Number(item.quantity)||0;
   const selected=selectedIds?selectedIds.includes(item.id):item.selected!==false;
   if(item.contractId||item.status==='performed'){if(row.extra)row.contracted+=qty;}
   else if(selected)row.inProposal+=qty;
   if(row.extra)row.planned=row.contracted+row.inProposal+(selected?0:qty);
  }
  return [...rows.values()].map(row=>({...row,remaining:Math.max(0,row.planned-row.contracted-row.inProposal)}));
 }
 function planCompareHtml(options={}){
  const rows=planCompareRows(options);if(!rows.length)return '';
  const label=options.selectedLabel||'Nesta proposta';
  const state=row=>row.contracted>0&&row.inProposal===0?'Já contratado':row.inProposal>0?label:'Fora desta proposta';
  return `<div class="plan-compare" data-plan-compare><h4>O que está nesta proposta</h4><div class="planning-table-wrap"><table class="planning-table plan-compare-table"><thead><tr><th>Procedimento</th><th>Situação</th><th>Controle</th></tr></thead><tbody>${rows.map(row=>`<tr data-compare-key="${esc(row.key)}"><td><strong>${esc(row.name)}</strong>${row.region?`<br><span class="rel-muted">${esc(row.region)}</span>`:''}</td><td>${esc(state(row))}</td><td>${row.isPackage?esc(row.sessions)+' sessões definidas':'Registrar no atendimento'}</td></tr>`).join('')}</tbody></table></div></div>`;
 }
 function planningLanding(){
  const plan=viewPlan(),credits=availableCredits(),contracts=contractControls().filter(row=>row.targetType==='contract');
  const nav=planningNav('landing');
  if(!plan)return nav+section('Planejamento',button('Novo planejamento','data-chart-planning-view="new"',true),empty('Nenhum planejamento ainda. Crie o primeiro a partir da avaliação da paciente.'))+(entries('planning').some(isSimplePlanning)?simplePlanningPanel():'');
  const summary=planSummary(plan),stage=planStage(plan,summary),d=plan.data;
  const objectives=(d.objectives||[]).filter(Boolean);
  return nav+section('Planejamento atual',`<div class="chart-row-actions planning-actions">${button('Novo planejamento','data-chart-planning-view="new"',true)}${button('Editar planejamento',`data-chart-planning-view="new" data-plan-id="${esc(plan.id)}"`)}${button('Negociar proposta',`data-chart-planning-view="negotiate" data-plan-id="${esc(plan.id)}"`,true)}${button('Consultar histórico','data-chart-planning-view="history"')}${button('Consultar propostas salvas','data-chart-planning-view="proposals"')}</div>`,
   `<article class="planning-current"><header class="chart-record-header"><div><h4>${esc(d.title)}</h4><p>${d.draft?'Rascunho · ':''}Planejamento de ${plan.created_at?fmt(String(plan.created_at).slice(0,10)):'data a conferir'}${d.scheduledOn?' · Previsto para '+fmt(d.scheduledOn):''}${d.classification?' · '+esc(d.classification):''}${d.sourcePlanId?' · Nova versão de um planejamento anterior':''}</p></div>${status(stage.id==='concluido'?'completed':stage.id==='rascunho'?'pending':'in_progress',stage.label)}</header>${stageStepper(stage)}${d.complaint?`<p><strong>O que incomoda:</strong> ${esc(d.complaint)}</p>`:''}${objectives.length?`<p><strong>O que queremos melhorar:</strong></p><ul>${objectives.map(objective=>`<li>${esc(objective)}</li>`).join('')}</ul>`:''}${d.notes?`<p class="rel-preserved-notes">${esc(d.notes)}</p>`:''}${(()=>{const remaining=summary.rows.reduce((sum,row)=>sum+row.remainingValue,0),contracted=summary.rows.reduce((sum,row)=>sum+row.contractedValue,0),planned=summary.rows.reduce((sum,row)=>sum+row.plannedValue,0);return `<div class="chart-totals plan-partial-totals"><div><span>Planejado</span><strong>${money(planned)}</strong></div><div><span>Já contratado</span><strong>${money(contracted)}</strong></div><div><span>Falta contratar · orçamento em aberto</span><strong>${money(remaining)}</strong></div></div>${remaining>0?`<div class="chart-row-actions">${button('Vender o que falta',`data-chart-planning-view="negotiate" data-plan-id="${esc(plan.id)}" data-remaining="1"`,true)}</div>`:'<p class="rel-muted">Fechou tudo deste planejamento.</p>'}`;})()}${planTable(summary)}</article>`)
  +section('Já contratado',credits.length?button('Ver créditos','data-chart-planning-view="credits"'):button('Créditos da paciente','data-chart-planning-view="credits"'),contracts.length?contracts.map(row=>{const suspended=contractSuspended(row.targetId);return `<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(row.title)}</h4><p>Contratado em ${row.purchaseOn?fmt(row.purchaseOn):'data a conferir'}${suspended?' · Pausado em '+fmt(suspended.data.recordedOn):''}</p></div><div class="chart-record-actions">${button('Ver o que foi contratado',`data-chart-planning-view="manage" data-contract-id="${esc(row.targetId)}"`,true)}</div></header><div class="chart-totals"><div><span>Valor contratado</span><strong>${controlMoney(row.total)}</strong></div><div><span>Pago pela paciente</span><strong>${controlMoney(row.paid)}</strong></div><div><span>Saldo da paciente</span><strong>${controlMoney(row.balance)}</strong></div><div><span>Sessões realizadas</span><strong>${row.used}${row.count==null?'':' de '+row.count}</strong></div></div></article>`;}).join(''):empty('Nada contratado ainda. Só vira contratado depois que você confirma na proposta.'))
  +(credits.length?section('Créditos da paciente',button('Ver créditos','data-chart-planning-view="credits"'),`<p>Créditos disponíveis: <strong>${money(credits.reduce((sum,credit)=>sum+Number(credit.available||0),0))}</strong> em ${credits.length} ${credits.length===1?'crédito':'créditos'}. Usar crédito não é dinheiro novo entrando.</p>`):'')
  +(entries('planning').some(isSimplePlanning)?simplePlanningPanel():'');
 }
 function planEditHistoryHtml(plan){
  const edits=Array.isArray(plan.data.editHistory)?plan.data.editHistory:[];
  if(!edits.length)return '<p class="rel-muted">Nenhuma edição registrada ainda. Quando você editar e salvar, fica registrado aqui.</p>';
  return `<div class="plan-edit-history"><h5>Edições registradas</h5><ul>${[...edits].reverse().map(edit=>`<li><strong>${edit.editedOn?fmt(edit.editedOn):'Sem data'}</strong>${edit.summary?' · '+esc(edit.summary):''}</li>`).join('')}</ul></div>`;
 }
 function planProposalPdfHtml(plan){
  // Geane 30/12: é 1 planejamento só; o resto são orçamentos dele.
  // Lista organizada do mais recente para o mais antigo, sem repetir
  // o título como se fossem vários planejamentos e sem somar valores.
  const proposals=[...planProposals(plan)].sort((a,b)=>String(b.created_at||b.data.presentedOn||'').localeCompare(String(a.created_at||a.data.presentedOn||'')));
  if(!proposals.length)return '<p class="rel-muted">Nenhum orçamento deste planejamento ainda.</p>';
  return `<div class="plan-proposal-pdfs"><h5>Orçamentos deste planejamento (${proposals.length})</h5><p class="rel-muted">É 1 planejamento só. Os orçamentos abaixo são opções do mesmo planejamento — os valores não somam. Vale o mais recente.</p><ul class="fin-list">${proposals.map((proposal,index)=>`<li><strong>Orçamento ${proposals.length-index}${index===0?' · mais recente':''}</strong> · ${proposal.data.presentedOn?'apresentado em '+fmt(proposal.data.presentedOn):'ainda não apresentado'} · ${esc(proposalStatusLabel(proposal))} · ${money(proposalTotals(proposal).total)} ${button('Baixar PDF','data-chart-print-proposal="'+esc(proposal.id)+'"')}</li>`).join('')}</ul></div>`;
 }
 function planningHistoryView(){
  const plans=[...planRows()].sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
  return planningNav('history')+planningBack()+section('Histórico',button('Novo planejamento','data-chart-planning-view="new"',true),plans.map(plan=>{const summary=planSummary(plan),stage=planStage(plan,summary),d=plan.data,previous=d.sourcePlanId?entry(d.sourcePlanId):null;return `<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(d.title)}</h4><p>${d.draft?'Rascunho · ':''}${plan.created_at?fmt(String(plan.created_at).slice(0,10)):'Sem data'}${previous?' · Nova versão de “'+esc(previous.data.title)+'”':''}${d.scheduledOn?' · Previsto para '+fmt(d.scheduledOn):''}</p></div><div class="chart-record-actions">${button('Abrir',`data-chart-planning-view="landing" data-plan-id="${esc(plan.id)}"`)}${button('Editar',`data-chart-planning-view="new" data-plan-id="${esc(plan.id)}"`)}${button('Negociar proposta',`data-chart-planning-view="negotiate" data-plan-id="${esc(plan.id)}"`,true)}<button type="button" class="rel-link chart-danger" data-chart-delete-planning="${esc(plan.id)}">Excluir</button>${status(stage.id==='concluido'?'completed':stage.id==='rascunho'?'pending':'in_progress',stage.label)}</div></header>${planTable(summary)}${d.notes?`<p class="rel-preserved-notes">${esc(d.notes)}</p>`:''}${planEditHistoryHtml(plan)}${planProposalPdfHtml(plan)}</article>`;}).join('')||empty('Nenhum planejamento registrado.'))
  +simplePlanningPanel();
 }
 function planningProposalsView(){
  const rows=[...proposalRows()].sort((a,b)=>String(a.data.planId||a.id).localeCompare(String(b.data.planId||b.id))||String(b.created_at||'').localeCompare(String(a.created_at||'')));
  const budgetsByPlan=new Map();for(const row of rows){const key=row.data.planId||row.id;budgetsByPlan.set(key,(budgetsByPlan.get(key)||0)+1);}
  return planningNav('proposals')+planningBack()+section('Orçamentos salvos',button('Nova proposta','data-chart-planning-view="negotiate"',true),([...budgetsByPlan.values()].some(count=>count>1)?'<p class="rel-muted">Orçamentos do mesmo planejamento são opções do mesmo plano — os valores não somam. Vale o mais recente de cada planejamento.</p>':'')+rows.map(row=>{const d=row.data,t=proposalTotals(row),items=d.items||[],plan=d.planId?entry(d.planId):null,available=items.filter(item=>!item.contractId&&!item.procedureId&&!['performed','completed','cancelled'].includes(item.status));return `<article class="chart-budget chart-proposal-card" data-chart-proposal-record="${esc(row.id)}"><header class="chart-record-header"><div><h4>${esc(d.title||'Orçamento e plano')}</h4><p>${d.presentedOn?'Apresentada em '+fmt(d.presentedOn):'Ainda não apresentada'}${plan?' · Do planejamento “'+esc(plan.data.title)+'”':''} · ${items.length} ${items.length===1?'item':'itens'}${d.patientBudget!=null?' · Quanto a paciente pode gastar: '+money(d.patientBudget):''}</p></div><div class="chart-record-actions"><button type="button" class="rel-link chart-edit" data-chart-budget="${esc(row.id)}">Editar</button><button type="button" class="rel-link chart-danger" data-chart-delete-budget="${esc(row.id)}">Excluir</button><span class="chart-status ${esc(d.status||'draft')}">${esc(proposalStatusLabel(row))}</span></div></header><div class="chart-proposal-overview"><p>${items.slice(0,3).map(item=>esc(item.name)).join(' · ')}${items.length>3?' · +'+(items.length-3)+' itens':''}</p><strong>Total ${money(t.total)}</strong></div><details class="chart-card-details"><summary>Ver itens e valores</summary><div>${items.map((item,index)=>{const line=t.lines?.[index],contracted=Boolean(item.contractId);return `<div class="chart-budget-line chart-proposal-item"><div><strong>${esc(item.name)}</strong><p>${isPackageItem(item)?esc(item.pricing?.sessions||item.quantity)+' sessões definidas · ':''}${line?.discount?'Desconto '+money(line.discount):''}${item.planItemId?' · Do planejamento':''}</p></div><strong>${money(line?.total??chartLineAmount(Number(item.quantity),Number(item.unitPrice)))}</strong><div>${contracted?`<span class="chart-status contracted">Contratado</span> <button type="button" class="rel-link" data-chart-planning-view="manage" data-contract-id="${esc(item.contractId)}">Ver o que foi contratado</button>`:item.status==='performed'?'<span class="chart-status completed">Realizado</span>':d.status==='cancelled'?'':`<button type="button" class="btn secondary" data-chart-proposal-contract="${esc(row.id)}" data-item-id="${esc(item.id)}">Contratar</button>`}</div></div>`;}).join('')}<p class="chart-proposal-condition">Subtotal ${money(t.subtotal)} · Desconto ${money(t.discount)}${d.paymentMethod?' · '+esc(d.paymentMethod):''}${Number(d.installments)>1?' · '+Number(d.installments)+' parcelas':''}${Number(d.downPayment)>0?' · Entrada '+money(d.downPayment):''}</p>${d.notes?`<p class="rel-preserved-notes">${esc(d.notes)}</p>`:''}</div></details><div class="chart-row-actions">${available.length&&d.status!=='cancelled'?button('Contratar','data-chart-planning-view="review" data-proposal-id="'+esc(row.id)+'"',true):''}${button('Negociar','data-chart-planning-view="negotiate" data-proposal-id="'+esc(row.id)+'"',true)}${button('Ajustar proposta','data-chart-planning-view="customize" data-proposal-id="'+esc(row.id)+'"')}${button('Enviar pelo WhatsApp','data-chart-whatsapp-proposal="'+esc(row.id)+'"')}${button('Baixar PDF','data-chart-print-proposal="'+esc(row.id)+'"')}${available.length>1?button('Escolher procedimentos','data-chart-proposal-group="'+esc(row.id)+'"'):''}</div></article>`;}).join('')||empty('Nenhuma proposta salva ainda. Crie a partir do planejamento.'));
 }
 function setPlanningView(dataset){
  const mode=dataset.chartPlanningView;
  if(mode==='landing'){planningView={mode:'landing'};}
  else if(mode==='new'&&!dataset.planId){planningView={mode:'new',planId:null,proposalId:null,contractId:null,draft:null};}
  else if(mode==='movement'&&dataset.movementType){
    const contractId=dataset.contractId||planningView.contractId||null;
    const keepDraft=planningView.draft&&planningView.draft.targetId===contractId&&planningView.draft.movementType===dataset.movementType?planningView.draft:null;
    planningView={mode:'movement',contractId,movementType:dataset.movementType,planId:planningView.planId||null,proposalId:planningView.proposalId||null,draft:keepDraft};
  }
  else{planningView={mode,planId:dataset.planId||planningView.planId||null,proposalId:dataset.proposalId||planningView.proposalId||null,contractId:dataset.contractId||planningView.contractId||null,movementType:dataset.movementType||null,creditId:dataset.creditId||planningView.creditId||null,remainingOnly:dataset.remaining==='1',draft:planningView.draft||null};}
  B.setTab('planejamento');
 }
 function readNewPlanItems(form,controllers){
  const plan=entry(planningView.planId);
  return [...form.querySelectorAll('.planning-new-line')].map(block=>{
    const line=block.querySelector('[data-offer-line]');
    const read=controllers.get(line)?.read()||{};
    const old=(plan?.data.items||[]).find(item=>item.id===line.dataset.itemId)||{};
    const unit=block.querySelector('[name="itemUnit"]').value;
    const region=block.querySelector('[name="itemRegion"]').value.trim();
    const priority=block.querySelector('[name="itemPriority"]').value;
    return {...old,...read,id:line.dataset.itemId||read.id||uuid(),unit,region:region||undefined,priority,status:old.status||'planned'};
  });
 }
 function planEditSummary(oldData,newData){
  const parts=[];
  if((oldData.title||'')!==(newData.title||''))parts.push('mudou o nome para “'+newData.title+'”');
  if((oldData.complaint||'')!==(newData.complaint||''))parts.push('mudou o que incomoda');
  if(JSON.stringify(oldData.objectives||[])!==JSON.stringify(newData.objectives||[]))parts.push('mudou o que queremos melhorar');
  const oldNames=(oldData.items||[]).map(item=>item.name).filter(Boolean),newNames=(newData.items||[]).map(item=>item.name).filter(Boolean);
  const added=newNames.filter(name=>!oldNames.includes(name)),removed=oldNames.filter(name=>!newNames.includes(name));
  if(added.length)parts.push('entrou: '+added.join(', '));
  if(removed.length)parts.push('saiu: '+removed.join(', '));
  if(!added.length&&!removed.length&&JSON.stringify(oldData.items||[])!==JSON.stringify(newData.items||[]))parts.push('mudou itens ou valores');
  if(Number(oldData.discountValue||0)!==Number(newData.discountValue||0)||(oldData.discountType||'')!==(newData.discountType||''))parts.push('mudou o desconto');
  if((oldData.paymentMethod||'')!==(newData.paymentMethod||'')||Number(oldData.installments||1)!==Number(newData.installments||1))parts.push('mudou o pagamento');
  if((oldData.notes||'')!==(newData.notes||''))parts.push('mudou as observações');
  return (parts.length?parts.join('; '):'salvou sem mudar o conteúdo').slice(0,500);
 }
 function bindNewPlanForm(form){
  const O=globalThis.GeaneOfferEditorUI,box=form.querySelector('#chart-planning-new-items');
  const controllers=new Map();
  const sync=()=>{
    try{
      const items=readNewPlanItems(form,controllers);
      const t=O.totals({items,discountType:form.elements.discountType.value,discountValue:Number(form.elements.discountValue.value||0)});
      form.querySelector('[data-planning-new-subtotal]').textContent=money(t.subtotal);
      form.querySelector('[data-planning-new-discount]').textContent=money(t.discount);
      form.querySelector('[data-planning-new-total]').textContent=money(t.total);
    }catch{for(const key of ['subtotal','discount','total'])form.querySelector('[data-planning-new-'+key+']').textContent='—';}
  };
  const bindLineBlock=block=>{
    const line=block.querySelector('[data-offer-line]');
    if(!line)return;
    controllers.set(line,O.bindLine(line,{api:B.api,prices:true,onChange:sync}));
  };
  [...box.children].forEach(bindLineBlock);
  form.querySelector('[data-planning-new-add]').addEventListener('click',()=>{
    if(box.children.length>=60)return;
    const holder=document.createElement('div');
    holder.innerHTML=`<div class="planning-new-line" data-item-id="">${O.renderLine({},{prices:true})}<div class="chart-form-grid planning-new-extras">${field('Unidade *',`<select name="itemUnit" required>${PLAN_ITEM_UNITS.map(unit=>`<option value="${unit}">${unit}</option>`).join('')}</select>`)}${field('Região tratada',input('itemRegion','','text','maxlength="240" placeholder="Ex.: Terço inferior"'))}${field('Prioridade',`<select name="itemPriority">${PLAN_ITEM_PRIORITIES.map(([value,label])=>`<option value="${value}" ${value==='média'?'selected':''}>${label}</option>`).join('')}</select>`)}</div><button type="button" class="rel-link chart-danger" data-planning-new-remove>Remover procedimento</button></div>`;
    const block=holder.firstElementChild;box.append(block);bindLineBlock(block);sync();
  });
  box.addEventListener('click',event=>{
    const remove=event.target.closest('[data-planning-new-remove]');
    if(remove&&box.children.length>1){const block=remove.closest('.planning-new-line');controllers.delete(block.querySelector('[data-offer-line]'));block.remove();sync();}
  });
  form.addEventListener('input',sync);form.addEventListener('change',sync);sync();
  form.onsubmit=async event=>{
    event.preventDefault();
    if(form.dataset.saving)return;
    if(!form.reportValidity())return;
    form.dataset.saving='1';form.querySelectorAll('button[type="submit"]').forEach(b=>{b.disabled=true;});
    const error=form.querySelector('[data-planning-form-error]');error.textContent='Salvando…';
    try{
      const submitMode=event.submitter?.value||'draft';
      const items=readNewPlanItems(form,controllers);
      if(!items.length)throw Error('Adicione pelo menos um procedimento ao planejamento.');
      const f=new FormData(form);
      const row=entry(planningView.planId);
      const objectives=String(f.get('objectives')||'').split('\n').map(line=>line.trim()).filter(Boolean);
      const data={mode:'procedure-plan',title:String(f.get('title')).trim(),complaint:String(f.get('complaint')||'').trim()||undefined,objectives:objectives.length?objectives:undefined,classification:String(f.get('classification')||'').trim()||undefined,scheduledOn:f.get('scheduledOn')||null,status:f.get('status'),notes:String(f.get('notes')||''),items,discountType:f.get('discountType'),discountValue:Number(f.get('discountValue')||0),downPayment:Number(f.get('downPayment')||0),installments:Number(f.get('installments')||1),paymentMethod:String(f.get('paymentMethod')||''),draft:submitMode==='draft',...(row?.data.sourcePlanId?{sourcePlanId:row.data.sourcePlanId}:!row&&currentPlan()?{sourcePlanId:currentPlan().id}:{})};
      if(row)data.editHistory=[...(Array.isArray(row.data.editHistory)?row.data.editHistory:[]),{editedOn:today(),summary:planEditSummary(row.data,data)}].slice(-50);
      const result=await savePlanningView('patient-chart-save',planningRequest(row,'planning',data),submitMode==='draft'?'Rascunho do planejamento salvo.':'Planejamento salvo.');
      const savedId=result?.result?.id||row?.id;
      if(submitMode==='proposal'){planningView={mode:'negotiate',planId:savedId};B.setTab('planejamento');}
      else{planningView={mode:'landing',planId:savedId};B.setTab('planejamento');}
    }catch(err){error.textContent=err.message;error.scrollIntoView?.({block:'nearest'});}finally{delete form.dataset.saving;}
  };
 }
 function bindNegotiateForm(form){
  const O=globalThis.GeaneOfferEditorUI;
  const proposal=entry(planningView.proposalId),plan=proposal?entry(proposal.data.planId):(entry(planningView.planId)||currentPlan());
  const frozen=Boolean(proposal&&(proposal.data.items||[]).some(item=>item.contractId||item.status==='performed'));
  let sourceItems=proposal?(proposal.data.items||[]):(plan?.data.items||[]);
  if(!proposal&&plan&&planningView.remainingOnly){const summary=planSummary(plan);sourceItems=(plan.data.items||[]).map(item=>{const row=summary.rows.find(r=>r.id===item.id);return {...item,planItemId:item.id,quantity:row?row.toContract:0};}).filter(item=>item.quantity>0);}
  const readLines=()=>[...form.querySelectorAll('.planning-neg-line')].map(line=>{
    const check=line.querySelector('[name="selected"]');
    return {id:line.dataset.itemId,planItemId:line.dataset.planItemId,procedureKey:line.dataset.procedureKey,maxQuantity:Number(line.dataset.maxQuantity||0),quantity:Number(line.querySelector('[name="quantity"]').value||0),unitPrice:Number(line.querySelector('[name="unitPrice"]').value||0),selected:check.disabled||check.checked,locked:check.disabled,line};
  });
  const readCredits=()=>[...form.querySelectorAll('[name="credit"]')].filter(check=>check.checked).reduce((sum,check)=>{
    const amountInput=form.querySelector(`[data-credit-for="${check.value}"]`);
    return sum+Math.min(Number(amountInput?.value||0),Number(check.dataset.creditAvailable||0));
  },0);
  const sync=()=>{
    try{
      const lines=readLines().filter(row=>row.selected&&row.quantity>0&&row.unitPrice>=0);
      const items=lines.map(row=>({id:row.id,quantity:row.quantity,unitPrice:row.unitPrice}));
      const t=O.totals({items,discountType:form.elements.discountType.value,discountValue:Number(form.elements.discountValue.value||0)});
      for(const row of readLines()){
        const totalEl=row.line.querySelector('[data-line-total]');
        if(totalEl)totalEl.textContent=money(row.selected?chartLineAmount(row.quantity,row.unitPrice):0);
      }
      const compareBox=form.querySelector('[data-neg-compare]');
      if(compareBox)compareBox.innerHTML=planCompareHtml({proposal,plan,items:readLines().map(row=>{const source=sourceItems.find(item=>item.id===row.id)||{};return {...source,id:row.id,planItemId:row.planItemId,quantity:row.quantity,selected:row.selected};})});
      const credits=readCredits(),down=Number(form.elements.downPayment.value||0),remaining=Math.max(0,t.total-down-credits),count=Math.max(1,Number(form.elements.installments.value||1));
      form.querySelector('[data-neg-subtotal]').textContent=money(t.subtotal);
      form.querySelector('[data-neg-discount]').textContent=money(t.discount);
      form.querySelector('[data-neg-credits]').textContent=money(credits);
      form.querySelector('[data-neg-down]').textContent=money(down);
      form.querySelector('[data-neg-total]').textContent=money(t.total);
      form.querySelector('[data-neg-installment]').textContent=money(remaining/count);
    }catch{for(const key of ['subtotal','discount','credits','down','total','installment'])form.querySelector('[data-neg-'+key+']').textContent='—';}
  };
  form.addEventListener('input',sync);form.addEventListener('change',sync);sync();
  form.onsubmit=async event=>{
    event.preventDefault();
    if(form.dataset.saving)return;
    if(!form.reportValidity())return;
    // Apresentar proposta: abre a guia JÁ no clique, antes de qualquer
    // espera/salvamento, senão o navegador bloqueia e a guia não aparece.
    let pdfWin=null;
    if((event.submitter?.value||'')==='presented'){pdfWin=window.open('','_blank');if(pdfWin){pdfWin.document.open();pdfWin.document.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Proposta - Geane Lelis Estética Avançada</title><link rel="stylesheet" href="/patient-chart.css"></head><body class="planning-doc-page"><div class="planning-doc-wait"><p class="planning-doc-brand">Geane Lelis · Estética Avançada</p><h2>Gerando a proposta…</h2><p>Um instante, já aparece aqui o orçamento pronto para baixar.</p></div></body></html>');pdfWin.document.close();pdfWin.focus();}else{B.toast('Permita abrir nova guia para ver a proposta.');}}
    form.dataset.saving='1';form.querySelectorAll('button[type="submit"]').forEach(b=>{b.disabled=true;});
    const error=form.querySelector('[data-planning-form-error]');error.textContent='Salvando…';
    try{
      const submitMode=event.submitter?.value||'draft';
      const f=new FormData(form);
      const lines=readLines();
      let selected=lines.filter(row=>row.selected&&row.quantity>0);
      if(proposal&&frozen)selected=selected.filter(row=>!row.locked);
      if(!selected.length)throw Error('Selecione pelo menos um procedimento para a proposta.');
      const items=selected.map(row=>{
        const source=proposal?(proposal.data.items||[]).find(item=>item.id===row.id):(plan?.data.items||[]).find(item=>item.id===row.planItemId);
        const isNew=!proposal||frozen;
        return {...(source||{}),id:isNew?uuid():row.id,planItemId:row.planItemId,procedureKey:row.procedureKey,quantity:row.quantity,unitPrice:row.unitPrice,status:'pending'};
      });
      const creditsUsed=[...form.querySelectorAll('[name="credit"]')].filter(check=>check.checked).map(check=>{
        const amountInput=form.querySelector(`[data-credit-for="${check.value}"]`);
        const amount=Math.min(Number(amountInput?.value||0),Number(check.dataset.creditAvailable||0));
        return amount>0?{creditId:check.value,amount}:null;
      }).filter(Boolean);
      const data={mode:'proposal',title:String(f.get('title')).trim(),planId:plan?.id||proposal?.data.planId||undefined,patientBudget:f.get('patientBudget')===''?undefined:Number(f.get('patientBudget')),items,discountType:f.get('discountType'),discountValue:Number(f.get('discountValue')||0),paymentMethod:(()=>{const m=String(f.get('paymentMethod')||''),b=String(f.get('paymentBank')||'');return b&&!m.toLowerCase().includes(b.toLowerCase())?m+' · '+b:m;})(),feePassThrough:f.get('feePassThrough')==='on',installments:Number(f.get('installments')||1),downPayment:Number(f.get('downPayment')||0),discountValidUntil:f.get('discountValidUntil')||null,notes:proposal?.data.notes||'',...(creditsUsed.length?{creditsUsed}:{}),...(proposal&&!frozen?{status:(submitMode==='presented'||submitMode==='contract')?'presented':'draft',presentedOn:(submitMode==='presented'||submitMode==='contract')?(proposal.data.presentedOn||today()):null,...(proposal.data.groups?{groups:proposal.data.groups}:{}),...(proposal.data.presentation?{presentation:proposal.data.presentation}:{}),...(proposal.data.partialClause?{partialClause:proposal.data.partialClause}:{}),...(proposal.data.partialMotive?{partialMotive:proposal.data.partialMotive}:{}),...(proposal.data.sentOn?{sentOn:proposal.data.sentOn}:{}),...(proposal.data.sentChannel?{sentChannel:proposal.data.sentChannel}:{}),...(proposal.data.scheduledOn?{scheduledOn:proposal.data.scheduledOn}:{}),}: {status:(submitMode==='presented'||submitMode==='contract')?'presented':'draft',presentedOn:(submitMode==='presented'||submitMode==='contract')?today():null})};
      if(submitMode==='simulation')data.title=(proposal?.data.title||plan?.data.title||'Proposta')+' (simulação)';
      const fresh=proposal?entry(proposal.id):null;
      if(fresh&&!frozen&&(fresh.data.items||[]).some(item=>item.contractId||item.status==='performed'))throw Error('Esta proposta ganhou itens contratados em outra janela. Feche e reabra o Negociar para conferir antes de salvar.');
      const row=fresh&&!frozen?fresh:(proposal&&!frozen?proposal:null);
      const message=submitMode==='contract'?'Proposta salva. Confira e confirme a contratação.':submitMode==='presented'?'Proposta pronta na nova guia, para baixar o PDF.':submitMode==='simulation'?'Simulação salva como nova proposta.':'Rascunho da proposta salvo.';
      let result;
      try{result=await savePlanningView('patient-chart-save',planningRequest(row,'budget',data),message);}
      catch(saveError){
       // Conflito transitório de serialização ("mudaram em outra
       // janela") sem mudança real: tenta uma vez de novo com a
       // versão atual, mantendo o que ela preencheu nesta tela.
       if(!/Os dados mudaram em outra janela/.test(saveError.message||''))throw saveError;
       error.textContent='Atualizando e tentando salvar de novo…';
       await load(person().id);
       const retryRow=proposal?entry(proposal.id):row;
       result=await savePlanningView('patient-chart-save',planningRequest(retryRow&&!frozen?retryRow:row,'budget',data),message);
      }
      const savedId=result?.result?.id||result?.id||row?.id;
      planningView=submitMode==='contract'&&savedId?{mode:'review',proposalId:savedId}:{mode:'proposals'};
      B.setTab('planejamento');
      if(submitMode==='presented'&&savedId)printProposalDocument(savedId,pdfWin);
    }catch(err){error.textContent=err.message;if(pdfWin&&!pdfWin.closed){pdfWin.document.open();pdfWin.document.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Proposta</title><link rel="stylesheet" href="/patient-chart.css"></head><body class="planning-doc-page"><div class="planning-doc-wait"><h2>Não deu para gerar a proposta</h2><p>Volte para a ficha, confira e tente de novo.</p></div></body></html>');pdfWin.document.close();}}finally{delete form.dataset.saving;form.querySelectorAll('button[type="submit"]').forEach(b=>{b.disabled=false;});}
  };
 }
 function bindCustomizeForm(form){
  const proposal=entry(planningView.proposalId);if(!proposal)return;
  const previewBox=document.querySelector('[data-planning-preview]');
  const waLink=document.querySelector('[data-planning-whatsapp]');
  const readGroups=()=>[...form.querySelectorAll('.planning-group')].map(block=>{
    const itemIds=[...block.querySelectorAll('[name="groupItem"]')].filter(check=>check.checked).map(check=>check.value);
    return {id:block.dataset.groupId||uuid(),name:block.querySelector('[name="groupName"]').value.trim(),description:block.querySelector('[name="groupDescription"]').value.trim(),itemIds};
  });
  const readPresentation=()=>({commercialTitle:form.elements.commercialTitle.value.trim()||proposal.data.title,description:form.elements.description.value.trim(),objectives:form.elements.objectives.value.trim(),closingMessage:form.elements.closingMessage.value.trim(),model:form.elements.model.value.trim(),hideMl:form.elements.hideMl.checked});
  const sync=()=>{
    const groups=readGroups().filter(group=>group.name),presentation=readPresentation();
    if(previewBox)previewBox.innerHTML=proposalDocumentHTML({...proposal,data:{...proposal.data,discountValidUntil:form.elements.discountValidUntil?.value||null}},groups,presentation);
    if(waLink){
      const phone=String(person()?.phone||'').replace(/\D/g,'');
      const t=proposalTotals(proposal);
      const text=proposalWhatsAppText({...proposal,data:{...proposal.data,groups,presentation,discountValidUntil:form.elements.discountValidUntil?.value||null}});
      waLink.href=phone?`https://wa.me/55${phone}?text=${encodeURIComponent(text)}`:'#';
    }
  };
  form.addEventListener('input',sync);form.addEventListener('change',event=>{
    const check=event.target.closest('[name="groupItem"]');
    if(check?.checked){for(const other of form.querySelectorAll(`[name="groupItem"][value="${check.value}"]`))if(other!==check)other.checked=false;}
    sync();
  });
  form.querySelector('[data-planning-group-add]').addEventListener('click',()=>{
    const holder=document.createElement('div');
    const id=uuid();
    holder.innerHTML=`<fieldset class="planning-group" data-group-id="${id}"><legend>Novo grupo</legend>${field('Nome do grupo *',input('groupName','','text','required maxlength="240" placeholder="Ex.: Reestruturação facial"'))}${field('Descrição',textarea('groupDescription','',2))}<div class="planning-group-items">${(proposal.data.items||[]).map(item=>`<label class="procedure-combo-check"><input type="checkbox" name="groupItem" value="${esc(item.id)}"> ${esc(item.name)} · ${qtyText(item.quantity,planItemUnit(item))}</label>`).join('')}</div><button type="button" class="rel-link chart-danger" data-planning-group-remove>Desfazer grupo</button></fieldset>`;
    form.querySelector('#chart-planning-customize-groups').append(holder.firstElementChild);sync();
  });
  form.addEventListener('click',event=>{
    const remove=event.target.closest('[data-planning-group-remove]');
    if(remove){remove.closest('.planning-group').remove();sync();}
  });
  sync();
  form.onsubmit=async event=>{
    event.preventDefault();
    if(form.dataset.saving)return;
    if(!form.reportValidity())return;
    form.dataset.saving='1';
    const error=form.querySelector('[data-planning-form-error]');error.textContent='';
    try{
      const groups=readGroups();
      for(const group of groups){
        if(!group.name)throw Error('Dê um nome para cada grupo.');
        if(!group.itemIds.length)throw Error('Escolha pelo menos um procedimento em cada grupo.');
      }
      const presentation=readPresentation();
      const data={...proposal.data,groups,presentation,discountValidUntil:form.elements.discountValidUntil.value||null};
      await savePlanningView('patient-chart-save',planningRequest(proposal,'budget',data),'Ajustes da proposta salvos.');
      planningView={mode:'proposals'};
      B.setTab('planejamento');
    }catch(err){error.textContent=err.message;}finally{delete form.dataset.saving;}
  };
 }
 function bindReviewForm(form){
  const proposal=entry(planningView.proposalId);if(!proposal)return;
  form.onsubmit=async event=>{
    event.preventDefault();
    if(form.dataset.saving)return;
    if(!form.reportValidity())return;
    form.dataset.saving='1';
    const error=form.querySelector('[data-planning-form-error]');error.textContent='';
    try{
      const f=new FormData(form);
      const d=proposal.data;
      const updated=entry(proposal.id);
      const available=(updated.data.items||[]).filter(item=>!item.contractId&&item.status!=='performed');
      if(!available.length)throw Error('Nenhum item disponível para contratar.');
      const firstDueOn=f.get('firstDueOn')||today();
      const schedule=f.get('scheduleFirst')==='on';
      const defaults={proposal:updated,paymentMethod:updated.data.paymentMethod,firstDueOn,...(schedule&&available.length===1?{appointment:{scheduledOn:f.get('scheduledOn'),scheduledTime:f.get('scheduledTime')}}:{})};
      const t=proposalTotals(updated);
      if(available.length===1){
        const item=available[0],index=(updated.data.items||[]).indexOf(item);
        const quotedAmount=t.lines?.[index]?.total??chartLineAmount(Number(item.quantity),Number(item.unitPrice));
        contractEditor(null,{...defaults,item,quotedAmount});planningView={mode:'proposals'};
      }else{
        const groupItems=available.map(item=>({...item,quotedAmount:t.lines?.[(updated.data.items||[]).indexOf(item)]?.total??chartLineAmount(Number(item.quantity),Number(item.unitPrice))}));
        contractEditor(null,{...defaults,groupItems});planningView={mode:'proposals'};
      }
    }catch(err){error.textContent=err.message;}finally{delete form.dataset.saving;form.querySelectorAll('button[type="submit"]').forEach(b=>{b.disabled=false;});}
  };
 }
 function bindMovementForm(form){
  const control=contractControls().find(row=>row.targetId===planningView.contractId);
  if(!control)return;
  const type=planningView.movementType||'convert-credit';
  const wholeContract=['suspend','reactivate'].includes(type);
  const sync=()=>{
    if(wholeContract)return;
    const select=form.elements.itemId;
    const item=control.items.find(row=>row.id===select.value);
    const value=item?contractedItemValue(control,item):{unitValue:0,unit:'sessões'};
    const qty=Math.max(0,Number(form.elements.quantity.value||0));
    const amount=qty*value.unitValue;
    const amountEl=form.querySelector('[data-movement-amount]');
    if(amountEl)amountEl.textContent=money(amount);
    const unitEl=form.querySelector('[data-movement-unit-value]');
    if(unitEl)unitEl.textContent=money(value.unitValue);
    const creditLabel=form.querySelector('[data-movement-credit-label]');
    if(creditLabel)creditLabel.textContent=`Crédito — ${item?.name||''}`;
    const diffEl=form.querySelector('[data-movement-difference]');
    if(diffEl){const dest=Number(form.elements.destinationAmount?.value||0);diffEl.textContent=money(dest-amount);}
    const qtyInput=form.elements.quantity;
    if(item)qtyInput.max=String(item.available??Math.max(0,Number(item.quantity||0)-Number(item.used||0)));
  };
  form.addEventListener('input',sync);form.addEventListener('change',sync);
  if(type==='transfer'){
    B.api('relationship-state').then(state=>{
      const list=form.querySelector('#planning-patients');
      const patients=state?.patients||[];
      if(list)list.innerHTML=patients.map(p=>`<option value="${esc(p.name)}" data-person-id="${esc(p.id)}"></option>`).join('');
      form._planningPatients=patients;
    }).catch(()=>{});
    form.elements.destinationPersonName?.addEventListener('change',()=>{
      const match=(form._planningPatients||[]).find(p=>p.name===form.elements.destinationPersonName.value);
      if(form.elements.destinationPersonId)form.elements.destinationPersonId.value=match?.id||'';
    });
  }
  sync();
  form.onsubmit=event=>{
    event.preventDefault();
    if(!form.reportValidity())return;
    const error=form.querySelector('[data-planning-form-error]');error.textContent='';
    try{
      const f=new FormData(form);
      let draft={mode:'contract-movement',targetType:control.targetType,targetId:control.targetId,movementType:type,reason:String(f.get('reason')||'').trim(),notes:String(f.get('notes')||'').trim(),recordedOn:f.get('recordedOn')||today()};
      if(!wholeContract){
        const item=control.items.find(row=>row.id===f.get('itemId'));
        if(!item)throw Error('Escolha o procedimento contratado.');
        const value=contractedItemValue(control,item);
        const quantity=Number(f.get('quantity'));
        const available=Number(item.available??Math.max(0,Number(item.quantity||0)-Number(item.used||0)));
        if(!Number.isInteger(quantity)||quantity<1||quantity>available)throw Error('Informe a quantidade, sem passar do que falta ('+qtyText(available,value.unit)+').');
        draft={...draft,itemId:item.id,quantity,amount:Math.round(quantity*value.unitValue*100)/100,itemName:item.name,unit:value.unit};
      }else{
        draft={...draft,amount:0};
      }
      if(type==='transfer'){
        const destId=f.get('destinationPersonId');
        if(!destId)throw Error('Escolha uma paciente da lista para a transferência.');
        draft={...draft,destinationPersonId:destId,destinationPersonName:String(f.get('destinationPersonName')||'').trim()};
      }
      if(type==='replace'){
        const destAmount=Number(f.get('destinationAmount'));
        if(!String(f.get('destinationItemName')||'').trim()||!(destAmount>=0))throw Error('Informe o procedimento de destino e o valor do substituto.');
        draft={...draft,destinationItemName:String(f.get('destinationItemName')).trim(),destinationAmount:destAmount};
      }
      if(type==='cancel-balance')draft={...draft,valueTreatment:f.get('valueTreatment')};
      if(type==='cancel-refund')draft={...draft,refundStatus:f.get('refundStatus')};
      planningView={mode:'review-movement',contractId:control.targetId,draft};
      B.setTab('planejamento');
    }catch(err){error.textContent=err.message;}
  };
 }
 async function confirmMovement(){
  const draft=planningView.draft,control=contractControls().find(row=>row.targetId===planningView.contractId);
  if(!draft||!control)throw Error('Nenhuma mudança para conferir.');
  const {itemName,unit,...movement}=draft;
  if(draft.movementType==='convert-credit'){
    if(!control.ledgerId)throw Error('Esta contratação não tem parcelamento ativo para hospedar o crédito.');
    await B.api('finance-contract-credit',{id:control.ledgerId,version:control.ledgerVersion,credit:{label:`Crédito — ${draft.itemName||'saldo convertido'}`,amount:draft.amount,recordedOn:draft.recordedOn},requestId:uuid()});
  }
  await savePlanningView('patient-chart-save',planningRequest(null,'planning',movement),'Mudança registrada no histórico.');
  planningView={mode:'manage',contractId:control.targetId};
  B.setTab('planejamento');
 }
 function creditReverseEditor(ledgerId,ledgerVersion,creditId){
  if(!ledgerId||!ledgerVersion)return B.toast('Atualize a ficha para cancelar este crédito.');
  if(B.modal('Cancelar crédito?',`<form id="chart-credit-reverse-form"><p>O crédito deixa de valer. O histórico fica guardado.</p>${field('Motivo *',`<textarea name="reason" rows="3" maxlength="500" required></textarea>`)}<div class="rel-form-actions"><button class="btn primary">Confirmar</button></div></form>`)===false)return;
  const form=$('chart-credit-reverse-form');
  form.onsubmit=event=>{event.preventDefault();if(!form.reportValidity())return;B.submit(form,'finance-contract-credit',{id:ledgerId,version:Number(ledgerVersion),cancelCreditId:creditId,reason:form.elements.reason.value.trim(),requestId:uuid()},'Crédito cancelado.');};
 }
 function bindPlanning(){
  const dialog=B.dialog;
  const newForm=dialog.querySelector('#chart-planning-new-form');
  if(newForm)bindNewPlanForm(newForm);
  const negForm=dialog.querySelector('#chart-planning-negotiate-form');
  if(negForm){const paySettings=finance?.settings?.paymentSettings||null;bindPaymentTwoStep(negForm,paySettings,'paymentMethod');bindFeePassThroughNegotiate(negForm,paySettings);bindNegotiateForm(negForm);}
  const customForm=dialog.querySelector('#chart-planning-customize-form');
  if(customForm)bindCustomizeForm(customForm);
  const reviewForm=dialog.querySelector('#chart-planning-review-form');
  if(reviewForm)bindReviewForm(reviewForm);
  const moveForm=dialog.querySelector('#chart-planning-movement-form');
  if(moveForm)bindMovementForm(moveForm);
  const printBtn=dialog.querySelector('[data-planning-print]');
  if(printBtn)printBtn.addEventListener('click',()=>printProposalDocument(planningView.proposalId));
  const sendBtn=dialog.querySelector('[data-planning-register-send]');
  if(sendBtn)sendBtn.addEventListener('click',async()=>{
    const proposal=entry(planningView.proposalId);if(!proposal)return;
    const channel=document.querySelector('[name="sentChannel"]')?.value||'whatsapp';
    try{
      await savePlanningView('patient-chart-save',planningRequest(proposal,'budget',{...proposal.data,sentOn:today(),sentChannel:channel}),'Envio da proposta registrado.');
      planningView={mode:'proposals'};
      B.setTab('planejamento');
    }catch(err){B.toast(err.message);}
  });
 }
 function planningPanel(){if(planningMode==='combo')return comboPanel();switch(planningView.mode){case 'history':return planningHistoryView();case 'proposals':return planningProposalsView();case 'new':return planningNewView();case 'negotiate':return planningLanding()+planningNegotiateView();case 'customize':return planningCustomizeView();case 'review':return planningReviewView();case 'manage':return planningManageView();case 'movement':return planningMovementView();case 'review-movement':return planningMovementReviewView();case 'credits':return planningCreditsView();default:return planningLanding();}}
 function planningNewView(){
  const row=entry(planningView.planId),d=row?.data||{},editing=Boolean(row);
  const items=(d.items?.length?d.items:[{}]);
  const lineBlock=item=>`<div class="planning-new-line" data-item-id="${esc(item.id||'')}">${globalThis.GeaneOfferEditorUI?globalThis.GeaneOfferEditorUI.renderLine(item,{prices:true}):''}<div class="chart-form-grid planning-new-extras">${field('Unidade *',`<select name="itemUnit" required>${['mL','sessões','aplicações','frascos','unidades'].map(unit=>`<option value="${unit}" ${planItemUnit(item)===unit?'selected':''}>${unit}</option>`).join('')}</select>`)}${field('Região tratada',input('itemRegion',item.region||'','text','maxlength="240" placeholder="Ex.: Terço inferior"'))}${field('Prioridade',`<select name="itemPriority">${[['alta','Alta'],['média','Média'],['baixa','Baixa']].map(([value,label])=>`<option value="${value}" ${item.priority||'média'===value?'selected':''}>${label}</option>`).join('')}</select>`)}</div><button type="button" class="rel-link chart-danger" data-planning-new-remove>Remover procedimento</button></div>`;
  return planningNav('landing')+planningBack()+(globalThis.GeaneOfferEditorUI?'':`<p class="rel-notice error">Atualize a ficha para carregar a lista de procedimentos.</p>`)+section(editing?'Editar planejamento':'Novo planejamento',button('Consultar histórico','data-chart-planning-view="history"'),
  `<form id="chart-planning-new-form" class="planning-form"><p class="rel-muted">Coloque tudo que é indicado para a paciente, mesmo que ela não feche tudo agora. Ao editar e salvar, a mudança fica registrada no histórico.</p>
  <div class="chart-form-grid">${field('Nome do planejamento *',input('title',d.title||'','text','required maxlength="200" placeholder="Ex.: Rejuvenescimento Global"'))}${field('Tipo (opcional)',input('classification',d.classification||'','text','maxlength="240" placeholder="Ex.: Rejuvenescimento global"'))}</div>
  ${field('O que incomoda',textarea('complaint',d.complaint||'',2))}
  ${field('O que queremos melhorar (um por linha)',textarea('objectives',(d.objectives||[]).join('\n'),3))}
  ${field('Observações',textarea('notes',d.notes||'',3))}
  <div class="chart-form-grid">${field('Data prevista (opcional)',input('scheduledOn',d.scheduledOn||'','date'))}${field('Situação',`<select name="status">${options(PLANNING,d.status||'planned')}</select>`)}</div>
  <div id="chart-planning-new-items">${items.map(lineBlock).join('')}</div>
  <div class="chart-row-actions"><button type="button" class="btn secondary" data-planning-new-add>Adicionar procedimento</button></div>
  <details class="chart-card-details"><summary>Desconto e pagamento (opcional — não cobra nada)</summary><div class="chart-form-grid">${field('Desconto',`<select name="discountType">${options([['percent','Porcentagem (%)'],['amount','Valor em reais (R$)']],d.discountType||'percent')}</select>`)}${field('Quanto de desconto',number('discountValue',d.discountValue??0))}${field('Forma de pagamento',input('paymentMethod',d.paymentMethod||'','text','maxlength="240" placeholder="A definir"'))}${field('Parcelas',input('installments',d.installments??1,'number','min="1" max="120" step="1"'))}${field('Entrada (R$)',number('downPayment',d.downPayment??0))}</div></details>
  <div class="chart-proposal-summary" aria-live="polite"><span>Subtotal <strong data-planning-new-subtotal>—</strong></span><span>Desconto <strong data-planning-new-discount>—</strong></span><span class="chart-proposal-final">Total previsto <strong data-planning-new-total>—</strong></span></div>
  <p class="form-error" role="alert" data-planning-form-error></p>
  <div class="rel-form-actions"><button type="submit" class="btn secondary" name="submitMode" value="draft">Salvar rascunho</button><button type="submit" class="btn primary" name="submitMode" value="proposal">Avançar para proposta</button></div></form>`);
 }
 function planningNegotiateView(){
  const proposal=entry(planningView.proposalId),plan=proposal?entry(proposal.data.planId):(entry(planningView.planId)||currentPlan());
  const frozen=Boolean(proposal&&(proposal.data.items||[]).some(item=>item.contractId||item.status==='performed'));
  let sourceItems=proposal?(proposal.data.items||[]):(plan?.data.items||[]);
  if(!proposal&&plan&&planningView.remainingOnly){const summary=planSummary(plan);sourceItems=(plan.data.items||[]).map(item=>{const row=summary.rows.find(r=>r.id===item.id);return {...item,planItemId:item.id,quantity:row?row.toContract:0};}).filter(item=>item.quantity>0);}
  if(!proposal&&!plan)return planningNav('proposals')+planningBack()+section('Negociar proposta','',empty('Escolha um planejamento ou uma proposta para negociar.'));
  const title=proposal?proposal.data.title:(plan?plan.data.title:'Proposta');
  const available=(proposal?.data.items||[]).filter(item=>!item.contractId&&!item.procedureId&&!['performed','completed','cancelled'].includes(item.status));
  const credits=availableCredits();
  const lineRow=(item,index)=>{
   const contracted=Boolean(item.contractId),performed=item.status==='performed';
   const plannedQty=proposal?(plan?.data.items?.find(row=>row.id===item.planItemId)?.quantity??item.quantity):item.quantity;
   const locked=contracted||performed;
   return `<div class="planning-neg-line" data-item-id="${esc(item.id)}" data-plan-item-id="${esc(item.planItemId||item.id)}" data-procedure-key="${esc(item.procedureKey||'other')}" data-max-quantity="${esc(plannedQty)}"><label class="procedure-combo-check neg-item-name"><input type="checkbox" name="selected" checked ${locked?'disabled':''}> <span><strong>${esc(item.name)}</strong>${item.region?`<small>${esc(item.region)}</small>`:''}${contracted?' <span class="chart-status contracted">Contratado</span>':performed?' <span class="chart-status completed">Realizado</span>':''}</span></label><label class="rel-field neg-qty"><span>Quantidade</span><input name="quantity" type="number" min="0.01" step="any" required value="${esc(item.quantity)}" ${locked?'readonly':''}></label><label class="rel-field neg-price"><span>Valor de cada um (R$)</span><input name="unitPrice" type="number" min="0" step="0.01" inputmode="decimal" required value="${esc(item.unitPrice)}" ${locked?'readonly':''}></label><span class="rel-field neg-line-total"><span>Total</span><strong data-line-total>—</strong></span>${item.notes?`<p class="rel-preserved-notes neg-notes">${esc(item.notes)}</p>`:''}</div>`;
  };
  const headActions=(proposal?button('Ajustar proposta',`data-chart-planning-view="customize" data-proposal-id="${esc(proposal.id)}"`):'')+button('Fechar','data-chart-planning-view="landing"');
  return `<div class="neg-overlay" role="dialog" aria-modal="true" aria-label="Negociar proposta"><div class="neg-sheet">
  <header class="neg-head"><div><h3>${planningView.remainingOnly&&!proposal?'Vender o que falta':'Negociar proposta'}</h3><p>${esc(title)} · ${planningView.remainingOnly&&!proposal?'só o que falta contratar deste planejamento, já preenchido. Ajuste se quiser.':'marque o que entra e ajuste os valores.'} Salvar não cobra nada.</p></div><div class="chart-row-actions">${headActions}</div></header>
  ${frozen?`<p class="rel-notice neg-notice">Esta proposta já tem item contratado, e esse valor não muda. O que ainda não foi contratado continua numa <strong>nova proposta</strong>.</p>`:''}
  <form id="chart-planning-negotiate-form" class="planning-form neg-form"><div class="neg-cols">
  <div class="neg-main">
  ${field('Nome da proposta *',input('title',title,'text','required maxlength="200"'))}
  <div data-neg-compare>${planCompareHtml({proposal,plan,items:sourceItems})}</div>
  <div id="chart-planning-negotiate-items">${sourceItems.map(lineRow).join('')||empty('Nenhum procedimento neste planejamento.')}</div>
  ${credits.length?`<details class="chart-card-details" open><summary>Créditos disponíveis da paciente</summary><div>${credits.map(credit=>`<label class="procedure-combo-check"><input type="checkbox" name="credit" value="${esc(credit.id)}" data-credit-available="${esc(credit.available)}" ${planningView.creditId===credit.id?'checked':''}> ${esc(credit.label)} · ${esc(credit.contractTitle)} · disponível ${money(credit.available)}</label><label class="rel-field"><span>Valor a utilizar (R$)</span><input name="creditAmount" type="number" min="0" max="${esc(credit.available)}" step="0.01" inputmode="decimal" value="${esc(planningView.creditId===credit.id?credit.available:'')}" data-credit-for="${esc(credit.id)}"></label>`).join('')}</div><p class="rel-muted">Usar crédito não é dinheiro novo entrando. Ele entra na hora de contratar.</p></details>`:''}
  </div>
  <aside class="neg-side">
  <div class="neg-side-grid">${field('Quanto a paciente pode gastar (R$)',number('patientBudget',proposal?.data.patientBudget??''))}${field('Desconto',`<select name="discountType">${options([['percent','Percentual (%)'],['amount','Valor (R$)']],proposal?.data.discountType||'percent')}</select>`)}${field('Desconto aplicado',number('discountValue',proposal?.data.discountValue??0))}${field('Desconto válido até (fechar tudo)',input('discountValidUntil',proposal?.data.discountValidUntil||'','date'))}</div><p class="rel-muted">O desconto vale fechando todo o plano até essa data.</p>
  <h4 class="neg-side-title">Pagamento</h4>
  <div class="neg-side-grid">${paymentTwoStepHtml(proposal?.data.paymentMethod||'')}${field('Opção de pagamento *',`<select name="paymentMethod" required><option value="">Escolha</option>${['Pix','Link de pagamento (Asaas)','Link InfinitePay','InfinitePay','Sicoob','Dinheiro','Transferência','Boleto','Cartão de débito','Cartão de crédito','Cartão recorrente','Múltiplo'].map(method=>`<option value="${method}" ${proposal?.data.paymentMethod===method||String(proposal?.data.paymentMethod||'').startsWith(method+' ·')?'selected':''}>${method}</option>`).join('')}</select>`)}${field('Entrada (R$)',number('downPayment',proposal?.data.downPayment??0))}${field('Parcelas',input('installments',proposal?.data.installments??1,'number','min="1" max="120" step="1" required'))}</div>
  ${feePassThroughHtml(Boolean(proposal?.data.feePassThrough))}<div class="chart-proposal-summary neg-summary" aria-live="polite"><span>Subtotal <strong data-neg-subtotal>—</strong></span><span>Desconto <strong data-neg-discount>—</strong></span><span>Créditos <strong data-neg-credits>—</strong></span><span>Entrada <strong data-neg-down>—</strong></span><span class="chart-proposal-final">Total <strong data-neg-total>—</strong></span><span>Parcela <strong data-neg-installment>—</strong></span></div>
  </aside>
  </div><p class="form-error" role="alert" data-planning-form-error></p>
  <div class="rel-form-actions neg-actions neg-footer"><button type="submit" class="btn primary" name="submitMode" value="presented">Apresentar proposta</button><button type="submit" class="btn secondary" name="submitMode" value="draft">Salvar rascunho</button><button type="submit" class="btn primary" name="submitMode" value="contract">Contratar</button></div>
  </form></div></div>`;
 }
 function proposalPaymentText(d,t){
  const parts=[];
  if(d.paymentMethod)parts.push(d.paymentMethod);
  if(Number(d.downPayment)>0)parts.push('entrada de '+money(d.downPayment));
  if(Number(d.installments)>1)parts.push(Number(d.installments)+' parcelas de '+money(d.installmentAmount??(Number(t.total)-Number(d.downPayment||0))/Number(d.installments)));
  else if(Number(d.installments)===1&&Number(d.downPayment)===0)parts.push('pagamento à vista');
  return parts.join(' · ')||'A definir com a paciente';
 }
 function proposalItemLabel(item){
  // Documento da paciente: só regiões tratadas e valores.
  // Sessões, unidades, aplicações e mL não aparecem.
  const region=String(item.region||'').trim();
  return {name:item.name,detail:region};
 }
 function proposalGrossLine(proposal,itemId){
  const index=(proposal.data.items||[]).findIndex(item=>item.id===itemId);
  const line=proposalTotals(proposal).lines?.[index];
  const item=proposal.data.items?.[index];
  return line?.gross??chartLineAmount(Number(item?.quantity||0),Number(item?.unitPrice||0));
 }
 function proposalDocumentHTML(proposal,groups,presentation){
  const d=proposal.data,t=proposalTotals(proposal),fullName=String(person()?.name||'').trim()||'Paciente';
  const byId=new Map((d.items||[]).map(item=>[item.id,item]));
  const grouped=new Set(groups.flatMap(group=>group.itemIds));
  const blocks=[];
  for(const group of groups){
   const total=group.itemIds.reduce((sum,id)=>sum+proposalGrossLine(proposal,id),0);
   const details=group.itemIds.map(id=>byId.get(id)).filter(Boolean).map(item=>{const l=proposalItemLabel(item);return esc(l.name)+(l.detail?' — '+esc(l.detail):'');}).join(' · ');
   blocks.push(`<section class="planning-doc-group"><div><h3>${esc(group.name)}</h3>${group.description?`<p>${esc(group.description)}</p>`:''}${details?`<p>${details}</p>`:''}</div><span class="planning-doc-price">${money(total)}</span></section>`);
  }
  for(const item of (d.items||[]).filter(item=>!grouped.has(item.id))){
   const l=proposalItemLabel(item);
   blocks.push(`<section class="planning-doc-group"><div><h3>${esc(l.name)}</h3>${l.detail?`<p>${esc(l.detail)}</p>`:''}</div><span class="planning-doc-price">${money(proposalGrossLine(proposal,item.id))}</span></section>`);
  }
  const summary=t.discount>0
   ?`<div class="planning-doc-summary"><div class="planning-doc-row"><span>Total cheio</span><strong>${money(t.subtotal)}</strong></div><div class="planning-doc-row discount"><span>Desconto</span><strong>− ${money(t.discount)}</strong></div><span class="planning-doc-saving">Você economiza ${money(t.discount)}</span></div><div class="planning-doc-total"><span>Total com desconto</span><strong>${money(t.total)}</strong></div>${d.discountValidUntil?`<p class="planning-doc-deadline">Desconto válido fechando <strong>todo o plano</strong> até <strong>${fmt(d.discountValidUntil)}</strong>.</p>`:''}`
   :`<div class="planning-doc-total"><span>Investimento total</span><strong>${money(t.total)}</strong></div>`;
  return `<article class="planning-doc"><header class="planning-doc-head"><p class="planning-doc-brand">Geane Lelis</p><p class="planning-doc-clinic">Estética Avançada</p><h2>${esc(presentation.commercialTitle||d.title)}</h2><p class="planning-doc-for">Elaborado especialmente para ${esc(fullName)}</p><span class="planning-doc-seal">Plano individual, pensado só para você</span></header>${presentation.description?`<p class="planning-doc-intro">${esc(presentation.description)}</p>`:''}${presentation.objectives?`<p class="planning-doc-intro"><strong>Objetivos:</strong> ${esc(presentation.objectives)}</p>`:''}${blocks.join('')||'<p>Nenhum tratamento incluído nesta proposta.</p>'}${summary}<p class="planning-doc-conditions"><strong>Pagamento:</strong> ${esc(proposalPaymentText(d,t))}</p><p class="planning-doc-closing">${esc(presentation.closingMessage||'Um planejamento pensado para valorizar a sua beleza, respeitando a sua individualidade.')}</p><p class="planning-doc-note">Esta proposta não substitui o contrato nem o consentimento informado. Os valores e as condições são confirmados na contratação.</p><p class="planning-doc-sign">Geane Lelis Estética Avançada</p></article>`;
 }
 function planningCustomizeView(){
  const proposal=entry(planningView.proposalId);
  if(!proposal)return planningNav('proposals')+planningBack()+section('Ajustar proposta','',empty('Escolha uma proposta para ajustar.'));
  const d=proposal.data,groups=d.groups||[],presentation=d.presentation||{};
  const groupBlock=(group,index)=>`<fieldset class="planning-group" data-group-id="${esc(group.id)}"><legend>Grupo ${index+1}</legend>${field('Nome do grupo *',input('groupName',group.name,'text','required maxlength="240" placeholder="Ex.: Reestruturação facial"'))}${field('Descrição do tratamento',textarea('groupDescription',group.description||'',2))}<div class="planning-group-items">${(d.items||[]).map(item=>`<label class="procedure-combo-check"><input type="checkbox" name="groupItem" value="${esc(item.id)}" ${group.itemIds?.includes(item.id)?'checked':''}> ${esc(item.name)} · ${qtyText(item.quantity,planItemUnit(item))}</label>`).join('')}</div><button type="button" class="rel-link chart-danger" data-planning-group-remove>Desfazer grupo</button></fieldset>`;
  const phone=String(person()?.phone||'').replace(/\D/g,'');
  return planningNav('proposals')+planningBack()+section('Ajustar proposta',button('Contratar',`data-chart-planning-view="review" data-proposal-id="${esc(proposal.id)}"`,true),
  `<form id="chart-planning-customize-form" class="planning-form"><p class="rel-muted">Aqui você ajusta como a paciente vai ver a proposta: regiões tratadas e valores, sem sessões, unidades, aplicações nem mL.</p>
  <div class="chart-form-grid">${field('Nome da proposta *',input('commercialTitle',presentation.commercialTitle||d.title,'text','required maxlength="240"'))}${field('Marca',input('model',presentation.model||'Geane Lelis Estética Avançada','text','maxlength="240"'))}</div>
  ${field('Descrição da proposta',textarea('description',presentation.description||'',2))}
  ${field('Objetivos',textarea('objectives',presentation.objectives||'',2))}
  ${field('Mensagem final',textarea('closingMessage',presentation.closingMessage||'Um planejamento pensado para valorizar a sua beleza, respeitando a sua individualidade.',2))}
  <label class="procedure-combo-check"><input type="checkbox" name="hideMl" checked disabled> Documento da paciente mostra regiões e valores, sem sessões, unidades, aplicações ou mL</label>
  <div class="chart-form-grid">${field('Desconto válido até (fechar tudo)',input('discountValidUntil',d.discountValidUntil||'','date'))}</div>
  ${proposalTotals(proposal).discount>0&&!d.discountValidUntil?'<p class="rel-notice">Esta proposta tem desconto e ainda não tem data de validade. Preencha “Desconto válido até” antes de enviar — o prazo não é inventado.</p>':''}
  <div id="chart-planning-customize-groups">${groups.map(groupBlock).join('')||'<p class="rel-muted">Nenhum grupo ainda. Cada procedimento aparece separado na proposta.</p>'}</div>
  <div class="chart-row-actions"><button type="button" class="btn secondary" data-planning-group-add>Juntar itens num grupo</button></div>
  <p class="form-error" role="alert" data-planning-form-error></p>
  <div class="rel-form-actions"><button type="submit" class="btn primary">Salvar ajustes</button></div></form>
  ${planCompareHtml({proposal})}
  <div class="planning-preview-wrap"><div class="rel-section-title"><h3>Como a paciente vai ver</h3><div class="chart-row-actions"><button type="button" class="btn secondary" data-planning-print>Baixar PDF</button><a class="btn secondary" data-planning-whatsapp href="${phone?`https://wa.me/55${phone}`:'#'}" target="_blank" rel="noopener">Enviar pelo WhatsApp</a></div></div><div data-planning-preview>${proposalDocumentHTML(proposal,groups,presentation)}</div>
  <div class="chart-form-grid"><label class="rel-field"><span>Canal de envio</span><select name="sentChannel"><option value="">Registrar envio…</option>${[['whatsapp','WhatsApp'],['pdf','PDF'],['impresso','Impresso']].map(([value,label])=>`<option value="${value}" ${d.sentChannel===value?'selected':''}>${label}</option>`).join('')}</select></label><span class="rel-field"><span>Envio registrado</span><strong>${d.sentOn?'Enviada em '+fmt(d.sentOn)+(d.sentChannel?' · '+({whatsapp:'WhatsApp',pdf:'PDF',impresso:'Impresso'}[d.sentChannel]||d.sentChannel):''): 'Ainda não enviada'}</strong></span></div>
  <div class="chart-row-actions"><button type="button" class="btn secondary" data-planning-register-send>Registrar envio hoje</button></div></div>`);
 }
 function proposalWhatsAppText(proposal){
  const d=proposal.data,t=proposalTotals(proposal),firstName=String(person()?.name||'').split(/\s+/)[0]||'';
  const lines=(d.items||[]).map(item=>{const l=proposalItemLabel(item);return '• '+l.name+(l.detail?' — '+l.detail:'')+' — '+money(proposalGrossLine(proposal,item.id));});
  return ['Olá, '+firstName+'! Aqui é da Geane Lelis Estética Avançada. Segue a sua proposta: '+(d.presentation?.commercialTitle||d.title||'Plano de tratamento'),'Plano individual, pensado só para você.','',...lines,'',
   ...(t.discount>0?['Total cheio: '+money(t.subtotal),'Desconto: − '+money(t.discount),'Você economiza '+money(t.discount),'Total com desconto: '+money(t.total),...(d.discountValidUntil?['Desconto válido fechando todo o plano até '+fmt(d.discountValidUntil)+'.']:[])]:['Investimento total: '+money(t.total)]),
   'Pagamento: '+proposalPaymentText(d,t),'','Segue também o PDF da proposta em anexo. Qualquer dúvida, me chama por aqui.'].join('\n');
 }
 function sendProposalWhatsApp(proposalId){
  const proposal=entry(proposalId);if(!proposal)return;
  let phone=String(person()?.phone||'').replace(/\D/g,'');
  if(phone&&!phone.startsWith('55'))phone='55'+phone;
  if(!phone){B.toast('Paciente sem telefone cadastrado para enviar pelo WhatsApp.');return;}
  window.open('https://wa.me/'+phone+'?text='+encodeURIComponent(proposalWhatsAppText(proposal)),'_blank','noopener');
 }
 function printProposalDocument(proposalId,existingWin){
  const proposal=entry(proposalId);if(!proposal)return;
  const d=proposal.data,html=proposalDocumentHTML(proposal,d.groups||[],d.presentation||{});
  const win=existingWin&&!existingWin.closed?existingWin:window.open('','_blank');
  if(!win){B.toast('Permita abrir nova guia para baixar o PDF da proposta.');return;}
  win.document.open();
  // CSP style-src/script-src 'self': nada de estilo nem clique inline
  // na guia nova (herda a CSP e era bloqueado -> texto puro serifado).
  // Visual vem de /patient-chart.css; clique ligado daqui, mesma origem.
  win.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Proposta - ${esc(person().name)} - Geane Lelis Estética Avançada</title><link rel="stylesheet" href="/patient-chart.css"></head><body class="planning-doc-page"><p class="planning-doc-toolbar"><button type="button" id="planning-doc-print">Baixar PDF</button><span>Toque em Baixar PDF e escolha “Salvar como PDF”.</span></p>${html}</body></html>`);
  win.document.close();
  win.document.getElementById('planning-doc-print')?.addEventListener('click',()=>win.print());
  win.focus();
 }
 function planningReviewView(){
  const proposal=entry(planningView.proposalId);
  if(!proposal)return planningNav('proposals')+planningBack()+section('Conferir e confirmar','',empty('Escolha uma proposta para revisar a contratação.'));
  const d=proposal.data,t=proposalTotals(proposal),plan=d.planId?entry(d.planId):null;
  const items=d.items||[],available=items.filter(item=>!item.contractId&&item.status!=='performed');
  const contractedItems=items.filter(item=>item.contractId);
  const comparison=plan?(plan.data.items||[]).map(planItem=>{
   const inProposal=items.filter(item=>item.planItemId===planItem.id).reduce((sum,item)=>sum+Number(item.quantity||0),0);
   return {planItem,planned:Number(planItem.quantity)||0,inProposal};
  }):[];
  const partial=comparison.some(row=>row.inProposal<row.planned);
  return planningProposalsView()+`<div class="neg-overlay" role="dialog" aria-modal="true" aria-label="Contratar proposta"><div class="neg-sheet">
  <header class="neg-head"><div><h3>Contratar proposta</h3><p>${esc(d.title||'')}${plan?' · Planejamento: '+esc(plan.data.title):''} · confira itens, valores e pagamento.</p></div><div class="chart-row-actions">${contractedItems.length?button('Ver o que foi contratado',`data-chart-planning-view="manage" data-contract-id="${esc(contractedItems[0].contractId)}"`,true):''}${button('Fechar','data-chart-planning-view="proposals"')}</div></header>
  ${''}
  <p class="rel-muted">Esta é a tela de aprovação da proposta: confira os itens, os valores e as condições abaixo. Ao confirmar, a proposta vira contratação — o status muda para “Contratada” e as sessões ficam disponíveis para registrar no Prontuário.</p>
  <div class="planning-table-wrap"><table class="planning-table"><thead><tr><th>Procedimento</th><th>Planejado</th><th>Nesta contratação</th><th>Valor unitário</th><th>Total</th></tr></thead><tbody>${items.map((item,index)=>`<tr><td><strong>${esc(item.name)}</strong>${item.contractId?' <span class="chart-status contracted">Contratado</span>':''}</td><td>${qtyText(plan?.data.items?.find(row=>row.id===item.planItemId)?.quantity??item.quantity,planItemUnit(item))}</td><td>${qtyText(item.quantity,planItemUnit(item))}</td><td>${money(item.unitPrice)}</td><td>${money(t.lines?.[index]?.total??chartLineAmount(Number(item.quantity),Number(item.unitPrice)))}</td></tr>`).join('')}</tbody></table></div>
  ${comparison.length?`<details class="chart-card-details" open><summary>Planejamento recomendado × contratação confirmada</summary><div>${comparison.map(row=>`<p>${esc(row.planItem.name)}: planejado ${qtyText(row.planned,planItemUnit(row.planItem))} · nesta contratação ${qtyText(row.inProposal,planItemUnit(row.planItem))}${row.inProposal<row.planned?' · <strong>parcial</strong>':''}</p>`).join('')}</div></details>`:''}
  <div class="chart-totals"><div><span>Valor original da proposta</span><strong>${money(t.subtotal)}</strong></div><div><span>Desconto aplicado</span><strong>${money(t.discount)}</strong></div><div><span>Valor final contratado</span><strong>${money(t.total)}</strong></div><div><span>Créditos utilizados</span><strong>${(d.creditsUsed||[]).length?money((d.creditsUsed||[]).reduce((sum,credit)=>sum+Number(credit.amount||0),0)):'—'}</strong></div></div>
  <p><strong>Condição de pagamento:</strong> ${esc(proposalPaymentText(d,t))}</p>
  <details class="chart-card-details"><summary>Documentos relacionados</summary><div><p>Proposta: ${d.sentOn?'enviada em '+fmt(d.sentOn):'ainda não enviada'}. Contrato e consentimento informado: gerados na confirmação da contratação. Gerar um documento não significa que ele foi assinado — geração, envio, aceite e assinatura são controlados separadamente.</p><p>Parcelas futuras não são dinheiro recebido: o caixa só reconhece os valores confirmados.</p></div></details>
  ${available.length?`<form id="chart-planning-review-form" class="planning-form">
   ${partial?`<p class="rel-muted">Esta contratação cobre só parte do planejamento recomendado; o contrato registra os procedimentos efetivamente contratados no quadro-resumo.</p>`:`<p class="rel-muted">Fechando o planejamento todo.</p>`}
   <details class="chart-card-details"><summary>Agendar primeira sessão (opcional — só para contratação de um procedimento)</summary><div class="chart-form-grid"><label class="procedure-combo-check"><input type="checkbox" name="scheduleFirst"> Agendar a primeira sessão ao confirmar</label>${field('Data da sessão',input('scheduledOn','','date',`min="${today()}"`))}${field('Horário',input('scheduledTime','','time'))}</div></details>
   <div class="chart-form-grid">${field('Primeiro vencimento',input('firstDueOn',today(),'date','required'))}</div>
   <p class="rel-muted">Só depois de confirmar: entra no financeiro, libera o que foi contratado e gera os documentos aplicáveis e atualização do planejamento e do CRM.</p>
   <p class="form-error" role="alert" data-planning-form-error></p>
   <div class="rel-form-actions neg-actions neg-footer"><button type="submit" class="btn primary">Confirmar contratação</button></div></form>`
  :`<p class="rel-notice">Todos os itens desta proposta já foram contratados. Acompanhe a execução e os saldos em Ver o que foi contratado.</p>`}</div></div>`;
 }
 function contractedItemValue(control,controlItem){
  for(const proposal of proposalRows()){
   const item=(proposal.data.items||[]).find(row=>row.id===controlItem.id);
   if(item){const total=proposalLineTotal(proposal,item.id);return {unitValue:item.quantity>0?total/Number(item.quantity):0,lineTotal:total,proposalItemId:item.id,unit:planItemUnit(item)};}
  }
  const source=entries('contract').find(row=>row.id===control.targetId)?.data?.proposalSource;
  if(source)for(const proposal of proposalRows()){
   const item=(proposal.data.items||[]).find(row=>row.id===source.itemId);
   if(item){const total=proposalLineTotal(proposal,item.id);return {unitValue:item.quantity>0?total/Number(item.quantity):0,lineTotal:total,proposalItemId:item.id,unit:planItemUnit(item)};}
  }
  if(control.count>0&&control.total!=null)return {unitValue:Number(control.total)/control.count,lineTotal:Number(control.total),proposalItemId:controlItem.id,unit:'sessões'};
  return {unitValue:0,lineTotal:0,proposalItemId:controlItem.id,unit:'sessões'};
 }
 function planningManageView(){
  const control=contractControls().find(row=>row.targetId===planningView.contractId);
  if(!control)return planningNav('landing')+planningBack()+section('Ver o que foi contratado','',empty('Escolha uma contratação para gerenciar.'));
  const suspended=contractSuspended(control.targetId);
  const moves=movementRows().filter(row=>row.data?.targetId===control.targetId).sort((a,b)=>String(b.data.recordedOn||'').localeCompare(String(a.data.recordedOn||'')));
  const credits=(control.serviceCredits||[]);
  const index=contractControls().indexOf(control);
  return planningNav('landing')+planningBack()+section('Ver o que foi contratado',`<div class="chart-row-actions">${button('Registrar sessão','data-chart-record-session data-contract-index="'+index+'"',true)}${button('Agendar atendimento','data-chart-contract-schedule="'+esc(control.targetId)+'"')}${button('Configurar contratação',`data-chart-control-config="${index}"`)}</div>`,
  `${suspended?`<p class="rel-notice" role="status"><strong>Contratação suspensa em ${fmt(suspended.data.recordedOn)}.</strong> ${esc(suspended.data.reason)} Os saldos elegíveis e o histórico são mantidos; a retomada é feita em Reativar.</p>`:''}
  <article class="planning-current"><header class="chart-record-header"><div><h4>${esc(control.title)}</h4><p>${control.purchaseOn?'Compra em '+fmt(control.purchaseOn):''}${control.startOn?' · Início '+fmt(control.startOn):''}${control.endOn?' · Vigência até '+fmt(control.endOn):''}${control.plannedPaymentMethod?' · '+esc(control.plannedPaymentMethod):''}</p></div>${status(control.balance===0?'completed':suspended?'cancelled':'pending',suspended?'Pausada':control.balance===0?'Quitada':'Ativa')}</header>
  <div class="chart-totals"><div><span>Valor contratado</span><strong>${controlMoney(control.total)}</strong></div><div><span>Pago pela paciente</span><strong>${controlMoney(control.paid)}</strong></div><div><span>Saldo da paciente</span><strong>${controlMoney(control.balance)}</strong></div><div><span>Sessões realizadas</span><strong>${control.used}${control.count==null?'':' de '+control.count}</strong></div></div>
  <div class="planning-table-wrap"><table class="planning-table"><thead><tr><th>Procedimento contratado</th><th>Contratado</th><th>Realizado</th><th>Disponível</th><th>Valor correspondente ao saldo</th></tr></thead><tbody>${control.items.map(item=>{const value=contractedItemValue(control,item);return `<tr><td><strong>${esc(item.name)}</strong></td><td>${qtyText(item.quantity,value.unit)}</td><td>${qtyText(item.used,value.unit)}</td><td>${qtyText(item.available??Math.max(0,Number(item.quantity||0)-Number(item.used||0)),value.unit)}</td><td>${money(Number(item.available??Math.max(0,Number(item.quantity||0)-Number(item.used||0)))*value.unitValue)}</td></tr>`;}).join('')}</tbody></table></div>
  <p class="rel-muted">Os valores do saldo usam os valores da contratação original, com os descontos aplicados — nunca o preço atual de tabela.</p></article>`)
  +section('Mudanças no que foi contratado',`<div class="chart-row-actions">${[['transfer','Transferir tratamento'],['convert-credit','Virar crédito'],['replace','Substituir tratamento'],['cancel-balance','Cancelar o que falta'],['cancel-refund','Cancelar e devolver'],[suspended?'reactivate':'suspend',suspended?'Voltar a valer':'Pausar']].map(([type,label])=>button(label,`data-chart-planning-view="movement" data-contract-id="${esc(control.targetId)}" data-movement-type="${type}"`,type==='convert-credit')).join('')}</div>`,
  moves.length?moves.map(row=>{const d=row.data;return `<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(MOVEMENT_LABELS[d.movementType]||d.movementType)}</h4><p>${fmt(d.recordedOn)}${d.itemId?' · '+esc(control.items.find(item=>item.id===d.itemId)?.name||d.itemId):''}${d.quantity?` · ${qtyText(d.quantity,contractedItemValue(control,{id:d.itemId}).unit)}`:''} · ${money(d.amount)}</p></div></header><p>${esc(d.reason)}</p>${d.destinationPersonName?`<p>Destino: ${esc(d.destinationPersonName)}</p>`:''}${d.destinationItemName?`<p>Substituído por: ${esc(d.destinationItemName)}${d.destinationAmount!=null?' · '+money(d.destinationAmount):''}</p>`:''}${d.refundStatus?`<p>Devolução: ${esc(d.refundStatus)}</p>`:''}${d.notes?`<p class="rel-preserved-notes">${esc(d.notes)}</p>`:''}</article>`;}).join(''):empty('Nenhuma mudança registrada. Mudança confirmada não é apagada: para corrigir, faz outra mudança.'))
  +(credits.length?section('Créditos desta contratação','',credits.map(credit=>`<p><strong>${esc(credit.label)}</strong> · ${money(credit.amount)} · utilizado ${money(credit.used)} · disponível <strong>${money(credit.available)}</strong>${credit.reversedOn?' · cancelado em '+fmt(credit.reversedOn):''}</p>`).join('')):'');
 }
 function planningMovementView(){
  const control=contractControls().find(row=>row.targetId===planningView.contractId);
  const type=planningView.movementType||'convert-credit',draft=planningView.draft||{};
  if(!control)return planningNav('landing')+planningBack()+section('Mudança','',empty('Escolha o que foi contratado para mudar.'));
  const wholeContract=['suspend','reactivate'].includes(type);
  const items=control.items.filter(item=>Number(item.available??Math.max(0,Number(item.quantity||0)-Number(item.used||0)))>0);
  const selectedItem=draft.itemId?control.items.find(item=>item.id===draft.itemId):items[0];
  const value=selectedItem?contractedItemValue(control,selectedItem):{unitValue:0,unit:'sessões'};
  const ledger=control.ledgerId;
  return planningNav('landing')+planningBack('Voltar')+section(MOVEMENT_LABELS[type]||'Mudança',button('Ver o que foi contratado',`data-chart-planning-view="manage" data-contract-id="${esc(control.targetId)}"`),
  `${type==='convert-credit'&&!ledger?`<p class="rel-notice error">Esta contratação não tem parcelamento ativo para hospedar o crédito. O crédito de serviço vive no parcelamento da contratação (o mesmo registro do Financeiro). Registre o crédito pelo Financeiro ou escolha outra contratação.</p>`:''}
  <form id="chart-planning-movement-form" class="planning-form"><p><strong>Contratação de origem:</strong> ${esc(control.title)}${control.purchaseOn?' · '+fmt(control.purchaseOn):''}</p>
  ${wholeContract?'':`${field('Procedimento contratado *',`<select name="itemId" required>${control.items.map(item=>{const available=Number(item.available??Math.max(0,Number(item.quantity||0)-Number(item.used||0)));return `<option value="${esc(item.id)}" ${selectedItem?.id===item.id?'selected':''} ${available<=0?'disabled':''}>${esc(item.name)} · disponível ${qtyText(available,contractedItemValue(control,item).unit)}</option>`;}).join('')}</select>`)}${field('Quantidade *',input('quantity',draft.quantity??1,'number','required min="1" step="1"'))}<p>Valor unitário da contratação original: <strong data-movement-unit-value>${money(value.unitValue)}</strong> · Valor correspondente: <strong data-movement-amount>${money(Number(draft.quantity??1)*value.unitValue)}</strong></p>`}
  ${type==='transfer'?`${field('Paciente de destino *',`<input name="destinationPersonName" list="planning-patients" required maxlength="240" value="${esc(draft.destinationPersonName||'')}" placeholder="Escolha uma paciente da lista">`)}<datalist id="planning-patients"></datalist><input type="hidden" name="destinationPersonId" value="${esc(draft.destinationPersonId||'')}"><p class="rel-muted">A transferência exige avaliação clínica individual da paciente de destino. Dados clínicos, fotografias e consentimentos não são transferidos. Não gera nova entrada financeira.</p>`:''}
  ${type==='replace'?`${field('Procedimento ou protocolo de destino *',input('destinationItemName',draft.destinationItemName||'','text','required maxlength="240" placeholder="Ex.: Bioestimulador de colágeno"'))}${field('Valor total do substituto (R$) *',number('destinationAmount',draft.destinationAmount??'', 'required'))}<p>Diferença: <strong data-movement-difference>—</strong></p>`:''}
  ${type==='cancel-balance'?`${field('Destino do valor *',`<select name="valueTreatment" required>${[['to-define','A definir com a paciente'],['credit','Deixar como crédito da paciente'],['refund','Devolver à paciente']].map(([value,label])=>`<option value="${value}" ${draft.valueTreatment===value?'selected':''}>${label}</option>`).join('')}</select>`)}<p class="rel-muted">Não se presume automaticamente que o valor poderá ser retido pela clínica.</p>`:''}
  ${type==='cancel-refund'?`${field('Situação da devolução *',`<select name="refundStatus" required>${[['solicitado','Solicitada'],['pendente','Pendente'],['realizado','Realizada']].map(([value,label])=>`<option value="${value}" ${(draft.refundStatus||'solicitado')===value?'selected':''}>${label}</option>`).join('')}</select>`)}<p class="rel-muted">A devolução é feita no Financeiro. Aqui fica só o registro.</p>`:''}
  ${type==='convert-credit'?`<p class="rel-muted">O saldo é convertido em crédito financeiro na créditos da paciente: <strong data-movement-credit-label>Crédito — ${esc(selectedItem?.name||'')}</strong>. O crédito pode ser fracionado, não tem vencimento automático e não gera nova receita ao ser usado ou transferido.</p>`:''}
  ${field('Motivo *',textarea('reason',draft.reason||'',3))}
  ${field('Observações',textarea('notes',draft.notes||'',2))}
  ${field('Data *',input('recordedOn',draft.recordedOn||today(),'date',`required max="${today()}"`))}
  <p class="form-error" role="alert" data-planning-form-error></p>
  <div class="rel-form-actions"><button type="submit" class="btn primary" ${type==='convert-credit'&&!ledger?'disabled':''}>Conferir</button></div>
  <p class="rel-muted">Nada muda até você conferir e confirmar.</p></form>`);
 }
 function planningMovementReviewView(){
  const draft=planningView.draft,control=contractControls().find(row=>row.targetId===planningView.contractId);
  if(!draft||!control)return planningNav('landing')+planningBack()+section('Conferir a mudança','',empty('Nenhuma mudança para conferir.'));
  const item=control.items.find(row=>row.id===draft.itemId);
  const value=item?contractedItemValue(control,item):{unitValue:0,unit:'sessões'};
  const available=item?Number(item.available??Math.max(0,Number(item.quantity||0)-Number(item.used||0))):0;
  const after=Math.max(0,available-Number(draft.quantity||0));
  const impact={transfer:'Não entra dinheiro novo. O que falta passa para a outra paciente e fica registrado.','convert-credit':`Crédito de ${money(draft.amount)} gerado na créditos da paciente. Não é dinheiro novo.`,'replace':`Diferença de ${money(Number(draft.destinationAmount||0)-Number(draft.amount))} entre o novo tratamento e o valor que faltava.`,'cancel-balance':{credit:'Valor mantido como crédito da paciente.',refund:'Valor a devolver à paciente.','to-define':'Destino do valor a definir com a paciente.'}[draft.valueTreatment||'to-define'],'cancel-refund':`Devolução de ${money(draft.amount)} — situação: ${draft.refundStatus}. A devolução é processada no Financeiro.`,suspend:'O que falta e o histórico ficam guardados durante a pausa.',reactivate:'Voltou a valer, com tudo que faltava guardado.'}[draft.movementType]||'';
  return `<div class="chart-row-actions"><button type="button" class="btn secondary" data-chart-planning-view="movement" data-contract-id="${esc(control.targetId)}" data-movement-type="${esc(draft.movementType)}">${B.icon('arrow')}Voltar e ajustar</button></div>`+planningNav('landing')+section('Confirmar a mudança',button('Voltar',`data-chart-planning-view="manage" data-contract-id="${esc(control.targetId)}"`),
  `<article class="planning-current"><header class="chart-record-header"><div><h4>${esc(MOVEMENT_LABELS[draft.movementType]||draft.movementType)}</h4><p>${esc(control.title)} · ${fmt(draft.recordedOn)}</p></div></header>
  <dl class="planning-review-list"><div><dt>Procedimento</dt><dd>${item?esc(item.name):'Tudo que foi contratado'}</dd></div>${draft.quantity?`<div><dt>Quantidade</dt><dd>${qtyText(draft.quantity,value.unit)}</dd></div>`:''}<div><dt>Valor correspondente</dt><dd>${money(draft.amount)}</dd></div>${draft.destinationPersonName?`<div><dt>Paciente de destino</dt><dd>${esc(draft.destinationPersonName)}</dd></div>`:''}${draft.destinationItemName?`<div><dt>Substituído por</dt><dd>${esc(draft.destinationItemName)} · ${money(draft.destinationAmount||0)}</dd></div>`:''}<div><dt>Motivo</dt><dd>${esc(draft.reason)}</dd></div>${draft.notes?`<div><dt>Observações</dt><dd>${esc(draft.notes)}</dd></div>`:''}</dl>
  <div class="chart-totals"><div><span>Antes</span><strong>${item?qtyText(available,value.unit):'—'}</strong></div><div><span>Depois</span><strong>${item?qtyText(after,value.unit):'—'}</strong></div><div><span>Impacto financeiro</span><strong>${esc(impact)}</strong></div></div>
  <p class="rel-muted">Mudança confirmada não é apagada. Para corrigir, faz outra mudança. O histórico fica guardado.</p>
  <p class="form-error" role="alert" data-planning-form-error></p>
  <div class="rel-form-actions"><button type="button" class="btn primary" data-planning-confirm-movement>Confirmar</button></div></article>`);
 }
 function planningCreditsView(){
  const credits=serviceCredits(),available=availableCredits();
  const totalAvailable=available.reduce((sum,credit)=>sum+Number(credit.available||0),0),totalUsed=credits.reduce((sum,credit)=>sum+Number(credit.used||0),0);
  return planningNav('landing')+planningBack()+section('Créditos da paciente','',
  `<p class="rel-muted">Os mesmos créditos do Financeiro, num lugar só. O crédito pode ser mantido para uso futuro, usado em outro fechamento ou cancelado quando der. Usar ou passar crédito não gera nova receita. Sem vencimento automático arbitrário.</p>
  <div class="chart-totals"><div><span>Créditos disponíveis</span><strong>${money(totalAvailable)}</strong></div><div><span>Créditos utilizados</span><strong>${money(totalUsed)}</strong></div><div><span>Créditos registrados</span><strong>${credits.length}</strong></div></div>
  ${credits.length?credits.map(credit=>`<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(credit.label)}</h4><p>${esc(credit.contractTitle)} · registrado em ${credit.recordedOn?fmt(credit.recordedOn):'data a conferir'}${credit.reversedOn?' · cancelado em '+fmt(credit.reversedOn):''}</p></div><div class="chart-record-actions">${!credit.reversedOn&&Number(credit.available)>0?button('Usar em contratação',`data-chart-planning-view="negotiate" data-credit-id="${esc(credit.id)}"`,true):''}${!credit.reversedOn&&Number(credit.used)===0?`<button type="button" class="rel-link chart-danger" data-chart-credit-reverse="${esc(credit.id)}" data-ledger-id="${esc(credit.ledgerId||'')}" data-ledger-version="${esc(credit.ledgerVersion??'')}">Cancelar crédito</button>`:''}</div></header><div class="chart-totals"><div><span>Valor do crédito</span><strong>${money(credit.amount)}</strong></div><div><span>Utilizado</span><strong>${money(credit.used)}</strong></div><div><span>Disponível</span><strong>${money(credit.available)}</strong></div></div></article>`).join(''):empty('Nenhum crédito registrado. Converta um saldo não executado em crédito em Ver o que foi contratado.')}
  <p class="rel-muted">Passar crédito para outra paciente é feito no Financeiro.</p>`);
 }
/** Novo Financeiro da paciente (§04, Geane 10/12/2026): contratação,
 * execução clínica, pagamento da paciente e recebimento da clínica
 * ficam separados. A créditos da paciente é a mesma do Planejamento
 * (§12): um só registro compartilhado. Cobranças nunca são automáticas:
 * o sistema avisa para conferência e autorização manual. */
const FINANCE_VIEWS=[['overview','Visão geral financeira'],['contracts','Contratações'],['installments','Parcelas e recebimentos'],['card','Repasses de cartão'],['credits','Créditos da paciente'],['history','Histórico financeiro']];
const financeNav=active=>`<nav class="fin-subnav" aria-label="Áreas do financeiro">${FINANCE_VIEWS.map(([mode,label])=>`<button type="button" class="${active===mode?'active':''}" data-chart-finance-view="${mode}">${label}</button>`).join('')}</nav>`;
const financeBack=(label='Voltar à visão geral')=>`<div class="chart-row-actions"><button type="button" class="btn secondary" data-chart-finance-view="overview">${B.icon('arrow')}${label}</button></div>`;
function setFinanceView(dataset){financeView={mode:dataset.chartFinanceView||'overview'};B.setTab('financeiro');}
function financeLedgers(){return (finance?.installments||detail()?.financial?.installments||[]).filter(row=>!row.archived&&(row.data?.personId||row.integration?.personId)===person()?.id&&!row.data?.walletLedger);}
function walletLedger(){return (finance?.installments||detail()?.financial?.installments||[]).find(row=>!row.archived&&row.data?.walletLedger===true&&((row.data?.walletOf||row.data?.personId||row.integration?.personId)===person()?.id))||null;}
function walletCredits(){const wallet=walletLedger();return (wallet?.data?.settlementCredits||[]).map(credit=>({...credit,ledgerId:wallet.id,ledgerVersion:wallet.version,contractTitle:'Carteira da paciente',wallet:true}));}
function creditAvailable(credit){if(!credit||credit.reversedOn||credit.status==='pending-approval')return 0;if(typeof credit.available==='number')return Math.max(0,Number(credit.available));return Math.max(0,Number(credit.amount||0)-Number(credit.used||0));}
function allFinanceCredits(){return [...serviceCredits(),...walletCredits()];}
function availableFinanceCredits(){return allFinanceCredits().filter(credit=>creditAvailable(credit)>0);}
function creditOriginLabel(origin){return {deposit:'Depósito antecipado',barter:'Permuta',indication:'Indicação',bonus:'Bonificação',voucher:'Vale-presente',refund:'Devolução mantida como crédito',transfer:'Transferência de outra paciente',overpayment:'Pagamento excedente',cancellation:'Cancelamento',correction:'Correção',other:'Outro'}[origin]||origin||'Crédito';}
function creditStatusLabel(credit){return credit.reversedOn?'Estornado':credit.status==='pending-approval'?'Pendente de aprovação':'Ativo';}
function ledgerScheduleRows(ledger){
 const plan=ledger.data?.collectionPlan;
 if(!plan||!Array.isArray(plan.entries)||!plan.entries.length)return [];
 const used=new Map(plan.entries.map(entry=>[entry.id,0]));
 for(const payment of plan.payments||[]){
  if(payment.reversedOn)continue;
  let left=Number(payment.amount||0);
  for(const allocation of payment.allocations||[]){used.set(allocation.entryId,(used.get(allocation.entryId)||0)+Number(allocation.amount||0));left-=Number(allocation.amount||0);}
  if(left>0.00000001)for(const entry of plan.entries){const room=Math.max(0,Number(entry.amount||0)-(used.get(entry.id)||0)),value=Math.min(left,room);if(value>0){used.set(entry.id,(used.get(entry.id)||0)+value);left-=value;}if(left<=0.00000001)break;}
 }
 return plan.entries.map((entry,index)=>{const paid=used.get(entry.id)||0,remaining=Math.max(0,Number(entry.amount||0)-paid);return {number:index+1,dueOn:entry.dueOn||null,amount:Number(entry.amount||0),paid,remaining,status:remaining<=0.00000001?'paid':!entry.dueOn?'undated':entry.dueOn<today()?'overdue':entry.dueOn===today()?'due_today':'current'};});
}
function ledgerOverdue(ledger){return ledgerScheduleRows(ledger).filter(row=>row.status==='overdue').reduce((sum,row)=>sum+row.remaining,0);}
function financeOverdueTotal(){const controls=contractControls();let total=controls.reduce((sum,row)=>sum+Number(row.patientDue?.overdue||0),0);const covered=new Set(controls.map(row=>row.ledgerId));for(const ledger of financeLedgers())if(!covered.has(ledger.id))total+=ledgerOverdue(ledger);return total;}
function financeNextDues(){const dues=[],covered=new Set();for(const row of contractControls()){if(row.ledgerId)covered.add(row.ledgerId);for(const item of row.patientDue?.entries||[])if((item.remaining??item.amount)>0&&item.dueOn)dues.push({label:row.title,dueOn:item.dueOn,amount:item.remaining??item.amount,ledgerId:row.ledgerId});}for(const ledger of financeLedgers()){if(covered.has(ledger.id))continue;const computed=ledger.computed||ledger;if(computed.nextDueOn&&Number(computed.balance)>0)dues.push({label:ledger.data?.description||ledger.data?.contextLabel||'Parcelamento',dueOn:computed.nextDueOn,amount:computed.nextAmount,ledgerId:ledger.id});}return dues.sort((a,b)=>String(a.dueOn).localeCompare(String(b.dueOn))).slice(0,5);}
function financePendingRepasses(){const rows=[],covered=new Set();for(const row of contractControls()){if(row.ledgerId)covered.add(row.ledgerId);for(const item of row.operatorDue?.entries||[])rows.push({label:row.title,dueOn:item.dueOn,net:item.net,ledgerId:row.ledgerId});}for(const ledger of financeLedgers()){if(covered.has(ledger.id)||!ledger.cardSettlement)continue;for(const receipt of ledger.cardSettlement.receipts||[])if(!receipt.receivedOn)rows.push({label:ledger.cardSettlement.data.procedure||'Compra no cartão',dueOn:receipt.dueOn,net:receipt.expectedNet??receipt.net,ledgerId:ledger.id});}return rows;}
function financeCardRows(){
 const rows=[],seen=new Set();
 for(const ledger of financeLedgers()){
  if(!ledger.cardSettlement)continue;
  const receipts=ledger.cardSettlement.receipts||[];
  rows.push({id:ledger.id,version:ledger.version,kind:'ledger',title:ledger.cardSettlement.data.procedure||'Compra no cartão',date:ledger.cardSettlement.data.date,gross:ledger.cardSettlement.data.gross,cardBrand:ledger.cardSettlement.data.cardBrand,cardAuthorization:ledger.cardSettlement.data.cardAuthorization,receipts,ledgerId:ledger.id});
  seen.add(ledger.cardSettlement.id);
 }
 for(const root of finance?.revenue||[]){
  const d=root.data||{};
  // Só compras da dona da ficha: finance-state traz todas as pacientes.
  // Vínculo por ID; sem vínculo, só entra se o nome for o dela (legado).
  const ownerId=root.integration?.personId||d.personId||null;
  const foldName=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  if(root.archived||(ownerId?ownerId!==person()?.id:foldName(d.patient)!==foldName(person()?.name)))continue;
  if(!d.receiptPlan||!['monthly','advance'].includes(d.receiptPlan.mode)||seen.has(root.id))continue;
  const receipts=(finance?.receipts||[]).filter(row=>row.rootId===root.id);
  if(!receipts.length)continue;
  rows.push({id:root.id,version:root.version,kind:'revenue',title:d.procedure||'Compra no cartão',date:d.date,gross:d.gross,cardBrand:d.cardBrand,cardAuthorization:d.cardAuthorization,receipts,data:d});
 }
 return rows;
}
function financeLedgerCard(row){
 const d=row.data||{},computed=row.computed||row;
 return `<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(d.description||d.contextLabel||'Parcelamento')}</h4><p>${d.saleDate?'Venda em '+fmt(d.saleDate):''}${computed.nextDueOn?' · Próxima: '+fmt(computed.nextDueOn)+' · '+money(computed.nextAmount):''}</p></div>${status(computed.status||'pending',computed.statusLabel||'Em aberto')}</header>
 <div class="chart-totals"><div><span>Total</span><strong>${money(computed.total)}</strong></div><div><span>Recebido</span><strong>${money(computed.totalReceived)}</strong></div><div><span>Saldo</span><strong>${money(computed.balance)}</strong></div></div>
 <div class="chart-row-actions">${button('Ver parcelas',`data-chart-finance-ledger="${esc(row.id)}"`)}${Number(computed.balance)>0?button('Registrar pagamento',`data-chart-pay="${esc(row.id)}"`,true):''}${Number(computed.balance)>0?button('Renegociar',`data-chart-finance-replan="${esc(row.id)}"`):''}${button('Devolver valor',`data-chart-finance-refund="${esc(row.id)}"`)}${clubCancelButton(row)}</div></article>`;
}
function financeOverviewView(){
 const overdue=financeOverdueTotal(),credits=availableFinanceCredits(),creditTotal=credits.reduce((sum,credit)=>sum+creditAvailable(credit),0),dues=financeNextDues(),repasses=financePendingRepasses();
 const pendingCreditTotal=allFinanceCredits().filter(credit=>credit.status==='pending-approval'&&!credit.reversedOn).reduce((sum,credit)=>sum+Number(credit.amount||0),0);
 return financeNav('overview')
 +financialSummary()
 +section('Saldo e próximos passos','',`<div class="chart-totals"><div><span>Valor vencido</span><strong>${money(overdue)}</strong></div><div><span>Créditos disponíveis</span><strong>${money(creditTotal)}</strong></div><div><span>Repasses pendentes da operadora</span><strong>${repasses.length?money(repasses.reduce((sum,row)=>sum+Number(row.net||0),0)):money(0)}</strong></div></div>
 <p class="rel-muted">O crédito em carteira não desconta automaticamente da dívida. O valor a receber da operadora não é dívida da paciente. Cobranças nunca são enviadas automaticamente: o sistema avisa para conferência e autorização manual.</p>
 ${pendingCreditTotal>0?`<p class="chart-record-review" role="status">${money(pendingCreditTotal)} em créditos aguardando aprovação para ficar disponível.</p>`:''}
 <div class="chart-row-actions">${button('Registrar recebimento','data-chart-finance-view="installments"',true)}${button('Renegociar','data-chart-finance-renegotiate')}${button('Gerenciar créditos','data-chart-finance-view="credits"')}${button('Extrato da paciente','data-chart-finance-statement')}</div>`)
 +section('Próximos vencimentos','',dues.length?`<ul class="fin-list">${dues.map(due=>`<li><strong>${esc(due.label)}</strong> · ${fmt(due.dueOn)} · ${money(due.amount)}${due.dueOn<today()?' · Vencido':due.dueOn===today()?' · Vence hoje':''} ${due.ledgerId?button('Ver parcelas',`data-chart-finance-ledger="${esc(due.ledgerId)}"`):''}</li>`).join('')}</ul>`:empty('Nenhum vencimento em aberto.'))
 +section('Repasses de operadoras pendentes',repasses.length?button('Conferir repasses','data-chart-finance-view="card"',true):'',repasses.length?`<ul class="fin-list">${repasses.map(row=>`<li><strong>${esc(row.label)}</strong> · ${row.dueOn?fmt(row.dueOn):'Data a conferir'} · Líquido previsto ${money(row.net)} ${row.ledgerId?button('Conferir',`data-chart-finance-ledger="${esc(row.ledgerId)}"`):''}</li>`).join('')}</ul>`:empty('Nenhum repasse pendente.'))
 +section('Contas, caixa e maquininhas',button('Abrir Configurações','data-chart-finance-settings'),`<p>Contas bancárias, caixa e maquininhas ficam centralizados em Configurações, com taxas e prazos por operadora. Os valores exibidos aqui usam as taxas registradas em cada recebimento.</p>`);
}
function financeContractsView(){
 const controls=contractControls(),covered=new Set(controls.map(row=>row.ledgerId));
 const standalone=financeLedgers().filter(row=>!covered.has(row.id));
 const allBudgets=proposalRows().filter(row=>row.data?.status!=='cancelled'&&!(row.data.items||[]).every(item=>item.contractId));
 const budgetsByPlan=new Map();for(const row of allBudgets){const key=row.data.planId||row.id,prev=budgetsByPlan.get(key);if(!prev)budgetsByPlan.set(key,{row,count:1});else{prev.count+=1;if(String(row.created_at||row.data.presentedOn||'')>=String(prev.row.created_at||prev.row.data.presentedOn||''))budgetsByPlan.set(key,{row,count:prev.count});}}
 const budgets=[...budgetsByPlan.values()];
 const contractCard=(row,index)=>{
  const ledger=financeLedgers().find(item=>item.id===row.ledgerId);
  return `<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(row.title)}</h4><p>Contratado em ${row.purchaseOn?fmt(row.purchaseOn):'data a conferir'}${row.plannedPaymentMethod?' · '+esc(row.plannedPaymentMethod):''}</p></div>${contractDebt(row)}</header>
  <div class="chart-totals"><div><span>Valor contratado</span><strong>${controlMoney(row.total)}</strong></div><div><span>Quitado pela paciente</span><strong>${controlMoney(row.paid)}</strong></div><div><span>Saldo da paciente</span><strong>${controlMoney(row.balance)}</strong></div></div>
  ${row.count!=null?`${['other','items'].includes(row.contractType)?'':sessionProgressLine(row.used,row.count)}<div class="chart-contract-status"><strong>${esc(availabilityLabel(row))}</strong>${releaseLabel(row)?`<span>${esc(releaseLabel(row))}</span>`:''}</div>${reviewReasons(row)}`:''}
  ${contractSettlementSummary(row,index)}
  <div class="chart-row-actions">${row.ledgerId?button('Ver parcelas',`data-chart-finance-ledger="${esc(row.ledgerId)}"`):''}${row.ledgerId&&row.balance>0?button('Registrar pagamento',`data-chart-pay="${esc(row.ledgerId)}"`,true):''}${row.ledgerId&&row.balance>0?button('Renegociar',`data-chart-finance-replan="${esc(row.ledgerId)}"`):''}${row.ledgerId?button('Devolver valor',`data-chart-finance-refund="${esc(row.ledgerId)}"`):''}${clubCancelButton(ledger)}${button('Configurar contratação',`data-chart-control-config="${index}"`)}${row.ledgerId&&(ledger?.data?.termHistory?.length||0)?`<button type="button" class="icon-btn" data-chart-term-history="${esc(row.ledgerId)}" aria-label="Histórico de alterações do parcelamento" title="Histórico de alterações">${B.icon('clock')}</button>`:''}</div></article>`;
 };
 return financeNav('contracts')+financeBack()
 +section('Contratações',button('Ver no Planejamento','data-chart-action="planning"'),controls.length?controls.map(contractCard).join(''):empty('Nenhuma contratação registrada. As contratações confirmadas no Planejamento geram as obrigações financeiras automaticamente, sem recadastro.'))
 +(standalone.length?section('Parcelas sem contrato','',standalone.map(row=>financeLedgerCard(row)).join('')):'')
 +section('Orçamentos apresentados — não geram dívida','',budgets.length?budgets.map(({row,count})=>{const t=proposalTotals(row);return `<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(row.data.title||'Orçamento')}</h4><p>Orçamento mais recente deste planejamento${count>1?' · '+count+' orçamentos do mesmo planejamento, valores não somam':''} · ${row.data.presentedOn?'apresentado em '+fmt(row.data.presentedOn):'sem data de apresentação'} · ${esc(proposalStatusLabel(row))}</p></div></header><p>Total previsto <strong>${money(t.total)}</strong> · A simulação não gera dívida, receita ou caixa.</p></article>`;}).join(''):empty('Nenhum orçamento em aberto.'));
}
function financeInstallmentsView(){
 const ledgers=financeLedgers();
 const promises=entries('payment-promise');
 const promiseStatus={pending:'Pendente',fulfilled:'Cumprida',cancelled:'Cancelada'};
 return financeNav('installments')+financeBack()
 +section('Parcelas e recebimentos','',ledgers.length?ledgers.map(row=>financeLedgerCard(row)).join(''):empty('Nenhum parcelamento registrado. As parcelas nascem das contratações confirmadas no Planejamento.'))
 +section('Promessas de pagamento',button('Registrar promessa','data-chart-finance-promise',true),promises.length?promises.map(row=>{const d=row.data;return `<article class="chart-plan"><header class="chart-record-header"><div><h4>${money(d.amount)} · vence ${fmt(d.dueOn)}</h4><p>${d.method?esc(d.method)+' · ':''}${d.note?esc(d.note)+' · ':''}Registrada em ${row.created_at?fmt(String(row.created_at).slice(0,10)):'data a conferir'}</p></div>${status(d.status==='fulfilled'?'completed':d.status==='cancelled'?'cancelled':'pending',promiseStatus[d.status]||d.status)}</header>${d.status==='pending'?`<div class="chart-row-actions"><button type="button" class="btn secondary" data-chart-finance-promise-fulfill="${esc(row.id)}">Marcar como cumprida</button><button type="button" class="rel-link chart-danger" data-chart-finance-promise-cancel="${esc(row.id)}">Cancelar promessa</button></div>`:''}<p class="rel-muted">A promessa não altera o vencimento original da parcela.</p></article>`;}).join(''):empty('Nenhuma promessa registrada. A promessa adia o lembrete, não o vencimento.'));
}
function financeCardView(){
 const rows=financeCardRows();
 const totals=rows.reduce((sum,row)=>{for(const receipt of row.receipts){sum.gross+=Number(receipt.gross||0);if(receipt.receivedOn)sum.received+=Number(receipt.receivedNet??receipt.net??0);else sum.pending+=Number(receipt.expectedNet??receipt.net??0);}return sum;},{gross:0,received:0,pending:0});
 return financeNav('card')+financeBack()
 +section('Repasses de cartão','',`<p class="rel-muted">A compra aprovada no cartão quita a obrigação da paciente; o pendente passa a ser da operadora. A divergência entre o líquido previsto e o recebido nunca altera a dívida da paciente.</p>
 <div class="chart-totals"><div><span>Bruto em cartão</span><strong>${money(totals.gross)}</strong></div><div><span>Líquido recebido</span><strong>${money(totals.received)}</strong></div><div><span>A receber da operadora</span><strong>${money(totals.pending)}</strong></div></div>
 ${rows.length?rows.map(row=>{const received=row.receipts.filter(receipt=>receipt.receivedOn),pending=row.receipts.filter(receipt=>!receipt.receivedOn);return `<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(row.title)}</h4><p>Compra em ${fmt(row.date)} · ${money(row.gross)} · ${row.cardBrand?esc(row.cardBrand)+' · ':''}${row.cardAuthorization?'aut. '+esc(row.cardAuthorization):''}</p></div>${status(pending.length?'pending':'completed',pending.length?pending.length+' repasses pendentes':'Repasses concluídos')}</header>
 <p>Líquido recebido ${money(received.reduce((sum,receipt)=>sum+Number(receipt.receivedNet??receipt.net??0),0))} · A receber ${money(pending.reduce((sum,receipt)=>sum+Number(receipt.expectedNet??receipt.net??0),0))}</p>
 ${row.receipts.filter(receipt=>receipt.divergenceKind).map(receipt=>`<p>Parcela ${receipt.number} · divergência ${esc(receipt.divergenceKind)}${receipt.divergenceReason?' — '+esc(receipt.divergenceReason):''} · previsto ${money(receipt.expectedNet)} · recebido ${money(receipt.receivedNet)}</p>`).join('')}
 <div class="chart-row-actions">${button('Conferir repasses',`data-chart-finance-card="${esc(row.id)}" data-card-kind="${esc(row.kind)}"`,true)}</div></article>`;}).join(''):empty('Nenhuma compra no cartão registrada.')}`);
}
function financeCreditsView(){
 const credits=allFinanceCredits(),available=availableFinanceCredits();
 const totalAvailable=available.reduce((sum,credit)=>sum+creditAvailable(credit),0),totalUsed=credits.reduce((sum,credit)=>sum+Number(credit.used||0),0),pending=credits.filter(credit=>credit.status==='pending-approval'&&!credit.reversedOn);
 return financeNav('credits')+financeBack()
 +section('Créditos da paciente',`<div class="chart-row-actions">${button('Registrar depósito','data-chart-finance-deposit',true)}${button('Registrar crédito','data-chart-finance-credit')}</div>`,`<p class="rel-muted">A mesma carteira do Planejamento: um só registro compartilhado. O uso ou a transferência de crédito não gera nova receita. Sem vencimento automático arbitrário.</p>
 <div class="chart-totals"><div><span>Créditos disponíveis</span><strong>${money(totalAvailable)}</strong></div><div><span>Créditos utilizados</span><strong>${money(totalUsed)}</strong></div><div><span>Créditos registrados</span><strong>${credits.length}</strong></div></div>
 ${pending.length?`<p class="chart-record-review" role="status">${pending.length} ${pending.length===1?'crédito aguarda':'créditos aguardam'} aprovação para ficar disponível.</p>`:''}
 ${credits.length?credits.map(credit=>`<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(credit.label)}</h4><p>${esc(credit.contractTitle||'Carteira da paciente')} · ${esc(creditOriginLabel(credit.origin))} · registrado em ${credit.recordedOn?fmt(credit.recordedOn):'data a conferir'}${credit.restriction?' · Restrição: '+esc(credit.restriction):''}${credit.sourcePatientName?' · Origem: '+esc(credit.sourcePatientName):''}${credit.reversedOn?' · cancelado em '+fmt(credit.reversedOn):''}</p></div><div class="chart-record-actions">${status(credit.reversedOn?'cancelled':credit.status==='pending-approval'?'pending':'completed',creditStatusLabel(credit))}</div></header>
 <div class="chart-totals"><div><span>Valor do crédito</span><strong>${money(credit.amount)}</strong></div><div><span>Utilizado</span><strong>${money(credit.used)}</strong></div><div><span>Disponível</span><strong>${money(creditAvailable(credit))}</strong></div></div>
 ${credit.status==='pending-approval'&&!credit.reversedOn?`<div class="chart-row-actions"><button type="button" class="btn primary" data-chart-finance-credit-approve="${esc(credit.id)}" data-ledger-id="${esc(credit.ledgerId||'')}" data-ledger-version="${esc(credit.ledgerVersion??'')}">Aprovar crédito</button><button type="button" class="rel-link chart-danger" data-chart-finance-credit-reject="${esc(credit.id)}" data-ledger-id="${esc(credit.ledgerId||'')}" data-ledger-version="${esc(credit.ledgerVersion??'')}">Recusar</button></div>`:''}
 ${!credit.reversedOn&&creditAvailable(credit)>0?`<div class="chart-row-actions"><button type="button" class="btn secondary" data-chart-finance-transfer="${esc(credit.id)}" data-ledger-id="${esc(credit.ledgerId||'')}" data-ledger-version="${esc(credit.ledgerVersion??'')}">Transferir para outra paciente</button></div>`:''}
 </article>`).join(''):empty('Nenhum crédito registrado. Depósitos antecipados, permutas, indicações aprovadas e vales-presente aparecem aqui.')}`);
}
function financeHistoryView(){
 const notes=entries('fiscal-note');
 const refunds=financeLedgers().flatMap(row=>(row.data?.refunds||[]).map(refund=>({...refund,ledgerLabel:row.data?.description||row.data?.contextLabel||'Parcelamento'})));
 const transfers=financeLedgers().flatMap(row=>(row.data?.creditTransfers||[]).map(transfer=>({...transfer,ledgerLabel:row.data?.description||row.data?.contextLabel||'Parcelamento'})));
 const wallet=walletLedger();
 if(wallet)transfers.push(...(wallet.data?.creditTransfers||[]).map(transfer=>({...transfer,ledgerLabel:'Carteira da paciente'})));
 const history=state?.history||[];
 const noteStatus={pendente:'pending',emitida:'completed','em processamento':'pending',cancelada:'cancelled','substituída':'cancelled',dispensada:'cancelled'};
 return financeNav('history')+financeBack()
 +section('Notas fiscais',button('Registrar nota fiscal','data-chart-finance-note',true),notes.length?notes.map(row=>{const d=row.data;return `<article class="chart-plan"><header class="chart-record-header"><div><h4>Nota ${esc(d.number)} · ${money(d.amount)}</h4><p>Emitida em ${fmt(d.issuedOn)} · ${esc(d.issuer)} → ${esc(d.taker)}</p></div>${status(noteStatus[d.status]||'pending',d.status)}</header>${d.link?`<p><a href="${esc(d.link)}" target="_blank" rel="noreferrer">Abrir documento fiscal</a></p>`:''}${d.contractId?`<p>Vínculo com contratação registrada.</p>`:''}</article>`;}).join(''):empty('Nenhuma nota fiscal registrada. As notas emitidas externamente são registradas aqui; a integração com o emissor fiscal é futura.'))
 +section('Devoluções e estornos','',refunds.length?refunds.map(refund=>`<article class="chart-plan"><header class="chart-record-header"><div><h4>Devolução de ${money(refund.amount)} · ${esc(refund.method||'')}</h4><p>${esc(refund.ledgerLabel)} · ${refund.on?fmt(refund.on):'data a conferir'} · ${esc(refund.reason||'')}</p></div>${status('completed','Devolução registrada')}</header><p>${refund.keepAsCredit?`Mantido como crédito: ${money(refund.keepAsCredit)} · `:''}${refund.retention?`Retenção: ${money(refund.retention)} (${esc(refund.retentionReason||'sem justificativa registrada')}) · `:''}Devolvido em dinheiro: ${money(refund.cashOut??refund.amount)}</p><p class="rel-muted">A transação original de cartão, quando houver, é preservada. A correção de um lançamento incorreto é diferente de uma devolução real e fica no histórico do parcelamento.</p></article>`).join(''):empty('Nenhuma devolução registrada.'))
 +section('Transferências de crédito','',transfers.length?transfers.map(transfer=>`<article class="chart-plan"><header class="chart-record-header"><div><h4>Transferência de ${money(transfer.amount)}</h4><p>${transfer.on?fmt(transfer.on):'data a conferir'} · ${esc(transfer.reason||'')} · por ${esc(transfer.by||'Equipe')}</p></div></header><p>${esc(transfer.ledgerLabel)} → ${esc(transfer.toName||'paciente de destino')}</p></article>`).join(''):empty('Nenhuma transferência registrada.'))
 +section('Histórico','',`<details class="chart-card-details fin-history-details"><summary>Histórico da ficha · ${history.length} ${history.length===1?'registro':'registros'} — toque para abrir ou recolher</summary><div>${history.length?`<ol class="fin-history">${history.slice(0,50).map(event=>`<li><strong>${esc(chartHistoryTitle(event))}</strong>${event.occurred_at||event.created_at?` · ${fmt(String(event.occurred_at||event.created_at).slice(0,10))}`:''}</li>`).join('')}</ol>`:empty('Nenhum evento registrado.')}</div></details>`)
 +(financeLedgers().some(row=>row.data?.termHistory?.length)?section('Renegociações','',`<details class="chart-card-details fin-history-details"><summary>Histórico de renegociações — toque para abrir ou recolher</summary><div>${financeLedgers().filter(row=>row.data?.termHistory?.length).map(row=>`<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(row.data?.description||row.data?.contextLabel||'Parcelamento')}</h4></div></header>${R.termHistoryMarkup(row.data.termHistory)}</article>`).join('')}</div></details>`):'');
}
function financePanel(){switch(financeView.mode){case 'contracts':return financeContractsView();case 'installments':return financeInstallmentsView();case 'card':return financeCardView();case 'credits':return financeCreditsView();case 'history':return financeHistoryView();default:return financeOverviewView();}}
function bindFinance(){}
function financeLedgerModal(id){
 const row=financeLedgers().find(item=>item.id===id)||(walletLedger()?.id===id?walletLedger():null);
 if(!row)return B.toast('Atualize a ficha para consultar as parcelas.');
 const d=row.data||{},computed=row.computed||row,schedule=ledgerScheduleRows(row),payments=(d.collectionPlan?.payments||[]).filter(payment=>!payment.reversedOn);
 const scheduleList=(title,rows,render)=>`<section class="chart-payment-list"><h4>${title}</h4>${rows.length?`<ul>${rows.map(render).join('')}</ul>`:empty('Nenhum registro nesta seção.')}</section>`;
 const statusLabel={paid:'Quitada',overdue:'Vencida',due_today:'Vence hoje',current:'A vencer',undated:'Sem vencimento'};
 const closed=(d.collectionPlan?.closedSchedules||[]).flatMap(group=>group.entries||[]).map(entry=>({dueOn:entry.dueOn,amount:entry.amount}));
 const card=row.cardSettlement?`<section class="chart-payment-list"><h4>Repasses do cartão</h4><ul>${(row.cardSettlement.receipts||[]).map(receipt=>`<li><strong>Repasse ${esc(receipt.number)} · ${money(receipt.gross)} bruto</strong><p>Previsão ${esc(receipt.dueOn?fmt(receipt.dueOn):'a conferir')} · ${receipt.receivedOn?'Recebido em '+esc(fmt(receipt.receivedOn)):'Pendente'} · Líquido ${money(receipt.receivedNet??receipt.expectedNet??receipt.net)}</p></li>`).join('')}</ul></section>`:'';
 const refunds=(d.refunds||[]).length?`<section class="chart-payment-list"><h4>Devoluções registradas</h4><ul>${d.refunds.map(refund=>`<li><strong>${money(refund.amount)}</strong> · ${esc(refund.method||'')} · ${refund.on?fmt(refund.on):'data a conferir'} · ${esc(refund.reason||'')}</li>`).join('')}</ul></section>`:'';
 const history=(d.termHistory||[]).length?`<section class="chart-payment-list"><h4>Histórico de alterações</h4>${R.termHistoryMarkup(d.termHistory)}</section>`:'';
 B.modal('Parcelas · '+(d.description||d.contextLabel||'Parcelamento'),`<div class="chart-installments-view"><p>Saldo em aberto da paciente <strong>${money(computed.balance)}</strong></p>${scheduleList('Calendário da paciente',schedule,item=>`<li><strong>Parcela ${esc(item.number)} · ${money(item.amount)}</strong><p>Vencimento ${esc(item.dueOn?fmt(item.dueOn):'a conferir')} · ${statusLabel[item.status]}${item.paid>0?' · Pago '+money(item.paid):''}${item.remaining>0?' · Restam '+money(item.remaining):''}</p></li>`)}${closed.length?scheduleList('Parcelas renegociadas (substituídas)',closed,item=>`<li><strong>Renegociada · ${money(item.amount)}</strong><p>Vencimento ${esc(item.dueOn?fmt(item.dueOn):'a conferir')}</p></li>`):''}${scheduleList('Pagamentos registrados',payments,item=>`<li><strong>${money(item.amount)}</strong> · ${esc(item.paidOn?fmt(item.paidOn):'Data não informada')} · ${esc(item.method||'Forma não informada')}${item.payerName?' · Pago por '+esc(item.payerName):''}</li>`)}${card}${refunds}${history}<div class="chart-row-actions">${Number(computed.balance)>0?button('Registrar pagamento',`data-chart-pay="${esc(row.id)}"`,true):''}${Number(computed.balance)>0?button('Renegociar',`data-chart-finance-replan="${esc(row.id)}"`):''}${button('Devolver valor',`data-chart-finance-refund="${esc(row.id)}"`)}${clubCancelButton(row)}</div></div>`);
 for(const btn of B.editor.querySelectorAll('[data-chart-pay],[data-chart-finance-replan],[data-chart-finance-refund],[data-chart-club-cancel]'))btn.addEventListener('click',()=>{const id=btn.dataset.chartPay||btn.dataset.chartFinanceReplan||btn.dataset.chartFinanceRefund||btn.dataset.chartClubCancel;if(btn.hasAttribute('data-chart-pay'))paymentEditor(id);else if(btn.hasAttribute('data-chart-finance-replan'))financeReplanEditor(id);else if(btn.hasAttribute('data-chart-club-cancel'))cancelClubEditor(id);else financeRefundEditor(id);});
}
function financeDepositEditor(){
 if(B.canWrite?.()===false)return B.toast('Seu acesso não permite registrar depósitos.');
 const wallet=walletLedger();
 if(B.modal('Registrar depósito antecipado',`<form id="chart-finance-deposit-form"><p><strong>${esc(person().name)}</strong> · ${wallet?'Carteira com '+money(availableFinanceCredits().filter(credit=>credit.wallet).reduce((sum,credit)=>sum+creditAvailable(credit),0))+' disponíveis':'Primeiro depósito: a carteira será criada.'}</p><p>O depósito efetivamente recebido gera entrada no caixa e crédito monetário na carteira. A utilização posterior não gera segunda entrada no caixa.</p><div class="chart-form-grid">${field('Valor do depósito (R$) *',number('amount','','required min="0.01"'))}${field('Forma de recebimento *',`<select name="method" required>${options(['Pix','Dinheiro','Transferência','Boleto','Cartão de débito'].map(method=>[method,method]),'Pix')}</select>`)}</div><div class="chart-form-grid">${field('Data real do depósito *',input('paidOn',today(),'date',`required max="${today()}"`))}${field('Observação',input('note','','text','maxlength="1000" placeholder="Opcional"'))}</div><div class="rel-form-actions"><button class="btn primary">Confirmar depósito</button></div></form>`)===false)return;
 const form=$('chart-finance-deposit-form'),requestId=uuid();
 form.onsubmit=event=>{event.preventDefault();const values=new FormData(form);B.submit(form,'finance-patient-deposit',{personId:person().id,version:wallet?.version||0,amount:Number(values.get('amount')),method:values.get('method'),paidOn:values.get('paidOn'),note:values.get('note')?.trim()||undefined,requestId},'Depósito registrado. O crédito já está disponível na carteira.');};
}
function financeCreditEditor(){
 if(B.canWrite?.()===false)return B.toast('Seu acesso não permite registrar créditos.');
 const wallet=walletLedger();
 const origins=[['indication','Indicação'],['bonus','Bonificação'],['voucher','Vale-presente'],['barter','Permuta'],['overpayment','Pagamento excedente'],['cancellation','Cancelamento'],['other','Outro']];
 if(B.modal('Registrar crédito na carteira',`<form id="chart-finance-credit-form"><p><strong>${esc(person().name)}</strong></p><p>Indicação e bonificação só entram na carteira depois da aprovação. Créditos não geram entrada fictícia de dinheiro.</p><div class="chart-form-grid">${field('Descrição do crédito *',input('label','','text','required maxlength="300" placeholder="Ex.: Indicação da Maria"'))}${field('Valor (R$) *',number('amount','','required min="0.01"'))}</div><div class="chart-form-grid">${field('Origem *',`<select name="origin" required>${options(origins,'indication')}</select>`)}${field('Data real do crédito *',input('recordedOn',today(),'date',`required max="${today()}"`))}</div>${field('Restrição (opcional)',input('restriction','','text','maxlength="500" placeholder="Ex.: somente para botox"'))}<p data-finance-credit-note class="rel-muted">A indicação será registrada como pendente e só ficará disponível após a aprovação.</p><div class="rel-form-actions"><button class="btn primary">Registrar crédito</button></div></form>`)===false)return;
 const form=$('chart-finance-credit-form'),requestId=uuid(),origin=form.elements.origin,note=form.querySelector('[data-finance-credit-note]');
 const sync=()=>{note.textContent=['indication','bonus'].includes(origin.value)?'A indicação/bonificação será registrada como pendente e só ficará disponível após a aprovação.':'O crédito ficará disponível na carteira após o registro.';};
 origin.addEventListener('change',sync);sync();
 form.onsubmit=event=>{event.preventDefault();const values=new FormData(form),status=['indication','bonus'].includes(values.get('origin'))?'pending-approval':'active';B.submit(form,'finance-credit-create',{personId:person().id,version:wallet?.version||0,credit:{label:values.get('label'),amount:Number(values.get('amount')),recordedOn:values.get('recordedOn'),origin:values.get('origin'),status,restriction:values.get('restriction')?.trim()||undefined},requestId},status==='pending-approval'?'Crédito registrado como pendente de aprovação.':'Crédito registrado na carteira.');};
}
async function financeCreditApproveEditor(creditId,ledgerId,ledgerVersion,approved){
 if(B.canWrite?.()===false)return B.toast('Seu acesso não permite aprovar créditos.');
 const ledger=financeLedgers().find(item=>item.id===ledgerId)||(walletLedger()?.id===ledgerId?walletLedger():null);
 const credit=[...serviceCredits(),...walletCredits()].find(item=>item.id===creditId);
 if(!ledger||!credit)return B.toast('Atualize a ficha para decidir sobre este crédito.');
 if(!approved){
  if(B.modal('Recusar crédito',`<form id="chart-finance-credit-reject-form"><p><strong>${esc(credit.label)}</strong> · ${money(credit.amount)}</p><p>O crédito será cancelado com o motivo registrado. Nenhum valor entra ou sai do caixa.</p>${field('Motivo da recusa *',`<textarea name="reason" rows="3" maxlength="1000" required></textarea>`)}<div class="rel-form-actions"><button class="btn primary">Confirmar recusa</button></div></form>`)===false)return;
  const form=$('chart-finance-credit-reject-form'),requestId=uuid();
  form.onsubmit=event=>{event.preventDefault();B.submit(form,'finance-credit-approve',{ledgerId:ledger.id,version:Number(ledgerVersion),creditId,approved:false,reason:form.elements.reason.value,requestId},'Crédito recusado e cancelado.');};
  return;
 }
 const ok=await R.confirmImpact({title:'Aprovar crédito',intro:'Após a aprovação, o crédito aparece automaticamente na carteira e pode ser usado.',lines:[{label:'Crédito',from:credit.label,to:money(credit.amount)+' disponível'},{label:'Origem',from:creditOriginLabel(credit.origin),to:'Liberado'}],okLabel:'Aprovar crédito'});
 if(!ok)return;
 try{await B.saved('finance-credit-approve',{ledgerId:ledger.id,version:Number(ledgerVersion),creditId,approved:true,approvedBy:'Equipe',requestId:uuid()},'Crédito aprovado e disponível na carteira.');}catch(error){B.toast(error.message);}
}
async function financeTransferEditor(creditId,ledgerId,ledgerVersion){
 if(B.canWrite?.()===false)return B.toast('Seu acesso não permite transferir créditos.');
 const ledger=financeLedgers().find(item=>item.id===ledgerId)||(walletLedger()?.id===ledgerId?walletLedger():null);
 const credit=[...serviceCredits(),...walletCredits()].find(item=>item.id===creditId);
 if(!ledger||!credit)return B.toast('Atualize a ficha para transferir este crédito.');
 const available=creditAvailable(credit);
 if(available<=0)return B.toast('Este crédito não tem saldo disponível para transferir.');
 let patients=[];
 try{const state=await B.api('relationship-state');patients=(state.patients||[]).filter(patient=>patient.id!==person().id&&!patient.archived);}catch{patients=[];}
 if(B.modal('Transferir crédito',`<form id="chart-finance-transfer-form"><p><strong>${esc(credit.label)}</strong> · ${money(available)} disponíveis${credit.restriction?' · Restrição: '+esc(credit.restriction):''}</p><p>Uma única operação: reduz a origem e aumenta o destino, preservando a natureza e as restrições do crédito. Não gera nova receita, pagamento ou movimentação bancária.</p>${field('Paciente de destino *',patients.length?`<select name="destPersonId" required>${options(patients.map(patient=>[patient.id,patient.name||'Paciente']))}</select>`:`<input name="destPersonId" type="text" required placeholder="Não foi possível listar as pacientes — informe o identificador">`)}<div class="chart-form-grid">${field('Valor a transferir (R$) *',number('amount',available,'required min="0.01"'))}${field('Motivo *',input('reason','','text','required maxlength="1000" placeholder="Ex.: presente para a irmã"'))}</div><div class="rel-form-actions"><button class="btn primary">Confirmar transferência</button></div></form>`)===false)return;
 const form=$('chart-finance-transfer-form'),requestId=uuid();
 form.onsubmit=event=>{event.preventDefault();const values=new FormData(form);B.submit(form,'finance-credit-transfer',{sourceLedgerId:ledger.id,version:Number(ledgerVersion),creditId,destPersonId:values.get('destPersonId'),amount:Number(values.get('amount')),reason:values.get('reason'),requestId},'Transferência registrada. A soma dos saldos foi preservada.');};
}
function refundEligible(ledger){
 const d=ledger.data||{};
 if(d.walletLedger===true)return {eligible:contractSettlementBreakdownWallet(d),paid:null,refunded:0,retained:0,wallet:true};
 const paid=Number(ledger.computed?.totalReceived??ledger.totalReceived??0);
 const refunded=(d.refunds||[]).reduce((sum,row)=>sum+Number(row.amount||0),0);
 const retained=(d.refunds||[]).reduce((sum,row)=>sum+Number(row.retention||0),0);
 return {eligible:Math.max(0,paid-refunded-retained),paid,refunded,retained,wallet:false};
}
function contractSettlementBreakdownWallet(data){return (data.settlementCredits||[]).filter(credit=>!credit.reversedOn&&credit.status!=='pending-approval').reduce((sum,credit)=>sum+Math.max(0,Number(credit.amount||0)-Number(credit.used||0)),0);}
function financeRefundEditor(ledgerId){
 if(B.canWrite?.()===false)return B.toast('Seu acesso não permite registrar devoluções.');
 const ledger=financeLedgers().find(item=>item.id===ledgerId)||(walletLedger()?.id===ledgerId?walletLedger():null);
 if(!ledger)return B.toast('Atualize a ficha para registrar a devolução.');
 const eligible=refundEligible(ledger);
 if(eligible.eligible<=0)return B.toast('Não há valor elegível para devolver neste parcelamento.');
 const d=ledger.data||{};
 if(B.modal('Registrar devolução',`<form id="chart-finance-refund-form"><p><strong>${esc(d.description||d.contextLabel||'Parcelamento')}</strong></p><p>Valor elegível: <strong>${money(eligible.eligible)}</strong>${eligible.paid!==null?` · Pago: ${money(eligible.paid)} · Já devolvido: ${money(eligible.refunded)}${eligible.retained?` · Retido: ${money(eligible.retained)}`:''}`:' · Créditos disponíveis na carteira'}</p><p class="rel-muted">A devolução por Pix preserva a transação original de cartão e os repasses. O saldo devedor só cai se a contratação for ajustada no Planejamento. Correção de lançamento incorreto é diferente de devolução real.</p><div class="chart-form-grid">${field('Valor a devolver (R$) *',number('amount','','required min="0.01"'))}${field('Forma da devolução *',`<select name="method" required>${options(['Pix','Dinheiro','Transferência','Boleto','Cartão de débito'].map(method=>[method,method]),'Pix')}</select>`)}</div>${field('Motivo *',`<textarea name="reason" rows="3" maxlength="1000" required placeholder="Ex.: procedimento cancelado pela paciente"></textarea>`)}${eligible.wallet?'':`<div class="chart-form-grid">${field('Retenção (R$)',number('retention','','min="0"'))}${field('Manter como crédito (R$)',number('keepAsCredit','','min="0"'))}</div>${field('Justificativa da retenção (obrigatória se houver retenção)',`<textarea name="retentionReason" rows="2" maxlength="1000" placeholder="Ex.: taxa administrativa acordada"></textarea>`)}`}<p data-finance-refund-preview aria-live="polite"></p><div class="rel-form-actions"><button class="btn primary">Confirmar devolução</button></div></form>`)===false)return;
 const form=$('chart-finance-refund-form'),requestId=uuid(),preview=form.querySelector('[data-finance-refund-preview]');
 const sync=()=>{
  const amount=Number(form.elements.amount.value||0),retention=Number(form.elements.retention?.value||0),keep=Number(form.elements.keepAsCredit?.value||0),cash=Math.max(0,amount-keep);
  preview.textContent=amount>0?`Prévia: devolver ${money(amount)}${retention?` · retenção ${money(retention)}`:''}${keep?` · ${money(keep)} ficam como crédito na carteira`:''} · saída de caixa ${money(cash)}${amount+retention>eligible.eligible?' · Acima do elegível ('+money(eligible.eligible)+')':''}`:'';
 };
 form.addEventListener('input',sync);sync();
 form.onsubmit=event=>{
  event.preventDefault();const values=new FormData(form),amount=Number(values.get('amount')),retention=Number(values.get('retention')||0),keep=Number(values.get('keepAsCredit')||0);
  if(amount<=0||amount>eligible.eligible){$('rel-editor-error').textContent='Informe um valor entre R$ 0,01 e o elegível ('+money(eligible.eligible)+').';return;}
  if(amount+retention>eligible.eligible){$('rel-editor-error').textContent='O valor mais a retenção excede o elegível ('+money(eligible.eligible)+').';return;}
  if(retention>0&&!String(values.get('retentionReason')||'').trim()){$('rel-editor-error').textContent='Informe a justificativa da retenção.';return;}
  if(keep>amount){$('rel-editor-error').textContent='O valor mantido como crédito não pode superar a devolução.';return;}
  B.submit(form,'finance-patient-refund',{ledgerId:ledger.id,version:ledger.version,amount,method:values.get('method'),reason:values.get('reason'),retention:retention||undefined,retentionReason:String(values.get('retentionReason')||'').trim()||undefined,keepAsCredit:keep||undefined,requestId},'Devolução registrada. A despesa saiu do caixa e o histórico foi preservado.');
 };
}
const isClubLedger=row=>{const d=row?.data||{};return !d.clubCancellation&&d.collectionPlan?.mode!=='cancelled'&&(d.context?.type==='club'||d.contextSnapshot?.catalogType==='annual-club'||/clube do botox|glow 365|clube da pele|pele em dia/i.test(String(d.description||d.contextLabel||'')));};
const clubCancelButton=row=>row&&isClubLedger(row)?button('Cancelar clube',`data-chart-club-cancel="${esc(row.id)}"`):'';
function cancelClubEditor(ledgerId){
 if(B.canWrite?.()===false)return B.toast('Seu acesso não permite cancelar o clube.');
 const ledger=financeLedgers().find(item=>item.id===ledgerId);
 if(!ledger)return B.toast('Atualize a ficha para cancelar o clube.');
 const d=ledger.data||{},computed=ledger.computed||ledger,refunded=(d.refunds||[]).reduce((sum,row)=>sum+Number(row.amount||0),0),future=Math.max(0,Number(d.installments||0)-Number(computed.paidCount??d.paidCount??0));
 if(B.modal('Cancelar clube',`<form id="chart-club-cancel-form"><p><strong>${esc(d.description||d.contextLabel||'Clube')}</strong></p><div class="chart-totals"><div><span>Parcelas futuras canceladas</span><strong>${future}</strong></div><div><span>Saldo que sai da cobrança</span><strong>${money(computed.balance)}</strong></div><div><span>Devolução já registrada</span><strong>${money(refunded)}</strong></div></div><p>Encerra o clube e cancela as parcelas futuras. Pagamentos, devolução e histórico ficam como estão.</p>${field('Motivo do cancelamento *','<textarea name="reason" rows="3" maxlength="1000" required placeholder="Ex.: paciente gestante, cancelou o clube"></textarea>')}<label class="chart-check"><input type="checkbox" name="distrato"> Gerar o distrato depois (Termo de Cancelamento em Documentos)</label><div class="rel-form-actions"><button class="btn primary">Confirmar cancelamento do clube</button></div></form>`,{compact:'sheet'})===false)return;
 const form=$('chart-club-cancel-form'),requestId=uuid();
 form.onsubmit=async event=>{event.preventDefault();const reason=form.elements.reason.value.trim(),distrato=form.elements.distrato.checked;if(!reason)return;
  try{await B.saved('finance-club-cancel',{id:ledger.id,version:ledger.version,reason,requestId},'Clube cancelado. Parcelas futuras canceladas e histórico preservado.');B.editor?.close?.();if(distrato)B.setTab?.('documentos');}catch(error){B.toast(error.message);}};
}
function financeReplanEditor(ledgerId){
 if(B.canWrite?.()===false)return B.toast('Seu acesso não permite renegociar.');
 const candidates=financeLedgers().filter(item=>!item.cardSettlement&&Number((item.computed||item).balance||0)>0);
 if(!ledgerId){
  if(candidates.length===1)return financeReplanEditor(candidates[0].id);
  const snapshot=financialSnapshot();
  if(B.modal('Renegociar saldo',`<div class="fin-detail">${candidates.length?`<p class="rel-muted">Escolha o saldo que vai renegociar:</p><ul class="fin-detail-list">${candidates.map(item=>{const d=item.data||{},balance=Number((item.computed||item).balance||0);return `<li class="fin-detail-row"><div><strong>${esc(d.description||d.contextLabel||'Parcelamento')}</strong><small>Saldo em aberto${(item.computed||item).nextDueOn?' · próxima '+fmt((item.computed||item).nextDueOn):''}</small></div><b>${money(balance)}</b><button type="button" class="rel-link" data-replan-pick="${esc(item.id)}">Renegociar este saldo</button></li>`;}).join('')}</ul>`:snapshot.balance>0?`<p>Há saldo de <strong>${money(snapshot.balance)}</strong>, mas nenhum parcelamento vinculado para renegociar. Crie o parcelamento do saldo para definir forma, parcelas e vencimentos.</p><div class="chart-row-actions">${button('Novo parcelamento do saldo','data-chart-installment',true)}</div>`:'<p class="fin-detail-empty">Nenhum saldo em aberto para renegociar.</p>'}</div>`,{compact:'sheet'})===false)return;
  for(const btn of B.editor.querySelectorAll('[data-replan-pick]'))btn.addEventListener('click',()=>financeReplanEditor(btn.dataset.replanPick));
  return;
 }
 const ledger=financeLedgers().find(item=>item.id===ledgerId);
 if(!ledger)return B.toast('Atualize a ficha para renegociar.');
 const computed=ledger.computed||ledger,balance=Number(computed.balance||0);
 if(balance<=0)return B.toast('Este parcelamento não tem saldo em aberto para renegociar.');
 const d=ledger.data||{},remaining=Math.max(1,Number(d.installments||0)-Number(d.paidCount||0)),currentFirst=computed.nextDueOn||d.firstDueOn||today();
 const methods=['Pix','Cartão de crédito','Link de pagamento','Cartão de débito','Boleto','Transferência','Dinheiro'];
 const currentMethod=methods.includes(d.paymentMethod)?d.paymentMethod:'Pix';
 const hasCard=(ledger.cardSettlement?.receipts||[]).some(receipt=>receipt.receivedOn);
 if(B.modal('Renegociar saldo',`<form id="chart-finance-replan-form" class="fin-replan-form"><div class="fin-detail-head"><div><span>Saldo em aberto</span><strong>${money(balance)}</strong></div><p>${esc(d.description||d.contextLabel||'Parcelamento')}</p></div><p class="rel-muted">Só o calendário em aberto muda. Pagamentos anteriores e procedimentos ficam como estão; as parcelas substituídas ficam no histórico.</p>${hasCard?'<p class="chart-record-review" role="status">Há repasses de cartão já confirmados: confira os repasses antes de confirmar.</p>':''}<div class="chart-form-grid">${field('Forma de pagamento *',`<select name="paymentMethod" required>${options(methods.map(method=>[method,method]),currentMethod)}</select>`)}${field('Novas parcelas *',input('installments',remaining,'number','required min="1" max="120" step="1"'))}</div><div class="chart-form-grid">${field('Primeiro vencimento *',input('firstDueOn',currentFirst,'date','required'))}${field('Intervalo',`<select name="schedule">${options([['monthly','Mensal, no mesmo dia'],['days30','A cada 30 dias']],'monthly')}</select>`)}</div><p data-finance-replan-preview class="fin-detail-note" aria-live="polite"></p><div class="rel-form-actions fin-replan-actions"><button class="btn primary">Simular e confirmar</button></div></form>`,{compact:'sheet'})===false)return;
 const form=$('chart-finance-replan-form'),requestId=uuid(),preview=form.querySelector('[data-finance-replan-preview]');
 const simulate=()=>{
  const count=Math.max(1,Number(form.elements.installments.value||1)),cents=Math.round(balance*100),base=Math.floor(cents/count),extra=cents%count,parts=Array.from({length:count},(_,index)=>(base+(index<extra?1:0))/100);
  const label=parts.length>1&&parts[0]===parts[parts.length-1]?count+' parcelas de '+money(parts[0]):parts.map(value=>money(value)).join(' + ');
  preview.textContent=`Simulação: ${label} no ${form.elements.paymentMethod.value} · primeiro vencimento ${fmt(form.elements.firstDueOn.value||currentFirst)} · saldo total ${money(balance)} (sem alteração).`;
  return {count,firstDueOn:form.elements.firstDueOn.value,paymentMethod:form.elements.paymentMethod.value,schedule:form.elements.schedule.value};
 };
 form.addEventListener('input',simulate);form.addEventListener('change',simulate);simulate();
 form.onsubmit=async event=>{
  event.preventDefault();const {count,firstDueOn,paymentMethod,schedule}=simulate();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(firstDueOn)){$('rel-editor-error').textContent='Informe o primeiro vencimento da renegociação.';return;}
  const ok=await R.confirmImpact({title:'Confirmar renegociação',intro:'O calendário em aberto será substituído. Os pagamentos anteriores ficam preservados.',lines:[{label:'Forma de pagamento',from:d.paymentMethod||'Não informada',to:paymentMethod},{label:'Parcelas',from:String(remaining),to:String(count)+' parcelas '+(schedule==='monthly'?'mensais':'a cada 30 dias')},{label:'Primeiro vencimento',from:fmt(currentFirst),to:fmt(firstDueOn)},{label:'Saldo devedor',from:money(balance),to:money(balance)+' (sem alteração)'}],okLabel:'Confirmar renegociação'});
  if(!ok)return;
  try{await B.saved('finance-replan',{id:ledger.id,version:ledger.version,installments:count,firstDueOn,schedule,paymentMethod,requestId},'Renegociação registrada. As parcelas substituídas ficaram marcadas como renegociadas.');B.editor?.close?.();}catch(error){B.toast(error.message);}
 };
}
function financeFiscalNoteEditor(){
 if(B.canWrite?.()===false)return B.toast('Seu acesso não permite registrar notas fiscais.');
 if(B.modal('Registrar nota fiscal',`<form id="chart-finance-note-form"><p>Notas emitidas externamente são registradas e anexadas aqui. A integração com o emissor fiscal é futura.</p><div class="chart-form-grid">${field('Número da nota *',input('number','','text','required maxlength="100"'))}${field('Data de emissão *',input('issuedOn',today(),'date','required'))}</div><div class="chart-form-grid">${field('Valor (R$) *',number('amount','','required min="0.01"'))}${field('Situação *',`<select name="status" required>${options([['pendente','Pendente'],['emitida','Emitida'],['em processamento','Em processamento'],['cancelada','Cancelada'],['substituída','Substituída'],['dispensada','Dispensada']],'emitida')}</select>`)}</div><div class="chart-form-grid">${field('Prestador *',input('issuer','Clínica Geane','text','required maxlength="300"'))}${field('Tomador *',input('taker',person().name,'text','required maxlength="300"'))}</div>${field('Link do documento (PDF/XML)',input('link','','text','maxlength="1000" placeholder="https://…"'))}<div class="rel-form-actions"><button class="btn primary">Registrar nota fiscal</button></div></form>`)===false)return;
 const form=$('chart-finance-note-form'),requestId=uuid();
 form.onsubmit=event=>{event.preventDefault();const values=new FormData(form);B.saved('patient-chart-save',{personId:person().id,id:null,version:0,kind:'fiscal-note',data:{number:values.get('number'),issuedOn:values.get('issuedOn'),amount:Number(values.get('amount')),issuer:values.get('issuer'),taker:values.get('taker'),status:values.get('status'),link:values.get('link')?.trim()||undefined},requestId},'Nota fiscal registrada.').then(()=>B.editor?.close?.()).catch(error=>B.toast(error.message));};
}
function financePromiseEditor(){
 if(B.canWrite?.()===false)return B.toast('Seu acesso não permite registrar promessas.');
 if(B.modal('Registrar promessa de pagamento',`<form id="chart-finance-promise-form"><p>A promessa adia o lembrete, não o vencimento original da parcela. Nenhuma cobrança é enviada automaticamente.</p><div class="chart-form-grid">${field('Valor prometido (R$) *',number('amount','','required min="0.01"'))}${field('Vencimento da promessa *',input('dueOn','','date','required'))}</div><div class="chart-form-grid">${field('Forma prevista',`<select name="method">${options([['Pix','Pix'],['Dinheiro','Dinheiro'],['Transferência','Transferência'],['Boleto','Boleto'],['Cartão de débito','Cartão de débito'],['Cartão de crédito','Cartão de crédito']],'Pix')}</select>`)}</div>${field('Observação',`<textarea name="note" rows="2" maxlength="1000" placeholder="Ex.: paga na próxima visita"></textarea>`)}<div class="rel-form-actions"><button class="btn primary">Registrar promessa</button></div></form>`)===false)return;
 const form=$('chart-finance-promise-form'),requestId=uuid();
 form.onsubmit=event=>{event.preventDefault();const values=new FormData(form);B.saved('patient-chart-save',{personId:person().id,id:null,version:0,kind:'payment-promise',data:{amount:Number(values.get('amount')),dueOn:values.get('dueOn'),method:values.get('method'),note:values.get('note')?.trim()||undefined,status:'pending'},requestId},'Promessa registrada. O vencimento original não mudou.').then(()=>B.editor?.close?.()).catch(error=>B.toast(error.message));};
}
async function financePromiseStatus(id,fulfilled){
 const row=entry(id);
 if(!row||row.kind!=='payment-promise')return;
 const ok=await R.confirmImpact({title:fulfilled?'Marcar promessa como cumprida':'Cancelar promessa',intro:fulfilled?'O pagamento prometido foi recebido?':'A promessa será cancelada e ficará no histórico.',lines:[{label:'Promessa',from:money(row.data.amount)+' · vence '+fmt(row.data.dueOn),to:fulfilled?'Cumprida':'Cancelada'}],okLabel:fulfilled?'Confirmar cumprimento':'Cancelar promessa'});
 if(!ok)return;
 try{await B.saved('patient-chart-save',{personId:person().id,id:row.id,version:row.version,kind:'payment-promise',data:{...row.data,status:fulfilled?'fulfilled':'cancelled'},requestId:uuid()},fulfilled?'Promessa marcada como cumprida.':'Promessa cancelada.');B.editor?.close?.();}catch(error){B.toast(error.message);}
}
function financeCardEditor(id,kind){
 if(kind==='ledger')return cardPaymentsEditor(id);
 const row=financeCardRows().find(item=>item.id===id&&item.kind==='revenue');
 if(!row)return B.toast('Atualize a ficha para consultar os repasses.');
 const data={...row.data,patient:person().name,procedure:row.title};
 if(B.modal('Repasses do cartão',R.renderCardSettlements({id:row.id,version:row.version,data,receipts:row.receipts}))===false)return;
 R.bindCardSettlements(B.editor,{id:row.id,version:row.version,data,receipts:row.receipts},(form,body)=>B.submit(form,'finance-card-settlement',body,'Controle de repasses atualizado.'),message=>{$('rel-editor-error').textContent=message;});
}
function financeStatementData(fromOn,toOn){
 const snapshot=financialSnapshot(),controls=contractControls(),covered=new Set(controls.map(row=>row.ledgerId).filter(Boolean));
 const inPeriod=on=>on&&(!fromOn||on>=fromOn)&&(!toOn||on<=toOn);
 const addMonths=(on,months)=>{if(!on)return null;const date=new Date(on+'T12:00:00');date.setMonth(date.getMonth()+months);return date.toISOString().slice(0,10);};
 const payments=[];
 // Contratos: a timeline já junta histórico, cartão e recebimentos sem duplicar.
 for(const row of controls)for(const payment of row.installmentTimeline?.payments||[])if(Number(payment.amount)>0)payments.push({on:payment.on||null,amount:Number(payment.amount),method:payment.method||null,source:row.title||'Contratação',payerName:payment.payerName||null});
 // Parcelamentos fora de contrato: plano de cobrança, legado (entrada+parcelas pagas) e cartão.
 for(const ledger of financeLedgers()){
  if(covered.has(ledger.id))continue;
  const d=ledger.data||{},label=d.description||d.contextLabel||ledger.contextDisplay?.label||'Parcelamento';
  if(ledger.cardSettlement){payments.push({on:ledger.cardSettlement.data.date||d.saleDate||null,amount:Number(ledger.cardSettlement.data.gross||0),method:d.paymentMethod||'Cartão de crédito',source:label});continue;}
  const planPayments=(d.collectionPlan?.payments||[]).filter(payment=>!payment.reversedOn);
  if(planPayments.length){for(const payment of planPayments)payments.push({on:payment.paidOn||null,amount:Number(payment.amount||0),method:payment.method||d.paymentMethod||null,source:label,payerName:payment.payerName||null});continue;}
  if(Number(d.downPayment)>0)payments.push({on:d.saleDate||null,amount:Number(d.downPayment),method:d.paymentMethod||null,source:label+' · entrada'});
  const paidCount=Number(d.paidCount||0);
  for(let index=0;index<paidCount;index++){const amount=Number(d.installmentAmounts?.[index]??d.installmentValueOverride??ledger.computed?.installmentValue??ledger.installmentValue??0);if(amount>0)payments.push({on:addMonths(d.firstDueOn,index),amount,method:d.paymentMethod||null,source:label+' · parcela '+(index+1+Number(d.installmentNumberOffset||0))});}
 }
 const deposits=(finance?.revenue||[]).filter(root=>!root.archived&&String(root.data?.installmentReceipt||'').startsWith('deposit:')&&((root.data?.personId||root.integration?.personId)===person()?.id)).map(root=>({on:root.data?.date,amount:Number(root.data?.gross||0),method:root.data?.paymentMethod,source:'Depósito antecipado — créditos da paciente',payerName:root.data?.payerName||null}));
 const allPayments=[...payments,...deposits].filter(payment=>payment.amount>0);
 const dated=allPayments.filter(payment=>inPeriod(payment.on));
 const undated=allPayments.filter(payment=>!payment.on);
 const detailedTotal=allPayments.reduce((sum,payment)=>sum+payment.amount,0);
 const undocumentedPaid=Math.max(0,Math.round((Number(snapshot.paid||0)-detailedTotal)*100)/100);
 const periodPayments=[...dated,...undated].sort((a,b)=>String(a.on||'9999').localeCompare(String(b.on||'9999')));
 // Parcelas em aberto: contratos + parcelamentos, sempre todas (vencidas e futuras).
 const open=[];
 for(const row of controls)for(const item of row.patientDue?.entries||[])if((item.remaining??item.amount)>0)open.push({label:row.title||'Contratação',dueOn:item.dueOn||null,amount:Number(item.remaining??item.amount),ledgerId:row.ledgerId||null,number:item.number||null});
 for(const ledger of financeLedgers()){
  if(covered.has(ledger.id)||ledger.cardSettlement)continue;
  const d=ledger.data||{},label=d.description||d.contextLabel||ledger.contextDisplay?.label||'Parcelamento',computed=ledger.computed||ledger,schedule=ledgerScheduleRows(ledger).filter(item=>item.remaining>0);
  if(schedule.length){for(const item of schedule)open.push({label,dueOn:item.dueOn,amount:item.remaining,ledgerId:ledger.id,number:item.number});continue;}
  const balance=Number(computed.balance||0);
  if(balance>0){const next=Number(computed.nextAmount||0);if(next>0&&computed.nextDueOn)open.push({label,dueOn:computed.nextDueOn,amount:Math.min(next,balance),ledgerId:ledger.id});const rest=Math.round((balance-Math.min(next,balance))*100)/100;if(rest>0.004||!next)open.push({label,dueOn:next?null:computed.nextDueOn||null,amount:next?rest:balance,ledgerId:ledger.id});}
 }
 const openTotal=open.reduce((sum,item)=>sum+item.amount,0);
 const undocumentedOpen=Math.max(0,Math.round((Number(snapshot.balance||0)-openTotal)*100)/100);
 if(undocumentedOpen>0.004)open.push({label:'Saldo em aberto sem vencimento detalhado',dueOn:null,amount:undocumentedOpen});
 open.sort((a,b)=>String(a.dueOn||'9999').localeCompare(String(b.dueOn||'9999')));
 const credits=availableFinanceCredits();
 const refunds=financeLedgers().flatMap(row=>(row.data?.refunds||[]).map(refund=>({on:refund.on,amount:refund.amount,method:refund.method,source:row.data?.description||row.data?.contextLabel||'Parcelamento'})));
 return {snapshot,payments:periodPayments,undocumentedPaid,open,credits,refunds:refunds.filter(refund=>inPeriod(refund.on))};
}
function financeStatementEditor(){
 const fromOn=String(today()).slice(0,4)+'-01-01',toOn=today();
 if(B.modal('Extrato da paciente',`<form id="chart-finance-statement-form" class="fin-statement-form"><p class="fin-statement-note">Versão para a paciente: sem custos internos, taxas, margens, tributos internos, auditoria ou dados de terceiros.</p><div class="chart-form-grid">${field('De',input('fromOn',fromOn,'date'))}${field('Até',input('toOn',toOn,'date'))}</div><div id="chart-finance-statement-preview"></div><div class="rel-form-actions fin-statement-actions"><button type="button" class="btn secondary" data-statement-print>Imprimir / PDF</button><a class="btn primary" data-statement-whatsapp target="_blank" rel="noreferrer">Enviar por WhatsApp</a></div></form>`,{compact:'sheet'})===false)return;
 const form=$('chart-finance-statement-form'),preview=$('chart-finance-statement-preview'),wa=form.querySelector('[data-statement-whatsapp]');
 const render=()=>{
  const data=financeStatementData(form.elements.fromOn.value,form.elements.toOn.value),s=data.snapshot;
  const paidTotal=data.payments.reduce((sum,payment)=>sum+Number(payment.amount||0),0)+Number(data.undocumentedPaid||0);
  preview.innerHTML=`<div class="fin-statement"><h4>Extrato financeiro · ${esc(person().name)}</h4><p>Período: ${fmt(form.elements.fromOn.value)} a ${fmt(form.elements.toOn.value)} · Emitido em ${fmt(today())}</p>
  <div class="chart-totals fin-statement-totals"><div><span>Total contratado</span><strong>${money(s.total)}</strong></div><div><span>Total pago</span><strong>${money(s.paid)}</strong></div><div><span>Saldo devedor</span><strong>${money(s.balance)}</strong></div></div>
  <h5>Contratações</h5><ul class="fin-list">${s.rows.map(row=>`<li class="fin-statement-row"><strong>${esc(row.name)}</strong><span>Contratado <b>${money(row.total)}</b></span><span>Pago <b>${money(row.paid)}</b></span><span>Saldo <b>${money(row.balance)}</b></span></li>`).join('')||'<li>Nenhuma contratação no período.</li>'}</ul>
  <h5>Pagamentos e depósitos no período</h5><ul class="fin-list">${data.payments.map(payment=>`<li class="fin-statement-row"><span>${fmt(payment.on)}</span><strong>${money(payment.amount)}</strong><span>${esc(payment.method||'Forma não informada')}</span><span>${esc(payment.source)}${payment.payerName?' · Pago por '+esc(payment.payerName):''}</span></li>`).join('')||'<li>Nenhum pagamento no período.</li>'}</ul>
  <p>Total recebido no período: <strong>${money(paidTotal)}</strong>${data.undocumentedPaid>0.004?' · inclui '+money(data.undocumentedPaid)+' reconhecidos no total pago, sem data ou forma detalhadas':''}</p>
  <h5>Parcelas em aberto</h5><ul class="fin-list">${data.open.map(item=>`<li class="fin-statement-row"><strong>${esc(item.label)}</strong><span>${item.dueOn?fmt(item.dueOn):'Sem vencimento'}</span><b>${money(item.amount)}</b></li>`).join('')||'<li>Nenhuma parcela em aberto.</li>'}</ul>
  <h5>Créditos disponíveis</h5><ul class="fin-list">${data.credits.map(credit=>`<li><strong>${esc(credit.label)}</strong> · ${money(creditAvailable(credit))} · ${esc(creditOriginLabel(credit.origin))}</li>`).join('')||'<li>Nenhum crédito disponível.</li>'}</ul>
  ${data.refunds.length?`<h5>Devoluções no período</h5><ul class="fin-list">${data.refunds.map(refund=>`<li>${fmt(refund.on)} · <strong>${money(refund.amount)}</strong> · ${esc(refund.method||'')} · ${esc(refund.source)}</li>`).join('')}</ul>`:''}
  <p class="rel-muted">Extrato gerado pela Clínica Geane. Valores sujeitos a conferência. Dúvidas: fale com a clínica.</p></div>`;
  const text=`Extrato financeiro — ${person().name}\nPeríodo: ${fmt(form.elements.fromOn.value)} a ${fmt(form.elements.toOn.value)}\nTotal contratado: ${money(s.total)}\nTotal pago: ${money(s.paid)}\nSaldo devedor: ${money(s.balance)}\nPagamentos no período: ${money(paidTotal)}\nClínica Geane`;
  const digits=String(person().phone||'').replace(/\D/g,'');const phone=[10,11].includes(digits.length)?'55'+digits:digits;wa.href=/^55\d{10,11}$/.test(phone)?'https://wa.me/'+phone+'?text='+encodeURIComponent(text):'#';wa.textContent=/^55\d{10,11}$/.test(phone)?'Enviar no WhatsApp da paciente':'Paciente sem telefone válido';
 };
 form.addEventListener('input',render);render();
 form.querySelector('[data-statement-print]').addEventListener('click',()=>{
  $('chart-statement-frame')?.remove();
  const frame=document.createElement('iframe');frame.id='chart-statement-frame';frame.title='Impressão do extrato financeiro';frame.style.cssText='position:fixed;left:-10000px;width:800px;height:1000px;border:0';document.body.append(frame);
  const doc=frame.contentDocument;doc.open();
  doc.write(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Extrato financeiro · ${esc(person().name)}</title><link rel="stylesheet" href="/patient-chart.css"><body class="chart-print-body"><h1>Clínica Geane</h1>${preview.innerHTML}</body></html>`);
  doc.close();frame.contentWindow.focus();setTimeout(()=>frame.contentWindow.print(),100);
 });
}
 function paymentsPanel(){const covered=new Set(contractControls().map(row=>row.ledgerId));const linked=(finance?.installments||detail()?.financial?.installments||[]).filter(row=>(row.data?.personId||row.integration?.personId)===person()?.id&&!row.archived&&!row.data?.walletLedger&&(!covered.has(row.id)||!row.data?.context?.id));return section('Registros para vincular',button('Vincular parcelamento existente','data-chart-link-installment')+button('Novo parcelamento','data-chart-installment',true),linked.map(row=>{if(row.cardSettlement)return cardPaymentRow(row);if(row.data?.collectionPlan?.mode==='open')return openBalancePaymentRow(row);const d=row.data||{},v=key=>row[key]??row.computed?.[key];return `<article class="chart-plan"><header class="chart-record-header"><div><h4>${esc(d.description||'Parcelamento')}</h4>${status(Number(d.paidCount)>=Number(d.installments)?'completed':'pending',Number(d.paidCount)>=Number(d.installments)?'Quitado':'Em aberto')}</div><button class="rel-link chart-edit" type="button" data-chart-installment="${esc(row.id)}">Editar parcelamento</button>${(row.data?.termHistory||[]).length?`<button type="button" class="icon-btn" data-chart-term-history="${esc(row.id)}" aria-label="Histórico de alterações do parcelamento" title="Histórico de alterações">${B.icon('clock')}</button>`:''}</header><div class="chart-totals"><div><span>Total</span><strong>${money(d.total)}</strong></div><div><span>Recebido</span><strong>${money(v('totalReceived')??Number(d.downPayment||0))}</strong></div><div><span>Saldo</span><strong>${money(v('balance'))}</strong></div></div><p>${Number(d.paidCount||0)+Number(d.installmentNumberOffset||0)} de ${Number(d.contractInstallments||Number(d.installments||0)+Number(d.installmentNumberOffset||0))} parcelas pagas${v('nextDueOn')?' · Próxima: '+fmt(v('nextDueOn'))+' · '+money(v('nextAmount')):''}</p><div class="chart-row-actions">${Number(d.paidCount||0)<Number(d.installments)?button('Registrar pagamento',`data-chart-pay="${esc(row.id)}"`,true):''}</div></article>`;}).join('')||empty(finance?'Nenhum parcelamento separado dos contratos exibidos.':'Não foi possível consultar os parcelamentos. Atualize a ficha para tentar novamente.'));}
 function identityEditor(){const row=identity(),d=row?.data||{};if(B.modal('Dados da ficha',`<form id="chart-identity-form">${field('CPF',input('cpf',d.cpf||'','text','maxlength="14" inputmode="numeric" placeholder="000.000.000-00"'))}${field('Situação do cadastro',`<select name="status">${options([['active','Cadastro ativo'],['inactive','Cadastro inativo']],d.status||'active')}</select>`)}${field('Data de nascimento (opcional)',input('birthDate',d.birthDate||'','date',`max="${today()}"`))}${field('Tipo da ficha',`<select name="confirmedPatient">${options([['','Automático pelo histórico'],['true','Paciente confirmada']],d.confirmedPatient===true?'true':'')}</select>`)}<div class="rel-form-actions"><button class="btn primary">Salvar dados da ficha</button></div></form>`)===false)return;$('chart-identity-form').onsubmit=event=>{event.preventDefault();const f=new FormData(event.currentTarget);B.submit(event.currentTarget,'patient-chart-save',request(row,'identity',{...d,cpf:f.get('cpf'),status:f.get('status'),birthDate:f.get('birthDate')||null,confirmedPatient:f.get('confirmedPatient')==='true',confirmedPatientSource:d.confirmedPatientSource||'manual',confirmedPatientOn:d.confirmedPatientOn||today()}),'Dados da ficha salvos.');};}
 /** Aviso em vez de bloqueio (Geane, 09/12/2026): com mensalidade em
  * aberto, o registro da sessão pede confirmação em vez de recusar.
  * Usa o diálogo de confirmação do app quando disponível; fora dele,
  * o confirm do navegador. */
 const askConfirmFn=message=>B.askConfirm?B.askConfirm(message,'Registrar mesmo assim'):typeof confirm==='function'?Promise.resolve(confirm(message)):Promise.resolve(false);
 const openInstallmentClubBlocked=(data,row)=>{
  const club=state?.botoxClub,cycle=data.botoxClubId&&club?.cycles?.find(c=>c.cycle===data.botoxClubCycle);
  if(!data.botoxClubId||!cycle||!club)return false;
  const preserved=row&&(row.data.financialHold||row.data.paymentCorrection||['attended','completed'].includes(row.data.status));
  return Number(club.paidCount)<cycle.requiredPaid&&!preserved&&data.confirmOpenInstallment!==true;
 };
 const openInstallmentClubMessage=data=>{
  const club=state?.botoxClub,cycle=data.botoxClubId&&club?.cycles?.find(c=>c.cycle===data.botoxClubCycle),missing=Math.max(0,cycle.requiredPaid-Number(club.paidCount||0));
  return 'Esse paciente tem uma mensalidade em aberto. Tem certeza que deseja registrar? Faltam '+missing+' parcela'+(missing===1?'':'s')+' para liberar o '+cycle.cycle+'º atendimento ('+Number(club.paidCount||0)+' de 12 parcelas pagas).';
 };
 /** Aviso de mensalidade em aberto (Geane, 10/12/2026, rodada 5): o aviso
  * dispara sempre que houver saldo em aberto no contrato — parcela em
  * aberto, vencida ou não — e ainda houver sessões a realizar. Não
  * depende mais da disponibilidade calculada (available), que fica nula
  * quando a regra de liberação é "não confirmada" (caso Gisele: a 12ª
  * parcela estava em aberto e o aviso não apareceu). Cartão com compra
  * integral aprovada não avisa: o repasse pendente é da operadora. */
 const openInstallmentContractBlocked=(row,item)=>Boolean(row&&(Number(row.balance)>0||Number(row.ledgerBalance)>0)&&!row.paidInFullByCard&&item&&item.quantity!=null&&item.used<item.quantity);
 const openInstallmentContractMessage=row=>'Esse paciente tem uma mensalidade em aberto. Tem certeza que deseja registrar?'+(row.next!=null?' Faltam '+row.next+' parcela'+(row.next===1?'':'s')+' para liberar a próxima sessão.':'');
 function appointmentEditor(id,defaults={}){
  const row=entry(id),d=row?.data||defaults,session=d.contractSession,record=Boolean(defaults.recordSession||!row&&d.status==='completed');
  const title=record?'Registrar realização':row?'Editar agendamento':session?'Agendar sessão':'Novo agendamento';
  const selected=record?'completed':d.status||'scheduled';
  if(B.modal(title,`<form id="chart-appointment-form">
   ${field('Atendimento *',input('title',d.title||'','text',`required maxlength="200" ${session?'readonly':''}`))}
   <div class="chart-form-grid">
    ${field('Data *',input('scheduledOn',d.scheduledOn||'','date','required'))}
    ${field('Horário',input('scheduledTime',d.scheduledTime||'','time','required'))}
    ${session?field('Data real da realização',input('sessionPerformedOn',session.performedOn||(record?today():''),'date',`max="${today()}"`)):''}
   </div>
   ${field('Situação',`<select name="status">${options(APPOINTMENT,selected)}</select>`)}
   ${session?`<section class="chart-clinical-record" data-chart-session-clinical><h4>Registro clínico da realização</h4>${field('Produtos e materiais utilizados',textarea('sessionProduct',session.product||'',2))}<div class="chart-form-grid">${field('Lote',input('sessionLot',session.lot||'','text','maxlength="240"'))}${field('Executor',input('sessionExecutor',session.executor||'','text','maxlength="240" placeholder="Ex.: Dra. Geane Lelis"'))}</div>${field('Orientações entregues',textarea('sessionGuidanceDelivered',session.guidanceDelivered||'',2))}</section>`:''}
   ${field('Observações',textarea('notes',d.notes||''))}
   <div class="rel-form-actions"><button class="btn primary">${record?'Salvar realização':'Salvar agendamento'}</button></div></form>`)===false)return;
  const form=$('chart-appointment-form'),controls=form.elements;
  if(session){
   const sync=()=>{
    const completed=controls.status.value==='completed',direct=completed&&!row;
    controls.sessionPerformedOn.closest('.rel-field').hidden=!completed;
    controls.sessionPerformedOn.disabled=!completed;
    controls.sessionPerformedOn.required=completed;
    controls.scheduledOn.closest('.rel-field').hidden=direct;
    controls.scheduledOn.required=!direct;
    controls.scheduledTime.required=!direct;
    const clinical=form.querySelector('[data-chart-session-clinical]');if(clinical){clinical.hidden=!completed;for(const control of clinical.querySelectorAll('input,textarea'))control.disabled=!completed;}
   };
   controls.status.addEventListener('change',sync);sync();
  }
  form.onsubmit=async event=>{
   event.preventDefault();if(!form.reportValidity())return;
   const f=new FormData(form),status=f.get('status'),performedOn=f.get('sessionPerformedOn');
   const data={...d,title:f.get('title'),scheduledOn:session&&!row&&status==='completed'?performedOn:f.get('scheduledOn'),scheduledTime:f.get('scheduledTime'),status,notes:f.get('notes')};
   if(session)data.contractSession={...session,...(status==='completed'?{performedOn,product:f.get('sessionProduct')||'',lot:f.get('sessionLot')||'',executor:f.get('sessionExecutor')||'',guidanceDelivered:f.get('sessionGuidanceDelivered')||''}:{})};
   if(openInstallmentClubBlocked(data,row)){
    if(!(await askConfirmFn(openInstallmentClubMessage(data))))return;
    data.confirmOpenInstallment=true;
   }
   B.submit(form,'patient-chart-save',request(row,'appointment',data),status==='completed'&&session?'Realização registrada na contratação.':'Agendamento salvo na ficha.');
  };
 }
 function budgetEditor(id){return proposalUI?.edit(id);}
 function catalogProposal(offer){return proposalUI?.edit(null,{catalogOffer:offer});}
 function documentEditor(){if(B.modal('Adicionar documento',`<form id="chart-document-form">${field('Arquivo *','<input name="file" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp">','PDF, JPG, PNG ou WebP. Até 2 MB por arquivo.')}${field('Título (opcional)',input('title','','text','maxlength="200"'))}${field('Observações',textarea('notes'))}<div class="rel-form-actions"><button class="btn primary">Salvar documento</button></div></form>`)===false)return;const form=$('chart-document-form'),requestId=uuid();form.onsubmit=async event=>{event.preventDefault();const file=form.elements.file.files?.[0];if(!file)return;if(file.size>2*1024*1024){$('rel-editor-error').textContent='O arquivo deve ter até 2 MB.';return;}if(!['application/pdf','image/jpeg','image/png','image/webp'].includes(file.type)){$('rel-editor-error').textContent='Escolha um PDF ou imagem JPG, PNG ou WebP.';return;}try{const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('Não foi possível ler o arquivo.'));reader.readAsDataURL(file);});const data={filename:file.name,mime:file.type,base64,title:form.elements.title.value,notes:form.elements.notes.value};B.submit(form,'patient-chart-save',{...request(null,'document',data),requestId},'Documento adicionado à ficha.');}catch(error){$('rel-editor-error').textContent=error.message;}};}
 function treatmentPlanEditor(id){return proposalUI?.edit(id);}
 /** Mensalidade em aberto para sessões de combo: procura o contrato
  * vinculado a cada procedimento da sessão (metadados do atendimento)
  * e avisa quando algum deles tem saldo em aberto. */
 const openInstallmentForComboSession=(group,items)=>{
  for(const item of items||[]){
   const proc=group?.procedures.find(p=>p.id===item.procedureId),contractId=proc&&metadata(proc).contractId;
   if(!contractId)continue;
   const control=contractControls().find(r=>r.targetType==='contract'&&r.targetId===contractId||r.ledgerId===contractId);
   if(control&&(Number(control.balance)>0||Number(control.ledgerBalance)>0)&&!control.paidInFullByCard)return control;
  }
  return null;
 };
 function sessionEditor(id,groupId,sessionNumber){const row=entry(id),d=row?.data||{},group=comboGroups().find(group=>group.id===(groupId||d.groupId));if(!group)return B.toast('Este combo não está disponível para registrar sessões.');const {total,slots,openEnded}=sessionSlots(group),firstAvailable=group.procedures.find(proc=>proc.status!=='cancelled'&&consumed(group.id,proc.id)<sessionCapacity(proc)),numbered=d.sessionNumber||[...slots].find(([n,saved])=>saved.id===row?.id)?.[0]||Number(sessionNumber)||Array.from({length:total},(_,i)=>i+1).find(n=>!slots.has(n))||1;if(B.modal(row?'Editar sessão do protocolo':'Registrar sessão '+numbered+(openEnded?'':'/'+total),`<form id="chart-session-form"><p><strong>${esc(group.name)}</strong></p><div class="chart-form-grid">${field('Número da sessão *',input('sessionNumber',numbered,'number',`required min="1" max="${total}" step="1"`))}${field('Data da sessão *',input('performedOn',d.performedOn||today(),'date',`required max="${today()}"`))}${field('Horário (opcional)',input('performedTime',d.performedTime||'','time'))}${field('Situação',`<select name="status">${options([['completed','Realizada'],['cancelled','Cancelada']],d.status||'completed')}</select>`)}</div><p class="rel-muted" data-chart-session-date-source hidden><button type="button" class="rel-link" data-chart-first-attendance>Editar primeiro atendimento</button></p>${group.procedures.filter(proc=>proc.status!=='cancelled'||(d.items||[]).some(item=>item.procedureId===proc.id)).map(proc=>{const current=(d.items||[]).find(item=>item.procedureId===proc.id),available=Math.max(0,Math.round((sessionCapacity(proc)-consumed(group.id,proc.id,row?.id))*100)/100),quantity=current?.quantity??(!row&&proc.id===firstAvailable?.id?1:0);return `<fieldset class="chart-session-editor-item" data-chart-session-item data-procedure-id="${esc(proc.id)}" data-completed-max="${available}" data-purchased-max="${sessionCapacity(proc)}" data-procedure-status="${esc(proc.status)}" data-historical-quantity="${esc(current?.quantity??0)}"><legend>${esc(procedureName(proc))}</legend>${field('Sessões realizadas nesta data',number('quantity',quantity,`max="${available}" step="1"`))}${field('Procedimento realizado nesta sessão',input('sessionProcedureName',current?.procedureName||procedureName(proc),'text','maxlength="240" placeholder="Ex.: Microagulhamento + peeling"'))}${field('Produtos e materiais utilizados',textarea('sessionProduct',current?.product||'',2))}<div class="chart-form-grid">${field('Lote (opcional)',input('sessionLot',current?.lot||'','text','maxlength="240"'))}${field('Quantidade aplicada (opcional)',number('sessionApplicationUnits',current?.applicationUnits??'','max="1000000"'))}</div>${field('Executor',input('sessionExecutor',current?.executor||'','text','maxlength="240" placeholder="Ex.: Dra. Geane Lelis"'))}${field('Orientações entregues',textarea('sessionGuidanceDelivered',current?.guidanceDelivered||'',2))}${field('Descrição e evolução deste procedimento',textarea('itemNotes',current?.notes||'',3))}</fieldset>`;}).join('')}${field('Observações gerais da sessão',textarea('notes',d.notes||'',3))}<div class="rel-form-actions"><button class="btn primary">Salvar sessão realizada</button></div></form>`)===false)return;const form=$('chart-session-form'),sync=()=>{let invalid='';for(const line of form.querySelectorAll('[data-chart-session-item]')){const control=line.querySelector('[name="quantity"]'),cancelled=form.elements.status.value==='cancelled';control.max=cancelled?line.dataset.purchasedMax:line.dataset.completedMax;const historical=Boolean(row&&d.status==='completed'&&Number(line.dataset.historicalQuantity)>0&&Number(control.value)<=Number(line.dataset.historicalQuantity));if(line.dataset.procedureStatus==='cancelled'&&Number(line.dataset.historicalQuantity)>0)control.readOnly=true;const message=!cancelled&&line.dataset.procedureStatus==='cancelled'&&Number(control.value)>0&&!historical?'Este procedimento foi cancelado. Não é possível registrar ou reativar uma entrega.':'';control.setCustomValidity(message);if(message)invalid=message;}const sessionDate=form.elements.performedOn,starts=[...form.querySelectorAll('[data-chart-session-item]')].filter(line=>Number(line.querySelector('[name="quantity"]').value)>0).map(line=>metadata(group.procedures.find(proc=>proc.id===line.dataset.procedureId)).protocol?.startOn).filter(Boolean).sort(),minimum=starts.at(-1)||'',preservedDate=row&&d.status==='completed'&&sessionDate.value===d.performedOn&&d.performedOn<minimum;sessionDate.min=form.elements.status.value==='cancelled'||preservedDate?'':minimum;const firstProcedure=Number(form.elements.sessionNumber.value)===1?group.procedures.find(proc=>metadata(proc).contractId&&form.querySelector('[data-procedure-id="'+proc.id+'"] [name="quantity"]')?.value>0):null;sessionDate.readOnly=Boolean(firstProcedure);form.elements.sessionNumber.readOnly=Boolean(row&&d.sessionNumber===1&&firstProcedure);form.dataset.firstProcedureId=firstProcedure?.id||'';form.querySelector('[data-chart-session-date-source]').hidden=!firstProcedure;if(firstProcedure&&!row)sessionDate.value=firstProcedure.performed_on;form.elements.status.setCustomValidity(invalid);const used=slots.get(Number(form.elements.sessionNumber.value));form.elements.sessionNumber.setCustomValidity(form.elements.status.value==='completed'&&used&&used.id!==row?.id?'Esta sessão já foi realizada. Edite o registro existente ou escolha outra sessão.':'');};form.addEventListener('input',sync);form.elements.status.addEventListener('change',sync);form.querySelector('[data-chart-first-attendance]').addEventListener('click',()=>{if(form.dataset.firstProcedureId)B.procedureEditor(form.dataset.firstProcedureId);});sync();form.onsubmit=async event=>{event.preventDefault();sync();if(!form.reportValidity())return;const f=new FormData(form),items=[...form.querySelectorAll('[data-chart-session-item]')].map(line=>({procedureId:line.dataset.procedureId,quantity:Number(line.querySelector('[name="quantity"]').value||0),procedureName:line.querySelector('[name="sessionProcedureName"]').value,product:line.querySelector('[name="sessionProduct"]').value,lot:line.querySelector('[name="sessionLot"]').value,executor:line.querySelector('[name="sessionExecutor"]').value,guidanceDelivered:line.querySelector('[name="sessionGuidanceDelivered"]').value,applicationUnits:line.querySelector('[name="sessionApplicationUnits"]').value===''?null:Number(line.querySelector('[name="sessionApplicationUnits"]').value),notes:line.querySelector('[name="itemNotes"]').value})).filter(item=>item.quantity>0);if(!items.length){$('rel-editor-error').textContent='Informe a quantidade realizada em pelo menos um procedimento.';return;}const openControl=!row&&f.get('status')!=='cancelled'?openInstallmentForComboSession(group,items):null;if(openControl&&!(await askConfirmFn(openInstallmentContractMessage(openControl))))return;B.submit(form,'patient-chart-save',request(row,'combo-session',{groupId:group.id,sessionNumber:Number(f.get('sessionNumber')),performedOn:f.get('performedOn'),performedTime:f.get('performedTime')||'',status:f.get('status'),notes:f.get('notes'),items,...(openControl?{confirmOpenInstallment:true}:{})}),'Sessão salva com os procedimentos e produtos utilizados.');};}
 async function cancelSession(id){const row=entry(id);if(!row||row.data.status==='cancelled'||!confirm('Cancelar esta sessão? As quantidades voltarão a ficar disponíveis e o histórico será preservado.'))return;await B.saved('patient-chart-save',{personId:person().id,id:row.id,version:row.version,kind:'combo-session',data:{...row.data,status:'cancelled'},requestId:uuid()},'Sessão cancelada. Histórico preservado.');}
 function planningEditor(id){const row=entry(id),d=row?.data||{};if(d.mode==='botox-club')return clubUI.edit();if(d.mode==='procedure-plan')return treatmentPlanEditor(id);if(B.modal(row?'Editar planejamento':'Novo planejamento de tratamento',`<form id="chart-planning-form">${field('Etapa ou tratamento planejado *',input('title',d.title||'','text','required maxlength="200"'))}${field('Data prevista (opcional)',input('scheduledOn',d.scheduledOn||'','date'))}${field('Situação',`<select name="status">${options(PLANNING,d.status||'planned')}</select>`)}${field('Plano e observações da avaliação',textarea('notes',d.notes||'',5))}${field('Follow-up desta etapa (opcional)',input('followUpOn',d.followUpOn||'','date'))}${field('Observação do follow-up',textarea('followUpNote',d.followUpNote||'',2))}<div class="rel-form-actions"><button class="btn primary">Salvar planejamento</button></div></form>`)===false)return;$('chart-planning-form').onsubmit=event=>{event.preventDefault();const f=new FormData(event.currentTarget);B.submit(event.currentTarget,'patient-chart-save',request(row,'planning',{...d,title:f.get('title'),scheduledOn:f.get('scheduledOn')||null,status:f.get('status'),notes:f.get('notes'),followUpOn:f.get('followUpOn')||null,followUpNote:f.get('followUpNote')}),'Planejamento salvo.');};}
 function protocolEnd(start){if(!/^\d{4}-\d{2}-\d{2}$/.test(start||''))return '';const [year,month,day]=start.split('-').map(Number),last=new Date(Date.UTC(year+1,month,0)).getUTCDate();return String(year+1)+'-'+String(month).padStart(2,'0')+'-'+String(Math.min(day,last)).padStart(2,'0');}
 function procedureFields(current,defaults={},opts={}){const meta={...metadata(current||{}),...defaults},groups=[...new Map(entries('procedure-detail').filter(row=>row.data.groupId).map(row=>[row.data.groupId,row.data])).values()],combo=Boolean(meta.groupId||meta.pricing?.isCombo),protocol=meta.protocol,kind=protocol?.type==='annual-club'?(protocol.clubKind==='botox'?'annual-botox':protocol.clubKind==='skin'?'annual-skin':'annual-other'):protocol?'combo':current?'legacy':'combo',start=protocol?.startOn||current?.performed_on||today();return `<section class="procedure-combo-section"><label class="procedure-combo-check"><input name="chartIsCombo" type="checkbox" ${combo?'checked':''}> Este atendimento faz parte de um combo ou clube anual</label><div class="procedure-combo-options" ${combo?'':'hidden'}>${field('Combo ou clube',`<select name="groupId"><option value="">Procedimento individual</option>${groups.map(row=>`<option value="${esc(row.groupId)}" ${meta.groupId===row.groupId?'selected':''}>${esc(row.groupName||'Combo de procedimentos')}</option>`).join('')}<option value="new">Criar novo combo / clube</option></select>`)}${field('Nome do novo combo ou clube',input('newGroupName','','text','maxlength="200" placeholder="Ex.: Combo capilar"'))}${field('Sessões contratadas deste procedimento',input('sessionCount',meta.sessionCount??'','number','min="1" max="1000" step="1"'))}${field('Tipo de protocolo',`<select name="protocolKind">${options([['legacy','Manter registro sem contrato definido'],['combo','Combo com quantidade definida'],['annual-skin','Clube da Pele em Dia · anual'],['annual-botox','Clube do Botox · anual'],['annual-other','Outro clube anual']],kind)}</select>`)}<div class="chart-protocol-fields" ${kind==='legacy'?'hidden':''}><div class="chart-form-grid">${field('Início da vigência *',input('protocolStartOn',start,'date',`max="${today()}"`))}${field('Término da vigência anual',input('protocolEndOn',protocol?.endOn||protocolEnd(start),'date'))}${field('Como a paciente vai pagar *',`<select name="protocolPaymentMethod">${options([['pix','Pix parcelado'],['card','Cartão sem antecipação'],['card-anticipated','Cartão com antecipação'],['card-recurring','Cartão recorrente'],['cash','Dinheiro'],['other','Outra forma']],protocol?.paymentMethod||'pix')}</select>`)}${field('Número total de parcelas *',input('protocolInstallments',protocol?.installments??(kind.startsWith('annual-')?12:1),'number','min="1" max="120" step="1"'))}${field('Primeiro vencimento *',input('protocolFirstDueOn',protocol?.firstDueOn||start,'date'))}</div><p class="rel-muted" data-chart-protocol-preview aria-live="polite"></p></div></div></section>${opts.clinical===false?'':`<section class="chart-clinical-record"><h4>Registro clínico</h4>${field('Produtos e materiais utilizados',textarea('product',meta.product||'',2))}<div class="chart-form-grid">${field('Lote',input('lot',meta.lot||'','text','maxlength="240"'))}${field('Executor / profissional responsável',input('professional',meta.professional||'','text','maxlength="200" placeholder="Ex.: Dra. Geane Lelis"'))}</div>${field('Orientações entregues',textarea('guidanceDelivered',meta.guidanceDelivered||'',2))}</section>`}${field('Já pago pela paciente (R$) — opcional',number('patientPaidAmount',meta.patientPaidAmount??''))}<details class="procedure-clinical-details"><summary>Nome na ficha, quantidade e retorno</summary><div class="chart-form-grid">${field('Nome do procedimento na ficha',input('chartName',meta.name||'','text','maxlength="200" placeholder="Ex.: Botox terço superior completo"'))}${field('Quantidade contratada do procedimento',number('quantity',meta.quantity??1,'min="0.01" max="10000"'))}${field('Retorno definido na avaliação',input('returnOn',meta.returnOn||'','date'))}</div></details>`;}
 function readProcedure(form,current){const f=new FormData(form),groupId=f.get('groupId')??(form.dataset.proposalSource?form.elements.groupId.value:null),old=metadata(current||{}),group=entries('procedure-detail').find(row=>row.data.groupId===groupId)?.data,pricing=form._procedurePricing?.read(),catalogChoice=form.elements.pricingCatalogId?.value,kind=f.get('protocolKind')??(form.dataset.proposalSource?form.elements.protocolKind.value:null);let protocol;if(groupId&&kind&&kind!=='legacy'){const annual=String(kind).startsWith('annual-');protocol={type:annual?'annual-club':'combo',...(annual&&kind!=='annual-other'?{clubKind:kind==='annual-botox'?'botox':'skin'}:{}),startOn:f.get('protocolStartOn'),endOn:annual?f.get('protocolEndOn')||null:null,paymentMethod:f.get('protocolPaymentMethod'),installments:Number(f.get('protocolInstallments')),firstDueOn:f.get('protocolFirstDueOn')};if(!protocol.startOn||!protocol.firstDueOn||!Number.isInteger(protocol.installments)||protocol.installments<1||protocol.installments>120)throw Error('Confira as datas e a quantidade de parcelas do contrato.');}return {...(old.contractId?{contractId:old.contractId,contractAmount:old.contractAmount}:{}),name:f.get('chartName')||'',professional:f.get('professional')||'',patientPaidAmount:protocol?.paymentMethod==='pix'&&protocol.installments>1?null:f.get('patientPaidAmount')===''?null:Number(f.get('patientPaidAmount')),sessionCount:f.get('sessionCount')===''?null:Number(f.get('sessionCount')),quantity:Number(f.get('quantity')||1),applicationUnits:old.applicationUnits??null,performedTime:old.performedTime||null,returnOn:f.get('returnOn')||null,product:f.get('product')??old.product??'',lot:f.get('lot')??old.lot??'',guidanceDelivered:f.get('guidanceDelivered')??old.guidanceDelivered??'',notes:old.notes||'',...(catalogChoice?{catalogId:catalogChoice==='manual'?null:catalogChoice}:{}),groupId:groupId==='new'?(form.dataset.newGroupId||(form.dataset.newGroupId=uuid())):groupId||null,groupName:groupId==='new'?String(f.get('newGroupName')||'Combo de procedimentos'):group?.groupName||old.groupName||'',...(protocol?{protocol}:{}),...(pricing?{pricing}:{})};}
 function bindProcedure(form,current){const combo=form.elements.chartIsCombo,options=form.querySelector('.procedure-combo-options'),group=form.elements.groupId,name=form.elements.newGroupName,sessions=form.elements.sessionCount,kind=form.elements.protocolKind,protocolFields=form.querySelector('.chart-protocol-fields'),start=form.elements.protocolStartOn,end=form.elements.protocolEndOn,payMethod=form.elements.protocolPaymentMethod,payCount=form.elements.protocolInstallments,firstDue=form.elements.protocolFirstDueOn,oldProtocol=metadata(current||{}).protocol;
  const protocolActive=()=>Boolean(combo?.checked&&kind?.value!=='legacy'),annual=()=>kind?.value.startsWith('annual-');let syncingReceipt=false,lastAutomaticGross=null;
  const syncContractReceipt=(force=false)=>{if(current||form.elements.contractedOn||!protocolActive()||syncingReceipt)return;const box=form.querySelector('[data-receipt-form]');if(!box||box.dataset.confirmed==='true')return;syncingReceipt=true;try{const get=name=>box.querySelector('[name="'+name+'"]'),method=payMethod.value,credit=method==='card'||method==='card-anticipated',gross=get('gross'),net=get('net'),total=Number(form.elements.amount?.value||0),count=Math.max(1,Number(payCount.value)||1),next=credit?total:method==='pix'?(get('receiptReceived').value==='received'?Math.ceil(chartMoneyCents(total)/count)/100:0):total,previous=Number(gross.value||0),auto=force||lastAutomaticGross===null||previous===lastAutomaticGross||previous===total;get('paymentMethod').value=credit?'Cartão de crédito':method==='pix'?'Pix':method==='cash'?'Dinheiro':'Outro';get('receiptMode').value=method==='card-anticipated'?'advance':credit?'monthly':'';get('receiptInstallments').value=String(count);if(force&&start.value&&!form.elements.contractedOn)get('date').value=start.value;if(auto){gross.value=String(next);if(net.value===''||Number(net.value)===previous)net.value=String(next);lastAutomaticGross=next;}form._syncReceipt?.();}finally{syncingReceipt=false;}};
  const syncProtocol=()=>{if(!kind)return;const enabled=protocolActive(),isAnnual=annual(),singlePayment=['cash','other'].includes(payMethod.value);if(singlePayment){if(!payCount.readOnly)payCount.dataset.splitCount=payCount.value;payCount.value='1';}else if(payCount.readOnly)payCount.value=payCount.dataset.splitCount||'1';payCount.readOnly=singlePayment;protocolFields.hidden=!enabled;end.closest('.rel-field').hidden=!isAnnual;if(!end.dataset.edited)end.value=isAnnual?protocolEnd(start.value):'';for(const control of protocolFields.querySelectorAll('input,select')){control.disabled=!enabled||control===end&&!isAnnual;control.required=!control.disabled&&!control.readOnly;}sessions.required=Boolean(combo.checked&&!isAnnual&&!current);const managedPix=enabled&&payMethod.value==='pix'&&Number(payCount.value)>1,paid=form.elements.patientPaidAmount;if(paid){paid.disabled=managedPix;}const addReceipt=form.querySelector('#chart-add-receipt');if(addReceipt)addReceipt.hidden=managedPix;const preview=form.querySelector('[data-chart-protocol-preview]'),firstPaid=managedPix&&!current&&form.querySelector('[data-receipt-form] [name=receiptReceived]')?.value==='received';preview.textContent=enabled?(isAnnual?'Vigência: '+fmt(start.value)+' a '+fmt(end.value)+'. ':'Combo com término após as sessões contratadas. ')+payCount.value+' parcela'+(Number(payCount.value)===1?'':'s')+' a partir de '+fmt(firstDue.value)+'.'+(firstPaid?' 1ª parcela paga + '+(Number(payCount.value)-1)+' restantes.':''):'';};
  if(combo&&group){const syncCombo=(changed=false)=>{options.hidden=!combo.checked;if(changed&&!combo.checked){group.value='';sessions.value='';}if(combo.checked&&!group.value){group.value='new';if(!name.value)name.value=form.elements.chartName.value||'';}name.closest('.rel-field').hidden=group.value!=='new';syncProtocol();};combo.addEventListener('change',()=>{syncCombo(true);syncContractReceipt();});group.addEventListener('change',()=>{combo.checked=Boolean(group.value);const inherited=entries('procedure-detail').find(row=>row.data.groupId===group.value)?.data.protocol;if(inherited){kind.value=inherited.type==='annual-club'?(inherited.clubKind==='botox'?'annual-botox':inherited.clubKind==='skin'?'annual-skin':'annual-other'):'combo';start.value=inherited.startOn;payMethod.value=inherited.paymentMethod;payCount.value=String(inherited.installments);firstDue.value=inherited.firstDueOn;}syncCombo();syncContractReceipt();});syncCombo();}
  kind?.addEventListener('change',()=>{if(annual()){if(!oldProtocol)payCount.value='12';if(group.value==='new'&&kind.value!=='annual-other')name.value=kind.value==='annual-botox'?'Clube do Botox':'Clube da Pele em Dia';}syncProtocol();syncContractReceipt(true);});if(oldProtocol?.endOn)end.dataset.edited='true';end?.addEventListener('input',()=>{end.dataset.edited='true';syncProtocol();});
  start?.addEventListener('input',()=>{start.dataset.edited='true';if(!firstDue.dataset.edited)firstDue.value=start.value;syncProtocol();});firstDue?.addEventListener('input',()=>{firstDue.dataset.edited='true';syncProtocol();});payCount?.addEventListener('input',()=>{syncProtocol();syncContractReceipt(true);});payMethod?.addEventListener('change',()=>{syncProtocol();syncContractReceipt(true);});form.elements.amount?.addEventListener('input',()=>syncContractReceipt());form.addEventListener('change',event=>{if(event.target.name==='receiptReceived'){syncContractReceipt(true);syncProtocol();}if(event.target.name==='pricingCatalogId'&&!current)queueMicrotask(()=>{const selected=String(form.elements.chartName?.value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();if(/clube.*pele|clube.*botox/.test(selected)){combo.checked=true;group.value=group.value||'new';kind.value=/botox/.test(selected)?'annual-botox':'annual-skin';payCount.value='12';name.value=form.elements.chartName.value;combo.dispatchEvent(new Event('change',{bubbles:true}));syncProtocol();syncContractReceipt(true);}else if(/combo.*capilar|capilar.*combo/.test(selected)){combo.checked=true;group.value=group.value||'new';kind.value='combo';name.value=form.elements.chartName.value;if(!sessions.value)sessions.value='8';combo.dispatchEvent(new Event('change',{bubbles:true}));syncProtocol();syncContractReceipt(true);}});});
  const fields=$('rel-procedure-receipt-fields');if(!fields)return;if(current){const extras=procedureReceipts(current).filter(row=>row.id!==current.financeReceipt?.id);if(extras.length)fields.insertAdjacentHTML('beforeend',`<aside class="chart-split-existing"><strong>Outras formas de pagamento deste atendimento</strong>${extras.map(row=>`<p>${esc(row.data.paymentMethod)} · ${money(row.data.gross)}</p>`).join('')}<p class="rel-muted">As condições desses recebimentos são mantidas. Ajustes ficam disponíveis no lançamento correspondente do Financeiro.</p></aside>`);return;}
  fields.insertAdjacentHTML('beforeend','<div id="chart-additional-receipts"></div><button type="button" class="btn secondary" id="chart-add-receipt">Adicionar forma de pagamento</button><p id="chart-split-total" class="rel-muted"></p>');syncProtocol();
  const sync=()=>{const scopes=[...form.querySelectorAll('[data-chart-receipt-part]')],primary=form.querySelector('[data-receipt-form] [name="gross"]'),gross=(chartMoneyCents(primary?.value||0)+scopes.reduce((sum,scope)=>sum+chartMoneyCents(scope.querySelector('[name="gross"]').value||0),0))/100;$('chart-split-total').textContent=scopes.length?'Total informado nas formas de pagamento: '+money(gross)+'. Valor do procedimento: '+money(Number(form.elements.amount.value||0))+'.':'';};
  $('chart-add-receipt').onclick=()=>{if(form.querySelectorAll('[data-chart-receipt-part]').length>=10)return;const wrapper=document.createElement('div');wrapper.dataset.chartReceiptPart='';wrapper.className='chart-payment-part';wrapper.innerHTML='<div class="chart-row-actions"><button type="button" class="rel-link chart-danger" data-chart-remove-receipt>Remover forma de pagamento</button></div>'+R.render({date:today(),gross:'',net:''});$('chart-additional-receipts').append(wrapper);wrapper._receiptControls=R.bind(wrapper,sync);wrapper.querySelector('[data-chart-remove-receipt]').onclick=()=>{wrapper.remove();sync();};sync();};form.addEventListener('input',sync);form.addEventListener('change',sync);const originalSync=form._syncReceipt;form._syncReceipt=()=>{originalSync?.();form.querySelectorAll('[data-chart-receipt-part]').forEach(scope=>scope._receiptControls?.sync());};
 }
 function readAdditionalReceipts(form){return [...form.querySelectorAll('[data-chart-receipt-part]')].map(scope=>({...R.read(scope),patient:person().name,procedure:form.elements.chartName?.value||form.elements.procedureKey.value,sale:0,quoted:0,notes:form.elements.notes?.value||''}));}
 function contractsPanel(compact=false){const controlled=new Set(contractControls().filter(row=>row.targetType==='contract').map(row=>row.targetId));const contracts=entries('contract').filter(row=>!controlled.has(row.id)&&(!compact||row.data.status==='active'));const controls=contractControlPanel();const legacy=contracts.map(row=>{const d=row.data,progress=financialSnapshot().rows?.find(item=>item.contractId===row.id||item.id===row.id),ledger=(finance?.installments||[]).find(item=>item.data?.chartContractId===row.id),paid=progress?.paid??ledger?.totalReceived,balance=progress?.balance??ledger?.balance,appointment=entries('appointment').find(item=>item.data.contractId===row.id&&['scheduled','confirmed'].includes(item.data.status));return `<article class="chart-contract chart-procedure" data-chart-contract-record="${esc(row.id)}"><header class="chart-record-header"><div><h4>${esc(d.title)}</h4>${d.status==='active'?'<span class="chart-contract-chip contratado">Contratado</span>':''}<p>Contratado em ${fmt(d.contractedOn)}${appointment?' · Agendado: '+fmt(appointment.data.scheduledOn):''}</p></div><div class="chart-record-actions"><button type="button" class="rel-link chart-edit" data-chart-contract="${esc(row.id)}">Editar contratação</button>${contractDeleteButton(row)}${status(d.status==='performed'?'completed':d.status==='cancelled'?'cancelled':'pending',d.status==='performed'?'Realizado em '+fmt(d.performedOn):d.status==='cancelled'?'Cancelado':'Aguardando atendimento')}</div></header><div class="chart-totals"><div><span>Valor contratado</span><strong>${money(d.amount)}</strong></div><div><span>Pago pela paciente</span><strong>${paid===undefined||paid===null?'A confirmar':money(paid)}</strong></div><div><span>Saldo da contratação</span><strong>${balance===undefined||balance===null?'A confirmar':money(balance)}</strong></div></div><p class="chart-net-summary" data-chart-net-contract="${esc(row.id)}"><span>Valor líquido registrado</span><strong>${progress?.registeredNet===null||progress?.registeredNet===undefined?'A confirmar':money(progress.registeredNet)}</strong></p>${d.chartData?.sessionCount?`<p>${esc(d.chartData.sessionCount)} sessões contratadas${d.status==='active'?' · nenhuma sessão realizada':''}</p>`:''}${d.chartData?.protocol?.type==='annual-club'?`<p>Vigência anual: ${fmt(d.chartData.protocol.startOn)} a ${fmt(d.chartData.protocol.endOn)}</p>`:''}<div class="chart-row-actions">${d.status==='active'?button('Registrar atendimento realizado',`data-chart-contract-perform="${esc(row.id)}"`):''}${d.status==='active'?button('Agendar atendimento',`data-chart-contract-schedule="${esc(row.id)}"`):''}${d.status!=='cancelled'?button('Cancelar venda',`data-chart-cancel-contract="${esc(row.id)}"`):''}${button('Ver pagamentos','data-chart-action="payments"')}</div>${cardDetails('Anotações e condições contratadas',`${d.notes?`<p class="rel-preserved-notes">${esc(d.notes)}</p>`:''}<p>O registro da contratação e os pagamentos não iniciam o acompanhamento clínico. A realização é registrada na data do atendimento.</p>`)}</article>`;}).join('');
  const related=cardDetails('Protocolos personalizados',customProtocolsPanel())+cardDetails('Acompanhamento dos clubes',clubUI?.renderClubs?.()||clubUI?.render()||'');
  return section('Já contratado',B.canWrite?.()===false?'':button('Novo contrato','data-chart-contract',true),(controls+legacy||empty('Nada contratado nesta ficha ainda.'))+related);
 }

 function contractPriceEditor(row){
  if(!row||row.kind!=='contract'||row.archived||row.data.status==='cancelled')return B.toast('Escolha uma contratação em uso nesta ficha.');
  const ledger=(finance?.installments||[]).find(item=>!item.archived&&item.data?.chartContractId===row.id);
  const remaining=ledger?.balance??ledger?.computed?.balance;
  const editable=Number.isFinite(remaining)&&!ledger?.cardSettlement;
  const d=row.data;
  if(B.modal('Editar contratação',`<form id="chart-contract-note-form"><p><strong>${esc(d.title)}</strong> · Valor atual ${money(d.amount)}</p>
   ${editable?`<div class="chart-form-grid">${field('Novo valor contratado (R$)',number('amount',d.amount,'required'))}<p>Saldo atual: <strong>${money(remaining)}</strong><br>Saldo após o ajuste: <strong data-chart-adjusted-balance>${money(remaining)}</strong></p></div>
   ${field('Motivo da correção',input('reason','','text','maxlength="1000"'))}`:''}
   ${field('Anotações da contratação',textarea('notes',d.notes||'',4))}
   <div class="rel-form-actions"><button class="btn primary">Salvar contratação</button></div></form>`)===false)return;
  const form=$('chart-contract-note-form'),amount=form.elements.amount,reason=form.elements.reason;
  const changed=()=>amount&&amount.valueAsNumber!==Number(d.amount);
  if(amount)amount.oninput=()=>{
   reason.required=changed();
   const next=chartMoneyCents(remaining)+chartMoneyCents(amount.value)-chartMoneyCents(d.amount);
   form.querySelector('[data-chart-adjusted-balance]').textContent=Number.isFinite(next)?money(Math.max(0,next)/100):'A conferir';
  };
  form.onsubmit=event=>{
   event.preventDefault();
   const payload=request(row,'contract',{...d,notes:form.elements.notes.value});
   if(!changed()){B.submit(form,'patient-chart-contract',payload,'Contratação atualizada.');return;}
   if(!reason.value.trim()){reason.setCustomValidity('Informe o motivo da correção.');reason.reportValidity();return;}
   B.submit(form,'patient-chart-contract-price',{personId:payload.personId,id:row.id,version:row.version,requestId:payload.requestId,amount:amount.valueAsNumber,notes:form.elements.notes.value,reason:reason.value,ledgerId:ledger.id,ledgerVersion:ledger.version},'Valor e saldo da contratação atualizados.');
  };
  if(reason)reason.oninput=()=>reason.setCustomValidity('');
 }

 function splitContractFields(settings){
  const part=(label,paymentMethod)=>'<div data-contract-split-part><h4>'+label+'</h4>'+R.render({date:today(),paymentMethod,gross:'',net:''},{paymentSettings:settings}).replace(/<(input|select)\b/g,'<$1 form="chart-split-detached"')+'</div>';
  return '<fieldset class="chart-section" data-contract-split hidden disabled><legend>Pagamento personalizado · combina 2 formas</legend>'+part('1. Primeira forma','Pix')+part('2. Segunda forma','Cartão de crédito')+'<output data-contract-split-total aria-live="polite"></output></fieldset>';
 }
 function bindContractSplit(form,isActive,single){
  const box=form.querySelector('[data-contract-split]'),parts=[...box.querySelectorAll('[data-contract-split-part]')],amount=form.elements.amount;
  const control=(part,name)=>parts[part].querySelector('[name="'+name+'"]');
  control(1,'receiptMode').value='monthly';
  const syncs=parts.map(part=>R.bind(part));
  function sync(){
   const active=isActive();box.hidden=!active;box.disabled=!active;single.hidden=active;single.disabled=active;
   if(!active)return;
   const total=chartMoneyCents(amount.value||0),entry=chartMoneyCents(control(0,'gross').value||0),rest=control(1,'gross'),remaining=Math.max(0,total-entry);
   if(rest.value!==String(remaining/100)){
    rest.value=String(remaining/100);rest.dispatchEvent(new Event('input',{bubbles:false}));control(1,'net').value=rest.value;
    syncs[1]?.sync();
   }
   const falta=total-entry-remaining;box.querySelector('[data-contract-split-total]').textContent='Primeira forma '+money(entry/100)+' + segunda forma '+money(remaining/100)+' · total contratado '+money(total/100)+(entry>0&&remaining>0&&falta===0?' ✓ conferido':entry>=total&&total>0?' · a primeira forma já cobre o total: reduza para sobrar valor na segunda forma':' · informe valor maior que zero nas duas formas');
  }
  for(const type of ['input','change'])box.addEventListener(type,event=>{event.stopPropagation();sync();});
  amount.addEventListener('input',sync);
  const read=()=>{
   sync();const values=parts.map(part=>{
    for(const input of part.querySelectorAll('input,select'))if(!input.reportValidity())throw Error('Confira os dados de cada forma de recebimento.');
    const value=R.read(part);
    if(!(value.gross>0)||value.date>today())throw Error('Pagamento personalizado: informe valor maior que zero e data válida nas duas formas.');
    if(value.receiptPlan.mode==='immediate'&&!value.receiptPlan.confirmations['1'])throw Error('Confirme apenas a entrada que de fato foi recebida.');
    return value;
   });
   if((values[0].paymentSnapshot?.type||values[0].paymentMethod)===(values[1].paymentSnapshot?.type||values[1].paymentMethod))throw Error('Pagamento personalizado: escolha duas formas diferentes (ex.: Pix + cartão).');
   const splitTotal=values.reduce((sum,value)=>sum+chartMoneyCents(value.gross),0);if(splitTotal!==chartMoneyCents(amount.value))throw Error('Pagamento personalizado: as duas formas somam '+money(splitTotal/100)+', mas o valor contratado é '+money(chartMoneyCents(amount.value)/100)+'. Ajuste os valores até fechar o total.');
   return {receiptData:values[0],additionalReceipts:[values[1]]};
  };
  control(1,'gross').readOnly=true;
  return {sync,read};
 }
 function contractPaymentMethods(settings){
  // Formas completas sempre visíveis na contratação (pedido da Geane,
  // 16/12/2026): Link Asaas e Link InfinitePay (recebe no outro dia)
  // são opções distintas; InfinitePay e Sicoob aparecem
  // mesmo se a opção cadastrada estiver inativa/sem taxa. Métodos
  // cadastrados ativos vêm primeiro, com as taxas deles.
  const fold=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const configured=(settings?.methods||[]).filter(method=>method.active).map(method=>[method.id,method.name]);
  const names=configured.map(([,name])=>fold(name));
  const canonical=[['Pix',names.some(name=>name.startsWith('pix'))],['Link de pagamento (Asaas)',names.some(name=>name.includes('link')&&!name.includes('infinite'))],['Link InfinitePay',names.some(name=>name.includes('link')&&name.includes('infinite'))],['InfinitePay',names.some(name=>name.includes('infinite')&&!name.includes('link'))],['Sicoob',names.some(name=>name.includes('sicoob'))],['Dinheiro',names.some(name=>name.startsWith('dinheiro'))],['Transferência',names.some(name=>name.startsWith('transferencia'))],['Boleto',names.some(name=>name.startsWith('boleto'))],['Cartão de débito',names.some(name=>name.includes('debito'))],['Cartão de crédito',names.some(name=>name.includes('credito'))],['Cartão recorrente',names.some(name=>name.includes('recorrente'))],['Outro',names.some(name=>name==='outro')]];
  return [...configured,...canonical.filter(([,present])=>!present).map(([name])=>[name,name])];
 }


 function paymentTwoStepHtml(savedMethod=''){
  const text=String(savedMethod||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const form=text.includes('link')?'link':text.includes('credito')?'credit':text.includes('debito')?'debit':text.startsWith('pix')?'pix':text.includes('dinheiro')?'cash':text.includes('boleto')?'boleto':text.includes('recorrente')?'recurring':text.includes('transferencia')?'transfer':text.includes('pagar depois')?'later':text.includes('multiplo')||text.includes('personalizada')?'multiple':'';
  const bank=text.includes('infinite')?'InfinitePay':text.includes('sicoob')?'Sicoob':text.includes('asaas')?'Asaas':text.includes('c6')?'C6':text.includes('inter')?'Inter':'';
  return `${field('1. Forma de pagamento',`<select name="paymentForm"><option value="">Escolha a forma</option>${options([['credit','Cartão de crédito'],['debit','Cartão de débito'],['link','Link de pagamento'],['boleto','Boleto'],['pix','Pix'],['cash','Dinheiro'],['transfer','Transferência'],['recurring','Cartão recorrente'],['later','Pagar depois'],['multiple','Personalizada · combina 2 formas']],form)}</select>`)}${field('2. Banco / operadora',`<select name="paymentBank"><option value="">Escolha o banco</option>${options([['Sicoob','Sicoob'],['InfinitePay','InfinitePay'],['Asaas','Asaas'],['C6','C6'],['Inter','Inter'],['Outro','Outro']],bank)}</select>`)}`;
 }
 function bindPaymentTwoStep(form,settings,targetName){
  const formSel=form.elements.paymentForm,bankSel=form.elements.paymentBank,target=form.elements[targetName];
  if(!formSel||!bankSel||!target)return;
  const fold=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const match=(opt)=>{
   const label=fold(opt.textContent),method=(settings?.methods||[]).find(m=>m.id===opt.value),name=fold(method?.name||opt.textContent);
   const bankName=fold((settings?.banks||[]).find(b=>b.id===method?.bankId)?.name||'');
   const f=formSel.value,b=fold(bankSel.value);
   if(!f)return true;
   if(f==='later')return opt.value==='Pagar depois';
   if(f==='multiple')return opt.value==='multiple'||label.includes('multiplo');
   const formOk=method?method.type===f||(f==='link'&&name.includes('link'))||(f==='recurring'&&method.collection==='recurring')
     :({credit:label.includes('credito'),debit:label.includes('debito'),link:label.includes('link'),boleto:label.includes('boleto'),pix:label.startsWith('pix'),cash:label.startsWith('dinheiro'),transfer:label.includes('transferencia'),recurring:label.includes('recorrente')}[f]);
   if(!formOk)return false;
   if(f==='cash'||!b)return true;
   return name.includes(b)||bankName.includes(b)||(b==='asaas'&&label.includes('link')&&!label.includes('infinite'));
  };
  const sync=()=>{
   const cash=formSel.value==='cash'||formSel.value==='later'||formSel.value==='multiple';
   bankSel.closest('.rel-field').hidden=cash;bankSel.disabled=cash;bankSel.required=false;
   let first=null;const oks=[...target.options].filter(opt=>opt.value).map(opt=>[opt,match(opt)]);
   // Nunca desabilitar tudo: se forma+banco não casam com nenhuma opção
   // cadastrada, mantém as opções da forma escolhida (banco vai no rótulo).
   if(formSel.value&&!oks.some(([,ok])=>ok)){const saved=bankSel.value;bankSel.value='';for(const pair of oks)pair[1]=match(pair[0]);bankSel.value=saved;}
   for(const[opt,ok]of oks){opt.hidden=!ok;opt.disabled=!ok;if(ok&&!first)first=opt;}
   if(formSel.value==='cash'){const o=[...target.options].find(o=>fold(o.textContent).startsWith('dinheiro'));if(o)target.value=o.value;}
   else if(formSel.value&&first&&(target.selectedOptions[0]?.disabled||!target.value)){target.value=first.value;target.dispatchEvent(new Event('change',{bubbles:true}));}
   const infinite=(formSel.value==='credit'||formSel.value==='link')&&fold(bankSel.value).includes('infinite')||fold(target.selectedOptions[0]?.textContent||'').includes('infinite');
   if(infinite&&form.elements.contractPaymentConfirmed&&!form.elements.contractPaymentConfirmed.checked){form.elements.contractPaymentConfirmed.checked=true;form.elements.contractPaymentConfirmed.dispatchEvent(new Event('change',{bubbles:true}));}
   const sim=form.elements.simulationMethod;
   if(sim&&target.value&&[...sim.options].some(o=>o.value===target.value)){sim.value=target.value;sim.dispatchEvent(new Event('change',{bubbles:true}));}
  };
  formSel.addEventListener('change',sync);bankSel.addEventListener('change',sync);sync();
 }


 function bindFeePassThroughNegotiate(form,settings){
  const box=form.elements.feePassThrough,preview=form.querySelector('[data-fee-pass-preview]');if(!box||!preview)return;
  const sync=()=>{preview.hidden=!box.checked;if(!box.checked)return;
   const totalEl=form.querySelector('[data-neg-total]'),total=Number(String(totalEl?.textContent||'').replace(/[^\d,.-]/g,'').replace(/\./g,'').replace(',','.'))||0;
   const count=Math.max(1,Number(form.elements.installments?.value||1));
   const wanted=String(form.elements.paymentMethod?.value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(),foldName=m=>String(m.name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
   const method=(settings?.methods||[]).find(m=>m.active&&m.type==='credit'&&(m.id===form.elements.paymentMethod?.value||foldName(m)===wanted||wanted.startsWith(foldName(m))||foldName(m).startsWith(wanted)))||(wanted.includes('link')&&wanted.includes('infinite')?(settings?.methods||[]).find(m=>m.active&&foldName(m).includes('link')&&foldName(m).includes('infinite')):null);
   const rule=method?.feeRules?.find(r=>count>=r.from&&count<=r.to);
   if(!method||!rule){preview.textContent='Repasse de taxas: escolha cartão de crédito com taxa cadastrada para calcular — paciente paga valor + taxa, você recebe o líquido cheio.';return;}
   const gross=Math.round(((total+Number(rule.fixed||0))/(1-Number(rule.percent||0)/100))*100)/100;
   preview.textContent=`Repasse de taxas (${method.name}, ${rule.percent}%): paciente paga ${money(gross)} em ${count}x de ${money(Math.round(gross/count*100)/100)} · taxa ${money(Math.round((gross-total)*100)/100)} · você recebe líquido ${money(total)}.`;};
  form.addEventListener('input',sync);form.addEventListener('change',sync);sync();
 }
 function feePassThroughHtml(checked=false){return `<label class="procedure-combo-check"><input name="feePassThrough" type="checkbox" ${checked?'checked':''}> Cartão de crédito repassando taxas — paciente paga valor + taxa, você recebe o líquido cheio</label><p class="rel-muted" data-fee-pass-preview aria-live="polite" hidden></p>`;}
 function bindFeePassThrough(form,settings){
  const box=form.elements.feePassThrough,preview=form.querySelector('[data-fee-pass-preview]');
  if(!box||!preview)return{read:()=>null};
  const calc=()=>{
   if(!box.checked)return null;
   const base=Number(form.elements.amount?.value||0),count=Number(form.elements.debtInstallments?.value||1);
   const methodId=form.elements.simulationMethod?.value||form.elements.agreedPaymentMethod?.value;
   const method=(settings?.methods||[]).find(m=>m.id===methodId&&m.active&&m.type==='credit');
   const rule=method?.feeRules?.find(r=>count>=r.from&&count<=r.to);
   if(!(base>0))return{error:'Informe o valor contratado para calcular o repasse das taxas.'};
   if(!method||!rule)return{error:'Escolha uma opção de cartão de crédito com taxa cadastrada para repassar as taxas.'};
   const percent=Number(rule.percent||0),fixed=Number(rule.fixed||0);
   if(percent>=100)return{error:'Taxa do cartão inválida para repasse.'};
   const gross=Math.round(((base+fixed)/(1-percent/100))*100)/100,fee=Math.round((gross-base)*100)/100;
   return{baseAmount:base,patientTotal:gross,fee,percent,fixed,installments:count,methodName:method.name,perInstallment:Math.round(gross/count*100)/100};
  };
  const sync=()=>{const r=calc();preview.hidden=!box.checked;preview.textContent=!r?'':r.error?r.error:`Repasse de taxas (${r.methodName}, ${r.percent}%${r.fixed?' + '+money(r.fixed):''}): paciente paga ${money(r.patientTotal)} em ${r.installments}x de ${money(r.perInstallment)} · taxa ${money(r.fee)} · você recebe líquido ${money(r.baseAmount)}.`;};
  form.addEventListener('input',sync);form.addEventListener('change',sync);sync();
  return{read(){const r=calc();if(box.checked&&r?.error)throw Error(r.error);return box.checked?r:null;}};
 }
 function applyPaymentMethod(select,paymentMethod){
  if(!select||!paymentMethod)return;
  const fold=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  const wanted=fold(paymentMethod);
  const option=[...select.options].find(opt=>{const value=fold(opt.value),text=fold(opt.textContent);return value===wanted||text===wanted||text.startsWith(wanted)||wanted.startsWith(text);});
  if(option){select.value=option.value;select.dispatchEvent(new Event('change',{bubbles:true}));}
 }
 function newContractEditor(settings,selection=null){
  const P=globalThis.GeanePaymentUI,pricing=selection?null:globalThis.GeaneProcedurePricingUI;
  const configured=Boolean(P&&settings?.methods?.some(method=>method.active));
  const methods=contractPaymentMethods(settings);
  const paymentFields=configured?P.render({settings,amount:0,paidOn:today()}):R.render({date:today(),gross:0,net:''},{allowRecurring:true});
  const itemFields=()=>`<div class="chart-form-grid chart-contract-item" data-contract-item-entry="${uuid()}">
   ${field('Procedimento',input('itemName','','text','required maxlength="200"'))}
   ${field('Sessões contratadas',number('itemQuantity',1,'required min="1" max="1000" step="1"'))}
   <button class="rel-link" type="button" data-remove-contract-item>Remover</button></div>`;
  methods.push(['Pagar depois','Pagar depois — fica a receber']);
  methods.push(['multiple','Personalizada · combina 2 formas']);
  const approved=selection?.groupItems||[],groupTotal=approved.reduce((sum,item)=>sum+Math.round(item.quotedAmount*100),0)/100;
  if(B.modal(selection?'Contratar procedimentos selecionados':'Nova contratação',`<form id="chart-contract-form" class="chart-contract-form">
   ${selection?`<ul>${approved.map(item=>`<li>${esc(item.name)} · ${money(item.quotedAmount)}</li>`).join('')}</ul>`:''}
   <div class="chart-form-grid">${field('Tipo da contratação',`<select name="contractType">${options(Object.entries(contractTypeLabels),'single')}</select>`)}
   ${field('Data da contratação',input('contractedOn',today(),'date',`required max="${today()}"`))}</div>
   <p class="rel-muted" data-other-note hidden>Outro: cobrança que não é procedimento (ex.: mensalidade de curso dividido, acerto). Entra no financeiro com parcelas e recebimentos, sem sessões, sem termo e sem contar como procedimento nas métricas.</p>
   ${pricing?pricing.render({esc,field}):''}<input type="hidden" name="procedureKey" value="other"><input type="hidden" name="sessionCount">
   <div class="chart-form-grid">${field('Nome da contratação',input('chartName','','text','required maxlength="200"'))}
   ${field('Valor total contratado (R$)',number('amount','','required'))}</div>
   ${paymentTwoStepHtml(selection?.paymentMethod||selection?.proposal?.data?.paymentMethod||'')}${field('Opção de pagamento *',`<select name="agreedPaymentMethod" required><option value="">Escolha a forma de pagamento</option>${options(methods,'')}</select>`)}
   <fieldset class="chart-section" data-contract-items hidden disabled><legend>Procedimentos contratados</legend>
    <div data-contract-item-list>${itemFields()}</div><button class="rel-link" type="button" data-add-contract-item>Adicionar procedimento</button>
   </fieldset>
   <fieldset class="chart-section" data-continuity-fields hidden disabled><legend>Vigência e liberação</legend>
    <div class="chart-form-grid">
     ${field('Início da vigência',input('contractStartOn','','date','required'))}
     ${field('Fim da vigência',input('contractEndOn','','date','required'))}
     ${field('Regra de liberação',`<select name="contractRelease" required><option value="">Escolha a regra</option>${options([['immediate','A partir do início da vigência'],['full-payment','Após a quitação integral'],['installments','Uma sessão por grupo de parcelas quitadas']],'')}</select>`)}
     ${field('Parcelas quitadas por sessão',number('contractReleaseEvery',1,'required min="1" max="120" step="1"'))}
    </div>
   </fieldset>
   <section class="chart-section"><h3>Pagamento da contratação</h3>
    <p class="rel-muted" data-pay-later-note hidden>Pagar depois: o valor fica como a receber no Financeiro, sem baixa e sem bloquear a contratação. Registre o recebimento no Financeiro quando a paciente pagar.</p>
    ${feePassThroughHtml(Boolean(selection?.proposal?.data?.feePassThrough))}<label class="procedure-combo-check"><input name="debtOpen" type="checkbox"> Saldo com pagamentos livres</label>
    <div class="chart-form-grid">
     ${field('Parcelas previstas para a dívida',number('debtInstallments',1,'required min="1" max="120" step="1"'))}
     ${field('Primeiro vencimento',input('debtFirstDueOn',today(),'date','required'))}
     ${field('Vencimento acordado (opcional)',input('debtOpenDueOn','','date'))}
    </div>
    <label class="procedure-combo-check"><input name="contractPaymentConfirmed" type="checkbox"> Registrar pagamento realizado ou configurar cartão</label>
    <fieldset class="chart-contract-receipt" data-contract-receipt hidden disabled>${paymentFields}</fieldset>${splitContractFields(settings)}
   </section>
   <details class="chart-card-details"><summary>Agendar primeira sessão (opcional)</summary><div class="chart-form-grid">
    ${field('Data da sessão',input('contractScheduledOn','','date',`min="${today()}"`))}
    ${field('Horário',input('contractScheduledTime','','time'))}</div></details>
   ${field('Anotações da contratação',textarea('notes','',3))}
   <div class="rel-form-actions neg-footer"><button class="btn primary">Salvar contratação</button></div></form>`,{compact:'sheet',force:Boolean(selection?.forceModal)})===false)return;
  const form=$('chart-contract-form'),controls=form.elements,items=form.querySelector('[data-contract-item-list]');
  const receipt=form.querySelector('[data-contract-receipt]');
  if(selection){
   controls.contractType.value='items';controls.contractType.disabled=true;
   controls.chartName.value=selection.proposal.data.title;
   controls.amount.value=String(groupTotal);controls.amount.readOnly=true;
   controls.debtInstallments.value=String(selection.proposal.data.installments||1);
   items.replaceChildren();
   for(const item of approved){
    const wrapper=document.createElement('div');wrapper.innerHTML=itemFields();const line=wrapper.firstElementChild;
    line.dataset.contractItemEntry=item.id;
    for(const [name,value] of [['itemName',item.name],['itemQuantity',item.quantity*(item.pricing?.sessions||1)]]){
     const input=line.querySelector('[name="'+name+'"]');input.value=value;input.readOnly=true;
    }
    line.querySelector('[data-remove-contract-item]').remove();items.append(line);
   }
   form.querySelector('[data-add-contract-item]').remove();
   form.querySelector('details').remove();
  }
  form.dataset.chartRequestId=uuid();
  bindPaymentTwoStep(form,settings,'agreedPaymentMethod');const simulator=configured?P.bind(form):R.bind(form),feePass=bindFeePassThrough(form,settings),split=bindContractSplit(form,()=>controls.agreedPaymentMethod.value==='multiple',receipt);
  let automaticPayment=0,automaticCount=1,chosenType=false;
  function show(container,visible){container.hidden=!visible;container.disabled=!visible;}
  function showField(control,visible){control.closest('.rel-field').hidden=!visible;control.disabled=!visible;}
  function sync(){
   const type=controls.contractType.value,continuity=type==='continuity',other=type==='other',byInstallments=continuity&&controls.contractRelease.value==='installments';
   const pricingSection=form.querySelector('.procedure-pricing');
   if(pricingSection){pricingSection.hidden=other;const catalogSelect=controls.pricingCatalogId;if(catalogSelect){catalogSelect.disabled=other;catalogSelect.required=!other&&!selection;}}
   const otherNote=form.querySelector('[data-other-note]');if(otherNote)otherNote.hidden=!other;
   const scheduleDetails=[...form.querySelectorAll('details')].find(el=>el.querySelector('[name="contractScheduledOn"]'));
   if(scheduleDetails)scheduleDetails.hidden=other;
   if(other){controls.procedureKey.value='other';controls.chartName.placeholder='Ex.: Curso dividido';}
   show(form.querySelector('[data-contract-items]'),type!=='single'&&!other);
   show(form.querySelector('[data-continuity-fields]'),continuity);
   showField(controls.contractReleaseEvery,byInstallments);
   controls.debtOpen.disabled=byInstallments;
   if(byInstallments)controls.debtOpen.checked=false;
   for(const name of ['debtInstallments','debtFirstDueOn'])showField(controls[name],!controls.debtOpen.checked);
   showField(controls.debtOpenDueOn,controls.debtOpen.checked);
   const amount=controls.simulationAmount||controls.gross,count=Number(controls.debtInstallments.value)||1,total=Number(controls.amount.value);
   const planned=controls.agreedPaymentMethod.value,actual=(controls.simulationMethod||controls.paymentMethod).value;
   const methodId=controls.contractPaymentConfirmed.checked&&actual?actual:planned;
   const method=configured?settings.methods.find(item=>item.id===methodId):null;
   const typeOfPayment=method?.type||methodId.toLowerCase();
   if(method?.type==='credit'&&Number(controls.simulationInstallments.value)===automaticCount){
    automaticCount=Math.min(count,method.maxInstallments);
    controls.simulationInstallments.value=String(automaticCount);
   }
   const suggested=typeOfPayment==='pix'&&!controls.debtOpen.checked&&count>1?Math.ceil(chartMoneyCents(total)/count)/100:total;
   if(!amount.value||Number(amount.value)===automaticPayment){amount.value=String(suggested);automaticPayment=suggested;}
   const multiple=planned==='multiple',payLater=planned==='Pagar depois';
   if(payLater&&controls.contractPaymentConfirmed.checked)controls.contractPaymentConfirmed.checked=false;
   controls.contractPaymentConfirmed.closest('label').hidden=multiple||payLater;controls.contractPaymentConfirmed.disabled=multiple||payLater;simulator?.sync?.();split.sync();show(receipt,!multiple&&!payLater&&controls.contractPaymentConfirmed.checked);
   const payLaterNote=form.querySelector('[data-pay-later-note]');if(payLaterNote)payLaterNote.hidden=!payLater;
  }
  form._syncReceipt=sync;
  controls.contractType.addEventListener('change',()=>{chosenType=true;});
  controls.agreedPaymentMethod.addEventListener('change',()=>{
   const target=configured?controls.simulationMethod:controls.paymentMethod;
   if(controls.agreedPaymentMethod.value!=='multiple'&&[...target.options].some(option=>option.value===controls.agreedPaymentMethod.value))target.value=controls.agreedPaymentMethod.value;
   const selected=configured&&settings.methods.find(method=>method.id===target.value);
   if(selected?.collection==='recurring')controls.contractPaymentConfirmed.checked=true;
  });
  for(const name of ['contractType','contractRelease','debtOpen','debtInstallments','contractPaymentConfirmed','contractScheduledOn','agreedPaymentMethod'])controls[name]?.addEventListener('change',sync);
  (controls.simulationMethod||controls.paymentMethod).addEventListener('change',sync);
  controls.amount.addEventListener('input',sync);
  const addContractItem=form.querySelector('[data-add-contract-item]');if(addContractItem)addContractItem.onclick=()=>{if(items.children.length<40)items.insertAdjacentHTML('beforeend',itemFields());};
  items.onclick=event=>{if(event.target.closest('[data-remove-contract-item]')&&items.children.length>1)event.target.closest('[data-contract-item-entry]').remove();};
  pricing?.bind(form,{api:B.api,money,categoryChanged:()=>{
   controls.chartName.required=true;
   const price=form._procedurePricing?.read(),first=items.firstElementChild;
   if(price?.isCombo&&!chosenType)controls.contractType.value=price.catalogType==='annual-club'?'continuity':'package';
   if(price?.isCombo&&!first.querySelector('[name="itemName"]').value){
    first.querySelector('[name="itemName"]').value=price.name;
    first.querySelector('[name="itemQuantity"]').value=String(price.sessions||1);
   }
   if(price?.catalogType==='annual-club'&&!chosenType&&controls.debtInstallments.value==='1')controls.debtInstallments.value='12';
   sync();
  }});
  sync();
  if(selection?.paymentMethod)applyPaymentMethod(controls.agreedPaymentMethod,selection.paymentMethod);
  const negInstallments=String(selection?.proposal?.data?.installments||selection?.installments||'');if(negInstallments){for(const n of ['simulationInstallments','receiptInstallments'])if(controls[n]){controls[n].value=negInstallments;controls[n].dispatchEvent(new Event('change',{bubbles:true}));}sync();}
  if(selection?.firstDueOn&&controls.debtFirstDueOn)controls.debtFirstDueOn.value=selection.firstDueOn;
  form.onsubmit=event=>{
   event.preventDefault();if(!form.reportValidity())return;
   try{
    const type=controls.contractType.value,title=controls.chartName.value.trim(),contractedOn=controls.contractedOn.value,pass=feePass.read(),amount=pass?pass.patientTotal:controls.amount.valueAsNumber;if(pass&&controls.simulationAmount)controls.simulationAmount.value=String(pass.patientTotal);
    const procedures=(type==='single'||type==='other')?[{id:'primary',name:title,quantity:1}]:[...items.children].map(item=>({id:item.dataset.contractItemEntry,name:item.querySelector('[name="itemName"]').value.trim(),quantity:item.querySelector('[name="itemQuantity"]').valueAsNumber}));
    const release=type==='continuity'?controls.contractRelease.value:'immediate';
    const terms={type,items:procedures,release,paymentMethod:methods.find(([id])=>id===controls.agreedPaymentMethod.value)?.[1],
     ...(type==='continuity'?{startOn:controls.contractStartOn.value,endOn:controls.contractEndOn.value}:{}),
     ...(release==='installments'?{every:controls.contractReleaseEvery.valueAsNumber}:{}),...(pass?{feePassThrough:pass}:{})};
    const price=type==='other'?null:form._procedurePricing?.read();
    if(price?.courtesy)terms.courtesy=true;
    const chartData={name:title,quantity:1,patientPaidAmount:null,...(price?{pricing:price,catalogId:price.catalogId}:controls.pricingCatalogId?.value&&controls.pricingCatalogId.value!=='manual'?{catalogId:controls.pricingCatalogId.value}:{})};
    const data={title,procedureKey:controls.procedureKey.value,contractedOn,amount,chartData,notes:controls.notes.value,status:'active',terms};
    const payment=controls.debtOpen.checked?{collection:'open',firstDueOn:controls.debtOpenDueOn.value||null}:{installments:controls.debtInstallments.valueAsNumber,firstDueOn:controls.debtFirstDueOn.value};
    const body={...request(null,'contract',data),payment};
    if(!selection&&type!=='other'&&controls.contractScheduledOn.value)body.appointment={scheduledOn:controls.contractScheduledOn.value,scheduledTime:controls.contractScheduledTime.value,itemId:procedures[0].id};
    if(controls.agreedPaymentMethod.value==='multiple'){payment.multiple=true;Object.assign(body,split.read());}
    else if(controls.contractPaymentConfirmed.checked){
     if(configured){
      const value=P.read(form);body.receiptData=value.receiptData;
      if(value.snapshot.type!=='credit'){body.receiptData.receiptPlan.confirmations={'1':value.paidOn};body.receiptData.status='Recebido';}
     }else body.receiptData=R.read(form);
    }
    if(selection){body.id=selection.proposal.id;body.version=selection.proposal.version;body.itemIds=approved.map(item=>item.id);}
    B.submit(form,selection?'patient-chart-proposal-group':'patient-chart-contract',body,selection?'Procedimentos aprovados em uma única contratação.':'Contratação salva na ficha.');
   }catch(error){$('rel-editor-error').textContent=error.message;}
  };
 }
 async function contractEditor(id,defaults={}){const contractPersonId=person()?.id,row=entry(id),d=row?.data,P=globalThis.GeanePaymentUI,source=defaults.proposal,sourceItem=defaults.item,quotedAmount=defaults.quotedAmount,sourcePricing=sourceItem?globalThis.GeaneOfferEditorUI?.pricingForQuantity(sourceItem,quotedAmount):null,sourceMeta=sourceItem?{name:sourceItem.name,quantity:sourceItem.quantity,sessionCount:sourcePricing?.sessions??null,catalogId:sourceItem.catalogId,pricing:sourcePricing}:{};if(sourceMeta.pricing?.isCombo||['combo','annual-club'].includes(sourceItem?.catalogType)){sourceMeta.groupId='new';sourceMeta.protocol={type:'combo',startOn:today(),endOn:null,paymentMethod:'pix',installments:Number(source.data.installments)||1,firstDueOn:defaults.firstDueOn||today()};}if((sourceItem?.catalogType||sourceMeta.pricing?.catalogType)==='annual-club')sourceMeta.protocol={type:'annual-club',...(['skin','botox'].includes(sourceItem.clubKind||sourceMeta.pricing?.clubKind)?{clubKind:sourceItem.clubKind||sourceMeta.pricing?.clubKind}:{}),startOn:today(),endOn:protocolEnd(today()),paymentMethod:'pix',installments:12,firstDueOn:defaults.firstDueOn||today()};let settings=null;if(!row&&P)try{settings=(await B.api('payment-settings')).settings;}catch{}if(person()?.id!==contractPersonId)return;if(row)return contractPriceEditor(row);if(defaults.groupItems)return newContractEditor(settings,defaults);if(!source)return newContractEditor(settings);
  const configuredPayment=Boolean(settings?.methods?.some(method=>method.active));
  const paymentFields=configuredPayment?P.render({settings,amount:0,paidOn:today()}):R.render({date:today(),gross:0,net:''},{allowRecurring:true});
  const pricing=globalThis.GeaneProcedurePricingUI;if(B.modal('Registrar venda / contratação',`<form id="chart-contract-form">${source?`<p class="chart-proposal-source">Do orçamento: <strong>${esc(source.data.title)}</strong> · Valor proposto ${money(quotedAmount)}.</p>`:''}${pricing?pricing.render({esc,field,metadata:sourceMeta,lockedCatalog:Boolean(source)}):''}<div class="chart-form-grid chart-contract-top">${field('Data da contratação *',input('contractedOn',today(),'date',`required max="${today()}"`))}${field('Valor total contratado (R$) *',number('amount',sourceItem?quotedAmount:'','required'))}${paymentTwoStepHtml(defaults.paymentMethod||source?.data?.paymentMethod||'')}${field('Opção de pagamento *',`<select name="agreedPaymentMethod" required><option value="">Escolha a forma de pagamento</option>${options([...contractPaymentMethods(settings),['Pagar depois','Pagar depois — fica a receber'],['multiple','Personalizada · combina 2 formas']],'')}</select>`)}</div><input type="hidden" name="procedureKey" value="${esc(sourceItem?.procedureKey||'other')}">${procedureFields(null,sourceMeta,{clinical:false})}${field('Anotações da contratação',textarea('notes','',3))}<details class="chart-card-details"><summary>Agendar um atendimento (opcional)</summary><div class="chart-form-grid">${field('Data do atendimento',input('contractScheduledOn','','date',`min="${today()}"`))}${field('Horário',input('contractScheduledTime','','time'))}</div></details><section class="chart-section"><h3>Pagamento e saldo em aberto</h3><p class="rel-muted" data-pay-later-note hidden>Pagar depois: o valor fica como a receber no Financeiro, sem baixa e sem bloquear a contratação. Registre o recebimento no Financeiro quando a paciente pagar.</p><label class="procedure-combo-check"><input name="contractPaymentConfirmed" type="checkbox"> Pagamento realizado / cartão autorizado / configurar recorrência</label>${field('Forma de recebimento',`<select name="contractPaymentKind"><option value="single">Uma forma</option><option value="multiple">Personalizada · combina 2 formas</option></select>`)}<fieldset data-contract-single-receipt>${paymentFields}</fieldset>${splitContractFields(settings)}${feePassThroughHtml(Boolean(typeof source!=='undefined'&&source?.data?.feePassThrough))}<label class="procedure-combo-check"><input name="debtOpen" type="checkbox"> Saldo com pagamentos livres, sem parcelas fixas</label>${field('Vencimento acordado (opcional)',input('debtOpenDueOn','','date'))}<div class="chart-form-grid">${field('Parcelas previstas para a dívida',input('debtInstallments',source?.data.installments||1,'number','required min="1" max="120" step="1"'))}${field('Primeiro vencimento da dívida',input('debtFirstDueOn',today(),'date','required'))}</div></section><div class="rel-form-actions neg-footer"><button class="btn primary">Salvar contratação</button></div></form>`,{compact:'sheet',force:Boolean(defaults.forceModal)})===false)return;
  const form=$('chart-contract-form');form.classList.add('chart-contract-form');form.dataset.chartRequestId=uuid();bindProcedure(form);if(sourceItem&&form.elements.groupId.value==='new')form.elements.newGroupName.value=sourceItem.name;const group=form.elements.groupId;for(const option of [...group.options])if(!['','new'].includes(option.value))option.remove();const paid=form.elements.patientPaidAmount;paid.value='';paid.closest('.rel-field').hidden=true;form.elements.returnOn.closest('.rel-field').hidden=true;
  const paymentBox=form.querySelector('[data-payment-simulator],[data-receipt-form]'),singleBox=form.querySelector('[data-contract-single-receipt]'),split=bindContractSplit(form,()=>form.elements.contractPaymentKind.value==='multiple',singleBox);
  const syncPayment=()=>{
   // Forma escolhida lá em cima, junto do valor: só os campos daquela
   // modalidade aparecem embaixo. "Pagar depois" desliga o registro de
   // pagamento e mostra a nota de pendência; parcelas e primeiro
   // vencimento continuam visíveis — são o plano da pendência.
   const payLater=form.elements.agreedPaymentMethod.value==='Pagar depois';
   const note=form.querySelector('[data-pay-later-note]');
   if(note)note.hidden=!payLater;
   form.elements.contractPaymentConfirmed.closest('label').hidden=payLater;
   if(payLater)form.elements.contractPaymentConfirmed.checked=false;
   form.elements.contractPaymentConfirmed.disabled=payLater;
   if(payLater)form.elements.contractPaymentKind.value='single';
   form.elements.contractPaymentKind.disabled=payLater;
   const enabled=!payLater&&form.elements.contractPaymentConfirmed.checked;
   if(configuredPayment){for(const control of paymentBox.querySelectorAll('input,select'))control.required=enabled&&control.name!=='simulationFirstChargeOn';}
   else {paymentBox.hidden=!enabled;paymentBox.disabled=!enabled;}
     split.sync();
  };
  form.elements.contractPaymentKind.addEventListener('change',syncPayment);
  form.elements.agreedPaymentMethod.addEventListener('change',syncPayment);
  bindPaymentTwoStep(form,settings,'agreedPaymentMethod');const simulator=configuredPayment?P.bind(form,syncPayment):R.bind(form,syncPayment),feePass=bindFeePassThrough(form,settings);let lastAutomaticPayment=0;
  if(configuredPayment){paymentBox.querySelector('[name="simulationAmount"]').closest('label').querySelector('span').textContent='Valor desta transação agora (R$)';paymentBox.querySelector('[name="simulationInstallments"]').closest('label').querySelector('span').textContent='Parcelas desta transação / cartão';}
  const syncTerms=()=>{const enabled=form.elements.chartIsCombo.checked&&form.elements.protocolKind.value!=='legacy',count=Math.max(1,Number(form.elements.protocolInstallments.value)||1),method=settings?.methods?.find(row=>row.id===form.elements.simulationMethod?.value),pix=configuredPayment?(method?method.type==='pix':form.elements.protocolPaymentMethod.value==='pix'):form.elements.paymentMethod?.value==='Pix',total=Number(form.elements.amount.value||0),suggested=enabled&&pix&&count>1?Math.ceil(chartMoneyCents(total)/count)/100:total,control=form.elements.simulationAmount||form.elements.gross;if(control&&(!control.value||Number(control.value)===lastAutomaticPayment)){control.value=String(suggested);lastAutomaticPayment=suggested;}const openChoice=form.elements.debtOpen,annual=enabled&&form.elements.protocolKind.value.startsWith('annual-');openChoice.disabled=annual;openChoice.closest('label').hidden=annual;if(annual)openChoice.checked=false;const open=openChoice.checked;const protocolMethod={pix:'Pix',card:'Cartão de crédito','card-anticipated':'Cartão de crédito','card-recurring':'Cartão recorrente',cash:'Dinheiro',other:'Outro'}[form.elements.protocolPaymentMethod.value]||'',agreed=form.elements.agreedPaymentMethod;if(enabled&&protocolMethod){agreed.value=protocolMethod;agreed.disabled=true;}else agreed.disabled=false;for(const name of ['debtInstallments','debtFirstDueOn']){const debt=form.elements[name];debt.closest('.rel-field').hidden=enabled||open;debt.disabled=open;}const openDue=form.elements.debtOpenDueOn;openDue.closest('.rel-field').hidden=!open;openDue.disabled=!open;if(enabled){form.elements.debtInstallments.value=String(count);form.elements.debtFirstDueOn.value=form.elements.protocolFirstDueOn.value;}simulator?.sync();};
  form.elements.amount.addEventListener('input',syncTerms);form.elements.debtOpen.addEventListener('change',syncTerms);form.addEventListener('change',event=>{if(event.target.name==='simulationMethod'){const method=settings?.methods?.find(row=>row.id===event.target.value);if(method&&form.elements.chartIsCombo.checked){form.elements.protocolPaymentMethod.value=method.type==='credit'?(method.collection==='recurring'?'card-recurring':method.mode==='advance'?'card-anticipated':'card'):method.type==='pix'?'pix':method.type==='cash'?'cash':'other';form.elements.protocolPaymentMethod.dispatchEvent(new Event('change',{bubbles:true}));if(method.type==='credit'){const count=Math.min(Math.max(1,Number(form.elements.protocolInstallments.value)||1),method.maxInstallments);form.elements.simulationInstallments.value=String(count);form.elements.protocolInstallments.value=String(count);form.elements.protocolInstallments.dispatchEvent(new Event('input',{bubbles:true}));}else form.elements.simulationInstallments.value='1';}}if(event.target.name==='simulationInstallments'){const method=settings?.methods?.find(row=>row.id===form.elements.simulationMethod.value);if(method?.type==='credit'&&form.elements.chartIsCombo.checked){form.elements.protocolInstallments.value=event.target.value;form.elements.protocolInstallments.dispatchEvent(new Event('input',{bubbles:true}));}}if(!configuredPayment&&['paymentMethod','receiptMode','receiptInstallments'].includes(event.target.name)&&form.elements.chartIsCombo.checked){const method=form.elements.paymentMethod.value,mode=form.elements.receiptMode.value;form.elements.protocolPaymentMethod.value=method==='Cartão de crédito'?(mode==='recurring'?'card-recurring':mode==='advance'?'card-anticipated':'card'):method==='Pix'?'pix':method==='Dinheiro'?'cash':'other';if(method==='Cartão de crédito'&&mode){if(event.target.name==='receiptMode')form.elements.receiptInstallments.value=form.elements.protocolInstallments.value;else if(event.target.name==='receiptInstallments')form.elements.protocolInstallments.value=event.target.value;}}if(['pricingCatalogId','protocolKind','protocolPaymentMethod','chartIsCombo','simulationMethod','simulationInstallments','paymentMethod','receiptMode'].includes(event.target.name))queueMicrotask(syncTerms);});
  form.elements.protocolInstallments.addEventListener('input',()=>{const method=settings?.methods?.find(row=>row.id===form.elements.simulationMethod?.value);if(method?.type==='credit')form.elements.simulationInstallments.value=form.elements.protocolInstallments.value;else if(!configuredPayment&&form.elements.paymentMethod.value==='Cartão de crédito')form.elements.receiptInstallments.value=form.elements.protocolInstallments.value;syncTerms();});form.elements.protocolFirstDueOn.addEventListener('input',syncTerms);form.elements.contractedOn.addEventListener('input',()=>{const value=form.elements.contractedOn.value;if(!form.elements.protocolStartOn.dataset.edited){form.elements.protocolStartOn.value=value;form.elements.protocolStartOn.dispatchEvent(new Event('input',{bubbles:true}));delete form.elements.protocolStartOn.dataset.edited;}if(!form.elements.debtFirstDueOn.dataset.edited)form.elements.debtFirstDueOn.value=value;const paymentDate=form.elements.simulationDate||form.elements.date;if(!paymentDate.dataset.edited)paymentDate.value=value;syncTerms();});form.elements.contractPaymentConfirmed.addEventListener('change',()=>{syncPayment();syncTerms();});form.elements.debtFirstDueOn.addEventListener('input',event=>{event.target.dataset.edited='true';});const paymentDate=form.elements.simulationDate||form.elements.date;paymentDate.max=today();paymentDate.addEventListener('input',()=>{paymentDate.dataset.edited='true';});syncTerms();form._syncReceipt=()=>{syncPayment();syncTerms();};if(pricing)pricing.bind(form,{api:B.api,metadata:sourceMeta,money,lockedCatalog:Boolean(source),categoryChanged:()=>{}});if(defaults.paymentMethod)applyPaymentMethod(form.elements.agreedPaymentMethod,defaults.paymentMethod);const negCount=String(source?.data?.installments||defaults.installments||'');if(negCount){for(const n of ['simulationInstallments','receiptInstallments'])if(form.elements[n]){form.elements[n].value=negCount;form.elements[n].dispatchEvent(new Event('change',{bubbles:true}));}}if(defaults.firstDueOn&&form.elements.debtFirstDueOn){form.elements.debtFirstDueOn.value=defaults.firstDueOn;form.elements.debtFirstDueOn.dataset.edited='true';}if(defaults.appointment){if(form.elements.contractScheduledOn)form.elements.contractScheduledOn.value=defaults.appointment.scheduledOn||'';if(form.elements.contractScheduledTime)form.elements.contractScheduledTime.value=defaults.appointment.scheduledTime||'';}if(source){form.dataset.proposalSource=source.id;const lockSource=()=>{for(const name of ['pricingCatalogId','chartIsCombo','groupId','protocolKind'])if(form.elements[name])form.elements[name].disabled=true;for(const name of ['quantity','sessionCount','chartName','newGroupName'])if(form.elements[name])form.elements[name].readOnly=true;};form._syncReceipt=()=>{syncPayment();syncTerms();lockSource();};lockSource();form._procedurePricing?.ready?.then(lockSource);}
  form.onsubmit=event=>{event.preventDefault();if(!form.reportValidity())return;try{const chartData=readProcedure(form);chartData.patientPaidAmount=null;const contractedOn=form.elements.contractedOn.value;
   // O crédito de sessões nasce aqui, na contratação: sem estes termos o
   // contrato ficava com liberação "após quitação integral" e 0 sessões
   // disponíveis — o pacote sumia do Prontuário (caso Gislene, 12/12/2026).
   // Igual ao editor de grupo: pacote libera na hora; o pagamento segue
   // como saldo a receber no Financeiro, sem bloquear a execução.
   const quantityUnit=/preenchimento|filler|hialur|botox|toxina/i.test((form.elements.procedureKey.value||'')+' '+(chartData.name||''));const sessions=Math.max(1,Math.round(Number(chartData.sessionCount||(quantityUnit?1:chartData.quantity)||1)));
   const agreedMethod=form.elements.agreedPaymentMethod.value;
   const terms={type:sessions===1?'single':'package',items:[{id:'primary',name:chartData.name||'Procedimento contratado',quantity:sessions}],release:'immediate',paymentMethod:agreedMethod==='multiple'?'Múltiplo':(contractPaymentMethods(settings).find(([id])=>id===agreedMethod)?.[1]||agreedMethod)};
   const pass=feePass.read();if(pass){terms.feePassThrough=pass;if(form.elements.simulationAmount)form.elements.simulationAmount.value=String(pass.patientTotal);}const data={title:chartData.name||'Procedimento contratado',procedureKey:form.elements.procedureKey.value,contractedOn,amount:pass?pass.patientTotal:Number(form.elements.amount.value),chartData,notes:form.elements.notes.value,status:'active',terms},payment=form.elements.debtOpen.checked?{collection:'open',firstDueOn:form.elements.debtOpenDueOn.value||null}:{installments:chartData.protocol?.installments||Number(form.elements.debtInstallments.value),firstDueOn:chartData.protocol?.firstDueOn||form.elements.debtFirstDueOn.value};payment.plannedPaymentMethod=form.elements.agreedPaymentMethod.value==='multiple'?'Múltiplo':(contractPaymentMethods(settings).find(([id])=>id===form.elements.agreedPaymentMethod.value)?.[1]||form.elements.agreedPaymentMethod.value);const body={...request(null,'contract',data),payment};if(form.elements.contractScheduledOn.value)body.appointment={scheduledOn:form.elements.contractScheduledOn.value,scheduledTime:form.elements.contractScheduledTime.value};if(form.elements.contractPaymentKind.value==='multiple'){body.payment.multiple=true;Object.assign(body,split.read());}else if(form.elements.contractPaymentConfirmed.checked){if(configuredPayment){const value=P.read(form);if(value.paidOn>today())throw Error('Informe a data real do pagamento já realizado.');body.receiptData=value.receiptData;if(value.snapshot.type!=='credit'){body.receiptData.receiptPlan.confirmations={'1':value.paidOn};body.receiptData.status='Recebido';}}else{body.receiptData=R.read(form);if(body.receiptData.date>today())throw Error('Informe a data real da compra ou pagamento.');}}if(source){body.id=source.id;body.version=source.version;body.itemId=sourceItem.id;body.personVersion=person().profile_version;}B.submit(form,source?'patient-chart-proposal-contract':'patient-chart-contract',body,'Contratação salva. O atendimento continua aguardando realização.');}catch(error){$('rel-editor-error').textContent=error.message;}};
 }
 /** Mensalidade em aberto para "Registrar atendimento realizado": usa a
  * linha de controle do contrato quando existe; sem ela (contratação
  * antiga), usa o saldo do parcelamento vinculado no Financeiro. */
 function openInstallmentForPerform(id){
  const control=contractControls().find(row=>row.targetType==='contract'&&row.targetId===id);
  if(control)return {blocked:openInstallmentContractBlocked(control,{quantity:control.count,used:control.used}),row:control};
  const ledger=(finance?.installments||[]).find(item=>item.data?.chartContractId===id);
  return {blocked:Boolean(ledger&&!ledger.cardSettlement&&Number(ledger.balance??ledger.computed?.balance)>0),row:null};
 }
 function contractPerformEditor(id,scheduledOn=today()){const row=entry(id),d=row?.data;if(!row||d.status!=='active')return B.toast('Atualize a contratação antes de registrar a realização.');if(B.modal('Registrar atendimento contratado',`<form id="chart-contract-perform-form"><p><strong>${esc(d.title)}</strong> · Valor contratado: ${money(d.amount)}</p><div class="chart-form-grid">${field('Data em que foi realizado *',input('performedOn',scheduledOn,'date',`required min="${esc(d.contractedOn)}" max="${today()}"`))}${field('Horário',input('performedTime','','time'))}${field('Manutenção definida na avaliação (opcional)',input('maintenanceOn','','date'))}${field('Retorno definido na avaliação (opcional)',input('returnOn','','date'))}</div>${field('Produtos e materiais utilizados',textarea('product','',3))}<div class="chart-form-grid">${field('Lote',input('lot','','text','maxlength="240"'))}${field('Quantidade aplicada',number('applicationUnits','','max="1000000"'))}</div>${field('Executor',input('executor','','text','maxlength="240" placeholder="Ex.: Dra. Geane Lelis"'))}${field('Orientações entregues',textarea('guidanceDelivered','',2))}${field('Descrição do procedimento realizado',textarea('notes','',5))}<div class="rel-form-actions"><button class="btn primary">Salvar atendimento realizado</button></div></form>`)===false)return;const form=$('chart-contract-perform-form'),openInstallment=openInstallmentForPerform(id);form.onsubmit=async event=>{event.preventDefault();if(!form.reportValidity())return;if(openInstallment.blocked&&!(await askConfirmFn(openInstallmentContractMessage(openInstallment.row||{}))))return;const f=new FormData(form);B.submit(form,'patient-chart-contract-perform',{personId:person().id,personVersion:person().profile_version,id:row.id,version:row.version,requestId:form.dataset.chartRequestId||(form.dataset.chartRequestId=uuid()),...(openInstallment.blocked?{confirmOpenInstallment:true}:{}),procedure:{performedOn:f.get('performedOn'),maintenanceOn:f.get('maintenanceOn')||null,notes:f.get('notes'),chartData:{performedTime:f.get('performedTime')||'',returnOn:f.get('returnOn')||null,product:f.get('product'),lot:f.get('lot'),professional:f.get('executor'),guidanceDelivered:f.get('guidanceDelivered'),applicationUnits:f.get('applicationUnits')===''?null:Number(f.get('applicationUnits'))}}},'Atendimento realizado e vinculado à contratação, sem nova venda.');};}
 function performBudget(id,itemId){const row=entry(id),item=row?.data.items?.find(item=>item.id===itemId);if(!item||item.status==='performed')return;B.procedureEditor(null,{budget:row,item});}
 function termImpactLines(oldData,newData){
  const RUI=globalThis.GeaneReceiptUI,lines=[];
  if(oldData.total!==newData.total)lines.push({label:'Valor total',from:money(oldData.total??0),to:money(newData.total??0)});
  if(oldData.downPayment!==newData.downPayment)lines.push({label:'Entrada recebida',from:money(oldData.downPayment??0),to:money(newData.downPayment??0)});
  if(oldData.installments!==newData.installments)lines.push({label:'Quantidade de parcelas',from:String(oldData.installments??'—'),to:String(newData.installments??'—')});
  if(oldData.paidCount!==newData.paidCount)lines.push({label:'Parcelas pagas',from:String(oldData.paidCount??0),to:String(newData.paidCount??0)});
  if(oldData.firstDueOn!==newData.firstDueOn)lines.push({label:'Primeiro vencimento',from:oldData.firstDueOn?fmt(oldData.firstDueOn):'—',to:newData.firstDueOn?fmt(newData.firstDueOn):'—'});
  if((oldData.installmentValueOverride??null)!==(newData.installmentValueOverride??null))lines.push({label:'Valor por parcela',from:oldData.installmentValueOverride?money(oldData.installmentValueOverride):'Dividido igualmente',to:newData.installmentValueOverride?money(newData.installmentValueOverride):'Dividido igualmente'});
  const oldChanges=oldData.installmentValueChanges||[],newChanges=newData.installmentValueChanges||[];
  for(const change of newChanges){
   const previous=oldChanges.find(item=>item.fromNumber===change.fromNumber);
   if(!previous)lines.push({label:`Mensalidade a partir da ${change.fromNumber}ª parcela`,from:change.fromNumber>1&&RUI?.installmentValueAt?money(RUI.installmentValueAt(newData,change.fromNumber-1)??0):oldData.installmentValueOverride?money(oldData.installmentValueOverride):'—',to:money(change.value)});
   else if(previous.value!==change.value)lines.push({label:`Mensalidade a partir da ${change.fromNumber}ª parcela`,from:money(previous.value),to:money(change.value)});
  }
  return lines;
 }
 function installmentEditor(id){
  const row=finance?.installments?.find(item=>item.id===id),d=row?.data||{};
  if(id&&!row)return B.toast('Atualize a ficha para carregar o parcelamento.');
  if(row?.cardSettlement)return cardPaymentsEditor(row.id);
  const open=d.collectionPlan?.mode==='open',capture=!row,P=globalThis.GeanePaymentUI;
  const dueLabel=open?'Vencimento do saldo':d.collectionPlan?'Primeiro vencimento do calendário':'Primeiro vencimento *';
  if(B.modal(row?'Editar parcelamento':'Novo parcelamento',`<form id="chart-installment-form">
   ${installmentContextField(Boolean(row&&!d.context&&!d.chartContractId&&!d.chartProcedureId))}
   <div class="chart-form-grid">
    ${field('Procedimento / descrição *',input('description',d.description||'','text','required maxlength="1000"'))}
    ${field('Data da venda *',input('saleDate',d.saleDate||today(),'date','required'))}
    ${field('Valor total (R$) *',number('total',d.total??'','required'))}
    ${field('Entrada recebida (R$)',number('downPayment',d.downPayment??0))}
    ${open?'':field('Número de parcelas *',input('installments',d.installments??'','number','required min="1" max="1200" step="1"'))}
    ${field('Forma de pagamento combinada',input('plannedPaymentMethod',d.plannedPaymentMethod||'','text','maxlength="240" list="chart-installment-methods"')+'<datalist id="chart-installment-methods"><option value="Pix"><option value="Boleto"><option value="Dinheiro"><option value="Transferência"><option value="Cartão de débito"><option value="Cartão de crédito"><option value="Cartão recorrente"><option value="Múltiplo"></datalist>')}
    ${field(dueLabel,input('firstDueOn',d.firstDueOn||'','date',open?'':'required'))}
    ${row&&!open?field('Parcelas pagas',input('paidCount',d.paidCount??0,'number','required min="0" max="1200" step="1"')):''}
    ${open||(d.installmentValueChanges||[]).length?'':field('Valor por parcela (R$)',number('installmentValueOverride',d.installmentValueOverride??''))}
    ${row&&!open?`<div class="chart-value-change"><p><strong>Mudança de valor da mensalidade</strong></p>${(d.installmentValueChanges||[]).map(change=>`<p>Mensalidade de ${money(change.value)} a partir da ${change.fromNumber}ª parcela${change.on?' · desde '+fmt(change.on):''}</p>`).join('')}${field('Novo valor da mensalidade (R$)',number('newInstallmentValue',(d.installmentValueChanges||[]).at(-1)?.value??''))}${field('A partir da parcela',input('newInstallmentFrom',(d.installmentValueChanges||[]).at(-1)?.fromNumber??'','number','min="1" max="1200" step="1"'))}<p class="rel-muted" data-value-change-preview></p></div>`:''}
   </div>
   ${P?.plannedCardRender(d)||''}
   ${field('Observações',textarea('notes',d.notes||'',3))}
   ${capture?`<div id="chart-down-receipt">${R.render({date:today()})}</div>`:''}
   <div class="rel-form-actions"><button class="btn primary">Salvar parcelamento</button></div></form>`)===false)return;
  const form=$('chart-installment-form'),readContext=bindInstallmentContext(form,d,Boolean(row)),requestId=uuid();
  const planned=P?.plannedCardBind(form,d,()=>B.api('payment-settings'));
  const RUI=globalThis.GeaneReceiptUI,previewEl=form.querySelector('[data-value-change-preview]');
  let totalTouched=false;
  form.elements.total?.addEventListener('input',()=>{totalTouched=true;syncValueChangePreview();});
  const syncValueChangePreview=()=>{
   if(!previewEl)return;
   const newValue=Number(form.elements.newInstallmentValue?.value||0),from=Number(form.elements.newInstallmentFrom?.value||0);
   if(!newValue||!from){if(!totalTouched)form.elements.total.value=String(d.total??'');previewEl.textContent='';return;}
   if(!totalTouched){
    const base=RUI?.installmentBaseValue?.(d),mergedForTotal={...d,installmentValueChanges:[...(d.installmentValueChanges||[]).filter(change=>change.fromNumber!==from),{fromNumber:from,value:newValue}],installments:Number(form.elements.installments?.value||0),paidCount:Number(form.elements.paidCount?.value||0),downPayment:Number(form.elements.downPayment?.value||0)};
    const recomputed=base!==null&&base!==undefined&&RUI?.installmentScheduleTotalsWithBase?RUI.installmentScheduleTotalsWithBase(mergedForTotal,base):null;
    if(recomputed)form.elements.total.value=String(recomputed.total);
   }
   const merged={...d,installmentValueChanges:[...(d.installmentValueChanges||[]).filter(change=>change.fromNumber!==from),{fromNumber:from,value:newValue}],total:Number(form.elements.total.value||0),downPayment:Number(form.elements.downPayment.value||0),installments:Number(form.elements.installments.value||0),paidCount:Number(form.elements.paidCount.value||0)};
   const beforePaid=row.totalReceived??row.computed?.totalReceived,beforeBalance=row.balance??row.computed?.balance,before=beforePaid!==undefined&&beforePaid!==null&&beforeBalance!==undefined&&beforeBalance!==null?{total:Number(d.total),paid:Number(beforePaid),balance:Number(beforeBalance)}:RUI?.installmentScheduleTotals?.(d),after=RUI?.installmentScheduleTotals?.(merged);
   previewEl.textContent=!before||!after?'':`Novo total ${money(after.total)} · pago ${money(after.paid)} · saldo ${money(after.balance)} (antes: total ${money(before.total)} · saldo ${money(before.balance)})`;
  };
  ['downPayment','installments','paidCount','newInstallmentValue','newInstallmentFrom'].forEach(name=>form.elements[name]?.addEventListener('input',syncValueChangePreview));
  syncValueChangePreview();
  if(capture){
   const receipt=R.bind(form),box=$('chart-down-receipt');
   const sync=()=>{
    const value=Number(form.elements.downPayment.value||0);
    box.hidden=value<=0;
    receipt.sync();
    if(box.hidden)box.querySelectorAll('input,select').forEach(control=>control.disabled=true);
    else{
     box.querySelector('[name="gross"]').value=String(value);
     box.querySelector('[name="net"]').value=String(value);
    }
   };
   form._syncReceipt=sync;
   form.elements.downPayment.addEventListener('input',sync);
   sync();
  }
  form.onsubmit=async event=>{
   event.preventDefault();
   try{
    const f=new FormData(form),override=f.get('installmentValueOverride');
    const data={...d,context:readContext(),personId:person().id,patient:person().name,
     description:f.get('description'),saleDate:f.get('saleDate'),total:Number(f.get('total')),
     downPayment:Number(f.get('downPayment')||0),installments:open?null:Number(f.get('installments')),
     firstDueOn:f.get('firstDueOn')||null,paidCount:open?d.paidCount??0:Number(f.get('paidCount')||0),
     installmentValueOverride:override?Number(override):null,plannedPaymentMethod:f.get('plannedPaymentMethod').trim(),...planned?.read(),notes:f.get('notes')};
    const newValue=Number(f.get('newInstallmentValue')||0),newFrom=Number(f.get('newInstallmentFrom')||0);
    if((newValue||newFrom)&&(!newValue||!newFrom||newFrom<1||newFrom>data.installments))throw Error('Informe o novo valor da mensalidade e a parcela a partir da qual ele vale.');
    if(newValue&&newFrom){
     const existing=(d.installmentValueChanges||[]).find(change=>change.fromNumber===newFrom);
     if(!existing||existing.value!==newValue){
      data.installmentValueChanges=[...(d.installmentValueChanges||[]).filter(change=>change.fromNumber!==newFrom),{fromNumber:newFrom,value:newValue,on:today()}].sort((a,b)=>a.fromNumber-b.fromNumber);
      data.installmentValueOverride=null;
     }
    }
    if(row){
     const impact=termImpactLines(d,data);
     if(impact.length){
      const confirmed=RUI?.confirmImpact?await RUI.confirmImpact({title:'Confirmar alteração do parcelamento',intro:'Esta alteração muda os valores do contrato. Confira antes de aplicar:',lines:impact}):await B.askConfirm('Confirmar alteração do parcelamento? '+impact.map(line=>line.label+': '+line.from+' → '+line.to).join('; '));
      if(!confirmed)return;
     }
    }
    const body={id:row?.id,version:row?.version||0,kind:'installment',data,requestId,...(row?{adjustTerms:true}:{})};
    if(capture&&data.downPayment>0)body.receiptData={...R.read(form),patient:person().name,procedure:data.description,sale:0,notes:'Entrada de venda já registrada'};
    B.submit(form,'finance-save',body,'Parcelamento salvo na ficha e no financeiro.');
   }catch(error){$('rel-editor-error').textContent=error.message;}
  };
 }
 function paymentEditor(id){const row=finance?.installments?.find(row=>row.id===id);if(!row)return;const d=row.data,next=row.nextNumber??row.computed?.nextNumber??Number(d.paidCount||0)+1,nextLabel=row.nextLabel??row.computed?.nextLabel??((next+Number(d.installmentNumberOffset||0))+' de '+Number(d.contractInstallments||Number(d.installments||0)+Number(d.installmentNumberOffset||0))),value=row.nextAmount??row.computed?.nextAmount??row.installmentValue??row.computed?.installmentValue,balance=row.balance??row.computed?.balance;if(balance===0)return;if(B.modal('Registrar pagamento',`<form id="chart-payment-form" class="chart-payment-compact"><p>Parcela ${esc(nextLabel)} · saldo previsto ${money(value)}</p>${R.render({date:today(),gross:value,net:value},{simple:true})}<div class="rel-form-actions"><button class="btn primary">Confirmar pagamento</button></div></form>`,{compact:'sheet'})===false)return;const form=$('chart-payment-form'),requestId=uuid();form._syncReceipt=R.bind(form)?.sync;form.onsubmit=event=>{event.preventDefault();try{const receipt=R.read(form),parts=receipt.additionalReceipts?[receipt,...receipt.additionalReceipts]:[receipt],total=parts.reduce((sum,part)=>sum+Number(part.gross||0),0),{additionalReceipts,...main}=receipt,payerName=form.elements.payerName?.value?.trim()||'',body={id:row.id,version:row.version,amount:total,receiptData:{...main,patient:person().name,procedure:d.description||'',sale:0,notes:'Pagamento de venda já registrada · parcela '+nextLabel,...(payerName?{payerName}:{})},...(additionalReceipts?{additionalReceipts}:{}),requestId};B.submit(form,'finance-payment',body,'Pagamento registrado pelo valor recebido. O saldo foi atualizado.');}catch(error){$('rel-editor-error').textContent=error.message;}};}
 async function archivePatient(){if(!confirm('Arquivar esta paciente e suas fichas nas listas? Os dados e o histórico serão preservados.'))return;const personId=person().id,ids=(detail()?.records||[]).filter(row=>!row.archived&&!row.merged_into).map(row=>row.id);for(const id of ids){const latest=await B.api('relationship-patient&id='+encodeURIComponent(personId)),record=latest.records?.find(row=>row.id===id);if(record&&!record.archived)await B.api('update',{id:record.id,version:record.version,personVersion:record.person_version,cells:record.cells,archived:true});}await B.afterPatientArchive();}
 async function archive(id){const row=entry(id);if(!row||!confirm('Excluir este registro da ficha? O histórico será preservado.'))return;await B.saved('patient-chart-archive',{personId:person().id,id:row.id,version:row.version,requestId:uuid()},'Registro excluído. Histórico preservado.');}
 async function downloadDocument(id){const row=entry(id);if(!row)return;const result=await B.api('patient-chart-document&personId='+encodeURIComponent(person().id)+'&id='+encodeURIComponent(id)),data=result.document;if(!data?.base64)throw Error('Não foi possível ler este documento.');const bytes=Uint8Array.from(atob(data.base64),char=>char.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:data.mime})),link=document.createElement('a');link.href=url;link.download=data.filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function printBudget(id){return printTreatmentPlan(id);}
 async function click(event){const target=event.target.closest('button,a');if(!target)return;if(documentsUI?.handleClick(target))return;if(relUI?.handleClick(target))return;if(target.dataset.chartTermHistory){const row=finance?.installments?.find(item=>item.id===target.dataset.chartTermHistory);if(row?.data?.termHistory?.length)B.modal('Histórico de alterações',globalThis.GeaneReceiptUI?.termHistoryMarkup(row.data.termHistory)||'Nenhuma alteração registrada neste parcelamento.');return;}if(target.dataset.chartPlanningView){setPlanningView(target.dataset);return;}if(target.dataset.chartFinanceView){setFinanceView(target.dataset);return;}if(target.hasAttribute('data-chart-finance-settings')){B.navigate('settings');return;}if(target.hasAttribute('data-chart-finance-deposit')){financeDepositEditor();return;}if(target.hasAttribute('data-chart-finance-credit')){financeCreditEditor();return;}if(target.dataset.chartFinanceCreditApprove!==undefined){financeCreditApproveEditor(target.dataset.chartFinanceCreditApprove,target.dataset.ledgerId,target.dataset.ledgerVersion,true);return;}if(target.dataset.chartFinanceCreditReject!==undefined){financeCreditApproveEditor(target.dataset.chartFinanceCreditReject,target.dataset.ledgerId,target.dataset.ledgerVersion,false);return;}if(target.dataset.chartFinanceTransfer!==undefined){financeTransferEditor(target.dataset.chartFinanceTransfer,target.dataset.ledgerId,target.dataset.ledgerVersion);return;}if(target.dataset.chartClubCancel!==undefined){cancelClubEditor(target.dataset.chartClubCancel);return;}if(target.dataset.chartFinanceRefund!==undefined){financeRefundEditor(target.dataset.chartFinanceRefund);return;}if(target.hasAttribute('data-chart-finance-renegotiate')){financeReplanEditor();return;}if(target.dataset.chartFinanceReplan!==undefined){financeReplanEditor(target.dataset.chartFinanceReplan);return;}if(target.hasAttribute('data-chart-finance-note')){financeFiscalNoteEditor();return;}if(target.hasAttribute('data-chart-finance-promise')){financePromiseEditor();return;}if(target.dataset.chartFinancePromiseFulfill!==undefined){financePromiseStatus(target.dataset.chartFinancePromiseFulfill,true);return;}if(target.dataset.chartFinancePromiseCancel!==undefined){financePromiseStatus(target.dataset.chartFinancePromiseCancel,false);return;}if(target.dataset.chartFinanceLedger!==undefined){financeLedgerModal(target.dataset.chartFinanceLedger);return;}if(target.dataset.chartFinanceCard!==undefined){financeCardEditor(target.dataset.chartFinanceCard,target.dataset.cardKind);return;}if(target.hasAttribute('data-chart-finance-statement')){financeStatementEditor();return;}if(target.dataset.chartCreditReverse!==undefined){creditReverseEditor(target.dataset.ledgerId,target.dataset.ledgerVersion,target.dataset.chartCreditReverse);return;}if(target.hasAttribute('data-planning-confirm-movement')){confirmMovement().catch(error=>B.toast(error.message));return;}if(target.dataset.chartProposalGroup)return proposalUI?.choose(target.dataset.chartProposalGroup);if(target.dataset.chartEditContractPayments)return paymentEditor(target.dataset.chartEditContractPayments);if(target.dataset.chartCardReceipts)return cardPaymentsEditor(target.dataset.chartCardReceipts);if(target.dataset.chartControlConfig!==undefined)return contractControlEditor(Number(target.dataset.chartControlConfig));if(target.dataset.chartControlHistory!==undefined)return contractHistoryEditor(Number(target.dataset.chartControlHistory));if(target.dataset.chartControlLink!==undefined)return contractUsageEditor(Number(target.dataset.chartControlLink));if(target.dataset.chartControlUnlink)return unlinkContractUsage(target.dataset.chartControlUnlink);if(target.dataset.chartCancelContract)return cancelContractEditor(target.dataset.chartCancelContract);if(target.dataset.chartControlUse!==undefined)return recordContractUsage(Number(target.dataset.chartControlUse));if(target.dataset.chartControlUseOpen!==undefined)return recordContractUsage(Number(target.dataset.chartControlUseOpen));if(target.dataset.chartControlCancel)return recordContractUsage(Number(target.dataset.controlIndex),target.dataset.chartControlCancel);if(target.dataset.chartDeleteContract)return deleteContractEditor(target.dataset.chartDeleteContract);if(target.dataset.chartDeletePlanning){const row=entry(target.dataset.chartDeletePlanning);if(!row)return;const confirmed=B.askConfirm?await B.askConfirm('Excluir o planejamento "'+(row.data.title||'')+'"? Ele sai do histórico e do planejamento em aberto. O registro fica preservado no histórico de alterações.','Excluir planejamento'):false;if(confirmed){await B.saved('patient-chart-archive',{personId:person().id,id:row.id,version:row.version,requestId:uuid()},'Planejamento excluído. Histórico preservado.');}return;}
if(target.dataset.chartDeleteBudget)return proposalUI?.remove(target.dataset.chartDeleteBudget);if(target.dataset.chartQuoteStatus)return proposalUI?.changeStatus(target.dataset.chartQuoteStatus);if(target.dataset.chartProposalContract)return proposalUI?.contract(target.dataset.chartProposalContract,target.dataset.itemId);if(target.dataset.chartPrintProposal)return printProposalDocument(target.dataset.chartPrintProposal);if(target.dataset.chartWhatsappProposal)return sendProposalWhatsApp(target.dataset.chartWhatsappProposal);if(target.dataset.chartContractView){B.setTab('contracts');queueMicrotask(()=>{const record=B.dialog.querySelector('[data-chart-contract-record="'+target.dataset.chartContractView+'"]');if(record?.tagName==='DETAILS')record.open=true;record?.scrollIntoView?.({block:'start'});});return;}if(target.hasAttribute('data-chart-plan-followup')){window.dispatchEvent(new CustomEvent('geane:plan-followup',{detail:{personId:person()?.id,title:target.dataset.planTitle,date:target.dataset.planDate||null}}));return;}
 if(target.hasAttribute('data-chart-custom-protocol'))return customProtocolEditor(target.dataset.chartCustomProtocol);if(target.hasAttribute('data-chart-contract'))return contractEditor(target.dataset.chartContract);if(target.dataset.chartContractPerform)return contractPerformEditor(target.dataset.chartContractPerform);if(target.dataset.chartContractSchedule){const row=entry(target.dataset.chartContractSchedule);if(row)return appointmentEditor(null,{title:row.data.title,contractId:row.id,status:'scheduled'});}const action=target.dataset.chartAction;if(action==='archive-patient')await archivePatient();if(action==='procedure')B.procedureEditor();if(action==='identity')identityEditor();if(action==='payments')B.setTab('payments');if(['documents','planning'].includes(action)){if(action==='planning'){planningMode='landing';planningView={mode:'landing'};}B.setTab(action);}if(target.hasAttribute('data-chart-planning-mode')){planningMode=target.dataset.chartPlanningMode;B.setTab(planningMode==='combo'?'execucao':'planejamento');}if(target.dataset.chartFinancialDetail)financialBreakdown(target.dataset.chartFinancialDetail);if(target.hasAttribute('data-chart-treatment-plan'))treatmentPlanEditor(target.dataset.chartTreatmentPlan);if(target.hasAttribute('data-chart-session'))sessionEditor(target.dataset.chartSession,target.dataset.groupId,target.dataset.sessionNumber);if(target.dataset.chartCancelSession)await cancelSession(target.dataset.chartCancelSession);if(target.dataset.chartPrintPlan)printTreatmentPlan(target.dataset.chartPrintPlan);for(const [attr,fn]of [['chartAppointment',appointmentEditor],['chartBudget',budgetEditor],['chartPlanning',planningEditor],['chartInstallment',installmentEditor]])if(target.hasAttribute('data-'+attr.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())))fn(target.dataset[attr]);if(target.hasAttribute('data-chart-document'))documentEditor();if(target.dataset.chartPay)paymentEditor(target.dataset.chartPay);if(target.dataset.chartArchive)await archive(target.dataset.chartArchive);if(target.dataset.chartDocumentDownload)await downloadDocument(target.dataset.chartDocumentDownload);if(target.dataset.chartPrint)printBudget(target.dataset.chartPrint);if(target.dataset.chartPerform)performBudget(target.dataset.chartPerform,target.dataset.itemId);if(target.dataset.chartAddCombo)B.procedureEditor(null,{groupId:target.dataset.chartAddCombo});if(target.dataset.chartScheduleReturn){const proc=detail()?.procedures?.find(row=>row.id===target.dataset.chartScheduleReturn);if(proc)appointmentEditor(null,{title:'Retorno · '+procedureName(proc),scheduledOn:metadata(proc).returnOn||proc.maintenance_on||proc.computed_maintenance_on||'',procedureId:proc.id,status:'scheduled'});}if(target.dataset.chartCancelProcedure){const proc=detail()?.procedures?.find(row=>row.id===target.dataset.chartCancelProcedure);if(proc&&confirm('Cancelar este procedimento? A venda e o saldo vinculado saem do Financeiro. Entradas já confirmadas continuam no histórico de caixa.')){B.procedureEditor(proc.id);const control=$('rel-procedure-form')?.elements.status;if(control){control.value='cancelled';control.dispatchEvent(new Event('change',{bubbles:true}));}}}}
 function printTreatmentPlan(id){const row=entry(id);if(!row)return;const d=row.data,totals=planTotals(d);$('chart-print-frame')?.remove();const frame=document.createElement('iframe');frame.id='chart-print-frame';frame.title='Impressão do orçamento e plano';frame.style.cssText='position:fixed;left:-10000px;width:800px;height:1000px;border:0';document.body.append(frame);const doc=frame.contentDocument;doc.open();doc.write(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Orçamento e plano · ${esc(person().name)}</title><link rel="stylesheet" href="/patient-chart.css"><body class="chart-print-body"><h1>Clínica Geane</h1><h2>${esc(d.title)}</h2><p>Paciente: ${esc(person().name)}${d.presentedOn?'<br>Apresentado em: '+fmt(d.presentedOn):''}${d.scheduledOn?'<br>Atendimento previsto: '+fmt(d.scheduledOn):''}</p><table><thead><tr><th>Procedimento</th><th>Qtd.</th><th>Valor unitário previsto</th><th>Total previsto</th></tr></thead><tbody>${(d.items||[]).map(item=>`<tr><td>${esc(item.name)}${item.notes?'<br>'+esc(item.notes):''}</td><td>${esc(item.quantity)}</td><td>${money(item.unitPrice)}</td><td>${money(chartLineAmount(item.quantity,item.unitPrice))}</td></tr>`).join('')}</tbody></table><p class="total">Subtotal: ${money(totals.subtotal)}<br>Desconto: ${money(totals.discount)}<br><strong>Total previsto: ${money(totals.total)}</strong></p><p>Condições previstas: ${d.paymentMethod||d.installments||d.downPayment?planPayment(d):'A definir com a paciente.'}</p><p>${esc(d.notes||'')}</p><p>Planejamento de tratamento. Estes valores não representam pagamentos ou procedimentos realizados.</p></body></html>`);doc.close();frame.contentWindow.focus();setTimeout(()=>frame.contentWindow.print(),100);}
 function linkInstallmentEditor(){
  const available=(finance?.installments||[]).filter(r=>!r.archived&&!r.data?.personId&&!r.integration?.personId);
  if(!available.length)return B.toast(finance?'Não há parcelamentos sem paciente vinculado. Confira os vínculos no Financeiro.':'Atualize a ficha para carregar os parcelamentos.');
  if(B.modal('Vincular parcelamento à ficha',`<form id="chart-link-installment-form">${installmentContextField()}<p>Paciente: <strong>${esc(person().name)}</strong></p>${field('Parcelamento existente *',`<select name="installmentId" required><option value="">Escolha o parcelamento desta paciente</option>${available.map(r=>`<option value="${esc(r.id)}">${esc(r.data.patient||'Nome não informado')} · ${esc(r.data.description||'Parcelamento')} · ${money(r.data.total)} · ${Number(r.data.paidCount||0)} pagas</option>`).join('')}</select>`)}<div class="rel-form-actions"><button class="btn primary">Vincular à paciente</button></div></form>`)===false)return;
  const form=$('chart-link-installment-form'),requestId=uuid(),readContext=bindInstallmentContext(form);form.onsubmit=event=>{event.preventDefault();const row=available.find(r=>r.id===form.elements.installmentId.value);if(!row)return;let context;try{context=readContext();}catch(error){$('rel-editor-error').textContent=error.message;return;}B.submit(form,'finance-save',{id:row.id,version:row.version,kind:'installment',data:{...row.data,context},patientLinkId:person().id,requestId},'Parcelamento vinculado. As parcelas e os pagamentos aparecem nesta ficha.');};
 }
 const clubUI=globalThis.GeaneBotoxClubUI?.install({B,esc,field,input,textarea,button,section,fmt,today,request,entry,appointmentEditor,state:()=>state,finance:()=>finance,person,entries});
 const handleClub=event=>{const target=event.target.closest('button');if(!target)return;if(target.hasAttribute('data-chart-botox-club'))clubUI?.edit();if(target.hasAttribute('data-chart-botox-schedule'))clubUI?.schedule(target.dataset.chartBotoxSchedule);if(target.hasAttribute('data-chart-botox-register'))clubUI?.schedule(target.dataset.chartBotoxRegister);if(target.hasAttribute('data-chart-link-installment'))linkInstallmentEditor();};
 function handleContractSettlements(event){
  const target=event.target.closest('button');if(!target)return;
  if(target.hasAttribute('data-chart-record-session'))contractSessionEditor(Number(target.dataset.contractIndex),target.dataset.contractItem);
  if(target.dataset.chartEditSession)editContractSession(target.dataset.chartEditSession);
  if(target.dataset.chartCancelSessionVisit)editContractSession(target.dataset.chartCancelSessionVisit,true);
  if(target.dataset.chartViewInstallments!==undefined)viewInstallments(Number(target.dataset.chartViewInstallments));
  if(target.hasAttribute('data-chart-book-session')){
   const row=contractControls()[Number(target.dataset.contractIndex)],item=row?.items.find(item=>item.id===target.dataset.contractItem);
   if(item?.bookable>0){
    const record=target.hasAttribute('data-record-session');
    appointmentEditor(null,{title:item.name,scheduledOn:record?today():'',status:record?'completed':'scheduled',contractSession:{targetType:row.targetType,targetId:row.targetId,itemId:item.id,...(record?{performedOn:today()}:{})}});
   }
  }
  if(target.dataset.chartAppointmentPerform){
   const appointment=entry(target.dataset.chartAppointmentPerform);
   if(!appointment||appointment.kind!=='appointment')return;
   const {contractId,scheduledOn,title}=appointment.data;
   if(appointment.data.contractSession)appointmentEditor(appointment.id,{recordSession:true});
   else if(contractId)contractPerformEditor(contractId,scheduledOn);
   else B.procedureEditor(undefined,{scheduledOn,appointmentTitle:title});
  }
  if(target.dataset.chartFinanceFocus!==undefined){
   const row=contractControls()[Number(target.dataset.chartFinanceFocus)],p=person();
   if(!row||!p||!B.navigate)return;
   B.dialog.close();
   B.navigate('finance',{finance:{view:'all',personId:p.id,patient:p.name,ledgerId:row.ledgerId,contractKey:row.targetType+':'+row.targetId,contractTitle:row.title,returnView:B.route?.()||'relationship-patients'}});
  }
  if(target.dataset.chartControlSettlement!==undefined)contractSettlementEditor(Number(target.dataset.chartControlSettlement));
  if(target.dataset.chartControlCredit!==undefined)contractCreditEditor(Number(target.dataset.chartControlCredit),target.dataset.creditId);
  if(target.dataset.chartControlOpen!==undefined)contractOpenBalanceEditor(Number(target.dataset.chartControlOpen));
  if(target.dataset.chartControlBarterReverse!==undefined)contractBarterReverseEditor(Number(target.dataset.chartControlBarterReverse),target.dataset.paymentId);
 }
 B.dialog.addEventListener('click',handleContractSettlements);
 B.dialog.addEventListener('click',event=>{handleClub(event);click(event).catch(error=>B.toast(error.message));});
 B.editor?.addEventListener('click',event=>{handleClub(event);const docTarget=event.target.closest('button,a');if(docTarget&&documentsUI?.handleClick(docTarget))return;const target=event.target.closest('button[data-chart-installment]');if(target?.closest('#chart-financial-breakdown')){event.stopPropagation();try{installmentEditor(target.dataset.chartInstallment);}catch(error){B.toast(error.message);}}});
 return {botoxClub:options=>clubUI?.render(options)||'',clubs:()=>clubUI?.renderClubs?.()||'',load,ready:()=>Boolean(state),error:()=>loadError,header,quickActions,editContract:id=>contractPriceEditor(entry(id)),identityData:()=>({...identity()?.data,version:identity()?.version??0}),editSection,summary:chartOverview,appointments:appointmentPanel,careHistory,editSession:editContractSession,focusAppointment,editAppointment:appointmentEditor,proposals:proposalsPanel,catalogProposal,protocols:customProtocolsPanel,budgets:budgetsPanel,procedures:proceduresPanel,contracts:contractsPanel,execution:executionPanel,documents:documentsPanel,bindDocuments,relationshipAlerts:()=>relUI?.alerts()||{complaints:[],negativeSurveys:[]},relationshipNextActions:()=>relUI?.nextActions()||[],relationship:relationshipPanel,bindRelationship,anamnesisAlerts:()=>documentsUI?.anamnesisAlerts()||{updatedOn:null,allergies:[],medications:[],incidents:[],conditions:[]},documentPendingItems:()=>documentsUI?.pendingItems()||[],professionalSignaturePendingCount:()=>documentsUI?.professionalPendingCount?.()||0,openProfessionalSignatures:()=>documentsUI?.openProfessionalSignatures?.(),signProfessionalDocument:id=>documentsUI?.signProfessionalDocument?.(id),documentsCycle:()=>documentsUI?.cycleStatus()||null,openAnamnesisUpdate:notice=>documentsUI?.openAnamnesisUpdate(notice),prepareConsentTerms:options=>documentsUI?.prepareConsentTerms(options),generateCycleDocuments:options=>documentsUI?.generateCycleDocuments(options),planning:planningPanel,bindPlanning,finance:financePanel,bindFinance,planningDocuments:()=>entries('planning').some(isSimplePlanning)?simplePlanningPanel():'',payments:paymentsPanel,financialSummary,lineAmount:chartLineAmount,procedureFields,readProcedure,bindProcedure,readAdditionalReceipts,metadata,metadataVersion:proc=>entries('procedure-detail').find(row=>row.data.procedureId===proc?.id)?.version||0,procedureName,entry,historyTitle:chartHistoryTitle,history:()=>state?.history||[],clinicalGroups:()=>comboGroups().map(group=>{const {total,slots,openEnded}=sessionSlots(group);const kinds=group.procedures.map(proc=>metadata(proc).protocol?.type);const kind=kinds.includes('annual-club')?'club':kinds.includes('combo')?'package':'planning';return {id:group.id,name:group.name,kind,total,openEnded,done:slots.size,sessions:[...slots.entries()].map(([number,row])=>({number,id:row.id,performedOn:row.data.performedOn,performedTime:row.data.performedTime,status:row.data.status,notes:row.data.notes,items:(row.data.items||[]).map(item=>({procedureId:item.procedureId,procedureName:item.procedureName,quantity:item.quantity,product:item.product,lot:item.lot,executor:item.executor,guidanceDelivered:item.guidanceDelivered,applicationUnits:item.applicationUnits,notes:item.notes}))})),procedures:group.procedures.map(proc=>({id:proc.id,name:procedureName(proc),sessionCount:metadata(proc).sessionCount,quantity:metadata(proc).quantity,consumed:consumed(group.id,proc.id),status:proc.status,performedOn:proc.performed_on,product:metadata(proc).product,lot:metadata(proc).lot,executor:metadata(proc).professional,guidanceDelivered:metadata(proc).guidanceDelivered}))};}),overviewData:()=>({botoxClub:state?.botoxClub||null,patientOverview:state?.patientOverview||null,budgets:entries('budget').map(row=>({id:row.id,created_at:row.created_at,...row.data})),planning:entries('planning').map(row=>({id:row.id,...row.data}))})};
}};
