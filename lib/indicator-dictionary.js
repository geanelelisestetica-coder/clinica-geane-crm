/* Frente C (2026-12-08) — Dicionário único de indicadores do CRM.
   Pré-requisito de todos os dashboards novos: antes existiam dois
   motores com definições divergentes — o financeiro no servidor
   (lib/finance-engine.js, via finance-repository.js) e as métricas no
   navegador (public/clinic-metrics.js, buildClinicMetrics). Este módulo
   é a fonte única das definições: cada indicador tem id, rótulo,
   definição em português, origem (o sistema que o calcula) e a fórmula.
   O navegador continua calculando a exibição sobre os mesmos payloads,
   mas as definições e os números de vendas/recebido vêm do financeiro;
   a rota lib/analytics-route.js expõe o dicionário e responde perguntas
   sobre os dados já calculados, sem enviar nada a provedor externo.
   Nenhuma regra de negócio existente é alterada aqui. */
export const INDICATOR_DICTIONARY=[
 {id:'vendas',label:'Vendas',unit:'BRL',source:'financeiro',definition:'Soma do campo sale das linhas comerciais (commercialRows) do período. Uma linha comercial é um orçamento, contrato ou procedimento vendido; o valor é o contratado, não o recebido.',formula:'sum(commercialRows.sale) no período'},
 {id:'recebido',label:'Recebido líquido',unit:'BRL',source:'financeiro',definition:'Entradas confirmadas no caixa (recebimentos com receivedOn) menos taxas, no período. É o único número que mexe no caixa.',formula:'sum(receipts.received.net) no período'},
 {id:'fecharam',label:'Fecharam',unit:'pessoas',source:'metricas',definition:'Das primeiras consultas realizadas, quantas viraram venda: contrato, procedimento pago ou venda registrada no financeiro (mesma venda de "vendas", contada por pessoa).',formula:'count(primeira consulta com contrato OU procedimento pago OU sale>0)'},
 {id:'primeiras-consultas',label:'Primeiras consultas realizadas',unit:'pessoas',source:'metricas',definition:'Contatos com ao menos um atendimento realizado. A primeira consulta é o primeiro atendimento realizado de cada paciente.',formula:'count(pessoas com primeiro atendimento no período)'},
 {id:'retornos',label:'Retornos',unit:'pessoas',source:'metricas',definition:'Das que fecharam, quantas voltaram: outro procedimento ou outro atendimento realizado depois do primeiro.',formula:'count(fechadas com evento após a primeira consulta)'},
 {id:'retencao',label:'Retenção',unit:'percentual',source:'metricas',definition:'Das pacientes que fecharam, quantas voltaram (retornos / fecharam).',formula:'retornos / fecharam'},
 {id:'churn',label:'Churn (perda)',unit:'percentual',source:'metricas',definition:'Contatos marcados como Perdido sobre todos os contatos registrados. Não é cancelamento de procedimento.',formula:'count(categoria Perdido) / contatos'},
 {id:'recorrencia',label:'Recorrência de pacientes',unit:'procedimentos por paciente',source:'metricas',definition:'Média de procedimentos realizados por paciente atendida e quantas fizeram mais de um procedimento.',formula:'procedimentos realizados / pacientes atendidas; repetidoras / atendidas'},
 {id:'valor-executado',label:'Valor executado',unit:'BRL',source:'metricas+financeiro',definition:'Soma dos valores dos procedimentos já realizados (amount do procedimento) comparada ao valor contratado (vendas). Mostra quanto do que foi vendido já virou atendimento.',formula:'sum(procedimentos realizados.amount) vs sum(vendas)'},
 {id:'oportunidades',label:'Oportunidades em aberto',unit:'BRL',source:'financeiro+metricas',definition:'Orçamentos em aberto + procedimentos adiados + manutenções previstas. É potencial, não receita: nunca soma ao faturamento nem ao recebido.',formula:'sum(orçamentos abertos quoted-sale) + adiados + manutenções previstas'},
 {id:'taxa-resposta-campanha',label:'Taxa de resposta de campanhas',unit:'percentual',source:'relacionamento',definition:'Das mensagens de campanha enviadas com acompanhamento, quantas tiveram resposta registrada.',formula:'respostas / mensagens de campanha enviadas'},
 {id:'clubes',label:'Clubes ativos',unit:'pessoas',source:'clubes',definition:'Pacientes com plano anual ativo (Clube do Botox ou Clube Pele em Dia) e quantas têm renovação pendente (45 dias ou menos).',formula:'count(memberships ativas); renovações = vencimento em <=45 dias'},
 {id:'ticket-medio',label:'Ticket médio',unit:'BRL',source:'financeiro',definition:'Vendas do período divididas pelo número de linhas comerciais vendidas.',formula:'vendas / linhas comerciais com sale>0'},
 {id:'conversao',label:'Aproveitamento (orçado → fechado)',unit:'percentual',source:'financeiro',definition:'Linhas comerciais com venda sobre linhas comerciais apresentadas no período.',formula:'closedRows / quotedRows'},
];
export const indicatorById=id=>INDICATOR_DICTIONARY.find(row=>row.id===id)||null;

