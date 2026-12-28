// Precificação de procedimentos — fórmula do painel da clínica.
// Valores em centavos (inteiros). A hora clínica é (custos fixos + lucro
// desejado) ÷ (dias trabalhados no mês × horas por dia). Os impostos incidem
// sempre sobre o preço sugerido K: 6% imposto + 2% inadimplência + 12% cartão.
// K = ((custo do tempo + insumos + outros) × (1 + margem)) ÷ (1 − 0,20 × (1 + margem)).
// A cadência (novidade do CRM) vive no item do catálogo e reaproveita as
// réguas de relacionamento: pós-procedimento, aviso de vencimento, retorno e
// nova sessão, tudo editável por procedimento.
const own = value => value && typeof value === 'object' && !Array.isArray(value);
const fail = message => { const error = new Error(message); error.status = 400; throw error; };
const slug = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value);

export const PRICING_TAX_PARTS = [
  { key: 'imposto', label: 'Imposto', rate: 0.06 },
  { key: 'inadimplencia', label: 'Inadimplência', rate: 0.02 },
  { key: 'cartao', label: 'Cartão', rate: 0.12 },
];
export const PRICING_TAX_RATE = PRICING_TAX_PARTS.reduce((total, part) => total + part.rate, 0);
export const PRICING_MARGIN_MIN = 20;
export const PRICING_MARGIN_MAX = 45;
export const PRICING_BASIS_CATALOG_ID = 'pricing-basis';

export function defaultPricingBasis() {
  return {
    fixedCosts: [
      { id: 'pro-labore', name: 'Pró-labore', amountCents: 178000 },
      { id: 'aluguel', name: 'Aluguel', amountCents: 80000 },
      { id: 'condominio', name: 'Condomínio', amountCents: 61000 },
      { id: 'alvara', name: 'Alvará', amountCents: 4000 },
      { id: 'crbm', name: 'CRBM', amountCents: 10000 },
      { id: 'estagiaria', name: 'Estagiária', amountCents: 81050 },
      { id: 'sistema', name: 'Sistema', amountCents: 9900 },
      { id: 'assinaturas', name: 'Assinaturas', amountCents: 20000 },
      { id: 'contabilidade', name: 'Contabilidade', amountCents: 34700 },
      { id: 'inss', name: 'INSS', amountCents: 22000 },
      { id: 'lixo', name: 'Lixo', amountCents: 6000 },
      { id: 'manutencao-conta', name: 'Manutenção conta', amountCents: 1380 },
    ],
    desiredProfitCents: 1000000,
    daysPerMonth: 20,
    hoursPerDay: 6,
  };
}

const cents = value => {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 99999999999) return null;
  return Math.round(number);
};

export function validatePricingBasis(value) {
  if (!own(value)) fail('Informe a base da hora clínica.');
  const fixedCosts = Array.isArray(value.fixedCosts) ? value.fixedCosts : null;
  if (!fixedCosts || fixedCosts.length > 60) fail('Informe os custos fixos da clínica.');
  const desiredProfitCents = cents(value.desiredProfitCents);
  if (desiredProfitCents === null) fail('Informe o lucro desejado do mês.');
  const daysPerMonth = Number(value.daysPerMonth);
  if (!Number.isInteger(daysPerMonth) || daysPerMonth < 1 || daysPerMonth > 31) fail('Informe de 1 a 31 dias trabalhados por mês.');
  const hoursPerDay = Number(value.hoursPerDay);
  if (!Number.isInteger(hoursPerDay) || hoursPerDay < 1 || hoursPerDay > 24) fail('Informe de 1 a 24 horas trabalhadas por dia.');
  return {
    fixedCosts: fixedCosts.map((row, index) => {
      if (!own(row) || typeof row.name !== 'string' || !row.name.trim() || row.name.length > 120) fail('Confira o nome de cada custo fixo.');
      const amountCents = cents(row.amountCents);
      if (amountCents === null) fail('Confira o valor de cada custo fixo.');
      return { id: slug(row.id) ? row.id : `custo-${index + 1}`, name: row.name.trim(), amountCents };
    }),
    desiredProfitCents,
    daysPerMonth,
    hoursPerDay,
  };
}

export function pricingBasisTotals(basis) {
  const normalized = validatePricingBasis(basis);
  const fixedTotalCents = normalized.fixedCosts.reduce((total, row) => total + row.amountCents, 0);
  const monthlyGoalCents = fixedTotalCents + normalized.desiredProfitCents;
  const productiveHours = normalized.daysPerMonth * normalized.hoursPerDay;
  return { ...normalized, fixedTotalCents, monthlyGoalCents, productiveHours };
}

export function clinicalHourCents(basis) {
  const totals = pricingBasisTotals(basis);
  if (totals.productiveHours <= 0 || totals.monthlyGoalCents <= 0) return null;
  return Math.round(totals.monthlyGoalCents / totals.productiveHours);
}

