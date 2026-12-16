// Avisos — agrega tudo que precisa de atenção hoje em uma lista só.
// Puro: recebe dados já carregados (tarefas, agenda, clubes, recebíveis,
// procedimentos vencidos) e devolve a lista ordenada. O sino do topbar
// mostra a contagem; a tela de Avisos mostra a lista completa.
// Carregado como script clássico; no Node, o teste importa o arquivo e lê
// globalThis.GeaneAvisosLib.
(function () {
  const money = cents => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((cents ?? 0) / 100);
  const dayNumber = value => {
    if (!value || typeof value !== 'string') return null;
    const parsed = Date.parse(value + 'T00:00:00Z');
    return Number.isFinite(parsed) ? parsed : null;
  };
  const daysBetween = (from, to) => {
    const start = dayNumber(from), end = dayNumber(to);
    if (start === null || end === null) return null;
    return Math.round((end - start) / 86400000);
  };
  const dateLabel = value => {
    if (!value) return '';
    const [year, month, day] = value.split('-');
    return `${day}/${month}/${year}`;
  };

  // Regra da Geane (13/12/2026): vencimento/renovação de anamnese ou termo
  // e pedido de nova assinatura aparecem só na ficha aberta e ao registrar
  // sessão — nunca em Avisos/sino/pendências globais, para não alertar de
  // paciente que não vem há anos. Mesmo que uma tarefa antiga desse tipo
  // exista, ela não entra aqui.
  const isSignatureAviso = item => {
    const kind = String(item?.kind || item?.step_key || '');
    if (['anamnesis', 'consent', 'signature', 'document-signature'].includes(kind)) return true;
    const label = String(item?.display_name || item?.step_label || item?.title || item?.label || '');
    return /(anamnese|termo).*(venc|assin)|assinatura.*(venc|renov|nova|pendente)/i.test(label);
  };

  function buildAvisos(input = {}) {
    const today = input.today || new Date().toISOString().slice(0, 10);
    const list = [];
    const push = item => list.push({
      id: item.id, kind: item.kind, severity: item.severity || 'info',
      title: item.title, detail: item.detail || '',
      personId: item.personId || null, personName: item.personName || '', date: item.date || null,
    });
    // Tarefa vencida daqui pra frente fica visível (correção da Geane,
    // 13/12/2026): só o backlog antigo foi limpo no motor (status
    // 'expired'); pendente vencida entra aqui com ações diretas.
    for (const task of (input.tasks || []).filter(item => item.status === 'pending' && item.group === 'overdue')) {
      list.push({
        id: 'tarefa-vencida:' + task.id, kind: 'tarefa-vencida', severity: 'alta',
        title: 'Tarefa vencida: ' + (task.display_name || task.reason || 'acompanhamento'),
        detail: ((task.patient_name ? task.patient_name + ' · ' : '') + 'venceu em ' + dateLabel(task.scheduled_on)).trim(),
        personId: task.person_id || null, personName: task.patient_name || '', date: task.scheduled_on || null,
        taskId: task.id, taskVersion: task.version ?? null, phone: task.phone || '',
        message: task.message || task.draft?.text || '', canMessage: task.can_message !== false,
      });
    }
    for (const item of (input.agenda || []).filter(row => row.on === today && row.status === 'scheduled')) {
      push({
        id: 'confirmar-hoje:' + item.id, kind: 'confirmar-hoje', severity: 'media',
        title: 'Confirmar atendimento de hoje: ' + item.patient,
        detail: (item.title || 'Atendimento') + (item.time ? ' · ' + item.time : ''),
        personId: item.personId, personName: item.patient || '', date: item.on,
      });
    }
    for (const member of input.memberships || []) {
      if (!member.endOn) continue;
      const left = daysBetween(today, member.endOn);
      if (left === null || left < 0 || left > 45) continue;
      push({
        id: 'renovacao-clube:' + member.id, kind: 'renovacao-clube', severity: left <= 7 ? 'alta' : 'media',
        title: 'Renovação do ' + member.name + ' em ' + left + (left === 1 ? ' dia' : ' dias'),
        detail: (member.personName ? member.personName + ' · ' : '') + 'vence em ' + dateLabel(member.endOn),
        personId: member.personId, personName: member.personName || '', date: member.endOn,
      });
    }
    // Recebíveis reais têm status open/received/declined (finance-receivables);
    // recebido ou recusado nunca é "vencido" — era isso que listava valor
    // já pago (ex.: Roberta, Vanessa, Layza) como vencido nos Avisos.
    for (const row of (input.receivables || []).filter(item => item.dueOn && item.dueOn < today && !['paid', 'received', 'declined'].includes(item.status))) {
      push({
        id: 'recebivel-vencido:' + row.id, kind: 'recebivel-vencido', severity: 'alta',
        title: 'Recebível vencido: ' + (row.label || 'pagamento'),
        detail: ((row.personName ? row.personName + ' · ' : '') + 'vencido em ' + dateLabel(row.dueOn) + (row.amountCents != null ? ' · ' + money(row.amountCents) : '')).trim(),
        personId: row.personId, personName: row.personName || '', date: row.dueOn,
      });
    }
    for (const row of (input.expiredProcedures || []).filter(item => item.maintenanceOn && item.maintenanceOn <= today)) {
      push({
        id: 'procedimento-vencido:' + row.id, kind: 'procedimento-vencido', severity: 'media',
        title: 'Manutenção vencida: ' + (row.procedureName || 'procedimento'),
        detail: ((row.personName ? row.personName + ' · ' : '') + 'vencida em ' + dateLabel(row.maintenanceOn)).trim(),
        personId: row.personId, personName: row.personName || '', date: row.maintenanceOn,
      });
    }
    const rank = { alta: 0, media: 1, info: 2 };
    list.sort((a, b) => (rank[a.severity] - rank[b.severity])
      || String(a.date || '9999').localeCompare(String(b.date || '9999'))
      || a.title.localeCompare(b.title, 'pt-BR'));
    return list;
  }

  function countAvisos(input) {
    return buildAvisos(input).length;
  }

  // Gaveta de notificações (sino): um aviso é "novo" até a Geane marcar
  // como lido. Os ids lidos ficam no navegador, por usuário; nada vai
  // para o servidor. Sem ids lidos, tudo é novo.
  function unreadAvisos(items, readIds) {
    const read = new Set(Array.isArray(readIds) ? readIds : []);
    return (items || []).filter(item => !read.has(item.id));
  }

  function unreadCount(items, readIds) {
    return unreadAvisos(items, readIds).length;
  }

  function markAllReadIds(items, readIds) {
    const read = new Set(Array.isArray(readIds) ? readIds : []);
    for (const item of items || []) read.add(item.id);
    return [...read];
  }

  // Monta a entrada do buildAvisos a partir dos estados já carregados
  // (relationship-state e finance-state). Uma única definição do que é aviso.
  function avisosInputs(relationshipState, financeState) {
    const clinical = relationshipState || {};
    const today = clinical.today || new Date().toISOString().slice(0, 10);
    const patients = clinical.patients || [];
    return {
      today,
      tasks: clinical.tasks || [],
      agenda: clinical.agenda || [],
      memberships: patients.flatMap(patient => (patient.club_memberships || []).filter(member=>member.status!=='encerrado').map(member => ({
        id: member.id + ':' + patient.id, name: member.name, endOn: member.endOn,
        personId: patient.id, personName: patient.name,
      }))),
      receivables: (financeState?.receivables || []).map(row => ({
        id: row.id, dueOn: row.dueOn, status: row.status,
        label: row.paymentLabel || row.modality || 'Pagamento',
        personName: row.patient, personId: row.patientId,
        amountCents: row.gross != null && Number.isFinite(Number(row.gross)) ? Math.round(Number(row.gross) * 100) : null,
      })),
      expiredProcedures: patients.flatMap(patient => (patient.procedures || [])
        .filter(procedure => procedure.computed_maintenance_on && procedure.computed_maintenance_on <= today)
        .map(procedure => ({
          id: procedure.id, maintenanceOn: procedure.computed_maintenance_on,
          procedureName: procedure.procedure_name, personId: patient.id, personName: patient.name,
        }))),
    };
  }

  globalThis.GeaneAvisosLib = { buildAvisos, countAvisos, avisosInputs, money, dateLabel, unreadAvisos, unreadCount, markAllReadIds };
})();