const money=value=>{const n=Number(value);return Number.isFinite(n)?n:0;};
const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(0,10):null;
const fold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const inPeriod=(value,from,to)=>{const d=day(value);if(!d)return false;if(from&&d<from)return false;if(to&&d>to)return false;return true;};
const personIdOf=patient=>patient?.person_id||patient?.id||null;
const isDead=status=>['cancelled','cancelado','cancelada','superseded','estornado'].includes(fold(status));

/* Vendas unificadas: o número que o financeiro e as métricas exibem é o
   mesmo — soma de commercialRows.sale. Antes, "vendas" no financeiro
   contava linhas de receita e "fecharam" nas métricas contava
   contrato/procedimento/venda; agora "vendas" é valor (financeiro) e
   "fecharam" é pessoas (métricas), ambos derivados da mesma venda. */
export function unifiedSales(commercialRows=[],{from=null,to=null}={}){
 const rows=(Array.isArray(commercialRows)?commercialRows:[]).filter(row=>money(row.sale)>0&&inPeriod(row.date,from,to));
 return {total:rows.reduce((sum,row)=>sum+money(row.sale),0),count:rows.length,rows};
}
export function unifiedReceived(receipts=[],{from=null,to=null}={}){
 const rows=(Array.isArray(receipts)?receipts:[]).filter(row=>row.receivedOn&&inPeriod(row.receivedOn,from,to));
 return {total:rows.reduce((sum,row)=>sum+money(row.net),0),count:rows.length};
}

/* Oportunidades: potencial em aberto, separado da receita efetiva.
   Orçamentos em aberto = quoted - sale das linhas comerciais; adiados =
   procedimentos com status adiado/postponed; manutenções previstas =
   tarefas de manutenção pendentes. Nada disso entra em vendas/recebido. */
export function buildOpportunities({commercialRows=[],patients=[],tasks=[],today=null}={}){
 const openBudgets=(Array.isArray(commercialRows)?commercialRows:[]).filter(row=>money(row.quoted)>money(row.sale)).map(row=>({id:row.id,personId:row.personId||row.person_id||null,patient:row.patient||'Paciente',title:row.title||'Orçamento',quoted:money(row.quoted),sold:money(row.sale),open:money(row.quoted)-money(row.sale),date:row.date||null}));
 const postponed=(Array.isArray(patients)?patients:[]).flatMap(patient=>(Array.isArray(patient.procedures)?patient.procedures:[]).filter(row=>['postponed','adiado','adiada','reagendar'].includes(fold(row.status))).map(row=>({personId:personIdOf(patient),patient:patient.name||'Paciente',procedure:row.procedure_name||row.name||row.procedure_key||'Procedimento',on:day(row.performed_on||row.on),amount:money(row.amount)})));
 const upcomingMaintenance=(Array.isArray(tasks)?tasks:[]).filter(task=>task.status==='pending'&&(task.maintenance===true||task.step_key==='maintenance')).map(task=>({personId:task.person_id,patient:task.patient_name||'Paciente',on:task.scheduled_on||null,reason:task.reason||task.procedure_name||'Manutenção prevista'}));
 const total=openBudgets.reduce((sum,row)=>sum+row.open,0)+postponed.reduce((sum,row)=>sum+row.amount,0);
 return {openBudgets,postponed,upcomingMaintenance,total,note:'Oportunidade não é receita: orçamentos em aberto, procedimentos adiados e manutenções previstas não somam ao faturamento nem ao recebido.'};
}

/* Indicadores de gestão que faltavam. Retenção/churn/recorrência e valor
   executado usam os mesmos fatos de buildClinicMetrics; clubes e
   campanhas usam os dados que o relacionamento já carrega. */
