import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const HEADERS = ['Status', 'Paciente', 'Telefone', 'Observações importante para usar na abordagem', 'Último contato com você', 'Procedimento de interesse'];
export const checksum = bytes => createHash('sha256').update(bytes).digest('hex');
// The working list can change while the imported file, row and cells stay intact.
export function operationalRecord(record) {
  if (!record.list_assignment || !Object.hasOwn(record.list_assignment, 'source_id')) return record;
  const source = record.list_assignment.source_id;
  return {...record, original_source_id: record.source_id, original_source_row: record.source_row,
    source_id: source, source_row: source === record.source_id ? record.source_row : null};
}
export function operationalLists(sources) {
  const normalized=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
  const names={'acao futura':'Ação futura','lista de orcamento parcial':'Orçamentos parciais','lista de contatos encerrados':'Contatos encerrados','lista de tratamento em aberto':'Tratamentos em aberto','lista de pacientes que nao marc':'Pacientes que não marcaram'};
  const groups=new Map();
  for(const source of sources){const key=normalized(source.sheet_name),maintenance=/^lista manutencao(?: \(csv enviado\))?$/.test(key),id=maintenance?'maintenance':source.id;let list=groups.get(id);if(!list){list={id,name:maintenance?'Manutenção':names[key]||source.sheet_name||source.filename,source_ids:[],primary_source_id:source.id};groups.set(id,list);}list.source_ids.push(source.id);if(maintenance&&source.file_kind==='csv')list.primary_source_id=source.id;}
  return [...groups.values()];
}
export function parseCsv(text) {
  const rows = []; let row = [], field = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i + 1] === '"') { field += '"'; i++; } else { quoted = !quoted; } }
    else if (c === ';' && !quoted) { row.push(field); field = ''; }
    else if ((c === '\r' || c === '\n') && !quoted) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (quoted) throw new Error('Aspas não fechadas no CSV.');
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}
export function csvText(rows) {
  return '\uFEFF' + rows.map(row => row.map(v => /[;"\r\n]/.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v).join(';')).join('\r\n') + '\r\n';
}
export function validateCells(cells) {
  return Array.isArray(cells) && cells.length === 6 && cells.every(v => typeof v === 'string' && v.length <= 50000);
}
const intakeFields = {origin: 160, email: 254, city: 160, contactChannel: 160, contactTime: 160};
export function normalizePatientIntake(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.some(([key, text]) => !Object.hasOwn(intakeFields, key)
    || typeof text !== 'string' || text.length > intakeFields[key] || /[\u0000-\u001f\u007f]/.test(text))) return null;
  const intake = Object.fromEntries(entries.map(([key, text]) => [key, text.trim()]));
  if (intake.email && !/^[^\s@]+@[^\s@]+$/.test(intake.email)) return null;
  return intake;
}
export function validateNextAction(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.description !== 'string' || value.description.length > 2000 || typeof value.done !== 'boolean') return false;
  if (value.date !== null && (typeof value.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.date))) return false;
  if (value.date) {
    if (Number(value.date.slice(0,4)) < 1) return false;
    const parsed = new Date(value.date + 'T12:00:00Z');
    if (Number.isNaN(+parsed) || parsed.toISOString().slice(0,10) !== value.date) return false;
  }
  return Boolean(value.description.trim()) || (value.date === null && !value.done);
}
export function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}
export function checkPassword(password, stored) {
  if (typeof password !== 'string' || password.length > 256 || !stored) return false;
  const [salt, digest] = stored.split(':');
  try { return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(digest, 'hex')); } catch { return false; }
}
export function sessionToken(secret, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({expires: now + 12 * 60 * 60 * 1000, nonce: randomBytes(16).toString('hex')})).toString('base64url');
  return payload + '.' + createHmac('sha256', secret).update(payload).digest('base64url');
}
export function validSession(token, secret, now = Date.now()) {
  if (!token || !secret) return false;
  try {
    const [payload, sig] = token.split('.');
    const expected = createHmac('sha256', secret).update(payload).digest();
    return timingSafeEqual(expected, Buffer.from(sig, 'base64url')) && JSON.parse(Buffer.from(payload, 'base64url')).expires > now;
  } catch { return false; }
}