// Custo unitário a partir da embalagem: preço da caixa ÷ unidades na caixa,
// com fração de centavo (a linha arredonda no total).
export function supplyUnitCostFromPackage(packagePriceCents, packageQuantity) {
  const price = Number(packagePriceCents), quantity = Number(packageQuantity);
  if (!Number.isFinite(price) || price < 0 || !Number.isFinite(quantity) || quantity <= 0) fail('Confira o preço e a quantidade da embalagem do insumo.');
  return Math.round((price / quantity) * 100) / 100;
}

export function validatePricingSupplies(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 100) fail('Confira a lista de insumos do procedimento.');
  return value.map((row, index) => {
    if (!own(row) || typeof row.name !== 'string' || !row.name.trim() || row.name.length > 120) fail('Confira o nome de cada insumo.');
    const quantity = Number(row.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100000) fail('Confira a quantidade de cada insumo.');
    // O custo unitário pode ter fração de centavo (ex.: R$ 0,064 por gase,
    // quando o valor conhecido é o total da linha dividido pela quantidade).
    // Cada linha é arredondada para centavos inteiros no total.
    const unitCostCents = Number(row.unitCostCents);
    if (!Number.isFinite(unitCostCents) || unitCostCents < 0 || unitCostCents > 99999999999) fail('Confira o custo unitário de cada insumo.');
    // Embalagem de compra (13/12/2026): caixa com N unidades por um preço;
    // o custo unitário é calculado dela. Opcional — custo direto continua.
    let packagePriceCents = null, packageQuantity = null, packageUnit = '';
    if (row.packagePriceCents != null || row.packageQuantity != null) {
      packagePriceCents = Number(row.packagePriceCents);
      packageQuantity = Number(row.packageQuantity);
      if (!Number.isFinite(packagePriceCents) || packagePriceCents < 0 || packagePriceCents > 99999999999) fail('Confira o preço da embalagem do insumo.');
      if (!Number.isFinite(packageQuantity) || packageQuantity <= 0 || packageQuantity > 1000000) fail('Confira quantas unidades vêm na embalagem do insumo.');
      packagePriceCents = Math.round(packagePriceCents);
      packageQuantity = Math.round(packageQuantity * 100) / 100;
      packageUnit = typeof row.packageUnit === 'string' ? row.packageUnit.trim().slice(0, 20) : '';
    }
    return {
      id: slug(row.id) ? row.id : `insumo-${index + 1}`,
      name: row.name.trim(),
      quantity: Math.round(quantity * 100) / 100,
      unit: typeof row.unit === 'string' ? row.unit.slice(0, 20) : '',
      unitCostCents: packagePriceCents != null ? supplyUnitCostFromPackage(packagePriceCents, packageQuantity) : Math.round(unitCostCents * 100) / 100,
      ...(packagePriceCents != null ? { packagePriceCents, packageQuantity, packageUnit } : {}),
    };
  });
}

export function suppliesCostCents(supplies) {
  return validatePricingSupplies(supplies).reduce((total, row) => total + Math.round(row.quantity * row.unitCostCents), 0);
}

// Cadência por procedimento (definição da Geane): quando mandar as mensagens
// pós-procedimento, quando avisar que venceu, qual a data de retorno e quando
// marcar a nova sessão. Tudo opcional; ausente significa "vale o padrão da régua".
// Cada etapa pós-procedimento pode ter detalhe próprio em `passos`: o dia, a
// finalidade e o texto da mensagem. Quando há passos, os dias deles passam a
// ser os dias das mensagens (fonte única — `posDias` é derivado dos passos).
export const CADENCE_PURPOSES = ['assistencial', 'acompanhamento', 'manutencao', 'comercial', 'relacionamento'];
export function normalizeCadenceSteps(value) {
  if (value == null) return null;
  if (!Array.isArray(value) || value.length === 0 || value.length > 12) fail('Informe de 1 a 12 etapas para as mensagens pós-procedimento.');
  const steps = value.map(item => {
    if (!own(item)) fail('Confira as etapas da cadência.');
    const dias = Number(item.dias ?? item.offset_days ?? item.days);
    if (!Number.isInteger(dias) || dias < 0 || dias > 365) fail('Confira os dias das etapas da cadência (0 a 365).');
    const finalidade = item.finalidade ?? item.purpose ?? null;
    if (finalidade != null && !CADENCE_PURPOSES.includes(finalidade)) fail('Confira a finalidade da etapa da cadência.');
    const mensagem = typeof item.mensagem === 'string' ? item.mensagem.trim() : typeof item.message === 'string' ? item.message.trim() : '';
    if (mensagem.length > 2000) fail('A mensagem da etapa pode ter no máximo 2000 caracteres.');
    return { dias, finalidade: finalidade ?? null, mensagem: mensagem || null };
  });
  const seen = new Set();
  for (const step of steps) {
    if (seen.has(step.dias)) fail('Não repita o mesmo dia em duas etapas da cadência.');
    seen.add(step.dias);
  }
  return steps.sort((a, b) => a.dias - b.dias);
}
export function cadenceStepFor(cadence, offset) {
  const days = Number(offset);
  if (!Number.isInteger(days) || !Array.isArray(cadence?.passos)) return null;
  return cadence.passos.find(step => step.dias === days) ?? null;
}
export function normalizeProcedureCadence(value) {
  if (value == null) return null;
  if (!own(value)) fail('Confira a cadência do procedimento.');
  let posDias = null;
  const passos = normalizeCadenceSteps(value.passos ?? value.steps ?? null);
  if (passos) {
    // Fonte única: os dias das mensagens são os dias dos passos.
    posDias = passos.map(step => step.dias);
  } else {
    const days = value.posDias ?? value.postDays ?? null;
    if (days != null) {
      if (!Array.isArray(days) || days.length === 0 || days.length > 12) fail('Informe de 1 a 12 dias para as mensagens pós-procedimento.');
      posDias = [...new Set(days.map(item => {
        const number = Number(item);
        if (!Number.isInteger(number) || number < 0 || number > 365) fail('Confira os dias das mensagens pós-procedimento (0 a 365).');
        return number;
      }))].sort((a, b) => a - b);
    }
  }
  const optionalDays = key => {
    const raw = value[key];
    if (raw == null || raw === '') return null;
    const number = Number(raw);
    if (!Number.isInteger(number) || number < 0 || number > 730) fail('Confira os dias da cadência (0 a 730).');
    return number;
  };
  const avisoVencimentoDias = optionalDays('avisoVencimentoDias');
  const retornoDias = optionalDays('retornoDias');
  const novaSessaoDias = optionalDays('novaSessaoDias');
  if (posDias === null && avisoVencimentoDias === null && retornoDias === null && novaSessaoDias === null) return null;
  return { posDias, avisoVencimentoDias, retornoDias, novaSessaoDias, passos };
}