export function buildManagementIndicators({patients=[],commercialRows=[],tasks=[],cadences=[],memberships=[],month=null,today=null}={}){
 const active=(Array.isArray(patients)?patients:[]).filter(p=>!p?.archived);
 const salesByPerson=new Map();
 for(const row of Array.isArray(commercialRows)?commercialRows:[])if(money(row.sale)>0){const id=row.personId||row.person_id||null;if(id)salesByPerson.set(id,(salesByPerson.get(id)||0)+money(row.sale));}
 let firstConsulted=0,closed=0,returned=0,proceduresDone=0,attended=0,repeaters=0,executedValue=0,lost=0;
 for(const patient of active){
  if(patient.category_id==='lost')lost++;
  const visits=(Array.isArray(patient.appointments)?patient.appointments:[]).filter(row=>day(row.scheduled_on||row.appointment_on||row.on)&&['completed','attended'].includes(fold(row.status)));
  const procedures=(Array.isArray(patient.procedures)?patient.procedures:[]).filter(row=>day(row.performed_on||row.on)&&!isDead(row.status));
  const first=[...visits.map(row=>day(row.scheduled_on||row.appointment_on||row.on)),...procedures.map(row=>day(row.performed_on||row.on))].filter(Boolean).sort()[0]||null;
  const isClosed=salesByPerson.has(personIdOf(patient))||(Array.isArray(patient.contracts)?patient.contracts:[]).some(row=>!row.archived&&!isDead(row.data?.status||row.status)&&(row.data?.terms?.type||row.terms?.type)!=='other')||procedures.some(row=>money(row.amount)>0);
  if(!first)continue;
  firstConsulted++;
  if(isClosed)closed++;
  const hasReturn=procedures.some(row=>day(row.performed_on||row.on)>first)||visits.some(row=>day(row.scheduled_on||row.appointment_on||row.on)>first);
  if(isClosed&&hasReturn)returned++;
  if(procedures.length){attended++;proceduresDone+=procedures.length;if(procedures.length>1)repeaters++;executedValue+=procedures.reduce((sum,row)=>sum+money(row.amount),0);}
 }
 const sent=(Array.isArray(tasks)?tasks:[]).filter(task=>task.status==='sent'&&task.campaign===true||task.status==='sent'&&task.campaign_specific===true);
 const responded=sent.filter(task=>task.response_on||task.response||task.outcome);
 const campaignSent=(Array.isArray(cadences)?cadences:[]).filter(c=>c.payload?.campaign===true).length;
 const clubs=Array.isArray(memberships)?memberships.filter(m=>!m.archived&&m.status!=='cancelled'):[];
 const renewalSoon=clubs.filter(m=>{if(!m.endOn&&!m.end_on)return false;const end=day(m.endOn||m.end_on),now=day(today)||new Date().toISOString().slice(0,10);if(!end)return false;return (Date.parse(end+'T12:00:00Z')-Date.parse(now+'T12:00:00Z'))/86400000<=45;}).length;
 const salesTotal=unifiedSales(commercialRows).total;
 return {
  retention:{closed,returned,rate:closed>0?returned/closed:null,definition:indicatorById('retencao').definition},
  churn:{lost,contacts:active.length,rate:active.length>0?lost/active.length:null,definition:indicatorById('churn').definition},
  recurrence:{attended,proceduresDone,repeaters,averagePerAttended:attended>0?proceduresDone/attended:null,repeatRate:attended>0?repeaters/attended:null,definition:indicatorById('recorrencia').definition},
  executedValue:{executed:executedValue,contracted:salesTotal,ratio:salesTotal>0?executedValue/salesTotal:null,definition:indicatorById('valor-executado').definition},
  campaign:{sent:sent.length,campaignCadences:campaignSent,responded:responded.length,responseRate:sent.length>0?responded.length/sent.length:null,definition:indicatorById('taxa-resposta-campanha').definition},
  clubs:{active:clubs.length,renewalSoon,definition:indicatorById('clubes').definition},
 };
}

/* Série mensal para o gráfico de evolução: vendas e recebido por mês,
   calculados das mesmas linhas comerciais e recebimentos do financeiro. */
export function buildMonthlySeries({commercialRows=[],receipts=[],months=12}={}){
 const byMonth=new Map();
 const bump=(key,kind,value)=>{const entry=byMonth.get(key)||{month:key,sales:0,received:0};entry[kind]+=money(value);byMonth.set(key,entry);};
 for(const row of Array.isArray(commercialRows)?commercialRows:[])if(money(row.sale)>0&&day(row.date))bump(day(row.date).slice(0,7),'sales',row.sale);
 for(const row of Array.isArray(receipts)?receipts:[])if(row.receivedOn&&day(row.receivedOn))bump(day(row.receivedOn).slice(0,7),'received',row.net);
 return [...byMonth.values()].sort((a,b)=>a.month.localeCompare(b.month)).slice(-months);
}

/* IA analítica local: responde perguntas sobre os indicadores já
   calculados, citando a origem de cada número. Não há chamada a provedor
   externo e nenhum dado sai do servidor: a "IA" aqui é uma resposta
   regrada sobre as tabelas calculadas nesta mesma requisição. Perguntas
   fora do dicionário são recusadas com a lista do que pode ser perguntado.
   A IA de mensagens (lib/relationship-ai.js) não é tocada: ela continua
   escolhendo abertura/fechamento sem receber dados reais. */
