import {PROCEDURE_CATALOG, validRelationshipDay} from './relationship-engine.js';

const text = value => value && typeof value === 'object'
  ? String(value.display ?? value.date ?? '')
  : String(value ?? '');
const fold = value => text(value).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const words = value => fold(value).replace(/[^a-z0-9]+/g, ' ').trim();
const offerId = match => match.catalogId || 'category:' + match.procedureKey;

const categoryTerms = {
  botox: ['botox', 'toxina botulinica', 'toxina'],
  filler: ['preenchimento', 'preenchimentos', 'preenchedor', 'preenchedores'],
  biostimulator: ['bioestimulador', 'bioestimuladores', 'bio estimulador', 'bioestimulacao'],
  cleansing: ['limpeza de pele', 'limpeza pele', 'limpeza facial'],
  peeling: ['peeling', 'peelings', 'pelling'],
  microneedling: ['microagulhamento', 'microagulhamentos', 'micro agulhamento'],
  hair: ['capilar', 'tratamento capilar'],
};
const clubTerms = {
  skin: ['clube da pele em dia', 'clube de pele em dia', 'clube da pele', 'clube de pele', 'clube pele', 'pele em dia'],
  botox: ['clube do botox', 'clube de botox', 'clube botox', 'botox club', 'clube da toxina'],
};
const knownVariants = [
  ['radiesse', /^bioestimulador radiesse$/],
  ['sculptra', /^bioestimulador .*sculptra$/],
  ['redenx', /^bioestimulador .*redenx/],
  ['lipoenzimatica', /^lipo enzimatica$/],
];

function buildMatcher(catalog) {
  const active = (Array.isArray(catalog) ? catalog : []).filter(item => item?.active !== false && item?.id && words(item.name));
  const clubs = new Map();
  for (const [kind, aliases] of Object.entries(clubTerms)) {
    const items = active.filter(item => item.type === 'annual-club' && item.clubKind === kind &&
      (item.id === 'club-' + kind || aliases.includes(words(item.name))));
    const canonical = items.find(item => item.id === 'club-' + kind);
    if (canonical || items.length === 1) clubs.set(kind, canonical ?? items[0]);
  }

  const candidates = new Map();
  function add(phrase, target, priority) {
    const term = words(phrase);
    if (!term) return;
    const previous = candidates.get(term) ?? [];
    candidates.set(term, [...previous, {target, priority}]);
  }
  const categoryTarget = item => ({catalogId: null, procedureKey: item.id, name: item.label, categoryOnly: true});
  const catalogTarget = item => ({catalogId: item.id, procedureKey: item.procedureKey || 'other', name: text(item.name).trim(),
    ...(item.type === 'annual-club' ? {clubKind: item.clubKind || 'other'} : {})});
  const knownCategories = new Map(PROCEDURE_CATALOG.filter(item => item.id !== 'other').map(item => [item.id, item]));

  for (const [key, terms] of Object.entries(categoryTerms)) {
    const category = knownCategories.get(key);
    for (const term of terms) add(term, categoryTarget(category), 1);
  }
  for (const item of active) {
    const knownClub = item.type === 'annual-club' && clubTerms[item.clubKind]?.includes(words(item.name));
    const canonical = knownClub && clubs.get(item.clubKind);
    if (knownClub && !canonical) continue;
    add(item.name, catalogTarget(canonical || item), 3);
  }
  for (const [kind, terms] of Object.entries(clubTerms)) {
    const item = clubs.get(kind);
    if (item) for (const term of terms) add(term, catalogTarget(item), 3);
  }
  for (const [term, pattern] of knownVariants) {
    const options = active.filter(item => item.type === 'procedure' && pattern.test(words(item.name)));
    if (options.length === 1) add(term, catalogTarget(options[0]), 2);
  }
  const cleansing = active.filter(item => item.type === 'procedure' && words(item.name) === 'limpeza de pele');
  if (cleansing.length === 1) add('limpeza', catalogTarget(cleansing[0]), 2);

  const terms = [];
  for (const [term, options] of candidates) {
    const priority = Math.max(...options.map(option => option.priority));
    const strongest = new Map(options.filter(option => option.priority === priority).map(({target}) => [offerId(target), target]));
    const [first] = strongest.values();
    const category = knownCategories.get(first.procedureKey);
    const sameCategory = category && [...strongest.values()].every(item => !item.clubKind && item.procedureKey === first.procedureKey);
    if (strongest.size === 1 || sameCategory) terms.push({term, target: strongest.size === 1 ? first : categoryTarget(category), priority});
  }

  return (value, {field = false} = {}) => {
    const normalized = ' ' + words(value) + ' ';
    const positions = [];
    for (const match of terms) {
      if (match.term === 'limpeza' && !field || match.term === 'pele em dia' && /\bmanter (?:a|sua) pele em dia\b/.test(normalized)) continue;
      let index = normalized.indexOf(' ' + match.term + ' ');
      while (index !== -1) {
        positions.push({...match, start: index + 1, end: index + 1 + match.term.length});
        index = normalized.indexOf(' ' + match.term + ' ', index + 1);
      }
    }
    // A specific phrase such as «Clube do Botox» owns the tokens inside it.
    const accepted = [];
    for (const match of positions.sort((a, b) => b.term.length - a.term.length || b.priority - a.priority || a.start - b.start)) {
      if (!accepted.some(other => match.start < other.end && other.start < match.end)) accepted.push(match);
    }
    return [...new Map(accepted.sort((a, b) => a.start - b.start).map(match => [offerId(match.target), match.target])).values()];
  };
}

