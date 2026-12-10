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
    return {
      id: slug(row.id) ? row.id : `insumo-${index + 1}`,
      name: row.name.trim(),
      quantity: Math.round(quantity * 100) / 100,
      unit: typeof row.unit === 'string' ? row.unit.slice(0, 20) : '',
      unitCostCents: Math.round(unitCostCents * 100) / 100,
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
  };
}
