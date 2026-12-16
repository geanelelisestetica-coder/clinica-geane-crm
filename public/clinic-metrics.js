/* Métricas da clínica: funil, procedimentos, pacientes e origens.
   Cálculo puro sobre os dados que o relacionamento e o financeiro já
   carregam. Nenhuma pergunta nova entra no atendimento: a origem e a
   cidade vêm do cadastro (Nova paciente), a consulta e o retorno vêm dos
   agendamentos, o fechamento vem das vendas e os procedimentos mais feitos
   vêm dos procedimentos realizados.
   Funil por período (correção 13/12/2026, noite): cada etapa conta
   pela data do evento dela dentro do período escolhido (mês ou
   from/to) — cadastro, primeiro agendamento, primeira consulta
   realizada, primeiro fechamento e primeiro retorno. As etapas não
   são a mesma turma: quem fechou no período pode ter consultado antes.
   Sem período, o funil é acumulado (vida toda). Etapa sem data
   confiável (contato sem data de cadastro, contrato sem data) não
   entra no recorte e volta em stage.undated para a tela explicar,
   com o acumulado em stage.accumulated. Com mês ('AAAA-MM') surge
   também a revisão do mês: a coorte das primeiras consultas do mês
   (quantas fecharam e quantas voltaram) e a comparação com o mês
   anterior, para a revisão de fim de mês.
   Frente C (2026-12-08): período livre (from/to), filtros por
   procedimento, origem e forma de pagamento, membros por etapa/ranking
   (para o drill-down), indicadores de gestão (retenção, churn,
   recorrência, valor executado, clubes, campanhas), oportunidades em
   aberto (separadas da receita) e série mensal para os gráficos. As
   definições canônicas vivem em lib/indicator-dictionary.js; os cálculos
   aqui usam as mesmas fórmulas sobre os mesmos payloads.
   Início da contagem (Geane, 13/12/2026, 23:45): countingFrom é o piso
   de exibição de TODOS os números desta tela — funil, KPIs, rankings,
   revisão do mês, gestão, gráficos e oportunidades. Nenhum evento
   anterior à data entra, qualquer que seja o período escolhido (o
   período efetivo nunca começa antes dela). É só recorte de exibição:
   nenhum dado histórico é apagado ou alterado. Sem countingFrom, o
   comportamento é o de antes (período ou vida toda). */