function importDate(raw) {
  if (Number.isInteger(raw) && raw >= 61 && raw < 100000) {
    return new Date(Date.UTC(1899, 11, 30) + raw * 86400000).toISOString().slice(0, 10);
  }
  const value = String(raw?.date ?? raw?.display ?? raw ?? '').trim();
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const date = br ? `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}` : value.slice(0, 10);
  return validRelationshipDay(date) ? date : null;
}

function sourceDay(source) {
  if (source.imported_at) return importDate(source.imported_at);
  return importDate(text(source.sheet_name).match(/\d{1,2}\/\d{1,2}\/\d{4}/)?.[0]);
}

/** Trace structured import evidence by its recorded row and record IDs. */
export function importedOfferSourcesForRecords(records, sources) {
  const recordIds = new Set(records.map(record => record.id));
  const result = [];
  for (const source of sources ?? []) {
    const meta = source.sheet_meta;
    if (meta?.patientSheet !== true) continue;
    const rowRecords = new Map();
    function add(row, recordId) {
      if (!Number.isInteger(row) || row < 2 || !recordIds.has(recordId)) return;
      const linked = rowRecords.get(row) ?? new Set();
      linked.add(recordId);
      rowRecords.set(row, linked);
    }
    for (const entry of meta.matchedRecords ?? []) add(entry.row, entry.recordId);
    for (const record of records) {
      if (record.source_id === source.id) add(record.source_row, record.id);
    }
    if (!rowRecords.size) continue;
    const typed = new Map((meta.originalTypedValues ?? []).map(entry => [entry.row, entry.values]));
    for (const [row, linked] of rowRecords) {
      const values = typed.get(row) ?? source.raw_rows?.[row - 1];
      if (!Array.isArray(values) || values.length < 7) continue;
      result.push({sourceId: source.id, row, sourceRecordIds: [...linked], category: text(values[2]),
        procedure: text(values[4]), date: importDate(values[5]), notes: text(values[6]), asOf: sourceDay(source)});
    }
  }
  return result;
}