export function cadenceOverrideForCatalog(items, procedureKey) {
  if (!Array.isArray(items) || !procedureKey) return null;
  const item = items.find(row => (row.data?.procedureKey ?? row.procedureKey) === procedureKey);
  if (!item) return null;
  return normalizeProcedureCadence(item.data?.cadencia ?? item.cadencia ?? null);
}

// Preço sugerido K e detalhamento completo ("Ver cálculo" do painel).
// Devolve null quando o tempo não foi informado; ready:false quando a base
// da hora clínica está incompleta.
export function pricingForProcedure(input = {}, basis = defaultPricingBasis()) {
  const minutes = Number(input.minutes);
  if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 1440) return null;
  const hour = clinicalHourCents(basis);
  if (hour === null) return { ready: false, reason: 'Complete a base da hora clínica (custos fixos, lucro desejado, dias e horas).' };
  const marginPercent = Number(input.marginPercent);
  if (!Number.isFinite(marginPercent) || marginPercent < 0 || marginPercent > 100) return { ready: false, reason: 'Informe a margem do procedimento (0 a 100%).' };
  const timeCostCents = Math.round((hour * minutes) / 60);
  const supplies = validatePricingSupplies(input.insumos ?? input.supplies ?? []);
  const insumosCostCents = suppliesCostCents(supplies);
  const otherCostsCents = cents(input.otherCostsCents ?? input.outrosCustos ?? 0) ?? 0;
  const marginRate = marginPercent / 100;
  const baseCents = timeCostCents + insumosCostCents + otherCostsCents;
  const denominator = 1 - PRICING_TAX_RATE * (1 + marginRate);
  const suggestedPriceCents = Math.round((baseCents * (1 + marginRate)) / denominator);
  const taxParts = PRICING_TAX_PARTS.map(part => ({ ...part, amountCents: Math.round(part.rate * suggestedPriceCents) }));
  const taxTotalCents = taxParts.reduce((total, part) => total + part.amountCents, 0);
  const totalCostCents = timeCostCents + taxTotalCents + insumosCostCents + otherCostsCents;
  const marginCents = suggestedPriceCents - totalCostCents;
  const currentPriceCents = input.currentPriceCents != null ? cents(input.currentPriceCents) : input.currentPrice != null ? Math.round(Number(input.currentPrice) * 100) : null;
  const currentProfitCents = currentPriceCents == null ? null : currentPriceCents - totalCostCents;
  return {
    ready: true,
    clinicalHourCents: hour,
    minutes,
    timeCostCents,
    insumosCostCents,
    otherCostsCents,
    baseCents,
    suggestedPriceCents,
    taxParts,
    taxTotalCents,
    totalCostCents,
    marginPercent,
    marginCents,
    currentPriceCents,
    currentProfitCents,
    needsReview: currentPriceCents != null && suggestedPriceCents > currentPriceCents,
    supplies,
  };
}