export function answerAnalyticsQuestion(question,context={}){
 const q=fold(question||'');
 if(q.length<3||q.length>500)return {ok:false,error:'Pergunte em poucas palavras, por exemplo: "quanto vendemos este mês?" ou "qual a retenção?".'};
 const {indicators={},dictionary=INDICATOR_DICTIONARY,monthLabel='o período'}=context;
 const moneyFmt=value=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(value)||0);
 const pct=value=>value===null||value===undefined?'sem dados suficientes':new Intl.NumberFormat('pt-BR',{style:'percent',maximumFractionDigits:0}).format(value);
 const rules=[
  {match:['vend','faturamento','faturamos'],answer:()=>`Vendas em ${monthLabel}: ${moneyFmt(indicators.sales?.total)} em ${indicators.sales?.count??0} ${indicators.sales?.count===1?'venda':'vendas'}.`,sources:['vendas'],table:indicators.sales?.rows?.slice(0,10).map(row=>({Paciente:row.patient,'Valor vendido':moneyFmt(row.sale),Data:row.date||'—'}))||[]},
  {match:['receb','caixa','recebido'],answer:()=>`Recebido líquido em ${monthLabel}: ${moneyFmt(indicators.received?.total)} em ${indicators.received?.count??0} ${indicators.received?.count===1?'entrada':'entradas'} confirmadas.`,sources:['recebido'],table:[]},
  {match:['retenc','voltaram','retorno'],answer:()=>`Retenção: ${pct(indicators.management?.retention?.rate)} — ${indicators.management?.retention?.returned??0} de ${indicators.management?.retention?.closed??0} pacientes que fecharam voltaram.`,sources:['retencao'],table:[]},
  {match:['churn','perdemos','perdidos','perdidas'],answer:()=>`Churn: ${pct(indicators.management?.churn?.rate)} — ${indicators.management?.churn?.lost??0} contatos Perdidos de ${indicators.management?.churn?.contacts??0} registrados.`,sources:['churn'],table:[]},
  {match:['oportunidade','em aberto','orcamento','orçamento'],answer:()=>`Oportunidades em aberto: ${moneyFmt(indicators.opportunities?.total)} — ${indicators.opportunities?.openBudgets?.length??0} orçamentos em aberto, ${indicators.opportunities?.postponed?.length??0} procedimentos adiados e ${indicators.opportunities?.upcomingMaintenance?.length??0} manutenções previstas. Isso não é receita.`,sources:['oportunidades'],table:(indicators.opportunities?.openBudgets||[]).slice(0,10).map(row=>({Paciente:row.patient,Orçamento:row.title,'Em aberto':moneyFmt(row.open)}))},
  {match:['executado','executou','realizado'],answer:()=>`Valor executado: ${moneyFmt(indicators.management?.executedValue?.executed)} de ${moneyFmt(indicators.management?.executedValue?.contracted)} contratados (${pct(indicators.management?.executedValue?.ratio)} executado).`,sources:['valor-executado'],table:[]},
  {match:['campanha','resposta'],answer:()=>`Taxa de resposta de campanhas: ${pct(indicators.management?.campaign?.responseRate)} — ${indicators.management?.campaign?.responded??0} respostas em ${indicators.management?.campaign?.sent??0} mensagens de campanha enviadas.`,sources:['taxa-resposta-campanha'],table:[]},
  {match:['clube','botox'],answer:()=>`Clubes ativos: ${indicators.management?.clubs?.active??0}, com ${indicators.management?.clubs?.renewalSoon??0} renovações pendentes (vencimento em até 45 dias).`,sources:['clubes'],table:[]},
  {match:['ticket'],answer:()=>`Ticket médio: ${moneyFmt(indicators.ticket)} (vendas / linhas vendidas).`,sources:['ticket-medio'],table:[]},
  {match:['fecharam','fechamento','converter'],answer:()=>`${indicators.management?.retention?.closed??0} pacientes fecharam no período analisado.`,sources:['fecharam'],table:[]},
 ];
 for(const rule of rules)if(rule.match.some(word=>q.includes(word))){
  const sources=rule.sources.map(id=>{const def=dictionary.find(d=>d.id===id);return def?{id:def.id,label:def.label,definition:def.definition,source:def.source}:null;}).filter(Boolean);
  return {ok:true,answer:rule.answer(),sources,table:rule.table||[]};
 }
 return {ok:false,error:'Não sei responder isso com os indicadores disponíveis. Posso responder sobre: vendas, recebido, retenção, churn, oportunidades, valor executado, campanhas, clubes, ticket médio e fechamento.'};
}
