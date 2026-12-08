import {validDay} from './workflow.js';
import {currentRelationshipProcedures,CONTACT_SITUATIONS,PATIENT_TAG_LABELS} from './relationship-engine.js';

/** As 8 fases abaixo são mantidas. O documento sugeria 6 colunas, mas isso
 * perderia Pacientes ativos, Procedimentos vencidos e Sem retorno — por
 * isso a separação é por dimensões: a fase continua no kanban, a situação
 * do contato (ação necessária / aguardando resposta / programado / sem
 * ação) e as etiquetas (VIP, clubes, capilar, inativo, não contatar) vivem
 * ao lado, sem substituir a fase. */
export {CONTACT_SITUATIONS,PATIENT_TAG_LABELS};

export const CRM_STAGES = [
  {id:'new', label:'Novo lead', action:'Responder o primeiro contato e descobrir o que ela procura.'},
  {id:'conversation', label:'Em conversa', action:'Manter a conversa e apresentar a avaliação.'},
  {id:'negotiation', label:'Negociação', action:'Enviar o orçamento e acompanhar a decisão.'},
  {id:'scheduled', label:'Agendados', action:'Confirmar o agendamento e preparar o atendimento.'},
  {id:'active', label:'Pacientes ativos', action:'Acompanhar o tratamento e as próximas sessões.'},
  {id:'expired', label:'Procedimentos vencidos', action:'Oferecer a manutenção ou o retorno do procedimento.'},
  {id:'unresponsive', label:'Sem retorno', action:'Tentar contato de novo em outro momento.'},
  {id:'lost', label:'Perdido', action:'Encerrado — reativar só com condição especial.'},
];

const stage = (id, reason, manual=false) => ({
  ...CRM_STAGES.find(item => item.id === id), reason, manual,
});
const fold = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const procedure = /\b(botox|toxina|preenchedo\w*|bioestimula\w*|limpeza|peeling|microagulha\w*|capilar|peim|protocolo|procedimento|tratamento|sess(?:ao|oes)|labios?)\b/;
const rejected = /\b(?:nao (?:quer|deseja|aceita) mais (?:contato|mensagens?|fazer mais nada)|pediu (?:para )?nao (?:receber|mandar) (?:mais )?(?:mensagens?|contato)|sem interesse em (?:nenhum|qualquer) procedimento|nao tem mais interesse em (?:nenhum|qualquer) procedimento|desistiu de (?:todos|tudo))\b/;
const silence = /\b(?:sem (?:resposta|retorno)|falta de resposta|(?:nao|n) (?:me )?(?:respondeu|responde|retornou|deu retorno|deu resposta|deu continuidade)|parou (?:de )?(?:me )?(?:responder|desponder)|(?:a )?(?:conversa|cv) (?:parou|morreu)|paramos de conversar|deixou (?:no vacuo|sem resposta)|sumiu|sempre some|nem respondeu)\b/;
const closed = /\b(?:contato encerrado|encerramos (?:o )?contato|(?:dei|dado) (?:como |por )?encerrado)\b/;
const negotiating = /\b(?:em negociacao|negociando|orcamento (?:em aberto|enviado|apresentado|pendente)|proposta (?:em aberto|enviada|apresentada)|(?:mandei|enviei|pediu|solicitou|pegou|tem) (?:um |o |esse )?(?:orcamento|proposta)|perguntou (?:o |sobre o |sobre )?(?:valor|preco)|(?:objec[a-z]*|obec[a-z]*) financeira|aguardando (?:decisao|pagamento))\b/;
const talking = /\b(?:chamou (?:no |pelo )?whats(?:app)?|entrou em contato|(?:me )?perguntou|perguntando|convers(?:amos|ando|ou)|respondeu|disse|contatodisse|falou|solicitou|pediu|pedir avaliacao|fez (?:uma |a )?avalia+c[a-z]*|mandei|enviei|entrei em contato|manifestou interesse|vai (?:entrar em contato|pensar))\b/;
const confirmed = /\b(?:agendad[oa]s?|agendou|marcad[oa]s?|marcou|remarcad[oa]s?|remarcou|confirmad[oa]s?|confirmou)\b/;
const cancelled = /\b(?:desmarc\w*|cancel\w*|nao (?:marcou|agendou|compareceu|foi|vai)|estava (?:marcad[oa]|agendad[oa])|iria (?:fazer|vir)|imprevisto)\b/;
const overdue = /\b(?:vencid[oa]s?|venceu|manutencao atrasada|manutencao vencida|manutencao em atraso)\b/;
const performed = /\b(?:fez|fizemos|realiz(?:ou|amos|ad[oa]s?)|feito|feita|faz|em tratamento|em dia|clube (?:do botox|da pele))\b/;
const otherClinic = /\b(?:em outr[oa] (?:local|clinica)|na cidade dela|em casa|com outr[oa] profissional|nunca fez|nao (?:fez|realizou|faz))\b/;