// ---- Classificação do catálogo: Avulso / Pacote / Plano de recorrência ----
// Decisão de 13/12/2026: os planos moram em Procedimentos (Precificação),
// classificados ao lado de avulsos e pacotes, precificados pela mesma conta.
// A classificação convive com o `type` histórico (procedure/combo/annual-club)
// para não quebrar contratação, clubes e financeiro: um é o espelho do outro.
export const CATALOG_CLASSIFICATIONS = [
  { id: 'avulso', label: 'Avulso', type: 'procedure' },
  { id: 'pacote', label: 'Pacote', type: 'combo' },
  { id: 'plano-recorrencia', label: 'Plano de recorrência', type: 'annual-club' },
];
export const PLAN_PAYMENT_METHODS = ['Pix mensal', 'Cartão de crédito', 'Recorrência', 'Boleto', 'Pix', 'Dinheiro'];
export const BIRTHDAY_CREDIT_VALIDITIES = [
  { id: 'birthday-month', label: 'Mês do aniversário' },
  { id: 'birthday-week', label: 'Semana do aniversário' },
  { id: 'birthday-day', label: 'Dia do aniversário' },
];
const foldName = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
export const classificationLabel = id => CATALOG_CLASSIFICATIONS.find(row => row.id === id)?.label || 'Avulso';
export const typeForClassification = id => CATALOG_CLASSIFICATIONS.find(row => row.id === id)?.type || 'procedure';
export const classificationForType = type => CATALOG_CLASSIFICATIONS.find(row => row.type === type)?.id || null;

// Migração defensiva: vale a classificação salva; senão o `type` existente;
// só então o nome, e apenas nos casos inequívocos (clube/Glow/Pele em Dia =
// plano; combo/pacote = pacote). Nada é apagado nem recadastrado.
export function catalogClassificationOf(item = {}) {
  if (CATALOG_CLASSIFICATIONS.some(row => row.id === item.classification)) return item.classification;
  const byType = classificationForType(item.type);
  if (byType) return byType;
  const name = foldName(item.name);
  if (/^clube\b/.test(name) || /\bglow 365\b/.test(name) || /\bpele em dia\b/.test(name) || /\bplano de recorrencia\b/.test(name)) return 'plano-recorrencia';
  if (/\b(combo|pacote)\b/.test(name) || (item.isCombo && Number(item.sessions) > 1)) return 'pacote';
  return 'avulso';
}

// Sessões conhecidas dos planos padrão, quando o cadastro antigo não traz:
// Clube 2x = 2 aplicações, Clube 3x/Full face = 3, Pele em Dia = 12.
export function inferredPlanSessions(item = {}) {
  const sessions = Number(item.sessions);
  if (Number.isInteger(sessions) && sessions >= 1 && sessions <= 1000) return sessions;
  const name = foldName(item.name);
  if (/\b2x\b/.test(name) || /2 aplicacoes/.test(name)) return 2;
  if (/\b3x\b/.test(name) || /3 aplicacoes/.test(name) || /full face/.test(name)) return 3;
  if (item.clubKind === 'skin' || /pele em dia/.test(name)) return 12;
  return null;
}

export function defaultBirthdayCredit(item = {}) {
  // Regra da Geane (13/12/2026): membro do Clube do Botox tem R$ 200 no mês
  // do aniversário, em qualquer procedimento menos limpeza de pele. Nos
  // outros planos o benefício começa desligado, mas editável no plano.
  const isBotoxClub = item.clubKind === 'botox' || /clube do botox|glow 365|^clube [23]x$|^clube full face$/.test(foldName(item.name));
  return { enabled: isBotoxClub, amountCents: 20000, validity: 'birthday-month', excludedProcedures: ['Limpeza de pele'] };
}

export function normalizeBirthdayCredit(value, item = {}) {
  if (value == null) return defaultBirthdayCredit(item);
  if (!own(value)) fail('Confira o crédito de aniversário do plano.');
  const amountCents = cents(value.amountCents ?? (value.amount != null ? Math.round(Number(value.amount) * 100) : null));
  if (amountCents === null) fail('Informe o valor do crédito de aniversário.');
  const validity = value.validity || 'birthday-month';
  if (!BIRTHDAY_CREDIT_VALIDITIES.some(row => row.id === validity)) fail('Confira a validade do crédito de aniversário.');
  const excluded = value.excludedProcedures ?? value.excluded ?? [];
  if (!Array.isArray(excluded) || excluded.length > 40 || excluded.some(row => typeof row !== 'string' || !row.trim() || row.length > 120)) fail('Confira os procedimentos excluídos do crédito de aniversário.');
  return { enabled: value.enabled !== false, amountCents, validity, excludedProcedures: [...new Set(excluded.map(row => row.trim()))] };
}