const refusal = /\b(?:nao\s+(?:fez|realizou|quer|quis|gostaria|tem interesse|teve interesse)|nunca\s+(?:fez|realizou|quis)|sem interesse|desistiu|contraindicad[oa])\b/;
const cancelled = /\b(?:cancel(?:ou|ad[oa]|amos)|desmarc(?:ou|ad[oa]|amos)|nao (?:marcou|agendou|compareceu|veio|aconteceu)|faltou ao atendimento|iria (?:vir|fazer))\b/;
const elsewhere = /\b(?:em outr[oa] (?:clinica|local|cidade)|com outr[oa] profissional|fora da clinica|em casa)\b/;
const membership = /\b(?:membro|socia|socio|participa(?:nte)?|faz parte|aderiu|entrou|renovou|fechou|contratou|assinou|e do clube|e da turma do clube)\b/;
const booked = /\b(?:agend(?:ou|ad[oa]|amos)|marc(?:ou|ad[oa]|amos)|remarc(?:ou|ad[oa]|amos)|confirmad[oa]|agendamento confirmado)\b/;
const completion = /\b(?:fez|fizemos|realiz(?:ou|amos|ad[oa])|aplic(?:ou|amos|ad[oa])|procedimento feito|sessao feita|ja (?:fez|faz)|esta fazendo)\b/;
const tentative = /\b(?:vai fazer|iria fazer|pretende fazer|para fazer|se fizer|faria|pretende realizar)\b/;
const quote = /\b(?:orcamento|proposta|cotacao)\b/;
const interest = /\b(?:interess(?:e|ad[oa])|gostaria|quer|quis|pretende|perguntou|pediu informacoes|avaliando)\b/;

function clauses(value) {
  return fold(value).split(/\n+|[;!?]|\.(?!\d)|\b(?:mas|porem|entretanto)\b|\be\s+(?=(?:nao|quer|fez|gostaria|agendou|realizou|aplicou|perguntou|pretende|pediu)\b)/u);
}

function clauseDate(clause) {
  const values = [...new Set((clause.match(/\b(?:\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})\b/g) ?? []).map(importDate).filter(Boolean))];
  return values.length === 1 ? values[0] : null;
}

function noteStatus(clause, target, asOf) {
  if (elsewhere.test(clause) || cancelled.test(clause)) return 'reference';
  if (target.clubKind && membership.test(clause) && !tentative.test(clause) && !interest.test(clause)) return 'membership';
  if (booked.test(clause) && !/\b(?:confirmar|perguntar|ver|conferir) se\b/.test(clause)) return 'scheduled';
  if (!target.clubKind && completion.test(clause) && !tentative.test(clause)) {
    const date = clauseDate(clause);
    if (!asOf || !date || date <= asOf) return 'performed';
  }
  if (quote.test(clause)) return 'quote';
  return interest.test(clause) || tentative.test(clause) ? 'interest' : 'reference';
}

function sameOffer(a, b) {
  if (offerId(a) === offerId(b)) return true;
  return !a.clubKind && !b.clubKind && (a.categoryOnly || b.categoryOnly) && a.procedureKey === b.procedureKey;
}

function hasImportedProcedure(procedures, source, target) {
  return procedures.some(procedure => {
    if (['cancelled', 'superseded'].includes(procedure.status) || procedure.procedure_key !== target.procedureKey
        || importDate(procedure.performed_on) !== source.date) return false;
    const row = /\bimportado da planilha atualizada \([^)]*, linha (\d+)\)/.exec(fold(procedure.notes));
    return row && Number(row[1]) === source.row;
  });
}

/** Match only identified catalogue items or an existing CRM procedure category.
 * Results are references to the evidence. They are not financial or clinical writes.
 */