function date(value) {
  const iso = String(value ?? '').slice(0, 10);
  if (validDay(iso)) return iso;
  const match = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/.exec(String(value ?? ''));
  if (!match) return '';
  const [, d, m, y] = match;
  const parsed = `${y.length === 2 ? '20'+y : y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
  return validDay(parsed) ? parsed : '';
}

function classifyNotes(value, observedOn, weight, evidence, today) {
  const clauses = fold(value).split(/\n+|[;!?]|\.(?!\d)|\bmas\b|\bporem\b/);
  for (const [index,clause] of clauses.entries()) {
    const on = observedOn <= today ? observedOn : '';
    const booking = clause.split(',').find(part => confirmed.test(part) && !cancelled.test(part));
    const bookingDates = [...(booking ?? '').matchAll(/\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2}))\b/g)]
      .map(match => date(match[0]));
    if (rejected.test(clause)) evidence.push({id:'lost', on, weight});
    else if (booking && !cancelled.test(clause) && !/\b(?:confirmar|perguntar|conferir|ver) se\b/.test(clause)
        && bookingDates.some(day => day >= today)
        && !clauses.slice(index+1).some(part => cancelled.test(part))) {
      evidence.push({id:'scheduled', on, weight});
    } else if (silence.test(clause) || closed.test(clause)) evidence.push({id:'unresponsive', on, weight});
    else if (negotiating.test(clause) && !/\b(?:quitado|finalizado|fechou|sem interesse|nao tem interesse)\b/.test(clause)) {
      evidence.push({id:'negotiation', on, weight});
    } else if (talking.test(clause) || confirmed.test(clause) || /\bdesmarc\w*\b/.test(clause)) {
      evidence.push({id:'conversation', on, weight});
    }
    if (overdue.test(clause) && !/\b(?:pagamento|boleto|parcela|orcamento|proposta)\b/.test(clause)) {
      evidence.push({id:'expired', on, weight});
    }
    if (performed.test(clause) && (procedure.test(clause) || /\bclube (?:do botox|da pele)\b/.test(clause))
        && !otherClinic.test(clause)) evidence.push({id:'active', on, weight});
  }
}

const reasons = {
  lost:'Encerramento ou recusa de contato no histórico.',
  scheduled:'Agendamento com data de hoje ou futura.',
  unresponsive:'O histórico registra contato encerrado ou tentativa sem resposta.',
  negotiation:'Há orçamento, proposta ou negociação registrados.',
  expired:'O histórico indica procedimento ou manutenção vencida.',
  active:'Há atendimento, tratamento ou contratação registrados.',
  conversation:'Há contato ou conversa no histórico.',
  new:'Ainda não há avanço de fase registrado no histórico.',
};

export function classifyCrmStage(patient, {records=[], sources=new Map(), conversations=[], tasks=[], events=[], entries=[], today}={}) {
  const manual = CRM_STAGES.find(item => item.label === patient.pipeline_stage);
  if (patient.category_id === 'active' && (patient.category_override === 'active' || patient.manual_category === 'active') && !patient.category?.automatic) return stage('active', 'Classificação ativa escolhida pela equipe. A preferência de contato é independente.', true);
  if (patient.special_offer_only) return stage('lost', 'Sem resposta após várias tentativas. Somente condição especial escolhida manualmente.', true);
  if (manual) return stage(manual.id, 'Fase escolhida pela equipe.', true);
  const result = id => stage(id, reasons[id]);
  if (patient.category_id === 'lost' || patient.lost || patient.commercial_result === 'lost'
      || ['do_not_contact','no_interest'].includes(patient.contact_preference)) return result('lost');

  const upcoming = (patient.appointments ?? []).some(appointment =>
    ['scheduled','confirmed'].includes(appointment.status) && date(appointment.scheduled_on) >= today);
  if (upcoming || ['scheduled','confirmed'].includes(patient.appointment_state)
      && date(patient.appointment_date) >= today) return result('scheduled');

  const evidence = [];
  for (const record of records) {
    const source = sources.get(record.source_id);
    const original = record.original_cells ?? [];
    const cells = record.cells ?? [];
    const imported = date(source?.imported_at);
    const originalOn = date(original[4]) || imported;
    const currentOn = date(cells[4]) || date(record.created_at) || imported;
    classifyNotes(original[3], originalOn, 0, evidence, today);
    const [base,...updates] = String(cells[3] ?? '').split(/\n\s*\[(?:Planilha atualizada|Dados da planilha)[^\]]*\]\s*/i);
    classifyNotes(base, base.trim() === String(original[3] ?? '').trim() ? originalOn : currentOn, 1, evidence, today);
    for (const update of updates) classifyNotes(update, date(record.updated_at) || currentOn, 2, evidence, today);
    if (/contatos encerrados/.test(fold(source?.sheet_name))) evidence.push({id:'unresponsive',on:originalOn,weight:-1});
    if (/\bem andamento\b/.test(fold(cells[0]))) evidence.push({id:'conversation',on:currentOn,weight:-1});
  }
  for (const entry of entries.filter(item => !item.archived)) {
    classifyNotes(entry.data?.notes, date(entry.updated_at ?? entry.created_at), 3, evidence, today);
  }
  for (const visit of [...patient.appointments ?? [], ...patient.procedures ?? []]) {
    classifyNotes(visit.notes, date(visit.performed_on ?? visit.scheduled_on), 3, evidence, today);
  }
  const explicitOutcomes = {
    no_interest:'lost', do_not_contact:'lost', lost:'lost', no_reply:'unresponsive',
    no_response:'unresponsive', interested:'conversation', wait:'conversation',
    responded:'conversation', waiting:'conversation', answered:'conversation', quote:'negotiation',
  };
  for (const row of [...conversations, ...tasks.filter(task => task.response), ...events.filter(event => event.kind === 'task:respond')]) {
    const request = row.payload?.request ?? {};
    const on = date(row.occurred_on ?? row.response_on ?? row.created_at);
    const outcome = explicitOutcomes[row.outcome ?? row.response ?? request.outcome];
    if (outcome) evidence.push({id:outcome,on,weight:4});
    classifyNotes(row.note ?? row.response_notes ?? request.notes, on, 4, evidence, today);
  }
  const weight = {lost:6,scheduled:5,unresponsive:4,negotiation:3,conversation:2};
  const latestContact = evidence.filter(item => Object.hasOwn(weight, item.id) && item.weight >= 0)
    .sort((a,b) => b.on.localeCompare(a.on) || b.weight-a.weight || weight[b.id]-weight[a.id])[0];
  const visits = (patient.procedures ?? []).filter(visit =>
    !['cancelled','superseded'].includes(visit.status) && date(visit.performed_on) && date(visit.performed_on) <= today);
  const attended = (patient.appointments ?? []).filter(visit =>
    ['completed','attended'].includes(visit.status) && date(visit.scheduled_on) && date(visit.scheduled_on) <= today);
  const lastVisit = [...visits.map(visit => date(visit.performed_on)),...attended.map(visit => date(visit.scheduled_on))]
    .sort().at(-1) ?? '';
  if (['lost','scheduled'].includes(latestContact?.id)
      || latestContact?.id === 'unresponsive' && latestContact.on >= lastVisit) return result(latestContact.id);
  const hasOpenQuote = (patient.quotes ?? []).some(quote => ['open','presented','pending'].includes(quote.status))
    || entries.some(entry => !entry.archived && entry.kind === 'budget'
      && entry.data?.items?.some(item => item.status !== 'performed' && item.status !== 'cancelled'));
  if (hasOpenQuote || latestContact?.id === 'negotiation' && latestContact.on >= lastVisit) return result('negotiation');
  if (patient.category_id === 'overdue'
      || currentRelationshipProcedures(visits,today).some(visit =>
        date(visit.computed_maintenance_on) && date(visit.computed_maintenance_on) <= today)
      || evidence.some(item => item.id === 'expired' && item.on >= lastVisit)) return result('expired');
  if (patient.category_id === 'inactive' && /sem (?:resposta|retorno)/.test(fold(patient.category?.reason))) return result('unresponsive');
  if (patient.category_id === 'active' || lastVisit || patient.contracts?.length
      || evidence.some(item => item.id === 'active')) return result('active');
  if (latestContact || evidence.some(item => item.id === 'conversation')) return result('conversation');
  if (evidence.some(item => item.id === 'unresponsive')) return result('unresponsive');
  return result('new');
}