// Composição do clube/pacote a partir dos procedimentos avulsos
// (28/12/2026, pedido da Geane para precificar certo): cada linha guarda o
// avulso escolhido, a quantidade (sessões daquele procedimento) e o preço
// avulso no momento de montar. A tela resolve o preço atual do catálogo
// quando o avulso ainda existe; o valor guardado é o retrato de reserva.
export function normalizeCatalogComponents(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 40) fail('Confira os procedimentos avulsos do clube ou pacote.');
  const seen = new Set();
  return value.map(row => {
    if (!own(row) || !slug(row.catalogId) || seen.has(row.catalogId)) fail('Confira os procedimentos avulsos do clube ou pacote.');
    seen.add(row.catalogId);
    const quantity = Number(row.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) fail('Informe a quantidade de cada procedimento avulso (1 a 1000).');
    const unitPriceCents = cents(row.unitPriceCents);
    if (unitPriceCents === null) fail('Confira o preço avulso de cada procedimento do clube ou pacote.');
    const name = String(row.name ?? '').trim();
    if (!name || name.length > 240) fail('Confira o nome de cada procedimento avulso do clube ou pacote.');
    return { catalogId: row.catalogId, name, quantity, unitPriceCents };
  });
}

// A conta que ela pediu ver: soma no avulso x preço do clube/pacote =
// desconto/economia em R$ e %. Preço acima da soma aparece como acréscimo
// (desconto negativo), sem esconder.
export function catalogComponentsTotals(components = [], priceCents = null) {
  const rows = normalizeCatalogComponents(components).map(row => ({ ...row, subtotalCents: row.quantity * row.unitPriceCents }));
  const avulsoCents = rows.reduce((sum, row) => sum + row.subtotalCents, 0);
  const sessions = rows.reduce((sum, row) => sum + row.quantity, 0);
  const charged = priceCents == null ? null : cents(priceCents);
  const discountCents = charged === null ? null : avulsoCents - charged;
  return {
    rows, sessions, avulsoCents, priceCents: charged, discountCents,
    discountPercent: discountCents === null || !avulsoCents ? null : Math.round((discountCents / avulsoCents) * 1000) / 10,
  };
}

// Campos do plano/pacote persistidos no próprio item do catálogo (sem
// cadastro duplicado): vigência, valor mensal, formas aceitas e benefícios.
// Relacionamento/Início leem daqui (clinic-settings → items[].benefits).
export function normalizeCatalogPlanFields(value = {}, item = {}) {
  const classification = catalogClassificationOf({ ...item, classification: value.classification ?? item.classification });
  const plan = own(value.plan) ? value.plan : own(item.plan) ? item.plan : {};
  const validityMonths = plan.validityMonths == null ? 12 : Number(plan.validityMonths);
  if (!Number.isInteger(validityMonths) || validityMonths < 1 || validityMonths > 60) fail('Informe a vigência do plano em meses (1 a 60; padrão: 12).');
  const priceCents = item.price == null ? null : Math.round(Number(item.price) * 100);
  let monthlyPriceCents = plan.monthlyPriceCents == null ? null : cents(plan.monthlyPriceCents);
  if (plan.monthlyPriceCents != null && monthlyPriceCents === null) fail('Confira o valor mensal do plano.');
  if (monthlyPriceCents === null && classification === 'plano-recorrencia' && priceCents != null && validityMonths > 0) monthlyPriceCents = Math.round(priceCents / validityMonths);
  const methods = plan.paymentMethods ?? null;
  if (methods != null && (!Array.isArray(methods) || methods.length > PLAN_PAYMENT_METHODS.length || methods.some(row => !PLAN_PAYMENT_METHODS.includes(row)))) fail('Confira as formas de pagamento aceitas no plano.');
  const benefits = own(value.benefits) ? value.benefits : own(item.benefits) ? item.benefits : null;
  const components = classification === 'avulso' ? [] : normalizeCatalogComponents(value.components ?? item.components ?? []);
  return {
    classification,
    components,
    plan: classification === 'avulso' ? null : {
      validityMonths: classification === 'plano-recorrencia' ? validityMonths : (plan.validityMonths == null ? null : validityMonths),
      monthlyPriceCents: classification === 'plano-recorrencia' ? monthlyPriceCents : null,
      paymentMethods: methods ? [...new Set(methods)] : (classification === 'plano-recorrencia' ? ['Pix mensal', 'Cartão de crédito', 'Recorrência'] : []),
    },
    benefits: classification === 'plano-recorrencia'
      ? { birthdayCredit: normalizeBirthdayCredit(benefits?.birthdayCredit ?? null, item) }
      : null,
  };
}

// Enriquece um item existente para leitura (lista, selo, aniversariantes)
// sem gravar nada: classificação, sessões e benefícios padrão aparecem
// mesmo antes de a Geane salvar o item pela primeira vez.
export function withCatalogClassification(item = {}) {
  try {
    const fields = normalizeCatalogPlanFields(item, item);
    const sessions = fields.classification === 'avulso' ? (item.sessions ?? null) : inferredPlanSessions(item);
    return { ...item, ...fields, sessions, type: typeForClassification(fields.classification), isCombo: fields.classification !== 'avulso' };
  } catch {
    return { ...item, classification: catalogClassificationOf(item) };
  }
}

