/* Frente C (2026-12-08) — Rota de IA analítica e dicionário de indicadores.
   GET analytics-dictionary: devolve o dicionário único (definições).
   POST analytics-ask: responde uma pergunta sobre os indicadores já
   calculados no servidor, com tabelas e origem de cada número.
   Restrita a usuários logados com permissão de leitura (o roteador em
   api/data.js chama esta rota antes da exigência genérica de escrita
   para POST, justamente para o perfil viewer poder perguntar).
   Nenhum dado vai a provedor externo: a resposta é regrada sobre os
   números calculados aqui (lib/indicator-dictionary.js). A IA de
   mensagens (lib/relationship-ai.js) não é usada nem alterada por esta
   rota. Toda pergunta é registrada na auditoria de acessos. */
import {buildFinanceState} from './finance-engine.js';
import {readFinance} from './finance-repository.js';
import {readRelationship} from './relationship-repository.js';
import {financeCommercialRows,projectFinancialItems} from './integration.js';
import {INDICATOR_DICTIONARY,answerAnalyticsQuestion,buildManagementIndicators,buildMonthlySeries,buildOpportunities,unifiedReceived,unifiedSales} from './indicator-dictionary.js';
import {assertPermission,recordAccessEvent} from './access.js';

const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};

export async function analyticsRoute(db,action,request,session){
 assertPermission(session,'read');
 if(action==='analytics-dictionary'){
  if(request.method!=='GET')fail('Método não permitido.',405);
  return {dictionary:INDICATOR_DICTIONARY};
 }
 if(action!=='analytics-ask')return null;
 if(request.method!=='POST')fail('Método não permitido.',405);
 const body=await request.json().catch(()=>null);
 const question=typeof body?.question==='string'?body.question.trim():'';
 const from=typeof body?.from==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(body.from)?body.from:null;
 const to=typeof body?.to==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(body.to)?body.to:null;
 if(!question)fail('Escreva a pergunta sobre os dados da clínica.');
 if(from&&to&&from>to)fail('A data inicial precisa ser anterior à data final.');
 const today=new Date().toISOString().slice(0,10);
 const [financeItems,relationship]=await Promise.all([readFinance(db,{}),readRelationship(db)]);
 const patients=relationship.patients||[];
 const entries=relationship._data?.chartActivities||[];
 const contracts=entries.filter(row=>row.kind==='contract');
 const projected=projectFinancialItems(financeItems,{patients,procedures:relationship._data?.procedures||[],contracts,contextEntries:entries});
 const commercialRows=financeCommercialRows(projected,{entries,contracts,quotes:relationship._data?.quotes||[],patients,today});
 const financeState=buildFinanceState(projected,{}, {today,commercialRows});
 const receipts=financeState.receipts||[];
 const tasks=relationship.tasks||[];
 const cadences=relationship.cadences||[];
 const memberships=patients.flatMap(patient=>patient.club_memberships||[]);
 const sales=unifiedSales(commercialRows,{from,to});
 const received=unifiedReceived(receipts,{from,to});
 const management=buildManagementIndicators({patients,commercialRows,tasks,cadences,memberships,today});
 const opportunities=buildOpportunities({commercialRows,patients,tasks,today});
 const ticket=sales.count>0?sales.total/sales.count:null;
 const monthLabel=from&&to?`de ${from} a ${to}`:'no período analisado';
 const result=answerAnalyticsQuestion(question,{indicators:{sales,received,management,opportunities,ticket},monthLabel});
 await recordAccessEvent(db,session,'analytics-ask',{question:question.slice(0,200),ok:result.ok,from,to});
 if(!result.ok)return {...result,asked:question};
 return {...result,asked:question,period:{from,to},monthlySeries:buildMonthlySeries({commercialRows,receipts})};
}
