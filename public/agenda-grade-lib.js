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
  function eventTone(row) {
    const status = String(row?.status || '').trim().toLowerCase();
    if (status === 'confirmed') return 'confirmed';
    if (status === 'completed' || status === 'attended') return 'done';
    if (status === 'cancelled') return 'blocked';
    if (status === 'no_show' || status === 'missed') return 'toconfirm';
    return 'scheduled';
  }

  const EVENT_TONE_LABEL = {
    confirmed: 'Confirmado',
    scheduled: 'Agendado',
    done: 'Concluído',
    toconfirm: 'A confirmar',
    blocked: 'Bloqueado',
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

  globalThis.GeaneAgendaGrade = {
    GRID_START_MINUTES, GRID_END_MINUTES, SLOT_MINUTES, SLOT_COUNT,
    parseTime, slotIndex, eventDurationMinutes, eventSlotSpan,
    eventTone, eventToneLabel, changeDay, addMonths, weekFirstDay, monthCells,
    intervalLabel, greeting, nextAppointment, initials, whatsappLink,
  };
})();
