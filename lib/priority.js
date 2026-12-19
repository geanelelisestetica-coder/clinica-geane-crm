import {clinicToday} from './suggestions.js';

export const PRIORITY_VERSION='relationship-priority-1';
const DAY=86400000;
// Otimização 19/12/2026: fold e datas com cache/aritmética, sem new Date por chamada.
const foldCache=new Map();
const fold=value=>{const raw=String(value||'');let folded=foldCache.get(raw);if(folded===undefined){folded=raw.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();if(foldCache.size>=2000)foldCache.clear();foldCache.set(raw,folded);}return folded;};
const dayLabel=value=>value?value.split('-').reverse().join('/'):'Sem data confirmada';
const validDayCache=new Map();
function validDay(value){if(typeof value!=='string')return null;let valid=validDayCache.get(value);if(valid!==undefined)return valid;valid=null;const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value);if(m){const year=+m[1],month=+m[2],day=+m[3],leap=year%4===0&&(year%100!==0||year%400===0),monthDays=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];if(month>=1&&month<=12&&day>=1&&day<=monthDays[month-1])valid=value;}if(validDayCache.size>=5000)validDayCache.clear();validDayCache.set(value,valid);return valid;}
function sourceDay(value){const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(value||''));return m?validDay(`${m[3]}-${m[2]}-${m[1]}`):null;}
const dayNumberCache=new Map();
function dayNumber(day){let n=dayNumberCache.get(day);if(n===undefined){n=Math.round(Date.UTC(+day.slice(0,4),+day.slice(5,7)-1,+day.slice(8,10))/DAY);if(dayNumberCache.size>=5000)dayNumberCache.clear();dayNumberCache.set(day,n);}return n;}
function difference(a,b){return dayNumber(a)-dayNumber(b);}
function addDays(day,n){return new Date((dayNumber(day)+n)*DAY).toISOString().slice(0,10);}
function workingDay(day,days,direction=1){let date=day;for(let i=0;i<8;i++){const weekday=((dayNumber(date)%7)+11)%7;if(days.includes(weekday))return date;date=addDays(date,direction);}return day;}
function phoneValid(value){const digits=String(value||'').replace(/\D/g,'');return [10,11].includes(digits.length)||/^55\d{10,11}$/.test(digits);}
function snippet(text,index=0){const start=Math.max(0,index-30),end=Math.min(String(text).length,start+220);return (start?'…':'')+String(text).slice(start,end).trim()+(end<String(text).length?'…':'');}
const positivePatterns=[
 {type:'scheduling_request',strength:3,label:'Pedido de agendamento registrado',pattern:/\b(?:quer|quero|gostaria de|deseja|desejo|pretende|pretendo|pediu (?:para )?|solicitou (?:para )?|tem interesse em)\s*(?:agendar|marcar|remarcar|reservar|voltar|retornar)\b/g},
 {type:'accepted_quote',strength:3,label:'Aceite de orçamento registrado',pattern:/\b(?:aprovou|aceitou|confirmou)\s+(?:o\s+)?(?:orcamento|proposta|valor)\b/g},
 {type:'negotiation',strength:2,label:'Pedido de orçamento ou condições registrado',pattern:/\b(?:pediu|solicitou|perguntou|avaliando|analisando|negociando|quer saber)\b[^.;\n]{0,60}\b(?:orcamento|valor|preco|parcelamento|pagamento|condicoes)\b/g},
 {type:'explicit_interest',strength:2,label:'Interesse explícito registrado',pattern:/\b(?:tem|tenho|demonstrou|mostrou|manifestou|mantem|segue com)\s+(?:muito\s+)?interesse\b|\binteressad[oa]\s+em\b|\b(?:quer|quero|deseja|desejo|gostaria de|pretende|pretendo)\s+(?:muito\s+)?(?:fazer|realizar|continuar|retomar|voltar|tratar|repetir)\b/g},
 {type:'quote_sent',strength:1,label:'Orçamento enviado pela clínica; interesse ainda não confirmado',pattern:/\b(?:conversamos|enviei|enviado|enviamos|foi enviado)\b[^.;\n]{0,60}\b(?:orcamento|valor|proposta)\b/g}
];
function attributable(text,m){const start=Math.max(text.lastIndexOf('.',m.index),text.lastIndexOf(';',m.index),text.lastIndexOf('\n',m.index))+1,endIndex=text.slice(m.index).search(/[.;\n]/),end=endIndex===-1?text.length:m.index+endIndex,clause=text.slice(start,end),preceding=text.slice(Math.max(start,m.index-75),m.index),words=preceding.split(/\s+/).filter(Boolean).slice(-4).join(' ');if(/\b(?:nao|nunca|sem|negou|desistiu)\b/.test(words))return false;if(/\b(?:perguntei|perguntamos|perguntar|confirmar|ver|verificar|saber)\b[^.;\n]{0,45}\bse\b[^.;\n]{0,25}$/.test(preceding)||/\b(?:talvez|caso|se)\s+(?:ela |ele |a paciente |o paciente )?$/.test(preceding))return false;if(/\b(?:amig[ao]|filh[ao]|esposa|marido|mae|pai|irma|irmao)\b[^.;\n]{0,30}$/.test(preceding)||/\bpara (?:a |o |sua |seu |minha |meu )?(?:amig[ao]|filh[ao]|esposa|marido|mae|pai|irma|irmao)\b/.test(clause))return false;return !/\?/.test(clause);}
function noteSignals(record){const raw=record?.cells?.[3]||'',text=fold(raw),signals=[];for(const definition of positivePatterns){for(const m of text.matchAll(definition.pattern)){if(!attributable(text,m))continue;signals.push({type:definition.type,strength:definition.strength,label:definition.label,text:snippet(raw,m.index),source:record.source_name||record.list_name||'Observação da ficha',record_id:record.id,source_id:record.source_id||null,date:sourceDay(record.cells?.[4]),confidence:'recorded'});break;}}
 return signals;
}
function sourceSignals(profile,members,today){const current=members.find(r=>r.id===profile.primary_record_id)||members[0];if(!current)return [];const dated=members.map(r=>({r,date:sourceDay(r.cells?.[4])})).filter(x=>x.date&&x.date<=today),latest=dated.map(x=>x.date).sort().at(-1);const candidates=latest?dated.filter(x=>x.date===latest).map(x=>x.r):[current];const signals=candidates.flatMap(noteSignals);const unique=new Map();for(const signal of signals){const key=signal.type+'|'+signal.date+'|'+fold(signal.text);if(!unique.has(key))unique.set(key,signal);}return [...unique.values()].sort((a,b)=>b.strength-a.strength||String(b.date||'').localeCompare(a.date||'')||String(a.record_id).localeCompare(String(b.record_id)));}
function timingFor(profile,today,routine){const a=profile.action||{},c=profile.controlling_conversation;let on=null,kind='none',confidence='unknown',windowEnd=null;
 if(a.origin==='manual'&&validDay(a.on)){on=a.on;kind='manual';confidence='confirmed';}
 else if(c&&validDay(c.next_contact_on)){on=c.next_contact_on;kind='agreed';confidence='confirmed';}
 else if(a.rule==='planned_contact_date'&&validDay(a.on)){on=a.on;kind='recorded';confidence='recorded';}
 else if(a.date_source==='recorded'&&validDay(a.on)){on=a.on;kind='recorded';confidence='recorded';}
 else if(a.rule==='past_contact_date'&&validDay(a.reference_date)){on=a.reference_date;kind='recorded';confidence='recorded';}
 else if(a.precision==='month'&&validDay(a.window_start)&&validDay(a.window_end)){on=a.window_start;windowEnd=a.window_end;kind='period';confidence=a.year_inferred?'inferred':'recorded';}
 else if(c&&a.date_source==='conversation'&&validDay(a.on)){on=a.on;kind='cadence';confidence='policy';}
 let state=on?(windowEnd?(today<on?'future':today>windowEnd?'past_period':'window'):on>today?'future':on===today?'today':'overdue'):'undated';
 const realDeadline=['agreed','manual','recorded'].includes(kind),overdue=realDeadline&&on<today?difference(today,on):0;
 let label=kind==='none'?'Sem prazo combinado; confirmar interesse':kind==='period'?(confidence==='inferred'?'Período anotado; confirmar o ano':today>windowEnd?'Período anterior; revalidar combinado':'Período de retorno: '+dayLabel(on)+' a '+dayLabel(windowEnd)):kind==='cadence'?'Retorno pela rotina: '+dayLabel(on):kind==='manual'?'Retorno definido na ficha: '+dayLabel(on):'Retorno anotado: '+dayLabel(on);
 return {on,kind,confidence,window_end:windowEnd,state,overdue_days:overdue,label,real_deadline:realDeadline};
}
function responseSignals(conversation){if(!conversation)return [];if(conversation.outcome==='responded'){const explicit=noteSignals({id:conversation.record_id,cells:['','','',conversation.note||'',conversation.occurred_on?.split('-').reverse().join('/')||'']}).filter(s=>s.strength>1).map(s=>({...s,source:'Conversa registrada',date:conversation.occurred_on,conversation_id:conversation.id,confidence:'confirmed'}));return explicit.length?explicit:[{type:'response_recorded',strength:2,label:'Resposta registrada; interesse ainda precisa ser confirmado',text:snippet(conversation.note||'Resultado registrado: respondeu.'),source:'Conversa registrada',date:conversation.occurred_on,record_id:conversation.record_id||null,conversation_id:conversation.id,confidence:'confirmed'}];}if(conversation.outcome==='waiting'&&conversation.next_contact_on)return [{type:'agreed_return',strength:2,label:'Paciente combinou uma data de retorno',text:snippet(conversation.note||'Data de retorno combinada.'),source:'Conversa registrada',date:conversation.occurred_on,record_id:conversation.record_id||null,conversation_id:conversation.id,confidence:'confirmed'}];return [];}
/* M12: o motivo em uma frase só, pronto para exibir — primeira razão mais o
   trecho da anotação que a sustenta (quando houver). reasons/evidence/
   cautions continuam no item para quem quiser o detalhe. */
