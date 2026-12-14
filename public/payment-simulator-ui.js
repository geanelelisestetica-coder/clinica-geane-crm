(function(){
 'use strict';
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=value=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(value),day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const uuid=()=>crypto.randomUUID(),field=(label,control)=>`<label class="finance-field"><span>${label}</span>${control}</label>`,input=(name,value,type='text',extra='')=>`<input name="${name}" type="${type}" value="${esc(value??'')}" ${extra}>`,select=(name,values,value)=>`<select name="${name}">${values.map(([key,label])=>`<option value="${key}" ${key===value?'selected':''}>${label}</option>`).join('')}</select>`;
 const TYPES=[['pix','Pix'],['cash','Dinheiro'],['debit','Cartão de débito'],['credit','Cartão de crédito'],['transfer','Transferência'],['boleto','Boleto'],['other','Outro']],COLLECTIONS=[['once','Pagamento único'],['recurring','Recorrente'],['installments','Parcelado']],MODES=[['immediate','À vista'],['advance','Cartão antecipado'],['monthly','Cartão sem antecipar']];
 const banksOptions=(banks,value)=>'<option value="">Sem banco definido</option>'+banks.map(bank=>`<option value="${esc(bank.id)}" ${value===bank.id?'selected':''}>${esc(bank.name||'Banco sem nome')}</option>`).join('');
 function bankRow(bank){return `<fieldset class="finance-card" data-payment-bank="${esc(bank.id)}"><legend>Banco / conta</legend><div class="finance-form-grid">${field('Nome do banco ou conta',input('name',bank.name,'text','required maxlength="200"'))}${field('Situação',select('active',[['true','Ativo'],['false','Inativo']],String(bank.active)))}</div><button type="button" class="finance-link" data-payment-remove-bank>Remover banco</button></fieldset>`;}
 function ruleRow(rule){return `<div class="finance-form-grid" data-payment-fee-rule>${field('De quantas parcelas',input('from',rule.from,'number','min="1" max="120" step="1" required'))}${field('Até quantas parcelas',input('to',rule.to,'number','min="1" max="120" step="1" required'))}${field('Taxa (%)',input('percent',rule.percent,'number','min="0" max="100" step="any" required'))}${field('Taxa fixa total (R$)',input('fixed',rule.fixed,'number','min="0" max="999999999999" step="0.01" required'))}${field('Primeiro crédito após (dias)',input('settlementDays',rule.settlementDays,'number','min="0" max="365" step="1" required'))}<button type="button" class="finance-link" data-payment-remove-rule>Remover faixa</button></div>`;}
 function methodRow(method,banks){return `<fieldset class="finance-card" data-payment-method="${esc(method.id)}"><legend>Forma de recebimento</legend><div class="finance-form-grid">${field('Nome da opção',input('name',method.name,'text','required maxlength="200"'))}${field('Tipo',select('type',TYPES,method.type))}${field('Cobrança da paciente',select('collection',COLLECTIONS,method.collection))}${field('Entrada na conta',select('mode',MODES,method.mode))}${field('Banco / conta',`<select name="bankId">${banksOptions(banks,method.bankId)}</select>`)}${field('Máximo de parcelas',input('maxInstallments',method.maxInstallments,'number','min="1" max="120" step="1" required'))}${field('Situação',select('active',[['true','Ativa'],['false','Inativa']],String(method.active)))}</div><h4>Taxas por quantidade de parcelas</h4><p class="finance-help">Taxas aplicadas ao total recebido. Faixas da mesma opção não podem se sobrepor. Para taxa diferente por bandeira (Visa/Master, Amex/Elo) ou por forma (maquininha, link), cadastre uma opção para cada uma — com antecipação (plano 1 dia útil) ou sem antecipar. No cartão mensal, os próximos créditos seguem mês a mês.</p><div data-payment-rules>${(method.feeRules||[]).map(ruleRow).join('')}</div><div class="finance-actions"><button type="button" class="btn secondary" data-payment-add-rule>Adicionar faixa de taxa</button><button type="button" class="btn secondary" data-payment-add-rules-12>Faixas 1x a 12x (taxa por parcela)</button><button type="button" class="finance-link" data-payment-remove-method>Remover opção</button></div></fieldset>`;}
 function settingsRender(settings={}){const banks=settings.banks||[],methods=settings.methods||[];return `<section data-payment-settings><div class="finance-card-heading"><div><h3>Bancos e contas</h3><p>Os recebimentos guardam as condições usadas na data do lançamento.</p></div><button type="button" class="btn secondary" data-payment-add-bank>Adicionar banco</button></div><div data-payment-banks class="finance-content">${banks.map(bankRow).join('')}</div><div class="finance-card-heading finance-card-heading--spaced"><div><h3>Formas de recebimento e taxas</h3><p>Cadastre opções de Pix, cartão, cobrança recorrente ou parcelada.</p></div><button type="button" class="btn secondary" data-payment-add-method>Adicionar forma</button><button type="button" class="btn secondary" data-payment-add-asaas-boleto>Adicionar Asaas · boleto/Pix programado</button><button type="button" class="btn secondary" data-payment-add-asaas-cartao>Adicionar Asaas · cartão</button></div><div data-payment-methods class="finance-content">${methods.map(method=>methodRow(method,banks)).join('')}</div></section>`;}
 function settingsRead(form){const box=form.querySelector('[data-payment-settings]')||form,val=(row,name)=>row.querySelector(`[name="${name}"]`)?.value||'',banks=[...box.querySelectorAll('[data-payment-bank]')].map(row=>({id:row.dataset.paymentBank,name:val(row,'name').trim(),active:val(row,'active')==='true'})),methods=[...box.querySelectorAll('[data-payment-method]')].map(row=>({id:row.dataset.paymentMethod,name:val(row,'name').trim(),type:val(row,'type'),collection:val(row,'collection'),mode:val(row,'mode'),bankId:val(row,'bankId')||null,active:val(row,'active')==='true',maxInstallments:Number(val(row,'maxInstallments')),feeRules:[...row.querySelectorAll('[data-payment-fee-rule]')].map(rule=>Object.fromEntries(['from','to','percent','fixed','settlementDays'].map(key=>[key,Number(val(rule,key))])))}));return {version:1,banks,methods};}
 function settingsBind(form,onChange=()=>{}){const box=form.querySelector('[data-payment-settings]');if(!box)return;const syncBanks=()=>{const banks=settingsRead(form).banks;for(const select of box.querySelectorAll('[name="bankId"]')){const value=select.value;select.innerHTML=banksOptions(banks,value);}};box.addEventListener('input',event=>{if(event.target.closest('[data-payment-bank]'))syncBanks();onChange();});box.addEventListener('change',event=>{const row=event.target.closest('[data-payment-method]');if(row&&event.target.name==='type'){const mode=row.querySelector('[name="mode"]');if(event.target.value!=='credit')mode.value='immediate';else if(mode.value==='immediate')mode.value='monthly';}onChange();});box.addEventListener('input',event=>{const row=event.target.closest('[data-payment-method]');if(row&&event.target.name==='name'&&/cr[eé]dito/i.test(event.target.value)){const type=row.querySelector('[name="type"]'),mode=row.querySelector('[name="mode"]');if(type.value!=='credit'){type.value='credit';if(mode.value==='immediate')mode.value='monthly';}}});box.addEventListener('click',event=>{const button=event.target.closest('button');if(!button)return;const bank=button.closest('[data-payment-bank]'),method=button.closest('[data-payment-method]');let changed=true;if(button.hasAttribute('data-payment-add-bank'))box.querySelector('[data-payment-banks]').insertAdjacentHTML('beforeend',bankRow({id:uuid(),name:'',active:true}));else if(button.hasAttribute('data-payment-remove-bank'))bank.remove();else if(button.hasAttribute('data-payment-add-method'))box.querySelector('[data-payment-methods]').insertAdjacentHTML('beforeend',methodRow({id:uuid(),name:'',type:'pix',collection:'once',mode:'immediate',maxInstallments:1,active:true,feeRules:[{from:1,to:1,percent:0,fixed:0,settlementDays:0}]},settingsRead(form).banks));else if(button.hasAttribute('data-payment-add-asaas-boleto'))box.querySelector('[data-payment-methods]').insertAdjacentHTML('beforeend',methodRow({id:uuid(),name:'Asaas — boleto/Pix programado',type:'boleto',collection:'recurring',mode:'immediate',maxInstallments:12,active:true,feeRules:[{from:1,to:12,percent:0,fixed:0,settlementDays:1}]},settingsRead(form).banks));
else if(button.hasAttribute('data-payment-add-asaas-cartao'))box.querySelector('[data-payment-methods]').insertAdjacentHTML('beforeend',methodRow({id:uuid(),name:'Asaas — cartão',type:'credit',collection:'installments',mode:'monthly',maxInstallments:12,active:true,feeRules:[{from:1,to:1,percent:0,fixed:0,settlementDays:30}]},settingsRead(form).banks));
else if(button.hasAttribute('data-payment-remove-method'))method.remove();else if(button.hasAttribute('data-payment-add-rule'))method.querySelector('[data-payment-rules]').insertAdjacentHTML('beforeend',ruleRow({from:1,to:1,percent:0,fixed:0,settlementDays:0}));
else if(button.hasAttribute('data-payment-add-rules-12')){const box=method.querySelector('[data-payment-rules]');box.innerHTML=Array.from({length:12},(_,i)=>ruleRow({from:i+1,to:i+1,percent:0,fixed:0,settlementDays:method.querySelector('[name="mode"]').value==='advance'?1:30})).join('');}else if(button.hasAttribute('data-payment-remove-rule'))button.closest('[data-payment-fee-rule]').remove();else changed=false;if(changed){syncBanks();onChange();}});return {sync:syncBanks};}
 const isDay=value=>{const date=new Date(value+'T12:00:00Z');return /^\d{4}-\d{2}-\d{2}$/.test(value||'')&&Number.isFinite(+date)&&date.toISOString().slice(0,10)===value;};
 function monthOn(first,index){const d=new Date(+first),anchor=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+index);const end=new Date(+d);end.setUTCMonth(end.getUTCMonth()+1);end.setUTCDate(0);d.setUTCDate(Math.min(anchor,end.getUTCDate()));return d.toISOString().slice(0,10);}
 function simulate(settings,input){
  const method=settings?.methods?.find(row=>row.id===input.methodId&&row.active);
  if(!method)throw Error('Escolha uma forma de recebimento ativa.');
  const bank=method.bankId?settings.banks.find(row=>row.id===method.bankId):null;
  if(bank&&!bank.active)throw Error('O banco desta opção está inativo.');
  const installments=Number(input.installments||1),recurring=method.type==='credit'&&method.collection==='recurring';
  if(!Number.isInteger(installments)||installments<1||installments>method.maxInstallments||method.collection==='once'&&installments!==1)throw Error('Confira a quantidade de parcelas desta forma.');
  const rule=method.feeRules.find(row=>installments>=row.from&&installments<=row.to);
  if(!rule)throw Error('Cadastre a taxa para esta quantidade de parcelas.');
  if(!Number.isFinite(input.amount)||input.amount<0||input.amount>999999999999||!isDay(input.paidOn))throw Error('Informe o valor e a data do pagamento.');
  const firstChargeOn=input.firstChargeOn||input.paidOn;
  if(recurring&&(!isDay(firstChargeOn)||firstChargeOn<input.paidOn))throw Error('A primeira cobrança deve ser na data da compra ou depois.');
  const gross=Math.round((input.amount+Number.EPSILON)*100),fee=Math.round(gross*rule.percent/100)+Math.round(rule.fixed*100);
  if(fee>gross)throw Error('A taxa não pode superar o valor recebido.');
  if(recurring&&gross<installments)throw Error('Informe o valor total para as cobranças.');
  const first=new Date(input.paidOn+'T12:00:00Z');first.setUTCDate(first.getUTCDate()+rule.settlementDays);
  if(method.mode==='advance'&&rule.settlementDays===1)while([0,6].includes(first.getUTCDay()))first.setUTCDate(first.getUTCDate()+1);
  const count=method.mode==='monthly'||recurring?installments:1,portion=(total,i)=>Math.floor(total/count)+(i<total%count?1:0);
  const receipts=Array.from({length:count},(_,i)=>{
   const g=portion(gross,i),f=portion(fee,i);
   return {number:i+1,dueOn:recurring?null:monthOn(first,i),gross:g/100,fee:f/100,net:(g-f)/100,...(recurring?{chargeOn:monthOn(new Date(firstChargeOn+'T12:00:00Z'),i),chargeStatus:'scheduled'}:{})};
  });
  const snapshot={version:1,methodId:method.id,methodName:method.name,bankId:bank?.id??null,bankName:bank?.name??null,type:method.type,collection:method.collection,mode:method.mode,installments,percent:rule.percent,fixed:rule.fixed,settlementDays:rule.settlementDays};
  return {gross:gross/100,fee:fee/100,net:(gross-fee)/100,installments,receipts,snapshot,patientInstallment:receipts[0].gross};
 }
 function render(options={}){const settings=options.settings||{version:1,banks:[],methods:[]};return `<fieldset class="finance-card wide" data-payment-simulator data-settings="${esc(JSON.stringify(settings))}"><legend>Simulador de recebimento</legend><div class="finance-form-grid">${field('Valor a simular (R$)',input('simulationAmount',options.amount??'','number','min="0" step="0.01" required'))}${field('Forma de recebimento',`<select name="simulationMethod"><option value="">Escolha a opção cadastrada</option>${settings.methods.filter(method=>method.active).map(method=>`<option value="${esc(method.id)}" ${method.id===options.methodId?'selected':''}>${esc(method.name)}${method.type==='credit'&&method.collection==='recurring'?' · recorrente':''}</option>`).join('')}</select>`)}${field('Parcelas ou cobranças da paciente',input('simulationInstallments',options.installments||1,'number','min="1" max="120" step="1" required'))}${field('Data do pagamento ou contratação',input('simulationDate',options.paidOn||day(),'date','required'))}${field('Primeira cobrança recorrente',input('simulationFirstChargeOn',options.firstChargeOn||'','date','disabled'))}</div><div data-payment-simulation-result aria-live="polite"></div></fieldset>`;}
 function read(form){
  const box=form.querySelector('[data-payment-simulator]')||form,settings=JSON.parse(box.dataset.settings||'{}'),value=name=>box.querySelector(`[name="${name}"]`)?.value||'';
  const input={amount:value('simulationAmount')===''?NaN:Number(value('simulationAmount')),methodId:value('simulationMethod'),installments:Number(value('simulationInstallments')),paidOn:value('simulationDate'),firstChargeOn:value('simulationFirstChargeOn')};
  const result=simulate(settings,input),credit=result.snapshot.type==='credit',recurring=credit&&result.snapshot.collection==='recurring';
  const receiptPlan={version:1,mode:recurring?'recurring':credit?result.snapshot.mode:'immediate',installments:credit?result.installments:1,confirmations:{}};
  if(recurring)receiptPlan.calendar=result.receipts.map(row=>({chargeOn:row.chargeOn,chargeStatus:'scheduled',approvedOn:null,dueOn:null,expectedNet:row.net}));
  else if(result.snapshot.mode==='advance'&&result.snapshot.settlementDays===1)receiptPlan.firstDueOn=result.receipts[0].dueOn;
  const receiptData={date:input.paidOn,paymentMethod:result.snapshot.methodName,gross:result.gross,net:result.net,feeOverride:result.fee,paymentSnapshot:result.snapshot,receiptPlan,status:'A receber'};
  return {...input,...result,receiptData};
 }
 function bind(form,onChange=()=>{}){const box=form.querySelector('[data-payment-simulator]');if(!box)return;const sync=()=>{const output=box.querySelector('[data-payment-simulation-result]'),settings=JSON.parse(box.dataset.settings||'{}'),method=settings.methods.find(row=>row.id===box.querySelector('[name="simulationMethod"]').value),recurring=method?.type==='credit'&&method.collection==='recurring',first=box.querySelector('[name="simulationFirstChargeOn"]');first.closest('label').hidden=!recurring;first.disabled=!recurring;try{const result=read(box);output.innerHTML=`<div class="finance-metrics small"><article class="finance-metric"><span>Bruto</span><strong>${money(result.gross)}</strong></article><article class="finance-metric"><span>Taxas</span><strong>${money(result.fee)}</strong></article><article class="finance-metric"><span>Líquido previsto</span><strong>${money(result.net)}</strong></article></div><p class="finance-help">${esc(result.snapshot.bankName||'Banco não definido')} · ${result.installments} ${recurring?'cobrança(s) previstas, aguardando aprovação':'parcela(s) da paciente'}</p><ol class="finance-receipt-lines">${result.receipts.map(receipt=>`<li>${receipt.number}ª ${recurring?'cobrança':'entrada'} · ${(receipt.chargeOn||receipt.dueOn).split('-').reverse().join('/')} · bruto ${money(receipt.gross)} · líquido ${money(receipt.net)}</li>`).join('')}</ol>`;}catch(error){output.innerHTML='<p class="finance-help">'+esc(error.message)+'</p>';}onChange();};box.addEventListener('input',sync);box.addEventListener('change',sync);sync();return {sync};}
 function plannedCardMethod(value,settings={}){
  const name=String(value||'').trim().toLowerCase();
  return /^cart[aã]o(?: de cr[eé]dito| com antecipa[cç][aã]o| sem antecip| antecipado)/.test(name)||Boolean(name&&settings.methods?.some(method=>method.type==='credit'&&method.name.trim().toLowerCase()===name));
 }
 function plannedCardPreview(total,percent,fixed){
  if([total,percent,fixed].some(value=>!Number.isFinite(value))||total<0||percent<0||percent>100||fixed<0)return null;
  const cents=Math.round(total*100),fee=Math.round(cents*percent/100)+Math.round(fixed*100);
  return fee>cents?null:{fee:fee/100,net:(cents-fee)/100};
 }
 function plannedCardRender(data={}){
  const card=data.plannedCard||{};
  return `<fieldset class="finance-card wide" data-planned-card hidden disabled>
   <legend>Condições do cartão de crédito</legend>
   <div class="finance-form-grid">
    ${field('Antecipação do cartão',select('plannedCardMode',[['','Escolher'],['advance','Com antecipação'],['monthly','Sem antecipação']],card.mode||''))}
    <label class="finance-field" data-planned-card-options hidden><span>Opção cadastrada com taxa</span><select name="plannedCardOption" disabled></select></label>
    ${field('Taxa (%)',input('plannedCardPercent',card.percent??'','number','min="0" max="100" step="any"'))}
    ${field('Taxa fixa total (R$)',input('plannedCardFixed',card.fixed??'','number','min="0" step="0.01"'))}
   </div>
   <p class="finance-help" data-planned-card-preview aria-live="polite"></p>
  </fieldset>`;
 }
 function plannedCardBind(form,data={},loadSettings){
  const box=form.querySelector('[data-planned-card]'),method=form.elements.plannedPaymentMethod;
  if(!box||!method)return;
  let settings={},saved=data.plannedCard||null;
  const fields=form.elements,mode=fields.plannedCardMode,pct=fields.plannedCardPercent,fixed=fields.plannedCardFixed,option=fields.plannedCardOption,preview=box.querySelector('[data-planned-card-preview]');
  const count=()=>Number(fields.installments?.value||data.installments||1);
  function candidates(){return (settings.methods||[]).filter(m=>m.active&&m.type==='credit'&&m.collection!=='recurring'&&m.mode===mode.value&&m.feeRules?.some(r=>count()>=r.from&&count()<=r.to));}
  function sync(){
   const visible=plannedCardMethod(method.value,settings)||Boolean(saved&&method.value===data.plannedPaymentMethod);box.hidden=box.disabled=!visible;
   if(!visible)return;
   const choices=candidates(),previous=option.value;
   option.innerHTML='<option value="">Informar taxa manualmente</option>'+choices.map(m=>`<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
   if(choices.some(m=>m.id===previous))option.value=previous;
   option.closest('label').hidden=!choices.length;option.disabled=!choices.length;
   const result=plannedCardPreview(Number(fields.total?.value||0),pct.value===''&&fixed.value===''?NaN:Number(pct.value||0),Number(fixed.value||0));
   preview.textContent=result?`Taxa prevista: ${money(result.fee)} · Líquido previsto: ${money(result.net)}.`:'Condição combinada.';
  }
  method.addEventListener('input',sync);method.addEventListener('change',sync);
  mode.addEventListener('change',()=>{option.value='';sync();});fields.installments?.addEventListener('input',sync);fields.total?.addEventListener('input',sync);
  option.addEventListener('change',()=>{const m=candidates().find(row=>row.id===option.value),rule=m?.feeRules.find(r=>count()>=r.from&&count()<=r.to);if(rule){pct.value=rule.percent;fixed.value=rule.fixed;}sync();});
  for(const el of [pct,fixed])el.addEventListener('input',()=>{option.value='';sync();});
  sync();
  if(loadSettings)Promise.resolve().then(loadSettings).then(result=>{settings=result?.settings||{};sync();}).catch(()=>{});
  return {read(){
   if(box.hidden)return {plannedCard:null};
   if(!mode.value&&pct.value===''&&fixed.value==='')return {plannedCard:saved};
   if(!mode.value)throw Error('Escolha com ou sem antecipação para salvar a taxa do cartão.');
   return {plannedCard:{mode:mode.value,percent:pct.value===''?null:Number(pct.value),fixed:fixed.value===''?null:Number(fixed.value)}};
  }};
 }
 window.GeanePaymentUI={plannedCardRender,plannedCardBind,plannedCardMethod,plannedCardPreview,settingsRender,settingsRead,settingsBind,render,read,bind,simulate};
})();
