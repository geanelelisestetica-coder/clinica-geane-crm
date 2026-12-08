/* Métricas da clínica: funil, procedimentos, pacientes e origens.
   Cálculo puro sobre os dados que o relacionamento e o financeiro já
   carregam. Nenhuma pergunta nova entra no atendimento: a origem e a
   cidade vêm do cadastro (Nova paciente), a consulta e o retorno vêm dos
   agendamentos, o fechamento vem das vendas e os procedimentos mais feitos
   vêm dos procedimentos realizados.
   Sem mês, tudo é acumulado. Com mês ('AAAA-MM'), as listas passam a ser
   do mês e surge a revisão do mês: a coorte das primeiras consultas do
   mês (quantas fecharam e quantas voltaram) e a comparação com o mês
   anterior, para a revisão de fim de mês. */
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
 const visitsOf=patient=>(Array.isArray(patient?.appointments)?patient.appointments:[]).map(row=>({on:day(row.scheduled_on||row.appointment_on||row.on),status:row.status||'scheduled',source:row.source||row.kind||null})).filter(row=>row.on);
 const proceduresOf=patient=>(Array.isArray(patient?.procedures)?patient.procedures:[]).map(row=>({on:day(row.performed_on||row.on),key:row.procedure_key||row.procedureKey||row.kind||row.name||'',name:row.procedure_name||row.name||row.title||'',status:row.status||'',amount:moneyOf(row.amount)})).filter(row=>row.on&&!isDeadProcedure(row.status));
 const contractsOf=patient=>(Array.isArray(patient?.contracts)?patient.contracts:[]).filter(row=>!row.archived&&!isDeadProcedure(row.data?.status||row.status));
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
 function buildClinicMetrics({patients=[],commercialRows=[],procedureCatalog=[],month=null,today=null}={}){
  const active=(Array.isArray(patients)?patients:[]).filter(patient=>!patient?.archived);
  const names=new Map(active.map(patient=>[personIdOf(patient),patient.name||'Paciente']));
  const sales=Array.isArray(commercialRows)?commercialRows.filter(row=>moneyOf(row.sale)>0):[];
  const salesByPerson=new Map();
  for(const row of sales){
   const id=row.personId||row.person_id||null;if(!id)continue;
   const entry=salesByPerson.get(id)||{total:0,purchases:0,name:row.patient||null};
   entry.total+=moneyOf(row.sale);entry.purchases++;if(row.patient)entry.name=row.patient;
   salesByPerson.set(id,entry);
  }
  const facts=active.map(patient=>{
   const visits=visitsOf(patient).filter(row=>row.source!=='combo-session');
   const attendedVisits=visits.filter(row=>isAttended(row.status));
   const procedures=proceduresOf(patient);
   const firstEventOn=[...attendedVisits.map(row=>row.on),...procedures.map(row=>row.on)].filter(Boolean).sort()[0]||null;
   const closed=salesByPerson.has(personIdOf(patient))||contractsOf(patient).length>0||procedures.some(row=>row.amount>0);
   let returned=false;
   if(firstEventOn)returned=procedures.some(row=>row.on>firstEventOn)||attendedVisits.some(row=>row.on>firstEventOn);
   else returned=procedures.length+attendedVisits.length>=2;
   return {patient,personId:personIdOf(patient),visits,attendedVisits,procedures,firstEventOn,closed,returned,
    booked:visits.some(row=>isBooked(row.status))||procedures.length>0};
  });
  const funnel={contacted:0,consulted:0,firstConsulted:0,closed:0,returned:0};
  let attendedPatients=0,activePatients=0;
  for(const fact of facts){
   funnel.contacted++;
   if(fact.patient.category_id==='active')activePatients++;
   if(fact.procedures.length)attendedPatients++;
   if(fact.booked)funnel.consulted++;
   if(fact.firstEventOn)funnel.firstConsulted++;
   if(fact.firstEventOn&&fact.closed)funnel.closed++;
   if(fact.firstEventOn&&fact.closed&&fact.returned)funnel.returned++;
  }
  const stages=[
   {id:'contacted',label:'Contatos registrados',count:funnel.contacted,definition:'Pessoas cadastradas no CRM, com ou sem atendimento.'},
   {id:'consulted',label:'Viraram consultas',count:funnel.consulted,definition:'Contatos com pelo menos um agendamento marcado (não cancelado) ou um procedimento já realizado.'},
   {id:'firstConsulted',label:'Primeiras consultas realizadas',count:funnel.firstConsulted,definition:'Contatos com pelo menos um atendimento realizado. A primeira consulta é o primeiro atendimento realizado de cada paciente.'},
   {id:'closed',label:'Fecharam',count:funnel.closed,definition:'Das primeiras consultas realizadas, quantas viraram venda: contrato, procedimento pago ou venda registrada no financeiro.'},
   {id:'returned',label:'Retornos',count:funnel.returned,definition:'Das que fecharam, quantas voltaram: outro procedimento ou outro atendimento realizado depois do primeiro.'},
  ];
  stages.forEach((stage,index)=>{stage.rate=index===0?null:stages[index-1].count>0?stage.count/stages[index-1].count:null;});
  const monthKey=typeof month==='string'&&/^\d{4}-\d{2}$/.test(month)?month:null;
  const monthsSet=new Set();
  for(const fact of facts){
   for(const visit of fact.attendedVisits)monthsSet.add(monthOf(visit.on));
   for(const procedure of fact.procedures)monthsSet.add(monthOf(procedure.on));
  }
  for(const row of sales)monthsSet.add(monthOf(row.date));
  const currentMonth=monthOf(today);
  if(currentMonth)monthsSet.add(currentMonth);
  const months=[...monthsSet].filter(Boolean).sort().reverse();
  const monthFacts=key=>facts.filter(fact=>monthOf(fact.firstEventOn)===key);
  const monthNumbers=key=>{
   const cohort=monthFacts(key);
   return {key,label:monthLabel(key),
    firstConsultations:cohort.length,
    closed:cohort.filter(fact=>fact.closed).length,
    returned:cohort.filter(fact=>fact.closed&&fact.returned).length,
    attendedInMonth:facts.reduce((sum,fact)=>sum+fact.attendedVisits.filter(row=>monthOf(row.on)===key).length,0),
    proceduresInMonth:facts.reduce((sum,fact)=>sum+fact.procedures.filter(row=>monthOf(row.on)===key).length,0),
    salesInMonth:sales.filter(row=>monthOf(row.date)===key).reduce((sum,row)=>sum+moneyOf(row.sale),0)};
  };
  const monthReview=monthKey?{...monthNumbers(monthKey),previous:monthNumbers(prevMonth(monthKey))}:null;
  const inMonth=monthKey;
  const proceduresForList=inMonth?facts.flatMap(fact=>fact.procedures.filter(row=>monthOf(row.on)===monthKey).map(row=>({...row,personId:fact.personId}))):facts.flatMap(fact=>fact.procedures.map(row=>({...row,personId:fact.personId})));
  const topProcedures=groupCount(proceduresForList.map(row=>({label:row.key||row.name})),row=>fold(row.label)).slice(0,10).map(row=>({key:row.label,count:row.count,label:catalogLabel(procedureCatalog,row.label,row.label)}));
  const salesForList=inMonth?sales.filter(row=>monthOf(row.date)===monthKey):sales;
  const spenders=new Map();
  for(const row of salesForList){
   const id=row.personId||row.person_id||null;if(!id)continue;
   const entry=spenders.get(id)||{total:0,purchases:0,name:row.patient||null};
   entry.total+=moneyOf(row.sale);entry.purchases++;if(row.patient)entry.name=row.patient;
   spenders.set(id,entry);
  }
  const topSpenders=[...spenders.entries()].map(([personId,entry])=>({personId,name:names.get(personId)||entry.name||'Paciente',total:entry.total,purchases:entry.purchases})).sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name,'pt-BR')).slice(0,10);
  const originPatients=inMonth?monthFacts(monthKey).map(fact=>fact.patient):active;
  const origins=groupCount(originPatients.map(patient=>({label:String(patient.intake?.origin||'').trim()||'Não informada'})),row=>fold(row.label)).map(row=>({origin:row.label,count:row.count}));
  const cities=groupCount(originPatients.map(patient=>({label:String(patient.intake?.city||'').trim()||'Não informada'})),row=>fold(row.label)).map(row=>({city:row.label,count:row.count}));
  return {totals:{contacts:funnel.contacted,attendedPatients,activePatients},stages,topProcedures,topSpenders,origins,cities,months,month:monthReview};
 }
 return {buildClinicMetrics};
})();