function categoryResult(item,category,label,reason){const firstReason=[reason,...item.reasons].filter(Boolean)[0]||'';const evidence=item.evidence?.[0]?.text||'';return {...item,category,priority_label:label,reason_summary:firstReason+(evidence?` Trecho: “${evidence}”`:''),reasons:[reason,...item.reasons].filter(Boolean).slice(0,4),contact_ready:category==='ready'||category==='commitments'};}

/** Explainable administrative relationship priority. Dates on generic suggestions are not promises.
 * M12 — COMO A PRIORIDADE É CALCULADA (tudo aqui é documentado para a equipe
 * poder auditar por que uma paciente aparece antes de outra no "Meu dia").
 * SINAL (noteSignals): cada anotação casa no MÁXIMO um padrão por tipo, com
 * `strength` (força da evidência) — 3 = pedido de agendamento ou aceite de
 * orçamento; 2 = negociação, interesse explícito ou resposta registrada;
 * 1 = orçamento enviado (interesse ainda não confirmado). Antes de contar,
 * attributable() descarta o trecho quando ele fala de outra pessoa
 * (amiga/filha/marido…), quando é pergunta/condição ("se ela quiser…") ou
 * quando há negação perto ("não quer agendar").
 * RECÊNCIA (freshness): sinal de até 30 dias = recent; 31–90 dias = aging;
 * acima de 90 dias = old; sem data confiável = unknown. Sinal antigo NÃO
 * some — ele só cai de faixa e ganha o alerta "revalide antes de avançar".
 * CALOR (heat): hot = força 3 + recente; warm = força 2 + recente/aging;
 * cold = força 2 antiga ou silêncio recente; unknown = sem sinal confirmado.
 * ORDENAÇÃO (sort_key): banda 0 = hot (interesse recente); 1 = warm; 2 =
 * retorno definido na ficha; 3 = força 2 antiga; 5 = algum sinal; 6 =
 * silêncio; 7 = sem sinal. Confirmações de agendamento usam sort_key
 * próprio [0,0,0,…] e ficam antes da fila de reativação. Dentro da banda,
 * desempata por urgência, força, idade do sinal e dias de atraso (máx. 7).
 * PRAZO (timingFor): só conta como prazo de verdade o que foi combinado
 * (agreed/manual/recorded); a data automática das sugestões não cria atraso.
 * ROTINA (defaults): resposta → retorno em 3 dias úteis; sem resposta →
 * 7 dias; confirmação de agendamento → 1 dia útil antes; limite de 2
 * tentativas sem resposta. Cada item devolve `reasons` (por quê),
 * `evidence` (trechos da anotação), `cautions` (o que NÃO concluir) e
 * `reason_summary` (motivo + trecho em uma frase, pronto para exibir). */