// Regra do crédito pronta para Relacionamento/Início exibirem o selo.
export function birthdayCreditRule(item = {}) {
  const enriched = withCatalogClassification(item);
  if (enriched.classification !== 'plano-recorrencia') return null;
  const credit = enriched.benefits?.birthdayCredit;
  if (!credit?.enabled || !(credit.amountCents > 0)) return null;
  return {
    planId: enriched.id ?? null,
    planName: enriched.name ?? '',
    amountCents: credit.amountCents,
    validity: credit.validity,
    validityLabel: BIRTHDAY_CREDIT_VALIDITIES.find(row => row.id === credit.validity)?.label || 'Mês do aniversário',
    excludedProcedures: credit.excludedProcedures,
  };
}

// A conta do plano/pacote: mesma fórmula por sessão (tempo + insumos +
// outros, margem e 20% sobre o sugerido), multiplicada pelas sessões.
// Margem visível = preço cobrado − custo das sessões − 20% sobre o cobrado.
export function planPricingForProcedure(input = {}, basis = defaultPricingBasis()) {
  const sessions = Number(input.sessions);
  if (!Number.isInteger(sessions) || sessions < 1 || sessions > 1000) return null;
  const perSession = pricingForProcedure({ ...input, currentPriceCents: null, currentPrice: null }, basis);
  if (!perSession) return null;
  if (!perSession.ready) return perSession;
  const chargedCents = input.currentPriceCents != null ? cents(input.currentPriceCents)
    : input.currentPrice != null ? Math.round(Number(input.currentPrice) * 100) : null;
  const sessionsBaseCents = perSession.baseCents * sessions;
  const suggestedPriceCents = perSession.suggestedPriceCents * sessions;
  const taxOnChargedCents = chargedCents == null ? null : Math.round(chargedCents * PRICING_TAX_RATE);
  const marginCents = chargedCents == null ? null : chargedCents - sessionsBaseCents - taxOnChargedCents;
  return {
    ...perSession,
    sessions,
    perSessionBaseCents: perSession.baseCents,
    perSessionSuggestedCents: perSession.suggestedPriceCents,
    sessionsBaseCents,
    suggestedPriceCents,
    taxParts: perSession.taxParts.map(part => ({ ...part, amountCents: part.amountCents * sessions })),
    taxTotalCents: perSession.taxTotalCents * sessions,
    totalCostCents: perSession.totalCostCents * sessions,
    marginCents: perSession.marginCents * sessions,
    currentPriceCents: chargedCents,
    currentProfitCents: marginCents,
    chargedMarginCents: marginCents,
    chargedMarginPercent: chargedCents ? Math.round((marginCents / chargedCents) * 1000) / 10 : null,
    taxOnChargedCents,
    needsReview: chargedCents != null && suggestedPriceCents > chargedCents,
  };
}

// Precificação do clube/pacote a partir da composição de avulsos
// (28/12/2026, foto da Geane: a conta abaixo não acompanhava a composição).
// Soma, por avulso x quantidade: tempo (hora clínica), insumos e outros
// custos daquele procedimento. Imposto/inadimplência/cartão (20%) e a
// margem do clube/pacote incidem sobre o total, igual à fórmula de sempre.
// rows: [{name, quantity, minutes, insumos, otherCostsCents}]
export function componentsPlanPricing(rows = [], input = {}, basis = defaultPricingBasis()) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const hour = clinicalHourCents(basis);
  if (hour === null) return { ready: false, reason: 'Complete a base da hora clínica (custos fixos, lucro desejado, dias e horas).' };
  const marginPercent = Number(input.marginPercent ?? 0);
  if (!Number.isFinite(marginPercent) || marginPercent < 0 || marginPercent > 100) return { ready: false, reason: 'Informe a margem do clube ou pacote (0 a 100%).' };
  const breakdown = [];
  let minutes = 0, timeCostCents = 0, insumosCostCents = 0, otherCostsCents = 0, sessions = 0;
  for (const row of rows) {
    const quantity = Number(row.quantity);
    const rowMinutes = Number(row.minutes);
    if (!Number.isInteger(quantity) || quantity < 1 || !Number.isFinite(rowMinutes) || rowMinutes <= 0) {
      return { ready: false, reason: `Confira o tempo de "${row.name || 'procedimento avulso'}" para a precificação acompanhar a composição.` };
    }
    const rowTime = Math.round((hour * rowMinutes) / 60) * quantity;
    const rowInsumos = suppliesCostCents(row.insumos || []) * quantity;
    const rowOther = (cents(row.otherCostsCents ?? 0) ?? 0) * quantity;
    breakdown.push({ name: row.name || '', quantity, minutes: rowMinutes * quantity, timeCostCents: rowTime, insumosCostCents: rowInsumos, otherCostsCents: rowOther, baseCents: rowTime + rowInsumos + rowOther });
    minutes += rowMinutes * quantity; timeCostCents += rowTime; insumosCostCents += rowInsumos; otherCostsCents += rowOther; sessions += quantity;
  }
  // Outros custos próprios do clube/pacote (por sessão do campo) somam à parte.
  const ownOther = (cents(input.otherCostsCents ?? 0) ?? 0) * sessions;
  otherCostsCents += ownOther;
  const baseCents = timeCostCents + insumosCostCents + otherCostsCents;
  const marginRate = marginPercent / 100;
  const suggestedPriceCents = Math.round((baseCents * (1 + marginRate)) / (1 - PRICING_TAX_RATE * (1 + marginRate)));
  const taxParts = PRICING_TAX_PARTS.map(part => ({ ...part, amountCents: Math.round(part.rate * suggestedPriceCents) }));
  const taxTotalCents = taxParts.reduce((t, part) => t + part.amountCents, 0);
  const totalCostCents = baseCents + taxTotalCents;
  const chargedCents = input.currentPriceCents != null ? cents(input.currentPriceCents)
    : input.currentPrice != null ? Math.round(Number(input.currentPrice) * 100) : null;
  const taxOnChargedCents = chargedCents == null ? null : Math.round(chargedCents * PRICING_TAX_RATE);
  const profitCents = chargedCents == null ? null : chargedCents - baseCents - taxOnChargedCents;
  return {
    ready: true, fromComponents: true, breakdown,
    clinicalHourCents: hour, minutes, timeCostCents, insumosCostCents, otherCostsCents,
    baseCents, sessions, perSessionBaseCents: Math.round(baseCents / sessions), sessionsBaseCents: baseCents,
    suggestedPriceCents, taxParts, taxTotalCents, totalCostCents,
    marginPercent, marginCents: suggestedPriceCents - totalCostCents,
    currentPriceCents: chargedCents, currentProfitCents: profitCents,
    chargedMarginCents: profitCents,
    chargedMarginPercent: chargedCents ? Math.round((profitCents / chargedCents) * 1000) / 10 : null,
    taxOnChargedCents,
    needsReview: chargedCents != null && suggestedPriceCents > chargedCents,
  };
}


