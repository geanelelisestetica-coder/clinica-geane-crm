// Administrative suggestions only. Notes are evidence, never executable instructions.
//
// M12 — COMO AS PRIORIDADES FUNCIONAM (escala 0–180; maior = mais urgente).
// A ordem das regras abaixo importa: a PRIMEIRA que casa vence (return
// imediato) — por isso as pausas/restrições vêm antes de qualquer sugestão
// de contato. Dentro de effectiveAction (no fim do arquivo), uma ação manual
// adotada ganha 180 se vencida e 150 se for hoje, acima de qualquer sugestão.
//   0–10   esperar: preferência de contato (0), paciente vai procurar (5),
//          falta de interesse (5), pausa financeira (10).
//   45–60  rotina sem urgência: período futuro anotado (45), agendamento
//          futuro (50), revisão genérica (60), manutenção (70).
//   80–95  contato normal: iniciar conversa (85), ação futura (85),
//          orçamento parcial (90), conversa em andamento (90),
//          tratamento em aberto (95), período atual (95).
//   100–120  conferir antes de abordar: evolução registrada (100),
//          agendamento mencionado (105), data de hoje (110), período
//          passado ou data passada (115–120), data incompleta (120).
//   135–140  dado do cadastro antes do contato: data de último contato
//          fora do padrão (135), telefone ausente/inválido (140).
//   150/180  só para ações manuais adotadas (effectiveAction): hoje (150),
//          vencida (180).
// Cada sugestão traz `reason` (por que) e `evidence` (trecho da anotação,
// até 240 caracteres ao redor do trecho que casou, via excerpt()) — os dois
// são a explicação exibível da sugestão; nunca mostre só a prioridade.
export const SUGGESTION_VERSION='2026-10-24.1';
const fold=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const months=['janeiro','fevereiro','marco','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const monthLabels=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
export function clinicToday(now=new Date()){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);return ['year','month','day'].map(type=>parts.find(p=>p.type===type).value).join('-');}
function iso(year,month,day){const value=`${String(year).padStart(4,'0')}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;const parsed=new Date(value+'T12:00:00Z');return year>=1&&!Number.isNaN(+parsed)&&parsed.toISOString().slice(0,10)===value?value:null;}
const displayDate=value=>value.split('-').reverse().join('/');
function sourceDate(raw){const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw||'');return m?iso(+m[3],+m[2],+m[1]):null;}
function excerpt(raw,index=0){const start=Math.max(0,index-35),end=Math.min(raw.length,start+240);return (start?'…':'')+raw.slice(start,end).trim()+(end<raw.length?'…':'');}
function explicitMonth(note,lastContact,today){
 const pattern=new RegExp('(?:entrar em contato|mandar (?:uma )?mensagem|enviar (?:uma )?mensagem|retomar|contato futuro|remarcar|deixar|agend\\w*|retorno)[^.;\\n]{0,100}?\\b('+months.join('|')+')\\b(?:\\s*(?:de\\s+)?(20\\d{2}))?','g');
 const matches=[...note.matchAll(pattern)];if(!matches.length)return null;const m=matches.at(-1),month=months.indexOf(m[1])+1;let year=m[2]?+m[2]:+(lastContact||today).slice(0,4);if(!m[2]&&lastContact&&month<+lastContact.slice(5,7))year++;
 const tail=note.slice(m.index+m[0].length),range=new RegExp('^\\s*(?:/|a|ou|e|-)\\s*('+months.join('|')+')\\b').exec(tail),endMonth=range?months.indexOf(range[1])+1:month,endYear=year+(endMonth<month?1:0);
 const start=iso(year,month,1),end=iso(endYear,endMonth,new Date(Date.UTC(endYear,endMonth,0)).getUTCDate()),label=range?(year===endYear?monthLabels[month-1]+' a '+monthLabels[endMonth-1]+' de '+year:monthLabels[month-1]+' de '+year+' a '+monthLabels[endMonth-1]+' de '+endYear):monthLabels[month-1]+' de '+year;return {start,end,month,year,label,index:m.index,yearInferred:!m[2]};
}
function explicitDay(note){
 const matches=[...note.matchAll(/(?:agend\w*|marcad[oa]|remarcar|retorno|entrar em contato|mandar mensagem)[^.;\n]{0,75}?(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?(?!\d)/g)];if(!matches.length)return null;
 const m=matches.at(-1),raw=`${m[1]}/${m[2]}${m[3]?'/'+m[3]:''}`,year=m[3]?(m[3].length===2?2000+ +m[3]:+m[3]):null;return {date:year?iso(year,+m[2],+m[1]):null,raw,index:m.index,contact:/entrar em contato|mandar mensagem/.test(m[0]),missingYear:!year};
}
export function suggestNextAction(record,listName,today=clinicToday()){
 if(record.archived||record.merged_into||record.next_action?.trim())return null;
 const raw=record.cells?.[3]||'',note=fold(raw),list=fold(listName),status=fold(record.cells?.[0]),lastContact=sourceDate(record.cells?.[4]),phone=(record.cells?.[2]||'').replace(/\D/g,'');
 const make=(rule,description,reason,{state='today',on=today,when=null,precision='day',priority=80,match=null,kind='review',...extra}={})=>({rule,description,reason,evidence:raw?excerpt(raw,match?.index||0):'',state,on,when:when||(on?displayDate(on):'Sem data definida'),precision,priority,kind,date_source:on?'suggested':'none',engine_version:SUGGESTION_VERSION,...extra});
 let match=note.match(/nao (?:quer|deseja) (?:mais )?(?:receber|ser contatad)|nao entrar em contato|pediu (?:para )?(?:parar|nao)|retirar (?:do|da) grupo/);
 if(match)return make('contact_preference','Respeitar a preferência de contato registrada e manter a pausa.','A observação registra uma restrição de contato.',{state:'waiting',on:null,precision:'none',priority:0,match,kind:'wait',when:'Aguardar nova autorização ou iniciativa'});
 match=note.match(/(?:vai|ira|iria) (?:entrar em contato|nos procurar|procurar)|entrara em contato|(?:ela|ele|paciente) (?:vai|ira) procurar|ficou de (?:entrar em contato|procurar)/);
 if(match)return make('patient_will_contact','Aguardar a iniciativa da paciente e manter o histórico atualizado.','A anotação informa que a própria paciente retomará o contato.',{state:'waiting',on:null,precision:'none',priority:5,match,kind:'wait',when:'Aguardar retorno da paciente'});
 match=note.match(/nao (?:tem|teve|ha) interesse|sem interesse|nao (?:quer|precisa)(?:[^.;\n]{0,55})|nao (?:vai|ira) fazer|nao pretende|por enquanto nao|no momento nao/);
 if(match)return make('pause_requested','Manter a pausa registrada e aguardar uma nova manifestação de interesse.','A observação registra falta de interesse ou necessidade no momento.',{state:'waiting',on:null,precision:'none',priority:5,match,kind:'wait',when:'Sem novo contato programado'});
 match=note.match(/sem condic|objecao (?:finan|fianan)|(?:motivo|questao|problema|dificuldade) financeir|nao pode (?:agora|no momento)|nao tem (?:como|dinheiro)/);
 if(match)return make('financial_pause','Respeitar o momento informado e combinar retorno apenas quando houver disponibilidade.','Há uma limitação de disponibilidade ou financeira anotada.',{state:'waiting',on:null,precision:'none',priority:10,match,kind:'wait',when:'Aguardar disponibilidade informada'});
 match=note.match(/contato encerrado|encerramos (?:o )?contato|(?:dei|dado|dar) por encerrado|encerrad[oa] (?:o )?atendimento/);
 if(match||list==='contatos encerrados')return make('closed_contact','Manter o contato encerrado; revisar o histórico se houver nova iniciativa.','O contato está encerrado na lista ou na observação.',{state:'waiting',on:null,precision:'none',priority:5,match,kind:'wait',when:'Aguardar nova iniciativa'});
 match=note.match(/nao temos (?:o )?(?:atual )?contato|sem (?:o )?contato atual|atualizar (?:o )?(?:telefone|contato)|numero (?:incorreto|errado)|telefone (?:incorreto|errado)/);
 const validPhone=[10,11].includes(phone.length)||(/^55\d{10,11}$/).test(phone);
 if(match||!validPhone)return make('update_contact','Conferir e atualizar o telefone antes de iniciar a abordagem.',match?'A observação indica que o contato disponível precisa ser atualizado.':'O telefone está ausente ou fora do formato esperado; confira o cadastro.',{priority:140,match,kind:'data'});
 const month=explicitMonth(note,lastContact,today);
 if(month){const inference=month.yearInferred?' O ano foi estimado a partir do último contato; confirme o período.':'';const stale=month.end<today,current=month.start<=today&&month.end>=today;return make(stale?'past_contact_period':'planned_contact_period',stale?'Conferir se o retorno combinado para '+month.label+' já aconteceu e definir o próximo passo.':'Retomar a conversa no período anotado: '+month.label+'.','A observação cita esse período para retorno ou agendamento.'+inference,{state:stale?'review':current?'period':'scheduled',on:null,precision:'month',when:month.label+(stale?' · conferir realização':' · dia a combinar'),priority:stale?115:current?95:45,match:{index:month.index},kind:stale?'review':'contact',window_start:month.start,window_end:month.end,year_inferred:month.yearInferred});}
 const day=explicitDay(note);
 if(day){if(day.missingYear||!day.date)return make('unconfirmed_appointment_date','Conferir o agendamento mencionado para '+day.raw+' e confirmar a data completa.','A anotação contém um agendamento ou retorno com data incompleta ou inválida.',{state:'review',on:null,precision:'none',when:'Data citada: '+day.raw+' · confirmar',priority:120,match:{index:day.index}});if(day.date<today)return make(day.contact?'past_contact_date':'past_appointment','Conferir se '+(day.contact?'o retorno':'o atendimento')+' registrado para '+displayDate(day.date)+' aconteceu e combinar o próximo passo.','Há uma data anterior anotada, mas a ficha não confirma a realização.',{state:'review',on:null,precision:'none',when:'Data citada: '+displayDate(day.date)+' · conferir realização',priority:120,match:{index:day.index},reference_date:day.date});return make(day.contact?'planned_contact_date':'future_appointment',day.contact?'Retomar o contato na data registrada: '+displayDate(day.date)+'.':'Conferir o agendamento registrado para '+displayDate(day.date)+'.','A observação informa essa data para contato ou agendamento.',{state:day.date===today?'today':'scheduled',on:day.date,precision:'day',priority:day.date===today?110:50,match:{index:day.index},kind:'contact'});}
 if(record.cells?.[4]?.trim()&&!lastContact)return make('check_last_contact_date','Conferir a data do último contato e revisar o histórico antes de retomar a conversa.','A data do último contato está fora do padrão e foi preservada como na origem.',{state:'review',on:null,precision:'none',priority:135,kind:'data',when:'Conferir a data no cadastro'});
 match=note.match(/parou de responder|nao responde|nao respondeu|deixou no vacuo|sem resposta/);
 if(match)return make('review_unanswered','Revisar a última conversa e decidir se faz sentido retomar o contato.','A observação registra falta de resposta; o histórico precisa ser conferido.',{state:'review',on:null,precision:'none',priority:90,match,when:'Revisar antes de nova abordagem'});
 match=note.match(/agendad|agendou|remarcar|marcar (?:o )?retorno|agendar (?:o )?retorno|retorno marcado/);
 if(match)return make('check_scheduling','Conferir se o agendamento ou retorno mencionado foi concluído e atualizar o próximo passo.','A observação fala em agendamento ou retorno, sem uma data completa confirmada.',{state:'review',on:null,precision:'none',priority:105,match,when:'Conferir agenda e histórico'});
 match=note.match(/fechou (?:o )?protocolo|protocolo[^.;\n]{0,35}finalizad|finalizou (?:o )?tratamento|financeir/);
 if(match)return make('review_recorded_outcome','Revisar a evolução registrada e atualizar a situação do contato antes de propor o próximo passo.','A observação registra uma evolução ou condição que precisa ser conferida antes de uma nova abordagem.',{state:'review',on:null,precision:'none',priority:100,match,when:'Conferir o registro mais recente'});
 if(list==='orcamentos parciais')return make('follow_up_quote','Revisar o orçamento em aberto e confirmar se a paciente deseja continuar a conversa.','O contato está na lista de orçamentos parciais.',{kind:'contact',priority:90});
 if(list==='tratamentos em aberto')return make('follow_up_open_treatment','Conferir o andamento do acompanhamento registrado e combinar o próximo contato com a clínica.','O contato está na lista de tratamentos em aberto.',{priority:95});
 if(list==='pacientes que nao marcaram')return make('offer_scheduling','Confirmar o interesse atual e perguntar a disponibilidade para agendar uma avaliação.','O contato está na lista de pacientes que não marcaram.',{kind:'contact',priority:85});
 if(list==='acao futura')return make('review_future_action','Revisar o combinado nas observações e definir quando retomar a conversa.','Há uma ação futura registrada, mas nenhuma data de retorno confirmada.',{state:'review',on:null,precision:'none',priority:85,when:'Definir o momento do retorno'});
 if(status==='nao iniciada')return make('start_conversation','Iniciar a conversa para confirmar o interesse e combinar o próximo passo.','O status do contato é Não iniciada.',{kind:'contact',priority:85});
 if(status==='em andamento')return make('continue_conversation','Retomar a conversa em andamento e combinar o próximo passo.','O status informa que a conversa está em andamento.',{kind:'contact',priority:90});
 if(list==='manutencao')return make('review_maintenance','Revisar o último contato de manutenção e confirmar se a paciente deseja retomar o acompanhamento.','O contato está na manutenção e não tem uma próxima ação definida.',{priority:70});
 return make('review_contact','Revisar o histórico do contato e combinar o próximo passo com a paciente.','O cadastro não tem uma próxima ação definida.',{priority:60});
}
export function withSuggestion(record,lists,today=clinicToday()){const list=lists.find(l=>l.source_ids.includes(record.source_id));return {...record,suggested_action:suggestNextAction(record,list?.name||'Adicionados no sistema',today)};}
export function effectiveAction(record,today=clinicToday()){
 if(record.next_action?.trim()){const meta=record.next_action_context||{},on=record.next_action_on||null,done=Boolean(record.next_action_done);let state=done?'completed':meta.kind==='wait'?'waiting':meta.precision==='month'?(meta.window_end<today?'review':meta.window_start<=today?'period':'scheduled'):on?(on<today?'overdue':on===today?'today':'scheduled'):meta.state==='review'?'review':'undated';return {...meta,description:record.next_action,on,done,state,origin:record.next_action_context?'adopted':'manual',reason:meta.reason||'',evidence:meta.evidence||'',priority:done?0:state==='overdue'?180:state==='today'?150:meta.priority||80,precision:meta.precision||(on?'day':'none'),when:meta.precision==='month'?meta.when:on?displayDate(on):meta.when||'Sem data definida'};}
 const suggestion=record.suggested_action;return suggestion?{...suggestion,done:false,origin:'suggestion'}:null;
}