export function classifyPriority(profile,memberRecords=[],today=clinicToday(),routine={}){
 const members=memberRecords.filter(r=>!r.merged_into&&!r.archived),a=profile.action||{},c=profile.controlling_conversation||null;
 const defaults={respondedDays:3,noResponseDays:7,confirmationDaysBefore:1,maxNoResponseAttempts:2,workingDays:[0,1,2,3,4,5,6]},settings={...defaults,...routine};
 const source=sourceSignals(profile,members,today),conversation=responseSignals(c);let signals=c?conversation:source;
 const lastContact=validDay(profile.last_contact_on)&&profile.last_contact_on<=today?profile.last_contact_on:null;
 const signalDate=signals[0]?.date&&validDay(signals[0].date)&&signals[0].date<=today?signals[0].date:null,age=signalDate?difference(today,signalDate):null;
 const currentSilence=c?.outcome==='no_response'||a.rule==='review_unanswered';
 const strength=currentSilence?0:signals[0]?.strength||0;
 const freshness=age===null?'unknown':age<=30?'recent':age<=90?'aging':'old';
 const heat=strength>=3&&freshness==='recent'?'hot':strength>=2&&['recent','aging'].includes(freshness)?'warm':strength>=2||currentSilence?'cold':'unknown';
 const heatLabel={hot:'Interesse recente',warm:'Interesse a confirmar',cold:currentSilence?'Sem resposta recente':'Interesse antigo',unknown:'Sem sinal confirmado'}[heat];
 const timing=timingFor(profile,today,settings),reasons=[],cautions=[];
 if(signals.length)reasons.push(signals[0].label+(signalDate?' em '+dayLabel(signalDate):' sem data confirmada')+'.');
 if(freshness==='old'||freshness==='aging')cautions.push('O interesse registrado não comprova interesse atual; revalide antes de avançar.');
 if(freshness==='unknown'&&signals.length)cautions.push('A anotação não tem uma data confiável para medir a recência do interesse.');
 if(signals[0]?.type==='response_recorded')cautions.push('Responder à clínica não confirma, por si só, intenção de agendar ou contratar.');
 if(signals[0]?.type==='quote_sent')cautions.push('O envio do orçamento não prova uma resposta positiva da paciente.');
 if(c?.outcome==='contact_updated')cautions.push('Atualizar o cadastro não renova a data nem comprova o interesse de uma anotação anterior.');
 if(currentSilence)cautions.push('Falta de resposta reduz a prioridade; respeite o limite de tentativas.');
 if(timing.kind==='none')cautions.push('A data automática de organização não é um prazo combinado com a paciente.');
 const item={person_id:profile.id,record_id:profile.primary_record_id,name:profile.name||'Contato sem nome',phone:profile.phone||'',lists:profile.lists||[],heat,heat_label:heatLabel,category:null,priority_label:'',reasons,evidence:signals.slice(0,3),cautions,next_action:a.description||'Conferir o histórico e definir o próximo passo.',due_on:timing.on,due_label:timing.label,due_source:timing.kind,due_confidence:timing.confidence,overdue_days:timing.overdue_days,timing:timing.state,last_contact_on:lastContact,interest_on:signalDate,interest_age_days:age,freshness,contact_ready:false,sort_key:[9,0,0,999999,0],rank:null};
 if(profile.archived||!members.length)return categoryResult(item,'archived','Arquivado','Contato arquivado.');
 if(a.done)return categoryResult(item,'completed','Ação concluída','A próxima ação já foi concluída.');
 if(c?.occurred_on===today)return categoryResult(item,'handled','Acompanhado hoje','Já houve uma conversa registrada hoje; evite repetir a abordagem.');
 if(['dismissed','snoozed'].includes(a.state)||profile.decision?.active)return categoryResult(item,'waiting',a.state==='snoozed'?'Adiado':'Sugestão dispensada',a.decision_reason||profile.decision?.reason||'A equipe pausou esta abordagem.');
 if(c?.outcome==='no_interest')return categoryResult({...item,heat:'unknown',heat_label:'Sem interesse registrado'},'waiting','Respeitar falta de interesse','A conversa atual registra falta de interesse; uma ação manual não comprova nova manifestação da paciente.');
 if(c?.outcome==='waiting'&&(!validDay(c.next_contact_on)||c.next_contact_on>today)){if(validDay(c.next_contact_on))return categoryResult({...item,due_on:c.next_contact_on,due_label:'Retomar a partir de '+dayLabel(c.next_contact_on),timing:'future'},'upcoming','Aguardar data combinada','A paciente pediu para aguardar até a data informada.');return categoryResult({...item,heat:'unknown',heat_label:'Aguardando paciente'},'waiting','Aguardar nova manifestação','A paciente pediu para aguardar sem uma data de retorno combinada.');}
 if(a.state==='waiting'){
  if(c?.outcome==='waiting'&&validDay(c.next_contact_on)&&c.next_contact_on>today)return categoryResult({...item,due_on:c.next_contact_on,due_label:'Retomar a partir de '+dayLabel(c.next_contact_on),timing:'future'},'upcoming','Aguardar data combinada','A paciente pediu para aguardar até a data informada.');
  return categoryResult(item,'waiting','Em espera',a.reason||'O registro orienta aguardar uma nova manifestação.');
 }
 if((profile.no_response_attempts||0)>=settings.maxNoResponseAttempts&&c?.outcome==='no_response')return categoryResult(item,'waiting','Limite de tentativas','Limite de tentativas sem resposta atingido; não insistir.');
 const responseNote=fold(c?.note||''),negativeResponse=c?.outcome==='responded'&&/\b(?:sem interesse|nao (?:tem|tenho) interesse|nao (?:quer|quero|deseja|desejo) (?:mais )?(?:receber|fazer|continuar|agendar)|nao entrar em contato|pediu (?:para )?aguardar|prefere aguardar)\b/.test(responseNote);
 if(negativeResponse){const mixed=signals.some(s=>s.type!=='response_recorded');return categoryResult({...item,heat:'unknown',heat_label:'Preferência precisa ser respeitada'},mixed?'review':'waiting',mixed?'Conferir preferência atual':'Respeitar resposta da paciente',mixed?'A resposta mistura sinais de interesse e restrição; confira a preferência antes de abordar.':'A resposta registra falta de interesse ou pedido para aguardar; não tratar como oportunidade quente.');}
 if(profile.phone_review_required||!phoneValid(profile.phone)||a.rule==='update_contact')return categoryResult(item,'review','Conferir telefone',profile.phone_review_reason||'Corrija ou confirme o telefone antes de preparar uma abordagem.');
 if(profile.appointment_review_required)return categoryResult(item,'review','Conferir agenda e histórico',profile.appointment_review_reason||'A realização do atendimento precisa ser conferida antes de retomar uma abordagem comercial.');
 if(a.origin==='manual'&&/\b(?:conferir|corrigir|atualizar|revisar|validar)\b[^.;\n]{0,50}\b(?:telefone|cadastro|dados|data|historico)\b/.test(fold(a.description)))return categoryResult(item,'review','Revisão definida na ficha','A ação manual é uma conferência de cadastro ou histórico, não uma abordagem comercial.');
 const datedContext=members.filter(r=>sourceDay(r.cells?.[4])===lastContact),contextNote=fold(c?c.note||'':(datedContext.length?datedContext:[members.find(r=>r.id===profile.primary_record_id)||members[0]]).filter(Boolean).map(r=>r.cells?.[3]||'').join(' '));
 const futureYear=[...contextNote.matchAll(/\b(?:em|para|somente|apenas)\s+(20\d{2})\b/g)].map(m=>+m[1]).find(year=>year>+today.slice(0,4));
 if(futureYear&&!timing.real_deadline)return categoryResult({...item,due_on:null,due_label:'Retomada mencionada para '+futureYear+'; confirmar data',timing:'future',overdue_days:0},'upcoming','Interesse para outro período','A anotação adia o interesse para um ano futuro; ainda não é hora de abordar.');
 if(/\b(?:ano que vem|proximo ano|mes que vem|proximo mes|proxima semana)\b/.test(contextNote)&&!timing.real_deadline)return categoryResult({...item,due_on:null,due_label:'Período relativo anotado; confirmar a data',overdue_days:0},'review','Confirmar período de retomada','A anotação adia o contato com uma expressão relativa; confirme a data antes de colocar a paciente na fila.');
 const appointment=validDay(c?.outcome==='scheduled'?c.appointment_on:a.rule==='future_appointment'?a.on:null);
 if(appointment&&appointment>=today){const scheduledOn=c?.occurred_on&&validDay(c.occurred_on);let confirmation=c?.next_contact_on||workingDay(addDays(appointment,-settings.confirmationDaysBefore),settings.workingDays,-1);if(scheduledOn&&confirmation<scheduledOn)confirmation=scheduledOn;return categoryResult({...item,heat:'unknown',heat_label:'Agendamento registrado',due_on:confirmation,due_source:c?.next_contact_on?'agreed':'cadence',due_label:'Confirmar agendamento de '+dayLabel(appointment),overdue_days:c?.next_contact_on&&confirmation<today?difference(today,confirmation):0,timing:confirmation>today?'future':confirmation===today?'today':'overdue',appointment_on:appointment,sort_key:[0,0,0,difference(appointment,today),0]},confirmation>today?'upcoming':'commitments',confirmation>today?'Confirmação futura':'Confirmar agendamento','Já existe um agendamento; a atenção aqui é cumprir o combinado, sem tratar como oportunidade de venda.');}
 if(['past_appointment','conversation_past_appointment','unconfirmed_appointment_date'].includes(a.rule)||appointment&&appointment<today)return categoryResult(item,'review','Conferir agenda e histórico','O registro não confirma se o atendimento aconteceu; confira antes de definir outro contato.');
 if(timing.confidence==='inferred')return categoryResult({...item,overdue_days:0},'review','Confirmar período anotado','O período veio de uma anotação com ano estimado; confirme o combinado antes de definir urgência.');
 if(timing.state==='future')return categoryResult(item,'upcoming','Retorno futuro','A data ou o período de retorno ainda não chegou.');
 if(a.kind==='data'||['check_last_contact_date','review_recorded_outcome'].includes(a.rule))return categoryResult(item,'review','Conferir histórico','Há um dado ou resultado registrado que precisa ser confirmado antes de retomar a abordagem.');
 if(a.rule==='check_scheduling'&&!signals.some(s=>s.type==='scheduling_request'))return categoryResult(item,'review','Conferir agendamento','A anotação menciona agenda, mas não confirma uma solicitação atual nem uma data de retorno.');
 if(!Object.keys(a).length)return categoryResult(item,'review','Definir próximo passo','O cadastro não tem uma próxima ação definida.');
 // A positive reply can become actionable only after the clinic cadence, unless an explicit date wins.
 if(c?.outcome==='responded'&&timing.kind==='none'&&validDay(c.occurred_on)){const due=workingDay(addDays(c.occurred_on,settings.respondedDays),settings.workingDays);if(due>today)return categoryResult({...item,due_on:due,due_source:'cadence',due_label:'Retorno pela rotina: '+dayLabel(due),timing:'future'},'upcoming','Retorno futuro','Aguarde o intervalo de retorno após a resposta registrado nas regras da clínica.');}
 if(currentSilence&&timing.kind==='none'&&lastContact){const due=workingDay(addDays(lastContact,settings.noResponseDays),settings.workingDays);if(due>today)return categoryResult({...item,due_on:due,due_source:'cadence',due_label:'Retorno sem resposta pela rotina: '+dayLabel(due),timing:'future'},'upcoming','Aguardar intervalo','O intervalo para nova tentativa ainda não foi cumprido.');}
 const manualDue=timing.kind==='manual'&&timing.on<=today,agreedDue=timing.real_deadline&&timing.on<=today;
 let band=heat==='hot'?0:heat==='warm'?1:manualDue?2:strength>=2&&freshness==='old'?3:strength>0?5:currentSilence?6:7;
 const urgency=agreedDue?timing.state==='overdue'?2:1:timing.state==='window'?1:0;
 item.sort_key=[band,-urgency,-strength,age===null?999999:age,-Math.min(timing.overdue_days,7)];
 let label=heat==='hot'?(agreedDue?'Interesse recente · retorno devido':'Retomar conversa recente'):heat==='warm'?'Revalidar interesse registrado':manualDue?'Retorno definido na ficha':signals[0]?.type==='quote_sent'?'Revalidar orçamento enviado':strength>0?'Revalidar interesse antigo':currentSilence?'Retorno sem resposta':'Reativar contato';
 if(agreedDue)reasons.push(timing.kind==='manual'?'Há uma data de retorno definida pela equipe.':'Há uma data de retorno anotada que já chegou.');
 else if(timing.kind==='cadence')reasons.push('O intervalo de acompanhamento configurado já foi cumprido.');
 else if(timing.kind==='period')reasons.push('O período anotado já começou; o dia exato ainda precisa ser combinado.');
 else reasons.push('Pode ser uma reativação; não existe prazo confirmado nem interesse recente comprovado.');
 if(!signals.length&&!currentSilence)item.cautions.push('Lista, status e procedimento isolados não comprovam que a paciente esteja interessada agora.');
 if(currentSilence)item.evidence=signals.slice(0,1).map(s=>({...s,label:'Interesse anterior ao silêncio; revalidar'}));
 return categoryResult(item,'ready',label,heat==='hot'?'Há um sinal recente de interesse e o próximo contato já pode ser feito.':heat==='warm'?'Há interesse registrado, mas ele precisa ser confirmado antes de avançar.':strength>0?'Há um sinal histórico de interesse; comece confirmando se ele continua válido.':currentSilence?'Uma tentativa breve pode ser reavaliada, com prioridade menor que conversas positivas.':'Contato disponível para reativação, sem sinal forte de interesse atual.');
}

