/* Shared receipt form for the financial ledger and CRM procedures. */
(function () {
 'use strict';
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=value=>Number.isFinite(Number(value))&&value!==null&&value!==''?new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(value)):'—';
 const fold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const isCredit=value=>(/cred|cartao|card|infinite/.test(fold(value))&&!/deb/.test(fold(value)));
 const isCard=value=>/cart[aã]o|card/.test(fold(value));
 let defaultPaymentSettings={version:1,banks:[],methods:[]};
 const setPaymentSettings=value=>{defaultPaymentSettings=value||{version:1,banks:[],methods:[]};};
 const field=(label,control,help='')=>`<label class="finance-field"><span>${label}</span>${control}${help?`<small>${help}</small>`:''}</label>`;
 const number=(name,value,extra='')=>`<input name="${name}" type="number" min="0" step="any" inputmode="decimal" value="${esc(value??'')}" ${extra}>`;
 const dayInput=(name,value,extra='')=>`<input name="${name}" type="date" min="2020-01-01" ${extra.includes('max=')?'':'max="2035-12-31"'} value="${esc(value||'')}" ${extra}>`;
 function cents(value){const [base,exponent='0']=String(value).toLowerCase().split('e'),[whole,fraction='']=base.split('.');let units=BigInt(whole+fraction),scale=fraction.length-Number(exponent)-2;if(scale>0){const divisor=10n**BigInt(scale);units=(units+divisor/2n)/divisor;}else if(scale<0)units*=10n**BigInt(-scale);return Number(units);}
 function installmentNet(gross,net,count,index){if(gross===null||net===null||gross<0||net<0||net>gross)return null;const total=cents(gross),fee=total-cents(net),part=(value)=>Math.floor(value/count)+(index<value%count?1:0);return (part(total)-part(fee))/100;}
 function dueDates(date,mode,count,settlementDays=null,firstDueOn='',businessDefault=false){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return [];
  const first=new Date(date+'T12:00:00Z');if(!Number.isFinite(+first))return [];
  if(firstDueOn)first.setTime(Date.parse(firstDueOn+'T12:00:00Z'));
  else {
   const interval=Number.isInteger(settlementDays)?settlementDays:mode==='advance'?1:mode==='monthly'?30:0;
   first.setUTCDate(first.getUTCDate()+interval);
   if(businessDefault&&mode==='advance'&&interval===1)while([0,6].includes(first.getUTCDay()))first.setUTCDate(first.getUTCDate()+1);
  }
  return Array.from({length:['monthly','recurring'].includes(mode)?count:1},(_,i)=>{const d=new Date(+first),anchor=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+i);const last=new Date(+d);last.setUTCMonth(last.getUTCMonth()+1);last.setUTCDate(0);d.setUTCDate(Math.min(anchor,last.getUTCDate()));return d.toISOString().slice(0,10);});
 }
 function render(data={},options={}){
  const settings=options.paymentSettings||defaultPaymentSettings,plan=data.receiptPlan,allowRecurring=options.allowRecurring===true||plan?.mode==='recurring';
  const allowPatientInstallments=options.patientInstallments===true;
  const allowSplit=options.allowSplit===true&&options.simple!==true;const simple=options.simple===true;
  const splitPart=(label,method)=>'<div data-receipt-split-part><h4>'+label+'</h4>'+render({date:data.date||today(),paymentMethod:method,gross:'',net:''},{paymentSettings:settings}).replace(/<(input|select)\b/g,'<$1 form="receipt-split-detached"')+'</div>';
  const configured=(settings.methods||[]).filter(method=>method.active&&(allowRecurring||method.type!=='credit'||method.collection!=='recurring')),legacy=Boolean(options.legacy&&!plan),gross=data.gross??options.defaultGross??'',net=data.net??(gross===''?'':gross),methods=[...new Set(['Pix','Link de pagamento (Asaas)','Link InfinitePay','InfinitePay','Sicoob','Dinheiro','Cartão de débito','Cartão de crédito','Transferência','Boleto','Outro',...(options.paymentMethods||[]),...configured.map(method=>method.name),...(data.paymentMethod?[data.paymentMethod]:[])])];
  const confirmed=Object.keys(plan?.confirmations||{}).length>0;
  const correction=confirmed&&options.allowCorrection===true&&plan.mode==='immediate';
  return `<fieldset class="receipt-form wide${simple?' receipt-simple':''}" data-receipt-simple="${simple}" data-receipt-form data-payment-settings="${esc(JSON.stringify(settings))}" data-payment-snapshot="${esc(JSON.stringify(data.paymentSnapshot||null))}" data-legacy="${legacy}" data-new-receipt="${!plan}" data-confirmed="${Object.keys(plan?.confirmations||{}).length>0}"><legend>${simple?'Pagamento':'Forma e calendário de recebimento'}</legend>${legacy?'<label class="finance-check receipt-configure"><input type="checkbox" name="configureReceipt"> Atualizar forma e calendário deste lançamento</label>':''}${correction?'<label class="finance-check receipt-configure"><input type="checkbox" name="correctReceipt"> Corrigir dados deste recebimento</label>':''}<div class="receipt-fields" data-receipt-fields ${legacy?'hidden':''}>
   ${configured.length?field(simple?'Banco / operadora':'Opção cadastrada com banco e taxa',`<select name="configuredPaymentMethod"><option value="">Informar condições manualmente</option>${configured.map(method=>`<option value="${esc(method.id)}" ${data.paymentSnapshot?.methodId===method.id?'selected':''}>${esc(method.name)}</option>`).join('')}</select>`):''}
   ${field(simple?'Forma *':'Forma de recebimento *',`<select name="paymentMethod" required><option value="">Escolha a forma de recebimento</option>${methods.map(method=>`<option value="${esc(method)}" ${method===data.paymentMethod?'selected':''}>${esc(method)}</option>`).join('')}</select>`)}
   ${field('Data da compra ou pagamento *',dayInput('date',data.date||today(),'required'))}
   <div class="receipt-credit wide" data-receipt-credit>${field('Recebimento do crédito *',`<select name="receiptMode" required><option value="">Escolha uma opção</option><option value="advance" ${plan?.mode==='advance'?'selected':''}>Antecipado · total líquido em uma entrada</option><option value="monthly" ${plan?.mode==='monthly'?'selected':''}>Sem antecipar · parcelas mensais</option>${allowRecurring?`<option value="recurring" ${plan?.mode==='recurring'?'selected':''}>Cartão recorrente · aprovação mensal</option>`:''}</select>`)}${field('Número de parcelas ou cobranças *',`<input name="receiptInstallments" type="number" min="1" max="1200" step="1" inputmode="numeric" value="${esc(plan?.installments??1)}" required>`)}</div>
   <div class="receipt-card wide" data-receipt-card>${field('Bandeira do cartão',`<select name="cardBrand"><option value="">Não informada</option>${['Visa','Mastercard','Elo','American Express','Hipercard','Outra'].map(brand=>`<option value="${esc(brand)}" ${data.cardBrand===brand?'selected':''}>${esc(brand)}</option>`).join('')}</select>`,'Opcional. A bandeira aparece no recebimento e no relatório.')}${field('Código de autorização',`<input name="cardAuthorization" type="text" maxlength="40" value="${esc(data.cardAuthorization||'')}" placeholder="Ex.: 123456">`,'Opcional. O código da maquininha, para conferir com a operadora.')}</div>
   ${allowPatientInstallments?`<div class="receipt-installments wide" data-receipt-installments>${field('Quantidade de parcelas',`<input name="patientInstallments" type="number" min="1" max="120" step="1" inputmode="numeric" value="${esc(data.installmentCount??1)}" required>`)}${field('Primeiro vencimento',dayInput('patientFirstDueOn',data.installmentFirstDueOn||data.date||today()))}</div>`:''}
   <div data-receipt-forecast>${field('Primeira previsão de repasse',dayInput('receiptFirstDueOn',plan?.firstDueOn),'Opcional. Informe a data da operadora para substituir a previsão padrão.')}</div>
   <div data-receipt-first-charge hidden>${field('Primeira cobrança recorrente',dayInput('receiptFirstChargeOn',plan?.calendar?.[0]?.chargeOn,'disabled'),'Opcional. Se vazio, usa a data da compra.')}</div>
   ${field(simple?'Valor pago (R$) *':'Valor bruto da transação (R$) *',number('gross',gross,'required'))}
   ${field(simple?'Líquido que você recebe (R$) *':'Valor líquido total (R$) *',number('net',net,'required'),'Total que a clínica recebe após os descontos.')}
   <label class="finance-check wide"><input name="manualFee" type="checkbox" ${data.feeOverride!==null&&data.feeOverride!==undefined?'checked':''}> Informar o desconto/taxa em reais</label>
   <div data-receipt-fee-field>${field('Desconto/taxa total (R$)',number('feeOverride',data.feeOverride))}</div>
   ${field('Taxa descontada',`<output data-receipt-fee>—</output>`)}
   <div class="receipt-immediate wide" data-receipt-immediate>${field('O dinheiro já entrou no caixa? *',`<select name="receiptReceived"><option value="pending" ${!plan?.confirmations?.['1']?'selected':''}>Ainda não · a receber</option><option value="received" ${plan?.confirmations?.['1']?'selected':''}>Sim · recebimento confirmado</option></select>`)}${field('Data real de entrada no caixa',dayInput('receiptReceivedOn',plan?.confirmations?.['1']||data.date||today(),`max="${today()}"`))}</div>
   <div class="receipt-preview wide" data-receipt-preview aria-live="polite"></div>
   ${allowSplit?`<label class="finance-check wide"><input type="checkbox" name="splitPayment"> Personalizada · combina 2 formas de pagamento</label><div class="receipt-split wide" data-receipt-split hidden>${splitPart('1. Primeira forma',data.paymentMethod||'Pix')}${splitPart('2. Segunda forma','Cartão de crédito')}<output data-receipt-split-total aria-live="polite"></output></div>`:''}
  </div></fieldset>`;
 }
 function bind(form,onChange=()=>{}){
  const box=form.querySelector('[data-receipt-form]');if(!box)return;
  const el=name=>box.querySelector(`[name="${name}"]`),settings=JSON.parse(box.dataset.paymentSettings||'{}'),storedSnapshot=JSON.parse(box.dataset.paymentSnapshot||'null');let automaticNet=el('net').value===el('gross').value;
  const splitBox=box.querySelector('[data-receipt-split]');
  const splitParts=splitBox?[...splitBox.querySelectorAll('[data-receipt-split-part]')]:[];
  const splitControl=(index,name)=>splitParts[index]?.querySelector('[name="'+name+'"]');
  const splitBinds=splitParts.map(part=>bind(part));
  let splitWasActive=false;
  if(splitControl(1,'gross'))splitControl(1,'gross').readOnly=true;
  for(const part of splitParts){const date=part.querySelector('[name="date"]');if(date)date.closest('label').hidden=true;}
  const sync=event=>{
   if(box.dataset.receiptSimple==='true'){for(const sel of ['[data-receipt-card]','[data-receipt-forecast]','[data-receipt-first-charge]','[data-receipt-immediate]','[data-receipt-fee-field]'])box.querySelector(sel)?.setAttribute('hidden','');el('manualFee').closest('label').hidden=true;box.querySelector('[data-receipt-fee]').closest('label').hidden=true;if(el('receiptReceived'))el('receiptReceived').value='received';}
   const correcting=Boolean(el('correctReceipt')?.checked);
   if(event?.target===el('correctReceipt')&&correcting&&el('configuredPaymentMethod'))el('configuredPaymentMethod').value='';
   const enabled=box.dataset.legacy!=='true'||el('configureReceipt')?.checked,configured=settings.methods?.find(method=>method.id===el('configuredPaymentMethod')?.value),frozen=box.dataset.confirmed==='true'&&!correcting;delete box.dataset.configError;
   const splitActive=Boolean(splitBox&&el('splitPayment')?.checked);
   if(configured&&!frozen&&!splitActive){el('paymentMethod').value=configured.name;el('receiptMode').value=configured.type==='credit'&&configured.collection==='recurring'?'recurring':configured.mode;if(Number(el('receiptInstallments').value)>configured.maxInstallments)el('receiptInstallments').value='1';if(el('gross').value!==''&&globalThis.GeanePaymentUI){try{const simulated=GeanePaymentUI.simulate(settings,{methodId:configured.id,amount:Number(el('gross').value),paidOn:el('date').value,installments:configured.type==='credit'?Number(el('receiptInstallments').value):1});el('net').value=String(simulated.net);el('feeOverride').value=String(simulated.fee);el('manualFee').checked=true;}catch(error){box.dataset.configError=error.message;}}}
   const credit=frozen&&storedSnapshot?storedSnapshot.type==='credit':configured?configured.type==='credit':!correcting&&storedSnapshot?.type==='credit'||isCredit(el('paymentMethod').value),manual=el('manualFee').checked;
   const card=credit||configured?.type==='debit'||storedSnapshot?.type==='debit'||isCard(el('paymentMethod').value);
   const mode=credit?el('receiptMode').value:'immediate',recurring=mode==='recurring';
   box.querySelector('[data-receipt-fields]').hidden=!enabled;
   const legacyNote=box.querySelector('[data-receipt-legacy-note]');if(legacyNote)legacyNote.hidden=enabled;
   for(const control of box.querySelectorAll('[data-receipt-fields] input,[data-receipt-fields] select'))control.disabled=!enabled;
   box.querySelector('[data-receipt-credit]').hidden=splitActive||!credit;
   const cardBox=box.querySelector('[data-receipt-card]');
   if(cardBox){cardBox.hidden=splitActive||!card;for(const control of cardBox.querySelectorAll('input,select'))control.disabled=!enabled||!card;}
   const installmentsBox=box.querySelector('[data-receipt-installments]');
   const patientCount=installmentsBox?Math.max(1,Number(el('patientInstallments').value)||1):1;
   if(installmentsBox){
    installmentsBox.hidden=splitActive||credit;
    el('patientInstallments').disabled=!enabled||credit;
    const firstDue=el('patientFirstDueOn');
    firstDue.disabled=!enabled||credit||patientCount<=1;
    firstDue.required=enabled&&!credit&&patientCount>1;
   }
   const forecast=el('receiptFirstDueOn');if(forecast){box.querySelector('[data-receipt-forecast]').hidden=splitActive||!credit||recurring;forecast.disabled=!enabled||!credit||recurring;}
   const firstCharge=el('receiptFirstChargeOn');if(firstCharge){box.querySelector('[data-receipt-first-charge]').hidden=splitActive||!recurring;firstCharge.disabled=!enabled||!recurring;}
   el('receiptMode').disabled=!enabled||!credit;el('receiptInstallments').disabled=!enabled||!credit;
   if(configured){el('paymentMethod').disabled=true;el('receiptMode').disabled=true;}
   box.querySelector('[data-receipt-immediate]').hidden=splitActive||credit;
   el('receiptReceived').disabled=!enabled||credit;el('receiptReceivedOn').disabled=!enabled||credit||el('receiptReceived').value!=='received';el('receiptReceivedOn').required=enabled&&!credit&&el('receiptReceived').value==='received';
   box.querySelector('[data-receipt-fee-field]').hidden=splitActive||!manual;el('feeOverride').disabled=!enabled||!manual;el('feeOverride').required=enabled&&manual;el('net').readOnly=manual;
   for(const name of ['configuredPaymentMethod','paymentMethod','net','manualFee']){const field=el(name);if(field)field.closest('label').hidden=splitActive;}
   const feeOutput=box.querySelector('[data-receipt-fee]');if(feeOutput)feeOutput.closest('label').hidden=splitActive;
   const grossLabel=el('gross').closest('label')?.querySelector('span');if(grossLabel)grossLabel.textContent=splitActive?'Valor total do pagamento (R$) *':'Valor bruto da transação (R$) *';
   if(event?.target===el('net'))automaticNet=false;
   const gross=el('gross').value===''?null:Number(el('gross').value),fee=el('feeOverride').value===''?null:Number(el('feeOverride').value);
   if(manual&&gross!==null&&fee!==null)el('net').value=String(Math.round((gross-fee)*100)/100);
   else if(automaticNet&&event?.target===el('gross'))el('net').value=el('gross').value;
   const net=el('net').value===''?null:Number(el('net').value);box.querySelector('[data-receipt-fee]').textContent=gross!==null&&net!==null?money(gross-net):'—';
   const count=Math.max(1,Number(el('receiptInstallments').value)||1),selectedRule=configured?.feeRules?.find(rule=>count>=rule.from&&count<=rule.to),days=frozen?storedSnapshot?.settlementDays:selectedRule?.settlementDays;
   const dates=mode?dueDates(el('date').value,mode,Math.min(count,12),recurring?0:days,recurring?firstCharge?.value:credit?forecast?.value:'',box.dataset.newReceipt==='true'):[],preview=box.querySelector('[data-receipt-preview]');
   preview.innerHTML=!el('paymentMethod').value?'<p>Escolha a forma de recebimento para ver as datas.</p>':credit&&!mode?'<p>Escolha antecipado ou sem antecipar.</p>':`<strong>${mode==='advance'?'Antecipado':mode==='monthly'?'Sem antecipação':'Recebimento'}</strong><p>${mode==='advance'?`A clínica recebe ${money(net)} em uma única entrada, com ${money(gross!==null&&net!==null?gross-net:null)} de taxa descontada, mesmo que a paciente pague em ${count} parcelas.`:mode==='monthly'?`As datas são previstas e podem seguir a agenda da operadora. Líquido total: ${money(net)}.`:'O valor entra no caixa somente após a confirmação do recebimento.'}</p>${dates.length?`<ol>${dates.map((day,i)=>`<li>${mode==='monthly'?`${i+1}ª parcela`:'Entrada'} · ${day.split('-').reverse().join('/')} · ${money(mode==='monthly'&&net!==null?installmentNet(gross,net,count,i):net)}</li>`).join('')}</ol>${count>12&&mode==='monthly'?`<p>Prévia das primeiras 12 de ${count} parcelas.</p>`:''}`:''}${credit?'<p>As datas são previsões. Confirme cada crédito quando ele entrar na conta.</p>':''}`;
   if(configured||storedSnapshot)preview.innerHTML=`<strong>${esc((frozen?storedSnapshot?.bankName:settings.banks?.find(bank=>bank.id===configured?.bankId)?.name)||'Banco não definido')}</strong><p>Bruto ${money(gross)} · taxa ${money(gross!==null&&net!==null?gross-net:null)} · líquido previsto ${money(net)}.</p><ol>${dates.map((date,index)=>`<li>${index+1}ª entrada · ${date.split('-').reverse().join('/')} · ${money(mode==='monthly'?installmentNet(gross,net,count,index):net)}</li>`).join('')}</ol><p>O caixa depende da confirmação de cada crédito real.</p>`;
   if(recurring)preview.innerHTML=`<strong>Cartão recorrente</strong><p>Cada cobrança depende da aprovação da operadora. Após aprovar, confira a previsão e confirme o depósito separadamente.</p><ol>${dates.map((date,index)=>`<li>${index+1}ª cobrança prevista · ${fmtDay(date)} · líquido previsto ${money(installmentNet(gross,net,count,index))}</li>`).join('')}</ol>${count>12?`<p>Primeiras 12 de ${count} cobranças.</p>`:''}`;
   if(installmentsBox&&!credit&&patientCount>1){
    const firstDue=el('patientFirstDueOn').value||el('date').value,patientDates=dueDates(el('date').value,'monthly',Math.min(patientCount,12),0,firstDue);
    preview.innerHTML=`<strong>Parcelamento · ${patientCount}x</strong><p>Confirme cada pagamento quando ele entrar no caixa. O saldo fica no parcelamento da paciente.</p><ol>${patientDates.map((day,i)=>`<li>${i+1}ª parcela · ${day.split('-').reverse().join('/')} · ${money(net!==null?installmentNet(gross,net,patientCount,i):null)}</li>`).join('')}</ol>${patientCount>12?`<p>Prévia das primeiras 12 de ${patientCount} parcelas.</p>`:''}`;
   }
   if(box.dataset.configError)preview.innerHTML='<p>'+esc(box.dataset.configError)+'</p>';
   if(splitBox){
    splitBox.hidden=!splitActive;
    if(splitActive){
     const total=el('gross').value===''?null:Number(el('gross').value);
     const entry=Number(splitControl(0,'gross')?.value||0);
     const rest=total===null||!Number.isFinite(total)?0:Math.max(0,Math.round((total-entry)*100)/100);
     const restInput=splitControl(1,'gross');
     if(restInput&&restInput.value!==String(rest)){
      restInput.value=String(rest);
      const restNet=splitControl(1,'net');if(restNet)restNet.value=String(rest);
      restInput.dispatchEvent(new Event('input',{bubbles:true}));
     }
     for(const part of splitParts){const date=part.querySelector('[name="date"]');if(date&&el('date').value)date.value=el('date').value;}
     splitBinds.forEach(partBind=>partBind?.sync());
     for(const part of splitParts)for(const control of part.querySelectorAll('input,select'))control.disabled=!enabled||!splitActive;
     const firstMethod=splitControl(0,'paymentMethod')?.value||'',secondMethod=splitControl(1,'paymentMethod')?.value||'';
     const summary='<strong>Pagamento personalizado · 2 formas</strong><p>'+esc(firstMethod)+' '+money(entry)+' · '+esc(secondMethod)+' '+money(rest)+' · total '+money(total)+'.</p>';
     const totalOut=splitBox.querySelector('[data-receipt-split-total]');const checked=total!==null&&Number.isFinite(total)&&entry>0&&rest>0&&Math.round((entry+rest)*100)===Math.round(total*100);const falta=total!==null&&Number.isFinite(total)?Math.round((total-entry-rest)*100)/100:0;if(totalOut)totalOut.textContent=firstMethod+' '+money(entry)+' + '+secondMethod+' '+money(rest)+' · total '+money(total)+(checked?' ✓ conferido':falta>0?' · faltam '+money(falta)+' para fechar o total':falta<0?' · excede o total em '+money(-falta):' · informe valor maior que zero nas duas formas');
     preview.innerHTML=summary;
     if(!splitWasActive){
      splitParts.forEach(part=>{
       const method=part.querySelector('[name="paymentMethod"]')?.value||'';
       const received=part.querySelector('[name="receiptReceived"]');
       if(received&&!isCredit(method))received.value='received';
      });
      splitWasActive=true;
     }
    }else splitWasActive=false;
   }
   if(frozen){for(const name of ['configuredPaymentMethod','paymentMethod','date','receiptMode','receiptInstallments','cardBrand','cardAuthorization','gross','net','manualFee','feeOverride','receiptReceived','receiptReceivedOn'])if(el(name))el(name).disabled=true;}onChange();
  };
  box.addEventListener('input',sync);box.addEventListener('change',sync);sync();return {sync};
 }
 function read(form,previous={}){
  const box=form.querySelector('[data-receipt-form]');if(!box)throw Error('Informe a forma de recebimento.');
  if(box.dataset.legacy==='true'&&!box.querySelector('[name="configureReceipt"]')?.checked)return {};
  const splitBox=box.querySelector('[data-receipt-split]');
  if(splitBox&&box.querySelector('[name="splitPayment"]')?.checked){
   const parts=[...splitBox.querySelectorAll('[data-receipt-split-part]')];
   const values=parts.map(part=>{
    for(const input of part.querySelectorAll('input,select'))if(!input.disabled&&!input.closest('[hidden]')&&!input.reportValidity())throw Error('Confira os dados de cada forma de recebimento.');
    const value=read(part);
    if(!(value.gross>0))throw Error('Informe um valor maior que zero em cada forma do pagamento.');
    if(value.date>today())throw Error('Informe uma data válida nas duas formas.');
    if(value.receiptPlan.mode==='immediate'&&!value.receiptPlan.confirmations?.['1'])throw Error('Confirme o recebimento de cada parte do pagamento.');
    return value;
   });
   if((values[0].paymentSnapshot?.type||values[0].paymentMethod)===(values[1].paymentSnapshot?.type||values[1].paymentMethod))throw Error('Escolha duas formas de recebimento diferentes.');
   const total=Number(box.querySelector('[name="gross"]')?.value);
   if(!(total>0)||cents(values[0].gross)+cents(values[1].gross)!==cents(total))throw Error('Os valores das duas formas devem somar o valor total do pagamento.');
   return {...values[0],additionalReceipts:[values[1]]};
  }
  const correcting=Boolean(box.querySelector('[name="correctReceipt"]')?.checked);
  const frozen=box.dataset.confirmed==='true'&&!correcting;
  const value=name=>box.querySelector(`[name="${name}"]`)?.value||'',settings=JSON.parse(box.dataset.paymentSettings||'{}'),configured=settings.methods?.find(method=>method.id===value('configuredPaymentMethod')),snapshot=JSON.parse(box.dataset.paymentSnapshot||'null'),gross=Number(value('gross')),net=Number(value('net')),credit=frozen&&snapshot?snapshot.type==='credit':configured?configured.type==='credit':!correcting&&snapshot?.type==='credit'||isCredit(value('paymentMethod')),card=credit||configured?.type==='debit'||snapshot?.type==='debit'||isCard(value('paymentMethod')),mode=credit?value('receiptMode'):'immediate',installments=credit?Number(value('receiptInstallments')):1;
  if(box.dataset.configError)throw Error(box.dataset.configError);
  if(!value('paymentMethod')||!value('date')||value('gross')===''||value('net')==='')throw Error('Informe forma de recebimento, data, valor bruto e líquido.');
  if(credit&&!['advance','monthly','recurring'].includes(mode))throw Error('Escolha como o cartão será cobrado e repassado.');
  if(!Number.isInteger(installments)||installments<1||installments>1200)throw Error('Informe uma quantidade válida de parcelas do cartão.');
  if(!Number.isFinite(gross)||!Number.isFinite(net)||net<0||net>gross)throw Error('O líquido deve ficar entre zero e o valor bruto.');
  const confirmations={...(previous.receiptPlan?.confirmations||{})};
  if(!credit){if(value('receiptReceived')==='received'){if(!value('receiptReceivedOn')||value('receiptReceivedOn')>today())throw Error('Informe a data real do recebimento, sem data futura.');confirmations['1']=value('receiptReceivedOn');}else delete confirmations['1'];}
  const feeOverride=box.querySelector('[name="manualFee"]').checked?Number(value('feeOverride')):null;
  const paymentSnapshot=frozen?snapshot:configured&&globalThis.GeanePaymentUI?GeanePaymentUI.simulate(settings,{methodId:configured.id,amount:gross,paidOn:value('date'),installments}).snapshot:null;
  const date=value('date'),receiptPlan={version:1,mode,installments,confirmations};
  const hasPatientInstallments=Boolean(box.querySelector('[data-receipt-installments]'));
  const patientCount=!credit&&hasPatientInstallments?Number(value('patientInstallments'))||1:1;
  if(patientCount>1){
   if(!Number.isInteger(patientCount)||patientCount<1||patientCount>120)throw Error('Informe uma quantidade válida de parcelas.');
   if(!/^\d{4}-\d{2}-\d{2}$/.test(value('patientFirstDueOn'))||value('patientFirstDueOn')<date)throw Error('Informe o primeiro vencimento do parcelamento, na data da compra ou depois.');
  }
  if(mode==='recurring'){
   const firstChargeOn=value('receiptFirstChargeOn')||date;
   if(installments>120||cents(gross)<installments||firstChargeOn<date)throw Error('Confira o valor, a quantidade e a data da primeira cobrança recorrente.');
   receiptPlan.calendar=previous.receiptPlan?.calendar??dueDates(date,mode,installments,0,firstChargeOn).map((chargeOn,index)=>({chargeOn,chargeStatus:'scheduled',approvedOn:null,dueOn:null,expectedNet:installmentNet(gross,net,installments,index)}));
  }else if(credit&&value('receiptFirstDueOn'))receiptPlan.firstDueOn=value('receiptFirstDueOn');
  else if(mode==='advance'&&!previous.receiptPlan&&(paymentSnapshot?.settlementDays??1)===1)receiptPlan.firstDueOn=dueDates(date,'advance',1,1,'',true)[0];
  return {date,paymentMethod:value('paymentMethod'),gross,net,feeOverride,paymentSnapshot,receiptPlan,cardBrand:card?String(value('cardBrand')||'').trim().slice(0,40)||null:null,cardAuthorization:card?String(value('cardAuthorization')||'').trim().slice(0,40)||null:null,installmentCount:patientCount,installmentFirstDueOn:patientCount>1?value('patientFirstDueOn'):null,status:Object.keys(confirmations).length===(['monthly','recurring'].includes(mode)?installments:1)?'Recebido':'A receber'};
 }
 const fmtDay=value=>value?value.split('-').reverse().join('/'):'A informar';
 const chargeLabels={scheduled:'Cobrança prevista',approved:'Cobrança aprovada',declined:'Cobrança recusada',pending:'Cobrança pendente'};
 function renderCardSettlements(row,{bankCorrections=false,focusNumber=null}={}){
  const data=row.data,recurring=data.receiptPlan?.mode==='recurring',cancelled=row.integration?.contractCancelled;
  function renderCharge(receipt){
   if(!recurring)return '';
   return `<p>Cobrança prevista para ${fmtDay(receipt.chargeOn)} · Aprovação ${fmtDay(receipt.approvedOn)}</p>${cancelled?'':`<form data-recurring-charge="${receipt.number}"><div class="finance-form-grid">
    ${field('Vencimento da cobrança',dayInput('chargeOn',receipt.chargeOn,'required'))}
    ${field('Situação da cobrança',`<select name="chargeStatus">${Object.entries(chargeLabels).map(([status,label])=>`<option value="${status}" ${status===receipt.chargeStatus?'selected':''}>${label}</option>`).join('')}</select>`)}
    ${field('Data real da aprovação',dayInput('approvedOn',receipt.approvedOn,`max="${today()}"`))}
    <button type="submit" class="btn secondary">Salvar situação da cobrança</button>
   </div></form>`}`;
  }
  function renderSettlement(receipt){
   const expectedNet=receipt.expectedNet!==undefined?receipt.expectedNet:receipt.net,receivedNet=receipt.receivedNet??(receipt.receivedOn?receipt.net:null);
   const expectedFee=receipt.expectedFee!==undefined?receipt.expectedFee:receipt.fee,actualFee=receipt.actualFee??(receipt.receivedOn?receipt.fee:null);
   const difference=expectedNet!=null&&receivedNet!=null?Math.round((receivedNet-expectedNet)*100)/100:null;
   const divergenceLabels={taxa:'Taxa da operadora',antecipacao:'Antecipação',ajuste:'Ajuste',retencao:'Retenção',outro:'Outro motivo'};
   return `<p>Previsão ${fmtDay(receipt.dueOn)} · Taxa prevista ${money(expectedFee)} · Líquido previsto ${money(expectedNet)}</p>
    <p>Líquido recebido ${money(receivedNet)} · Taxa efetiva ${money(actualFee)} · Data real ${fmtDay(receipt.receivedOn)}${difference?' · Diferença a conferir '+money(difference):''}${receipt.divergenceKind?` · Divergência: ${esc(divergenceLabels[receipt.divergenceKind]||receipt.divergenceKind)}${receipt.divergenceReason?' — '+esc(receipt.divergenceReason):''}`:''}</p>
    <form data-card-receipt="${receipt.number}"><div class="finance-form-grid">
     ${field('Previsão de repasse',dayInput('dueOn',receipt.dueOn))}${field('Líquido previsto (R$)',number('expectedNet',expectedNet))}
     <label class="finance-check"><input type="checkbox" name="advance" ${receipt.advance?'checked':''}> Parcela antecipada</label>
     <button type="submit" value="forecast" class="btn secondary">Salvar previsão</button>
     ${field('Data real do depósito',dayInput('receivedOn',receipt.receivedOn,`max="${today()}"`))}${field('Líquido recebido (R$)',number('receivedNet',receivedNet??expectedNet))}
     ${field('Classificação da divergência',`<select name="divergenceKind">${[['','Sem divergência'],['taxa','Taxa da operadora'],['antecipacao','Antecipação'],['ajuste','Ajuste'],['retencao','Retenção'],['outro','Outro motivo']].map(([value,label])=>`<option value="${value}" ${receipt.divergenceKind===value?'selected':''}>${label}</option>`).join('')}</select>`)}${field('Motivo da divergência',`<input type="text" name="divergenceReason" value="${esc(receipt.divergenceReason||'')}" maxlength="300" placeholder="Ex.: taxa de antecipação maior que a prevista">`)}
     <button type="submit" value="deposit" class="btn primary">${receipt.receivedOn?'Corrigir depósito confirmado':'Confirmar depósito'}</button>
    </div></form>${bankCorrections&&receipt.receivedOn?`<button type="button" class="finance-link" data-fin-bank-unconfirm="${esc(row.id)}" data-number="${receipt.number}">Desmarcar recebimento bancário</button>`:''}`;
  }
  return `<p><strong>${esc(data.patient||'')}</strong>${data.patient?' · ':''}${esc(data.procedure||'Compra no cartão')} · ${money(data.gross)} em ${row.receipts.length} ${recurring?'cobranças':'repasses'}</p>${data.cardBrand||data.cardAuthorization?`<p>${[data.cardBrand,data.cardAuthorization?'aut. '+data.cardAuthorization:''].filter(Boolean).join(' · ')}</p>`:''}
   ${cancelled?'<p>Venda cancelada. Os repasses já aprovados ficam disponíveis para conferência.</p>':`<form data-card-purchase><div class="finance-form-grid">${field('Data da compra',dayInput('purchaseOn',data.date,`required max="${today()}"`))}<button type="submit" class="btn secondary">Salvar data da compra</button></div></form>`}
   <div class="receipt-schedule">${row.receipts.map(receipt=>`<details ${Number(focusNumber)===receipt.number?'open':''}><summary><strong>${receipt.number}ª ${recurring?'cobrança':'parcela'} · ${money(receipt.gross)}</strong> · ${recurring?chargeLabels[receipt.chargeStatus]+' · ':''}${receipt.advance?'Antecipada · ':''}${receipt.receivedOn?'Depósito confirmado':!recurring||receipt.chargeStatus==='approved'?'Repasse pendente':'Aguardando aprovação'}</summary>
    ${renderCharge(receipt)}${renderSettlement(receipt)}</details>`).join('')}</div>`;
 }
 function bindCardSettlements(container,row,save,error){
  const recurring=row.data.receiptPlan?.mode==='recurring';
  for(const form of container.querySelectorAll('[data-card-purchase],[data-card-receipt],[data-recurring-charge]')){
   const requestId=crypto.randomUUID();
   form.addEventListener('submit',event=>{
    event.preventDefault();
    const values=new FormData(form),body={id:row.id,version:row.version,requestId};
    if(form.hasAttribute('data-card-purchase')){body.purchaseOn=values.get('purchaseOn');if(recurring)body.operation='purchase';}
    else if(form.hasAttribute('data-recurring-charge')){
     body.operation='charge';body.number=Number(form.dataset.recurringCharge);body.chargeOn=values.get('chargeOn');body.chargeStatus=values.get('chargeStatus');body.approvedOn=values.get('approvedOn')||null;
     if(body.chargeStatus==='approved'&&!body.approvedOn){error('Informe a data real da aprovação.');return;}
    }
    else{
     body.number=Number(form.dataset.cardReceipt);
     if(event.submitter?.value==='deposit'){
      if(recurring)body.operation='deposit';
      body.receivedOn=values.get('receivedOn');
      if(!body.receivedOn||values.get('receivedNet')===''){error('Informe a data real e o valor líquido recebido.');return;}
      body.receivedNet=Number(values.get('receivedNet'));
      body.divergenceKind=values.get('divergenceKind')||null;
      body.divergenceReason=values.get('divergenceReason')||null;
     }else{
      if(recurring)body.operation='forecast';
      body.dueOn=values.get('dueOn')||null;
      body.expectedNet=values.get('expectedNet')===''?null:Number(values.get('expectedNet'));
      body.advance=values.has('advance');
     }
    }
    save(form,body);
   });
  }
 }
 function installmentValueChanges(data){
  if(!Array.isArray(data?.installmentValueChanges))return [];
  return [...data.installmentValueChanges].filter(change=>change&&typeof change==='object'&&Number.isInteger(change.fromNumber)&&change.fromNumber>=1&&typeof change.value==='number'&&change.value>0).sort((a,b)=>a.fromNumber-b.fromNumber);
 }
 function installmentValueAt(data,number){
  if(data?.schedule==='monthly'&&Array.isArray(data.installmentAmounts)&&data.installmentAmounts[number-1]!==undefined)return data.installmentAmounts[number-1];
  const changes=installmentValueChanges(data);
  let value=null;
  for(const change of changes)if(change.fromNumber<=number)value=change.value;
  if(value!==null)return value;
  const count=Number(data?.installments),total=Number(data?.total),down=Number(data?.downPayment||0);
  if(!Number.isInteger(count)||count<1||!Number.isFinite(total))return null;
  if(changes.length){
   const first=changes[0].fromNumber,baseCount=first-1;
   if(baseCount<=0)return null;
   let changedSum=0;
   for(let n=first;n<=count;n++){let changed=null;for(const change of changes)if(change.fromNumber<=n)changed=change.value;changedSum+=changed||0;}
   const basePrincipal=Math.round((total-down-changedSum)*100)/100;
   if(basePrincipal<=0)return null;
   const cents=Math.round(basePrincipal*100);
   return (Math.floor(cents/baseCount)+(number-1<cents%baseCount?1:0))/100;
  }
  if(data?.installmentValueOverride!==null&&data?.installmentValueOverride!==undefined&&data.installmentValueOverride!=='')return Number(data.installmentValueOverride);
  const cents=Math.round((total-down)*100);
  return (Math.floor(cents/count)+(number-1<cents%count?1:0))/100;
 }
 function installmentBaseValue(data){
  const changes=installmentValueChanges(data);
  if(changes.length)return installmentValueAt(data,1);
  const count=Number(data?.installments),total=Number(data?.total),down=Number(data?.downPayment||0);
  if(!Number.isInteger(count)||count<1||!Number.isFinite(total))return null;
  const cents=Math.round((total-down)*100);
  return (Math.floor(cents/count)+(0<cents%count?1:0))/100;
 }
 function installmentScheduleTotalsWithBase(data,baseValue){
  const count=Number(data?.installments),paid=Number(data?.paidCount||0),down=Number(data?.downPayment||0);
  if(!Number.isInteger(count)||count<1||baseValue===null||baseValue===undefined)return null;
  const changes=installmentValueChanges(data);
  const valueAt=number=>{let value=null;for(const change of changes)if(change.fromNumber<=number)value=change.value;return value!==null?value:baseValue;};
  let paidSum=down,total=down;
  for(let n=1;n<=count;n++){const value=valueAt(n);if(value===null||value===undefined)return null;total+=value;if(n<=paid)paidSum+=value;}
  const round=value=>Math.round(value*100)/100;
  return {total:round(total),paid:round(paidSum),balance:round(total-paidSum),nextAmount:paid>=count?null:valueAt(paid+1),nextNumber:paid>=count?null:paid+1};
 }
 function installmentScheduleTotals(data){
  const count=Number(data?.installments),paid=Number(data?.paidCount||0),down=Number(data?.downPayment||0);
  if(!Number.isInteger(count)||count<1)return null;
  let paidSum=down,total=down;
  for(let n=1;n<=count;n++){const value=installmentValueAt(data,n);if(value===null)return null;total+=value;if(n<=paid)paidSum+=value;}
  const round=value=>Math.round(value*100)/100;
  return {total:round(total),paid:round(paidSum),balance:round(total-paidSum),nextAmount:paid>=count?null:installmentValueAt(data,paid+1),nextNumber:paid>=count?null:paid+1};
 }
 /** Aviso de confirmação antes de aplicar uma mudança de alto impacto:
  * resumo antes → depois, só aplicando depois que ela confirmar. */
 let confirmDialog=null;
 function confirmImpact({title='Confirmar alteração',intro='Tem certeza que deseja aplicar esta alteração?',lines=[],okLabel='Confirmar alteração'}){
  return new Promise(resolve=>{
   if(!confirmDialog){confirmDialog=document.createElement('dialog');confirmDialog.className='confirm-dialog';document.body.append(confirmDialog);}
   let settled=false;
   const previous=document.activeElement;
   const finish=value=>{if(settled)return;settled=true;confirmDialog.removeEventListener('close',onClose);if(confirmDialog.open)confirmDialog.close();if(previous&&previous.focus)previous.focus({preventScroll:true});resolve(value);};
   const onClose=()=>finish(false);
   confirmDialog.addEventListener('close',onClose);
   confirmDialog.innerHTML=`<p><strong>${esc(title)}</strong></p><p>${esc(intro)}</p>${lines.length?`<dl class="confirm-impact-lines">${lines.map(line=>`<div><dt>${esc(line.label)}</dt><dd>${esc(line.from)} → ${esc(line.to)}</dd></div>`).join('')}</dl>`:''}<div class="confirm-dialog-actions"><button type="button" class="btn secondary" data-confirm-cancel>Voltar</button><button type="button" class="btn primary" data-confirm-ok>${esc(okLabel)}</button></div>`;
   confirmDialog.querySelector('[data-confirm-ok]').addEventListener('click',()=>finish(true));
   confirmDialog.querySelector('[data-confirm-cancel]').addEventListener('click',()=>finish(false));
   if(!confirmDialog.open)confirmDialog.showModal();
   confirmDialog.querySelector('[data-confirm-ok]').focus();
  });
 }
 function termHistoryMarkup(entries){
  if(!Array.isArray(entries)||!entries.length)return '<p>Nenhuma alteração registrada neste parcelamento.</p>';
  const fmtDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?value.slice(8,10)+'/'+value.slice(5,7)+'/'+value.slice(0,4):value||'—';
  const fmtWhen=entry=>{const at=typeof entry.at==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(entry.at)?entry.at:null;return at?fmtDay(at.slice(0,10))+' às '+at.slice(11,16):fmtDay(entry.on);};
  return '<ol class="term-history-list">'+[...entries].reverse().map(entry=>`<li><p><strong>${esc(entry.byName||'Equipe')}</strong> · ${esc(fmtWhen(entry))}</p><ul>${(entry.changes||[]).map(change=>`<li>${esc(change.label)}: ${esc(change.from)} → ${esc(change.to)}</li>`).join('')}</ul></li>`).join('')+'</ol>';
 }

 window.GeaneReceiptUI={render,bind,read,isCredit,today,money,escape:esc,setPaymentSettings,renderCardSettlements,bindCardSettlements,installmentValueAt,installmentBaseValue,installmentScheduleTotals,installmentScheduleTotalsWithBase,confirmImpact,termHistoryMarkup};
})();