// ---- Preço de custo e trava de cobrança (13/12/2026) ----
// Preço de custo = o valor que empata a conta: (tempo + insumos + outros)
// dividido por (1 − 20%), porque imposto/inadimplência/cartão incidem sobre
// o valor cobrado. É o preço sugerido com margem zero. Cobrar abaixo disso
// é prejuízo; só passa marcando "cortesia" explicitamente.
export function procedureCostCents(item = {}, basis = defaultPricingBasis()) {
  const sessions = Number(item.sessions);
  const pricing = pricingForProcedure({
    minutes: item.minutes ?? null, marginPercent: 0,
    insumos: item.insumos || [], otherCostsCents: item.otherCostsCents ?? null,
  }, basis);
  if (!pricing?.ready) return null;
  const count = catalogClassificationOf(item) !== 'avulso' && Number.isInteger(sessions) && sessions >= 1 ? sessions : 1;
  return pricing.suggestedPriceCents * count;
}
export function checkPriceAgainstCost({ amountCents, costCents, courtesy = false } = {}) {
  const amount = Number(amountCents), cost = Number(costCents);
  if (!Number.isFinite(cost) || cost <= 0 || !Number.isFinite(amount)) return { ok: true, belowCost: false, amountCents: amount, costCents: null };
  const belowCost = Math.round(amount) < Math.round(cost);
  return { ok: !belowCost || courtesy === true, belowCost, amountCents: Math.round(amount), costCents: Math.round(cost), shortfallCents: belowCost ? Math.round(cost) - Math.round(amount) : 0 };
}
const supplyKey = row => `${String(row?.name || '').trim().toLowerCase()}|${String(row?.unit || '').trim().toLowerCase()}`;
// Painel geral de insumos: editar o custo unitário vale para o mesmo insumo
// em todos os procedimentos que o usam (nome + unidade), e os preços
// sugeridos recalculam a partir daí. Devolve os itens alterados (cópias).
export function applySupplyUnitCost(items = [], { name, unit = '', unitCostCents } = {}) {
  const key = supplyKey({ name, unit });
  const cost = Number(unitCostCents);
  if (!String(name || '').trim() || !Number.isFinite(cost) || cost < 0) fail('Confira o insumo e o custo unitário.');
  const changed = [];
  for (const item of items) {
    if (!(item.insumos || []).some(row => supplyKey(row) === key)) continue;
    changed.push({ ...item, insumos: item.insumos.map(row => supplyKey(row) === key ? { ...row, unitCostCents: Math.round(cost * 100) / 100 } : row) });
  }
  return changed;
}
// Editar o insumo (nome, unidade e custo — direto ou por embalagem) vale
// para o mesmo insumo em todos os procedimentos que o usam. Devolve os
// itens alterados (cópias), sem mutar os originais.
export function applySupplyEdit(items = [], { name, unit = '', newName, newUnit, unitCostCents, packagePriceCents = null, packageQuantity = null, packageUnit = '' } = {}) {
  const key = supplyKey({ name, unit });
  const finalName = String(newName ?? name ?? '').trim();
  const finalUnit = String(newUnit ?? unit ?? '').trim().slice(0, 20);
  if (!String(name || '').trim() || !finalName || finalName.length > 120) fail('Confira o nome do insumo.');
  const byPackage = packagePriceCents != null && packageQuantity != null;
  const cost = byPackage ? supplyUnitCostFromPackage(packagePriceCents, packageQuantity) : Number(unitCostCents);
  if (!Number.isFinite(cost) || cost < 0) fail('Confira o custo unitário do insumo.');
  const changed = [];
  for (const item of items) {
    if (!(item.insumos || []).some(row => supplyKey(row) === key)) continue;
    changed.push({ ...item, insumos: item.insumos.map(row => {
      if (supplyKey(row) !== key) return row;
      const { packagePriceCents: _p, packageQuantity: _q, packageUnit: _u, ...rest } = row;
      return { ...rest, name: finalName, unit: finalUnit, unitCostCents: Math.round(cost * 100) / 100,
        ...(byPackage ? { packagePriceCents: Math.round(Number(packagePriceCents)), packageQuantity: Math.round(Number(packageQuantity) * 100) / 100, packageUnit: String(packageUnit || '').trim().slice(0, 20) } : {}) };
    }) });
  }
  return changed;
}
// Apagar o insumo remove ele da composição de todos os procedimentos que o
// usam (a tela avisa onde é usado e pede confirmação reforçada antes).
export function removeSupply(items = [], { name, unit = '' } = {}) {
  const key = supplyKey({ name, unit });
  if (!String(name || '').trim()) fail('Confira o insumo.');
  const changed = [];
  for (const item of items) {
    if (!(item.insumos || []).some(row => supplyKey(row) === key)) continue;
    changed.push({ ...item, insumos: item.insumos.filter(row => supplyKey(row) !== key) });
  }
  return changed;
}
export function aggregateSupplies(items = []) {
  const byKey = new Map();
  for (const item of items) for (const row of item.insumos || []) {
    const name = String(row.name || '').trim(); if (!name) continue;
    const key = supplyKey(row);
    const entry = byKey.get(key) || { key, name, unit: row.unit || '', costs: new Set(), packages: new Set(), usages: [] };
    if (row.packagePriceCents != null && row.packageQuantity != null) entry.packages.add(`${row.packagePriceCents}|${row.packageQuantity}|${row.packageUnit || ''}`);
    entry.costs.add(Number(row.unitCostCents) || 0);
    const usage = entry.usages.find(u => u.procedureId === item.id);
    if (usage) usage.quantity += Number(row.quantity) || 0;
    else entry.usages.push({ procedureId: item.id, procedure: item.name, quantity: Number(row.quantity) || 0 });
    byKey.set(key, entry);
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    .map(entry => ({ ...entry, costs: [...entry.costs].sort((a, b) => a - b), packages: [...entry.packages].map(text => { const [price, quantity, pkgUnit] = text.split('|'); return { packagePriceCents: Number(price), packageQuantity: Number(quantity), packageUnit: pkgUnit || '' }; }) }));
}

// Simulador: faturamento = quantidade × preço atual; lucro = quantidade × lucro atual.
export function simulateProcedureRevenue(pricing, quantity) {
  if (!pricing?.ready || pricing.currentPriceCents == null || pricing.currentProfitCents == null) return null;
  const amount = Number(quantity);
  if (!Number.isInteger(amount) || amount < 1 || amount > 10000) return null;
  return { quantity: amount, revenueCents: amount * pricing.currentPriceCents, profitCents: amount * pricing.currentProfitCents };
}

// No navegador, o módulo expõe a mesma fórmula em globalThis para os
// scripts clássicos (pricing-ui.js). No Node, os exports acima bastam.
if (typeof globalThis !== 'undefined') {
  globalThis.GeanePricingLib = {
    PRICING_TAX_PARTS, PRICING_TAX_RATE, PRICING_MARGIN_MIN, PRICING_MARGIN_MAX,
    PRICING_BASIS_CATALOG_ID, defaultPricingBasis, validatePricingBasis,
    pricingBasisTotals, clinicalHourCents, validatePricingSupplies,
    suppliesCostCents, normalizeProcedureCadence, cadenceOverrideForCatalog,
    pricingForProcedure, simulateProcedureRevenue,
    CATALOG_CLASSIFICATIONS, PLAN_PAYMENT_METHODS, BIRTHDAY_CREDIT_VALIDITIES,
    classificationLabel, typeForClassification, classificationForType,
    catalogClassificationOf, inferredPlanSessions, defaultBirthdayCredit,
    normalizeBirthdayCredit, normalizeCatalogPlanFields,
    withCatalogClassification, birthdayCreditRule, planPricingForProcedure,
    normalizeCatalogComponents, catalogComponentsTotals, componentsPlanPricing,
    procedureCostCents, checkPriceAgainstCost, applySupplyUnitCost, applySupplyEdit, removeSupply, supplyUnitCostFromPackage, aggregateSupplies,
  };
}