function compare(a,b){for(let i=0;i<Math.max(a.sort_key.length,b.sort_key.length);i++){const diff=(a.sort_key[i]||0)-(b.sort_key[i]||0);if(diff)return diff;}return a.name.localeCompare(b.name,'pt-BR')||String(a.person_id).localeCompare(String(b.person_id));}

export function buildPriorityDashboard({profiles=[],records=[],conversations=[],workflowEvents=[],routine={},queue={}},today=clinicToday()){
 const handled=new Set(conversations.filter(c=>c.occurred_on===today).map(c=>c.person_id));const latestActions=new Map();for(const event of workflowEvents.filter(e=>e.kind==='action_saved'&&e.local_day===today).slice().sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))))if(!latestActions.has(event.person_id))latestActions.set(event.person_id,event);for(const [id,event]of latestActions)if(event.payload?.done)handled.add(id);
 const result={version:PRIORITY_VERSION,engine_version:PRIORITY_VERSION,today,summary:{ready:0,hot:0,commitments:0,review:0,upcoming:0,waiting:0,handled:0,completed:0,archived:0},ready:[],commitments:[],review:[],upcoming:[],waiting:[],handled:[],completed:[],archived:[],criteria:[
  {title:'Interesse e momento juntos',description:'Respostas positivas, pedido de agendar e negociação registrados têm prioridade quando o retorno já pode acontecer. Força do sinal: 3 = pedido de agendamento ou aceite de orçamento; 2 = negociação, interesse explícito ou resposta; 1 = orçamento enviado, sem confirmação.'},
  {title:'Recência da evidência',description:'Sinal forte nos últimos 30 dias pode ser recente. Entre 31 e 90 dias, confirme o interesse. Acima de 90 dias ou sem data, trate como revalidação.'},
  {title:'Prazo de verdade',description:'Datas combinadas ou definidas na ficha contam como prazo. O hoje automático das sugestões não cria atraso.'},
  {title:'Agenda separada',description:'Confirmações de agendamento ficam entre compromissos. Agenda antiga e cadastro incerto ficam para revisão.'},
  {title:'Respeito ao contato',description:'Pausas, desinteresse, futuro, limite de tentativas, ações concluídas e pacientes acompanhados hoje saem da fila de abordagem.'},
  {title:'Uma paciente por posição',description:'Participar de várias listas não multiplica a prioridade nem cria novos sinais de interesse.'}
 ]};
 const recordsByPerson=new Map();for(const record of records){if(!recordsByPerson.has(record.person_id))recordsByPerson.set(record.person_id,[]);recordsByPerson.get(record.person_id).push(record);}
 const seen=new Set();for(const profile of profiles){if(seen.has(profile.id))continue;seen.add(profile.id);let item=classifyPriority(profile,recordsByPerson.get(profile.id)||[],today,routine);if(handled.has(profile.id)&&!['archived','completed'].includes(item.category))item=categoryResult(item,'handled','Acompanhado hoje','Já houve uma conversa ou ação concluída hoje; evite repetir a abordagem.');result[item.category].push(item);}
 for(const key of ['ready','commitments','review','upcoming','waiting','handled','completed','archived']){result[key].sort(key==='upcoming'?(a,b)=>String(a.due_on||'9999').localeCompare(String(b.due_on||'9999'))||compare(a,b):compare);result[key]=result[key].map((item,index)=>({...item,rank:index+1}));result.summary[key]=result[key].length;}
 result.summary.hot=result.ready.filter(item=>item.heat==='hot').length;
 result.eligible_record_ids=[...result.commitments,...result.ready].map(item=>item.record_id);
 const limit=Number.isInteger(routine.dailyLimit)?routine.dailyLimit:15,remaining=Math.max(0,limit-handled.size),workingDays=routine.workingDays||[0,1,2,3,4,5,6],isWorkingDay=workingDays.includes(new Date(today+'T12:00:00Z').getUTCDay());
 result.daily_record_ids=isWorkingDay?result.eligible_record_ids.slice(0,remaining):[];
 result.daily={limit,handled:handled.size,remaining,isWorkingDay,eligible:result.eligible_record_ids.length};
 return result;
}
