// Grade Clínica — helpers puros da agenda (grade de horários, tons dos
// eventos, saudação do Início). Sem DOM: dá para testar em Node.
// Carregado como script clássico; no Node, o teste importa o arquivo e
// lê globalThis.GeaneAgendaGrade.
(function () {
  // Grade de horários: 09:00–18:00, em blocos de 30 minutos.
  const GRID_START_MINUTES = 9 * 60;
  const GRID_END_MINUTES = 18 * 60;
  const SLOT_MINUTES = 30;
  const SLOT_COUNT = (GRID_END_MINUTES - GRID_START_MINUTES) / SLOT_MINUTES;

  function parseTime(value) {
    if (typeof value !== 'string') return null;
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
  }

  // Índice do bloco de 30 minutos em que o horário começa (0 = 09:00).
  // Fora da grade (antes das 09:00, às 18:00 ou depois, sem horário) → null.
  function slotIndex(time) {
    const minutes = parseTime(time);
    if (minutes === null) return null;
    if (minutes < GRID_START_MINUTES || minutes >= GRID_END_MINUTES) return null;
    return Math.floor((minutes - GRID_START_MINUTES) / SLOT_MINUTES);
  }

  function eventDurationMinutes(row) {
    const raw = Number(row?.durationMinutes);
    if (Number.isFinite(raw)) return Math.max(30, Math.min(240, Math.round(raw / 30) * 30));
    return 60;
  }

  // Quantos blocos de 30 minutos o evento ocupa a partir do seu início.
  function eventSlotSpan(row) {
    const start = slotIndex(row?.time);
    if (start === null) return 0;
    const span = Math.ceil(eventDurationMinutes(row) / SLOT_MINUTES);
    return Math.max(1, Math.min(span, SLOT_COUNT - start));
  }

  // Tons do protótipo (cores exatas em grade-clinica.css):
  // confirmed = Confirmado (verde); scheduled = Agendado (azul);
  // done = Concluído (roxo); toconfirm = A confirmar (âmbar, não
  // compareceu e precisa de novo contato); blocked = Bloqueado (cinza).
  // Os mapeamentos do protótipo NÃO mudam (ver grade-clinica.test.mjs):
  // a reestruturação só acrescenta tons novos — por tipo de evento
  // (personal, professional, vacation, block) e por status
  // (arrived, in_progress). "Não compareceu" continua no tom
  // toconfirm; a distinção vem do texto do status no cartão.
  function eventTone(row) {
    const kind = String(row?.kind || 'appointment').trim().toLowerCase();
    const status = String(row?.status || '').trim().toLowerCase();
    if (kind === 'vacation') return 'vacation';
    if (kind === 'personal') return 'personal';
    if (kind === 'professional') return 'professional';
    if (kind === 'block') return 'blocked';
    if (status === 'confirmed') return 'confirmed';
    if (status === 'completed' || status === 'attended') return 'done';
    if (status === 'cancelled') return 'blocked';
    if (status === 'no_show' || status === 'missed') return 'toconfirm';
    if (status === 'arrived') return 'arrived';
    if (status === 'in_progress') return 'inprogress';
    return 'scheduled';
  }

  const EVENT_TONE_LABEL = {
    confirmed: 'Confirmado',
    scheduled: 'Agendado',
    done: 'Concluído',
    toconfirm: 'A confirmar',
    blocked: 'Bloqueado',
    arrived: 'Paciente chegou',
    inprogress: 'Em atendimento',
    personal: 'Pessoal',
    professional: 'Profissional',
    vacation: 'Férias / Ausência',
  };
  function eventToneLabel(row) {
    return EVENT_TONE_LABEL[eventTone(row)] || 'Agendado';
  }

  function changeDay(value, step) {
    const date = new Date(value + 'T12:00:00Z');
    date.setUTCDate(date.getUTCDate() + step);
    return date.toISOString().slice(0, 10);
  }

  // Soma meses, prendendo o dia ao fim do mês de destino (31/01 + 1 mês
  // = 28/02, não 03/03). Usado para avançar/voltar na visão Mês.
  function addMonths(value, step) {
    const date = new Date(value + 'T12:00:00Z');
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + step);
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(day, lastDay));
    return date.toISOString().slice(0, 10);
  }

  // Segunda-feira da semana que contém a data (a grade começa na segunda).
  function weekFirstDay(value) {
    const day = new Date(value + 'T12:00:00Z').getUTCDay();
    return changeDay(value, -((day + 6) % 7));
  }

  // Células do mês: 42 dias (6 semanas × 7), começando na segunda-feira
  // da semana do dia 1º. Cada célula diz se pertence ao mês.
  function monthCells(year, month) {
    const first = new Date(Date.UTC(year, month - 1, 1));
    const startDay = (first.getUTCDay() + 6) % 7;
    const start = new Date(Date.UTC(year, month - 1, 1 - startDay));
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const date = new Date(start);
      date.setUTCDate(start.getUTCDate() + i);
      cells.push({
        date: date.toISOString().slice(0, 10),
        inMonth: date.getUTCMonth() === month - 1,
      });
    }
    return cells;
  }

  const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const WEEKDAYS_LONG = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

  // Rótulo do intervalo em negrito na barra da agenda, como o protótipo:
  // dia → "segunda-feira, 8 de dezembro"; semana → "7 de dez a 13 de dez";
  // mês → "dezembro de 2026".
  function intervalLabel(mode, value) {
    const date = new Date(value + 'T12:00:00Z');
    if (Number.isNaN(date.getTime())) return '';
    const day = date.getUTCDate();
    const month = date.getUTCMonth();
    const year = date.getUTCFullYear();
    if (mode === 'month') return `${MONTHS_LONG[month]} de ${year}`;
    if (mode === 'week') {
      const first = new Date(weekFirstDay(value) + 'T12:00:00Z');
      const last = new Date(first);
      last.setUTCDate(first.getUTCDate() + 6);
      const sameMonth = first.getUTCMonth() === last.getUTCMonth();
      const startText = `${first.getUTCDate()} de ${MONTHS_SHORT[first.getUTCMonth()]}`;
      const endText = sameMonth
        ? `${last.getUTCDate()} de ${MONTHS_SHORT[last.getUTCMonth()]}`
        : `${last.getUTCDate()} de ${MONTHS_SHORT[last.getUTCMonth()]}`;
      return `${startText} a ${endText}`;
    }
    return `${WEEKDAYS_LONG[date.getUTCDay()]}, ${day} de ${MONTHS_LONG[month]}`;
  }

  function greeting(hour) {
    if (hour >= 5 && hour < 12) return 'Bom dia';
    if (hour >= 12 && hour < 18) return 'Boa tarde';
    return 'Boa noite';
  }

  // Próximo atendimento de hoje: com hora, ainda não concluído, o mais cedo.
  function nextAppointment(rows, today) {
    const upcoming = (rows || [])
      .filter(row => row?.on === today && row?.time && ['scheduled', 'confirmed'].includes(String(row.status || '').toLowerCase()))
      .sort((a, b) => String(a.time).localeCompare(String(b.time)));
    return upcoming[0] || null;
  }

  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  // Link de WhatsApp com o telefone da ficha (só dígitos, com DDI 55).
  function whatsappLink(phone, text) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return null;
    const number = digits.startsWith('55') ? digits : '55' + digits;
    return `https://wa.me/${number}?text=${encodeURIComponent(text || '')}`;
  }

  // ---- Reestruturação da Agenda (Geane, 10/12/2026) ----
  // Tudo aqui continua puro, sem DOM, para o mesmo testador.

  function isDay(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T12:00:00Z');
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function addMinutes(time, minutes) {
    const start = parseTime(time);
    if (start === null || !Number.isFinite(minutes)) return null;
    const total = start + Math.round(minutes);
    if (total < 0 || total >= 24 * 60) return null;
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  }

  function endTime(time, durationMinutes) {
    return addMinutes(time, eventDurationMinutes({ durationMinutes }));
  }

  function agendaEventEnd(row) {
    if (!row || row.allDay) return null;
    return endTime(row.time, row.durationMinutes);
  }

  const VISIT_TYPES = { first: 'Primeira consulta', return: 'Retorno', patient: 'Paciente' };

  function visitTypeOf(row) {
    if (String(row?.kind || 'appointment') !== 'appointment') return null;
    const value = String(row?.visitType || 'patient').trim().toLowerCase();
    return Object.hasOwn(VISIT_TYPES, value) ? value : 'patient';
  }

  function visitTypeLabel(row) {
    const type = visitTypeOf(row);
    return type ? VISIT_TYPES[type] : '';
  }

  function overlaps(aStart, aEnd, bStart, bEnd) {
    return aStart < bEnd && bStart < aEnd;
  }

  // Conflitos de horário no mesmo dia. Cancelados e "não compareceu"
  // liberam o horário; férias (dia inteiro) conflitam com tudo do dia.
  function findConflicts(rows, candidate) {
    const on = String(candidate?.on || '');
    if (!on) return [];
    const active = (rows || []).filter(row => row
      && row.id !== candidate.id
      && String(row.on) === on
      && !['cancelled', 'no_show', 'missed'].includes(String(row.status || '').toLowerCase()));
    if (candidate?.allDay) return active;
    const start = parseTime(candidate?.time);
    if (start === null) return [];
    const end = start + eventDurationMinutes(candidate);
    return active.filter(row => {
      if (row.allDay) return true;
      const rowStart = parseTime(row.time);
      if (rowStart === null) return false;
      return overlaps(start, end, rowStart, rowStart + eventDurationMinutes(row));
    });
  }

  // Expande uma recorrência em datas, do início até endOn ou count
  // ocorrências (limite 366, horizonte 24 meses). frequency: daily,
  // weekly, biweekly, monthly, yearly, custom (weekdays 0=dom..6=sáb).
  function expandRecurrence(rule, startOn) {
    if (!rule || !isDay(startOn)) return [startOn];
    const frequency = String(rule.frequency || 'weekly').trim().toLowerCase();
    const weekdays = Array.isArray(rule.weekdays) && rule.weekdays.length
      ? [...new Set(rule.weekdays.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b)
      : null;
    const endOn = isDay(rule.endOn) ? rule.endOn : null;
    const count = Number.isInteger(rule.count) && rule.count > 0 ? Math.min(rule.count, 366) : null;
    const horizon = addMonths(startOn, 24);
    const startDay = new Date(startOn + 'T12:00:00Z').getUTCDay();
    const startDate = new Date(startOn + 'T12:00:00Z').getUTCDate();
    const dates = [];
    let current = startOn;
    let guard = 0;
    while (current <= horizon && guard < 900) {
      guard++;
      const day = new Date(current + 'T12:00:00Z');
      let match = false;
      if (frequency === 'daily') match = true;
      else if (frequency === 'weekly' || frequency === 'biweekly') {
        match = weekdays ? weekdays.includes(day.getUTCDay()) : day.getUTCDay() === startDay;
        if (match && frequency === 'biweekly') {
          const weeks = Math.floor((Date.parse(current + 'T12:00:00Z') - Date.parse(startOn + 'T12:00:00Z')) / 86400000 / 7);
          match = weeks % 2 === 0;
        }
      } else if (frequency === 'monthly') match = day.getUTCDate() === startDate;
      else if (frequency === 'yearly') match = current.slice(5) === startOn.slice(5);
      else match = weekdays ? weekdays.includes(day.getUTCDay()) : true;
      if (match) {
        dates.push(current);
        if (count && dates.length >= count) break;
      }
      if (endOn && current >= endOn) break;
      current = changeDay(current, 1);
    }
    return dates;
  }

  // Privacidade de compromisso pessoal (backend, não só visual): sem
  // autorização, o compromisso vira só "Indisponível", sem título,
  // local, notas ou paciente.
  function applyAgendaPrivacy(rows, canSeePrivate) {
    if (canSeePrivate) return rows || [];
    return (rows || []).map(row => {
      if (String(row?.kind || '') === 'personal' && row?.private) {
        return { ...row, patient: '', title: 'Indisponível', location: '', notes: '', procedures: [], redacted: true };
      }
      return row;
    });
  }

  // Horários livres num dia: blocos de slotMinutes entre start/end,
  // descontando eventos ativos. Férias (dia inteiro) zeram o dia.
  function freeSlots(rows, on, { startMinutes = 540, endMinutes = 1080, slotMinutes = 30 } = {}) {
    const dayRows = (rows || []).filter(row => row && String(row.on) === on
      && !['cancelled', 'no_show', 'missed'].includes(String(row.status || '').toLowerCase()));
    if (dayRows.some(row => row.allDay)) return 0;
    let free = 0;
    for (let start = startMinutes; start + slotMinutes <= endMinutes; start += slotMinutes) {
      const busy = dayRows.some(row => {
        if (row.blocksAvailability === false) return false;
        const rowStart = parseTime(row.time);
        if (rowStart === null) return false;
        return overlaps(start, start + slotMinutes, rowStart, rowStart + eventDurationMinutes(row));
      });
      if (!busy) free++;
    }
    return free;
  }

  function minutesLabel(minutes) {
    const total = Math.max(0, Math.min(24 * 60, Math.round(minutes)));
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  }

  // Intervalos livres de um dia dentro do expediente: o que sobra entre
  // atendimentos e bloqueios ativos (almoço/bloqueio é evento e não
  // conta como livre). Cancelado/não compareceu libera. Dia inteiro
  // ocupado (férias/bloqueio allDay) → nenhum intervalo.
  function freeIntervals(rows, on, { startMinutes = 540, endMinutes = 1080, minMinutes = 30 } = {}) {
    const dayRows = (rows || []).filter(row => row && String(row.on) === on
      && !['cancelled', 'no_show', 'missed'].includes(String(row.status || '').toLowerCase())
      && row.blocksAvailability !== false);
    if (dayRows.some(row => row.allDay)) return [];
    const busy = dayRows.map(row => {
      const start = parseTime(row.time);
      return start === null ? null : [start, start + eventDurationMinutes(row)];
    }).filter(Boolean).sort((a, b) => a[0] - b[0]);
    const out = [];
    let cursor = startMinutes;
    for (const [start, end] of busy) {
      if (start > cursor && Math.min(start, endMinutes) - cursor >= minMinutes) {
        out.push({ start: cursor, end: Math.min(start, endMinutes) });
      }
      cursor = Math.max(cursor, end);
      if (cursor >= endMinutes) break;
    }
    if (endMinutes - cursor >= minMinutes) out.push({ start: cursor, end: endMinutes });
    return out.map(item => ({
      ...item,
      minutes: item.end - item.start,
      startTime: minutesLabel(item.start),
      endTime: minutesLabel(item.end),
    }));
  }

  // Grade de horários (referência da Geane, 13/12/2026): posição e
  // altura proporcionais à duração, com faixas lado a lado quando há
  // sobreposição. Retorna blocos com top/height em minutos desde o
  // início da grade, lane/lanes para a largura.
  function gridLayout(rows, on, { startMinutes = 540, endMinutes = 1080 } = {}) {
    const blocks = (rows || []).filter(row => row && String(row.on) === on && !row.allDay && parseTime(row.time) !== null)
      .map(row => {
        const start = parseTime(row.time);
        return { row, start, end: start + eventDurationMinutes(row), lane: 0, lanes: 1 };
      }).sort((a, b) => a.start - b.start || a.end - b.end);
    // Agrupa sobrepostos e distribui em faixas.
    let group = [], groupEnd = -1;
    const flush = () => {
      const laneEnds = [];
      for (const block of group) {
        let lane = laneEnds.findIndex(end => end <= block.start);
        if (lane === -1) { lane = laneEnds.length; laneEnds.push(block.end); } else laneEnds[lane] = block.end;
        block.lane = lane;
      }
      for (const block of group) block.lanes = Math.max(1, laneEnds.length);
      group = []; groupEnd = -1;
    };
    for (const block of blocks) {
      if (group.length && block.start >= groupEnd) flush();
      group.push(block);
      groupEnd = Math.max(groupEnd, block.end);
    }
    if (group.length) flush();
    return blocks.map(block => ({
      ...block,
      top: block.start - startMinutes,
      height: Math.max(20, block.end - block.start),
      startTime: minutesLabel(block.start),
      endTime: minutesLabel(block.end),
    }));
  }

  const AGENDA_EVENT_KINDS = ['block', 'personal', 'professional', 'vacation'];

  function normalizeAgendaEvent(value) {
    const row = value && typeof value === 'object' ? value : null;
    if (!row) throw new Error('Informe o evento da agenda.');
    const kind = String(row.kind || '').trim().toLowerCase();
    if (!AGENDA_EVENT_KINDS.includes(kind)) throw new Error('Escolha um tipo válido de evento.');
    const on = String(row.on || '');
    if (!isDay(on)) throw new Error('Informe a data do evento.');
    const allDay = row.allDay === true || kind === 'vacation';
    const time = allDay ? null : String(row.time || '');
    if (!allDay && parseTime(time) === null) throw new Error('Informe o horário do evento.');
    const endOn = row.endOn ? String(row.endOn) : null;
    if (endOn && (!isDay(endOn) || endOn < on)) throw new Error('Confira o período do evento.');
    const title = String(row.title || '').trim();
    if (!title) throw new Error('Informe o título do evento.');
    const recurrence = row.recurrence && typeof row.recurrence === 'object'
      ? {
        frequency: String(row.recurrence.frequency || 'weekly'),
        weekdays: Array.isArray(row.recurrence.weekdays)
          ? row.recurrence.weekdays.filter(n => Number.isInteger(n) && n >= 0 && n <= 6) : null,
        endOn: isDay(row.recurrence.endOn) ? row.recurrence.endOn : null,
        count: Number.isInteger(row.recurrence.count) && row.recurrence.count > 0
          ? Math.min(row.recurrence.count, 366) : null,
      }
      : null;
    return {
      id: String(row.id || ''),
      kind, on, endOn, allDay, time,
      durationMinutes: allDay ? null : eventDurationMinutes({ durationMinutes: row.durationMinutes }),
      title: title.slice(0, 200),
      status: ['active', 'cancelled'].includes(String(row.status || '')) ? String(row.status) : 'active',
      professional: String(row.professional || '').trim().slice(0, 120),
      room: String(row.room || '').trim().slice(0, 80),
      location: String(row.location || '').trim().slice(0, 200),
      notes: String(row.notes || '').trim().slice(0, 2000),
      private: row.private === true,
      blocksAvailability: row.blocksAvailability !== false,
      recurrenceId: String(row.recurrenceId || ''),
      recurrence,
      history: Array.isArray(row.history) ? row.history.slice(0, 50) : [],
    };
  }

  globalThis.GeaneAgendaGrade = {
    GRID_START_MINUTES, GRID_END_MINUTES, SLOT_MINUTES, SLOT_COUNT,
    parseTime, slotIndex, eventDurationMinutes, eventSlotSpan,
    eventTone, eventToneLabel, changeDay, addMonths, weekFirstDay, monthCells,
    intervalLabel, greeting, nextAppointment, initials, whatsappLink,
    isDay, addMinutes, endTime, agendaEventEnd,
    VISIT_TYPES, visitTypeOf, visitTypeLabel,
    overlaps, findConflicts, expandRecurrence, applyAgendaPrivacy, freeSlots,
    minutesLabel, freeIntervals, gridLayout,
    AGENDA_EVENT_KINDS, normalizeAgendaEvent,
  };
})();