export function matchImportedOffers(records, catalog, {imports = [], recordedProcedures = []} = {}) {
  const match = buildMatcher(catalog);
  const results = new Map();
  const structuredRows = new Set(imports.map(row => row.sourceId + ':' + row.row));

  function add(target, status, date, source, evidence) {
    const key = [offerId(target), status, date ?? ''].join('|');
    const current = results.get(key) ?? {...target, status, ...(date ? {date} : {}), sourceRecordIds: [], sourceRows: [], evidence: []};
    for (const id of source.sourceRecordIds) if (id && !current.sourceRecordIds.includes(id)) current.sourceRecordIds.push(id);
    if (source.sourceId && source.row && !current.sourceRows.some(item => item.sourceId === source.sourceId && item.row === source.row)) {
      current.sourceRows.push({sourceId: source.sourceId, row: source.row});
    }
    if (!current.evidence.includes(evidence)) current.evidence.push(evidence);
    results.set(key, current);
  }

  function inspectNotes(source, {skip = new Set()} = {}) {
    for (const clause of clauses(source.notes)) {
      if (refusal.test(clause)) continue;
      const date = clauseDate(clause);
      for (const target of match(clause)) {
        const status = noteStatus(clause, target, source.asOf);
        if (skip.has(offerId(target) + '|' + status)) continue;
        add(target, status, ['scheduled', 'performed'].includes(status) ? date : null, source, 'observacao');
      }
    }
  }

  for (const record of records) {
    const cells = record.original_cells;
    if (!record.source_id || !Number.isInteger(record.source_row) || !Array.isArray(cells) || structuredRows.has(record.source_id + ':' + record.source_row)) continue;
    const source = {sourceId: record.source_id, row: record.source_row, sourceRecordIds: [record.id], notes: cells[3], asOf: importDate(record.created_at)};
    for (const clause of clauses(cells[5])) {
      if (refusal.test(clause)) continue;
      for (const target of match(clause, {field: true})) add(target, 'interest', null, source, 'campo-interesse');
    }
    inspectNotes(source);
  }

  for (const source of imports) {
    const direct = new Map();
    for (const clause of clauses(source.procedure)) {
      if (refusal.test(clause)) continue;
      for (const target of match(clause, {field: true})) direct.set(offerId(target), {target, clause});
    }
    const handled = new Set();
    const noteClauses = clauses(source.notes).map(clause => ({clause, targets: match(clause)}));
    for (const {target, clause} of direct.values()) {
      let status = noteStatus(clause, target, source.asOf);
      let date = null;
      if (direct.size === 1 && source.date && source.asOf && status === 'reference' && !cancelled.test(clause) && !elsewhere.test(clause)) {
        const related = noteClauses.filter(note => !note.targets.length || note.targets.some(item => sameOffer(item, target)));
        const blocked = related.some(({clause: note}) => refusal.test(note) || cancelled.test(note) || elsewhere.test(note));
        const nonClinical = words(source.category) === 'interessado' || related.some(({clause: note}) => quote.test(note) || interest.test(note) || tentative.test(note));
        const explicitlyPerformed = related.some(note => note.targets.length && noteStatus(note.clause, target, source.asOf) === 'performed'
          && (!clauseDate(note.clause) || clauseDate(note.clause) === source.date));
        const mentionedAppointment = related.some(({clause: note}) => booked.test(note));
        if (!target.clubKind && !blocked && !nonClinical) {
          if (source.date > source.asOf) status = 'scheduled';
          else if (!mentionedAppointment && (explicitlyPerformed || hasImportedProcedure(recordedProcedures, source, target))) status = 'performed';
          if (status !== 'reference') date = source.date;
        }
      }
      if (status === 'reference' && words(source.category) === 'interessado' && !source.date && !cancelled.test(clause) && !elsewhere.test(clause)) status = 'interest';
      if (['performed', 'scheduled'].includes(status) && direct.size === 1) date ??= source.date;
      if (date) handled.add(offerId(target) + '|' + status);
      add(target, status, date, source, date ? 'data-procedimento' : 'campo-procedimento');
    }
    inspectNotes(source, {skip: handled});
  }

  // A bare mention is redundant when the same offer has a more informative
  // status. A proven membership supersedes a generic interest in that club.
  const concrete = new Set([...results.values()].filter(item => item.status !== 'reference').map(offerId));
  const memberships = new Set([...results.values()].filter(item => item.status === 'membership').map(offerId));
  return [...results.values()].filter(item =>
    !(item.status === 'reference' && concrete.has(offerId(item))) &&
    !(item.status === 'interest' && item.clubKind && memberships.has(offerId(item)))
  );
}