globalThis.GeaneClinicMetrics=(()=>{
 'use strict';
 const fold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(0,10):null;
 const monthOf=value=>{const d=day(value);return d?d.slice(0,7):null;};
 const prevMonth=key=>{const [year,month]=key.split('-').map(Number);const date=new Date(Date.UTC(year,month-2,1));return date.toISOString().slice(0,7);};
 const monthLabel=key=>{const [year,month]=key.split('-').map(Number);return new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric'}).format(new Date(Date.UTC(year,month-1,1)));};
 const isBooked=status=>['scheduled','confirmed','completed','attended'].includes(fold(status));
 const isAttended=status=>['completed','attended'].includes(fold(status));
 const isDeadProcedure=status=>['cancelled','cancelado','cancelada','superseded','estornado'].includes(fold(status));
 const personIdOf=patient=>patient?.person_id||patient?.id||null;
 const moneyOf=value=>{const n=Number(value);return Number.isFinite(n)?n:0;};
 const visitsOf=patient=>(Array.isArray(patient?.appointments)?patient.appointments:[]).map(row=>({on:day(row.scheduled_on||row.appointment_on||row.on),createdOn:day(row.created_at||row.createdAt),status:row.status||'scheduled',source:row.source||row.kind||null})).filter(row=>row.on);
 const proceduresOf=patient=>(Array.isArray(patient?.procedures)?patient.procedures:[]).map(row=>({on:day(row.performed_on||row.on),key:row.procedure_key||row.procedureKey||row.kind||row.name||'',name:row.procedure_name||row.name||row.title||'',status:row.status||'',amount:moneyOf(row.amount)})).filter(row=>row.on&&!isDeadProcedure(row.status));
 const contractsOf=patient=>(Array.isArray(patient?.contracts)?patient.contracts:[]).filter(row=>!row.archived&&!isDeadProcedure(row.data?.status||row.status)&&(row.data?.terms?.type||row.terms?.type)!=='other'); // tipo Outro (curso/acerto) entra no financeiro, não como procedimento
 function catalogLabel(catalog,key,name){
  const wanted=fold(key)||fold(name);
  const found=(Array.isArray(catalog)?catalog:[]).find(item=>[item.id,item.key,item.label,item.name,item.title].some(field=>field&&fold(field)===wanted));
  return found?.label||found?.name||found?.title||name||key||'Procedimento';
 }
 function groupCount(rows,keyOf){
  const map=new Map();
  for(const row of rows){
   const key=keyOf(row),entry=map.get(key)||{label:row.label,count:0};
   entry.count++;map.set(key,entry);
  }
  return [...map.values()].sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'pt-BR'));
 }
 function buildClinicMetrics({patients=[],commercialRows=[],procedureCatalog=[],month=null,today=null,from=null,to=null,procedure=null,origin=null,paymentMethod=null,receipts=[],tasks=[],cadences=[],memberships=[],countingFrom=null}={}){
  const countingFromDay=day(countingFrom);
  const sinceCounting=value=>{const d=day(value);return Boolean(d&&(!countingFromDay||d>=countingFromDay));};
  const active=(Array.isArray(patients)?patients:[]).filter(patient=>!patient?.archived);
  const names=new Map(active.map(patient=>[personIdOf(patient),patient.name||'Paciente']));
  const rangeFrom=day(from),rangeTo=day(to);
  const inRange=value=>{const d=day(value);if(!d)return false;if(rangeFrom&&d<rangeFrom)return false;if(rangeTo&&d>rangeTo)return false;return true;};
  const originWanted=typeof origin==='string'&&origin.trim()?fold(origin):null;
  const procedureWanted=typeof procedure==='string'&&procedure.trim()?fold(procedure):null;
  const paymentWanted=typeof paymentMethod==='string'&&paymentMethod.trim()?fold(paymentMethod):null;
  // Forma de pagamento da venda: vem dos recebimentos do financeiro
  // (receipt.rootId = item de receita; a linha comercial lista seus
  // itens em financeIds). Sem recebimento, a venda fica "Não informado".
  const methodBySale=new Map();
  for(const receipt of Array.isArray(receipts)?receipts:[]){
   const method=String(receipt.paymentMethod||receipt.payment_method||'').trim()||'Não informado';
   for(const row of Array.isArray(commercialRows)?commercialRows:[])if((row.financeIds||[]).includes(receipt.rootId))methodBySale.set(row.id,method);
  }
  const saleMethod=row=>methodBySale.get(row.id)||'Não informado';
  const sales0=Array.isArray(commercialRows)?commercialRows.filter(row=>moneyOf(row.sale)>0):[];
  const sales=paymentWanted?sales0.filter(row=>fold(saleMethod(row))===paymentWanted):sales0;
  const salesByPerson=new Map();
  for(const row of sales){
   const id=row.personId||row.person_id||null;if(!id)continue;
   const entry=salesByPerson.get(id)||{total:0,purchases:0,name:row.patient||null};
   entry.total+=moneyOf(row.sale);entry.purchases++;if(row.patient)entry.name=row.patient;
   const saleOn=day(row.date);if(saleOn&&(!entry.firstSaleOn||saleOn<entry.firstSaleOn))entry.firstSaleOn=saleOn;
   salesByPerson.set(id,entry);
  }
  const facts0=active.map(patient=>{
   const visits=visitsOf(patient).filter(row=>row.source!=='combo-session');
   const attendedVisits=visits.filter(row=>isAttended(row.status));
   const procedures=proceduresOf(patient);
   const attendedOn=[...attendedVisits.map(row=>row.on),...procedures.map(row=>row.on)].filter(Boolean).sort();
   const firstEventOn=attendedOn[0]||null;
   // Data de cada evento do funil (ver cabeçalho): cadastro no sistema,
   // primeiro agendamento (criação ou data marcada, a que vier antes —
   // lançamento retroativo conta no dia do atendimento, agendamento
   // futuro conta no dia em que foi marcado), primeira consulta
   // realizada, primeiro fechamento (venda, contrato ou procedimento
   // pago, o que tiver data mais antiga) e primeiro retorno (segundo
   // atendimento realizado depois do primeiro).
   const registeredOn=day(patient.created_at||patient.createdAt||patient.registered_on||patient.registeredOn||patient.intake?.registeredOn);
   const bookedOn=[...visits.filter(row=>isBooked(row.status)).map(row=>[row.createdOn,row.on].filter(Boolean).sort()[0]),...procedures.map(row=>row.on)].filter(Boolean).sort();
   const firstBookedOn=bookedOn[0]||null;
   const contracts=contractsOf(patient);
   // Fechamento pela venda registrada; sem venda, pelo contrato; sem
   // contrato, pelo procedimento pago. (Procedimento pago antes da
   // venda registrada não puxa o fechamento para o mês anterior.)
   const contractDates=contracts.map(row=>day(row.data?.contractedOn||row.data?.contracted_on||row.contractedOn||row.contracted_on||row.date)).filter(Boolean).sort();
   const paidProcedureDates=procedures.filter(row=>row.amount>0).map(row=>row.on).filter(Boolean).sort();
   const closedDates=[salesByPerson.get(personIdOf(patient))?.firstSaleOn||contractDates[0]||paidProcedureDates[0]].filter(Boolean);
   const closed=salesByPerson.has(personIdOf(patient))||contracts.length>0||procedures.some(row=>row.amount>0);
   const closedOn=closedDates[0]||null;
   const returnOn=firstEventOn?attendedOn.find(on=>on>firstEventOn)||null:null;
   return {patient,personId:personIdOf(patient),visits,attendedVisits,procedures,firstEventOn,closed,returned:Boolean(returnOn),
    booked:Boolean(firstBookedOn),registeredOn,firstBookedOn,closedOn,returnOn};
  });
  // A origem estreita todas as listas; o período é aplicado por evento
  // em cada número (funil, procedimentos, vendas, origens), nunca como
  // coorte escondida. O filtro de procedimento estreita só as listas de
  // procedimentos (o funil é de pessoas, não de procedimentos).
  const facts=facts0.filter(fact=>!originWanted||fold(fact.patient.intake?.origin||'')===originWanted);
  const monthKeyEarly=typeof month==='string'&&/^\d{4}-\d{2}$/.test(month)?month:null;
  const periodFromRaw=monthKeyEarly?monthKeyEarly+'-01':rangeFrom;
  const periodFrom=countingFromDay&&(!periodFromRaw||periodFromRaw<countingFromDay)?countingFromDay:periodFromRaw;
  const periodTo=monthKeyEarly?(()=>{const [y,m]=monthKeyEarly.split('-').map(Number);return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);})():rangeTo;
  const hasPeriod=Boolean(periodFrom||periodTo);
  const inPeriod=value=>{const d=day(value);if(!d)return false;if(periodFrom&&d<periodFrom)return false;if(periodTo&&d>periodTo)return false;return true;};
  const member=(fact,on)=>({personId:fact.personId,name:fact.patient.name||'Paciente',...(on?{on}:{})});
  // Cada etapa: evento dela no período (ou acumulado, sem período).
  // undated = quem já atingiu a etapa mas sem data confiável para o
  // recorte; accumulated = total da vida toda, para a tela mostrar ao
  // lado quando o período esconde alguém sem data.
  const stageDefs=[
   {id:'contacted',label:'Contatos registrados',basis:'pela data de cadastro no sistema',definition:'Pessoas cadastradas no CRM no período, pela data de cadastro no sistema. Quem não tem data de cadastro não entra no recorte do período.',eventOn:fact=>fact.registeredOn,ever:()=>true},
   {id:'consulted',label:'Viraram consultas',basis:'pelo primeiro agendamento',definition:'Pessoas cujo primeiro agendamento (não cancelado) ou primeiro procedimento caiu no período.',eventOn:fact=>fact.firstBookedOn,ever:fact=>fact.booked},
   {id:'firstConsulted',label:'Primeiras consultas realizadas',basis:'pela primeira consulta realizada',definition:'Pessoas cuja primeira consulta realizada (atendimento ou procedimento) caiu no período.',eventOn:fact=>fact.firstEventOn,ever:fact=>Boolean(fact.firstEventOn)},
   {id:'closed',label:'Fecharam',basis:'pelo primeiro fechamento',definition:'Pessoas cujo primeiro fechamento caiu no período: pela data da venda registrada no financeiro; sem venda, pela data do contrato; sem contrato, pela data do procedimento pago. Contrato sem data não entra no recorte do período.',eventOn:fact=>fact.closedOn,ever:fact=>fact.closed},
   {id:'returned',label:'Retornos',basis:'pelo primeiro retorno',definition:'Pessoas cujo primeiro retorno caiu no período: outro atendimento ou procedimento realizado depois do primeiro.',eventOn:fact=>fact.returnOn,ever:fact=>fact.returned},
  ];
  const stages=stageDefs.map(def=>{
   const members=[],undatedMembers=[];let accumulated=0;
   for(const fact of facts){
    const on=def.eventOn(fact);
    if(countingFromDay?sinceCounting(on):def.ever(fact))accumulated++;
    if(hasPeriod){
     if(on&&inPeriod(on))members.push(member(fact,on));
     else if(!on&&def.ever(fact))undatedMembers.push(member(fact));
    }else if(def.ever(fact))members.push(member(fact,on));
   }
   return {id:def.id,label:def.label,basis:def.basis,definition:def.definition,count:members.length,members,
    undated:hasPeriod?undatedMembers.length:0,undatedMembers:hasPeriod?undatedMembers:[],accumulated};
  });
  stages.forEach((stage,index)=>{stage.rate=index===0?null:stages[index-1].count>0?stage.count/stages[index-1].count:null;});
  const funnel={contacted:stages[0].count,consulted:stages[1].count,firstConsulted:stages[2].count,closed:stages[3].count,returned:stages[4].count};
  const attendedPatients=facts.filter(fact=>fact.procedures.some(row=>!hasPeriod||inPeriod(row.on))).length;
  const activePatients=facts.filter(fact=>fact.patient.category_id==='active'&&(!countingFromDay||[fact.registeredOn,fact.firstBookedOn,fact.firstEventOn,fact.closedOn,fact.returnOn].some(on=>sinceCounting(on))||fact.procedures.some(row=>sinceCounting(row.on))||fact.visits.some(row=>sinceCounting(row.on)))).length;
  const monthKey=typeof month==='string'&&/^\d{4}-\d{2}$/.test(month)?month:null;
  const monthsSet=new Set();
  for(const fact of facts){
   for(const visit of fact.attendedVisits)monthsSet.add(monthOf(visit.on));
   for(const procedure of fact.procedures)monthsSet.add(monthOf(procedure.on));
  }
  for(const row of sales)monthsSet.add(monthOf(row.date));
  const currentMonth=monthOf(today);
  if(currentMonth)monthsSet.add(currentMonth);
  const months=[...monthsSet].filter(Boolean).filter(key=>!countingFromDay||key>=countingFromDay.slice(0,7)).sort().reverse();
  const monthFacts=key=>facts.filter(fact=>monthOf(fact.firstEventOn)===key&&sinceCounting(fact.firstEventOn));
  const monthNumbers=key=>{
   const cohort=monthFacts(key);
   const closedInCohort=fact=>countingFromDay?sinceCounting(fact.closedOn):fact.closed;
   return {key,label:monthLabel(key),
    firstConsultations:cohort.length,
    closed:cohort.filter(closedInCohort).length,
    returned:cohort.filter(fact=>closedInCohort(fact)&&(countingFromDay?sinceCounting(fact.returnOn):fact.returned)).length,
    attendedInMonth:facts.reduce((sum,fact)=>sum+fact.attendedVisits.filter(row=>monthOf(row.on)===key&&sinceCounting(row.on)).length,0),
    proceduresInMonth:facts.reduce((sum,fact)=>sum+fact.procedures.filter(row=>monthOf(row.on)===key&&sinceCounting(row.on)).length,0),
    salesInMonth:sales.filter(row=>monthOf(row.date)===key&&sinceCounting(row.date)).reduce((sum,row)=>sum+moneyOf(row.sale),0)};
  };
  const monthReview=monthKey?{...monthNumbers(monthKey),previous:monthNumbers(prevMonth(monthKey))}:null;
  const inMonth=monthKey;
  const proceduresAll=facts.flatMap(fact=>fact.procedures.map(row=>({...row,personId:fact.personId,patientName:fact.patient.name||'Paciente'})));
  const proceduresForList0=hasPeriod?proceduresAll.filter(row=>inPeriod(row.on)):proceduresAll;
  const proceduresForList=procedureWanted?proceduresForList0.filter(row=>fold(row.key||row.name)===procedureWanted):proceduresForList0;
  const procedureMembers=new Map();
  for(const row of proceduresForList){const key=fold(row.key||row.name),entry=procedureMembers.get(key)||[];if(row.personId&&!entry.some(m=>m.personId===row.personId))entry.push({personId:row.personId,name:row.patientName});procedureMembers.set(key,entry);}
  const topProcedures=groupCount(proceduresForList.map(row=>({label:row.key||row.name})),row=>fold(row.label)).slice(0,10).map(row=>({key:row.label,count:row.count,label:catalogLabel(procedureCatalog,row.label,row.label),members:procedureMembers.get(fold(row.label))||[]}));
  const salesForList0=hasPeriod?sales.filter(row=>inPeriod(row.date)):sales;
  const salesForList=salesForList0;
  const spenders=new Map();
  for(const row of salesForList){
   const id=row.personId||row.person_id||null;if(!id)continue;
   const entry=spenders.get(id)||{total:0,purchases:0,name:row.patient||null};
   entry.total+=moneyOf(row.sale);entry.purchases++;if(row.patient)entry.name=row.patient;
   spenders.set(id,entry);
  }
  const topSpenders=[...spenders.entries()].map(([personId,entry])=>({personId,name:names.get(personId)||entry.name||'Paciente',total:entry.total,purchases:entry.purchases,members:[{personId,name:names.get(personId)||entry.name||'Paciente'}]})).sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name,'pt-BR')).slice(0,10);
  // Origens/cidades do período: pacientes com algum movimento no
  // período (cadastro, agendamento, atendimento, fechamento ou
  // retorno) — a origem é do cadastro, então a base precisa ser dita
  // na tela. Sem período, todas as fichas ativas.
  const originPatients=hasPeriod?facts.filter(fact=>[fact.registeredOn,fact.firstBookedOn,fact.firstEventOn,fact.closedOn,fact.returnOn].some(on=>on&&inPeriod(on))||fact.visits.some(row=>inPeriod(row.on))||fact.procedures.some(row=>inPeriod(row.on))).map(fact=>fact.patient):active;
  const originMembers=new Map(),cityMembers=new Map();
  for(const patient of originPatients){
   const o=String(patient.intake?.origin||'').trim()||'Não informada',c=String(patient.intake?.city||'').trim()||'Não informada',m={personId:personIdOf(patient),name:patient.name||'Paciente'};
   const om=originMembers.get(fold(o))||[];if(!om.some(x=>x.personId===m.personId))om.push(m);originMembers.set(fold(o),om);
   const cm=cityMembers.get(fold(c))||[];if(!cm.some(x=>x.personId===m.personId))cm.push(m);cityMembers.set(fold(c),cm);
  }
  const origins=groupCount(originPatients.map(patient=>({label:String(patient.intake?.origin||'').trim()||'Não informada'})),row=>fold(row.label)).map(row=>({origin:row.label,count:row.count,members:originMembers.get(fold(row.label))||[]}));
  const cities=groupCount(originPatients.map(patient=>({label:String(patient.intake?.city||'').trim()||'Não informada'})),row=>fold(row.label)).map(row=>({city:row.label,count:row.count,members:cityMembers.get(fold(row.label))||[]}));
  // Gestão (mesmas fórmulas de lib/indicator-dictionary.js).
  const registeredOf=p=>day(p.created_at||p.createdAt||p.registered_on||p.registeredOn||p.intake?.registeredOn);
  const lostCount=active.filter(p=>p.category_id==='lost'&&(!countingFromDay||sinceCounting(registeredOf(p)))).length;
  const contactsCount=countingFromDay?active.filter(p=>sinceCounting(registeredOf(p))).length:active.length;
  const closedFacts=facts.filter(fact=>fact.firstEventOn&&fact.closed&&(!countingFromDay||(sinceCounting(fact.closedOn)&&sinceCounting(fact.firstEventOn)))),returnedFacts=closedFacts.filter(fact=>countingFromDay?sinceCounting(fact.returnOn):fact.returned);
  const countedProcedures=fact=>countingFromDay?fact.procedures.filter(row=>sinceCounting(row.on)):fact.procedures;
  const proceduresDone=facts.reduce((sum,fact)=>sum+countedProcedures(fact).length,0);
  const attendedFacts=facts.filter(fact=>countedProcedures(fact).length);
  const executedValue=facts.reduce((sum,fact)=>sum+countedProcedures(fact).reduce((s,row)=>s+moneyOf(row.amount),0),0);
  const salesTotal=sales.filter(row=>!countingFromDay||sinceCounting(row.date)).reduce((sum,row)=>sum+moneyOf(row.sale),0);
  const sentTasks=(Array.isArray(tasks)?tasks:[]).filter(task=>task.status==='sent'&&(task.campaign===true||task.campaign_specific===true)&&(!countingFromDay||sinceCounting(task.sent_on||task.sentOn||task.scheduled_on||task.created_at)));
  const respondedTasks=sentTasks.filter(task=>task.response_on||task.response||task.outcome);
  const clubList=Array.isArray(memberships)?memberships.filter(m=>!m.archived&&m.status!=='cancelled'&&m.status!=='encerrado'):(active.flatMap(p=>p.club_memberships||[]).filter(m=>!m.archived&&m.status!=='cancelled'&&m.status!=='encerrado'));
  const todayKey=day(today)||new Date().toISOString().slice(0,10);
  const renewalSoon=clubList.filter(m=>{const end=day(m.endOn||m.end_on);if(!end)return false;return (Date.parse(end+'T12:00:00Z')-Date.parse(todayKey+'T12:00:00Z'))/86400000<=45;}).length;
  const management={
   retention:{closed:closedFacts.length,returned:returnedFacts.length,rate:closedFacts.length>0?returnedFacts.length/closedFacts.length:null},
   churn:{lost:lostCount,contacts:contactsCount,rate:contactsCount>0?lostCount/contactsCount:null},
   recurrence:{attended:attendedFacts.length,proceduresDone,repeaters:attendedFacts.filter(fact=>countedProcedures(fact).length>1).length,averagePerAttended:attendedFacts.length>0?proceduresDone/attendedFacts.length:null,repeatRate:attendedFacts.length>0?attendedFacts.filter(fact=>countedProcedures(fact).length>1).length/attendedFacts.length:null},
   executedValue:{executed:executedValue,contracted:salesTotal,ratio:salesTotal>0?executedValue/salesTotal:null},
   campaign:{sent:sentTasks.length,responded:respondedTasks.length,responseRate:sentTasks.length>0?respondedTasks.length/sentTasks.length:null,campaignCadences:(Array.isArray(cadences)?cadences:[]).filter(c=>c.payload?.campaign===true).length},
   clubs:{active:clubList.length,renewalSoon},
  };
  // Oportunidades em aberto — potencial, nunca receita (mesma definição
  // de lib/indicator-dictionary.js:buildOpportunities).
  const openBudgets=sales0.filter(row=>moneyOf(row.quoted)>moneyOf(row.sale)&&(!countingFromDay||sinceCounting(row.date))).map(row=>({id:row.id,personId:row.personId||row.person_id||null,patient:row.patient||'Paciente',title:row.title||'Orçamento',quoted:moneyOf(row.quoted),sold:moneyOf(row.sale),open:moneyOf(row.quoted)-moneyOf(row.sale),date:row.date||null}));
  const postponed=facts0.flatMap(fact=>fact.procedures.filter(row=>['postponed','adiado','adiada','reagendar'].includes(fold(row.status))&&(!countingFromDay||sinceCounting(row.on))).map(row=>({personId:fact.personId,patient:fact.patient.name||'Paciente',procedure:row.name||row.key||'Procedimento',on:row.on,amount:moneyOf(row.amount)})));
  const upcomingMaintenance=(Array.isArray(tasks)?tasks:[]).filter(task=>task.status==='pending'&&(task.maintenance===true||task.step_key==='maintenance')&&(!countingFromDay||!day(task.scheduled_on)||day(task.scheduled_on)>=countingFromDay)).map(task=>({personId:task.person_id,patient:task.patient_name||'Paciente',on:task.scheduled_on||null,reason:task.reason||task.procedure_name||'Manutenção prevista'}));
  const opportunities={openBudgets,postponed,upcomingMaintenance,total:openBudgets.reduce((sum,row)=>sum+row.open,0)+postponed.reduce((sum,row)=>sum+row.amount,0),note:'Oportunidade não é receita: orçamentos em aberto, procedimentos adiados e manutenções previstas não somam ao faturamento nem ao recebido.'};
  // Série mensal (vendas e recebido por mês) e distribuição por forma
  // de pagamento, para os gráficos. O recebido vem dos receipts do
  // financeiro; as vendas, das mesmas linhas comerciais do financeiro.
  // inPeriod (acima) já cobre mês e intervalo livre para os gráficos.
  const seriesMap=new Map();
  const bumpSeries=(key,kind,value)=>{const entry=seriesMap.get(key)||{month:key,sales:0,received:0};entry[kind]+=moneyOf(value);seriesMap.set(key,entry);};
  // A série de 6 meses do gráfico precisa dos meses anteriores ao mês
  // escolhido, então ela ignora o recorte de mês e respeita só o
  // intervalo livre (semana/ano/personalizado).
  for(const row of sales0)if(day(row.date)&&sinceCounting(row.date)&&(inMonth||inRange(row.date)))bumpSeries(day(row.date).slice(0,7),'sales',row.sale);
  for(const receipt of Array.isArray(receipts)?receipts:[])if(receipt.receivedOn&&day(receipt.receivedOn)&&sinceCounting(receipt.receivedOn)&&(inMonth||inRange(receipt.receivedOn)))bumpSeries(day(receipt.receivedOn).slice(0,7),'received',receipt.net);
  const monthlySeries=[...seriesMap.values()].sort((a,b)=>a.month.localeCompare(b.month)).slice(-12);
  const paymentGroups=new Map();
  for(const receipt of Array.isArray(receipts)?receipts:[]){if(!inPeriod(receipt.receivedOn))continue;const label=String(receipt.paymentMethod||receipt.payment_method||'').trim()||'Não informado',entry=paymentGroups.get(label)||{label,count:0,total:0};entry.count++;entry.total+=moneyOf(receipt.net);paymentGroups.set(label,entry);}
  const distributions={paymentMethods:[...paymentGroups.values()].sort((a,b)=>b.total-a.total)};
  const availableFilters={procedures:[...new Set(proceduresAll.map(row=>catalogLabel(procedureCatalog,row.key||row.name,row.key||row.name)))].sort((a,b)=>a.localeCompare(b,'pt-BR')),origins:[...new Set(active.map(p=>String(p.intake?.origin||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR')),paymentMethods:[...new Set((Array.isArray(receipts)?receipts:[]).map(receipt=>String(receipt.paymentMethod||receipt.payment_method||'').trim()||'Não informado'))].sort((a,b)=>a.localeCompare(b,'pt-BR'))};
  return {totals:{contacts:funnel.contacted,attendedPatients,activePatients},period:{from:periodFrom,to:periodTo,hasPeriod,countingFrom:countingFromDay},stages,topProcedures,topSpenders,origins,cities,months,month:monthReview,management,opportunities,monthlySeries,distributions,filters:{from:rangeFrom,to:rangeTo,countingFrom:countingFromDay,procedure:procedureWanted?procedure:null,origin:originWanted?origin:null,paymentMethod:paymentWanted?paymentMethod:null},availableFilters};
 }
 return {buildClinicMetrics};
})();
