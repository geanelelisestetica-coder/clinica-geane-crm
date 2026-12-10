# Grade Clínica — plano de implementação (prévia)

Data: 2026-12-08. Trabalho só na cópia isolada `~/workspace/crm-transfer/work/clinica-geane`.
Nada vai para produção sem aprovação da Geane. Site ao vivo NÃO tocado.

## Bloqueio conhecido (fora do meu alcance)
- O protótipo "Grade Clínica" (https://gege-estudio-da-clinica.compassionateraven.chatgpt.site)
  NÃO foi lido: `browser.open` falhou (upstream fetch failed) e a instrução do runtime foi não
  repetir a tentativa por nenhum outro meio. Nenhum ZIP com `dist/grade.html` existe no disco.
- O agente pai precisa buscar o protótipo por tarefa de navegador ao vivo e entregar
  HTML/CSS e capturas. Sem isso, o layout segue a linguagem Luxury Executive atual
  (azul-marinho #273454, champagne #C9A96A) e a estrutura pedida, sem o visual exato da grade.

## Seis telas (navegação nova)
- Início = dashboard atual (Meu dia + contadores) — rota `dashboard`.
- Agenda = agenda atual — rota `agenda`. Dia padrão no celular (≤768px), Semana no
  computador; escolha explícita salva em localStorage e prevalece.
- Pacientes = lista de pacientes + aba "Glow 365 · Clube do Botox" — rota
  `relationship-patients`. Clubes NÃO ficam em Gestão (correção da Geane).
- Relacionamento = Semana + Kanban + Campanhas (+ Regras) — rotas
  `relationship-week`, `relationship-board`, `campaigns`.
- Gestão = Financeiro + Métricas + Procedimentos e precificação — rota nova `gestao`
  (rotas `finance`/`metrics` continuam existindo como links profundos).
- Avisos = tela nova — rota `avisos`. Sino no topbar sempre visível, com selo de contagem.
- Configurações e Cópias de segurança continuam, como grupo de utilidades no menu.

## Agenda
- Topbar fixa (sticky) no desktop e no celular, com sino sempre visível.
- Controles da agenda (Hoje / dia-semana / data) fixos abaixo do topbar ao rolar.
- Botão "Hoje" e sino sempre visíveis (verificado por captura em 390px e 1440px).

## Clubes — "Glow 365 · Clube do Botox" (em Pacientes)
- Módulo renomeado; por paciente com clube: contrato (título + vigência), vencimento
  (data fim + selo de renovação, janela de 45 dias) e cobrança (parcelas do clube:
  valores, vencimentos, status — dados financeiros do sistema, agrupados como
  "Cobrança (Asaas)" conforme a Geane; o sistema NÃO guarda ID/link do Asaas —
  link/sincronização de status é passo seguinte, se ela quiser).
- Clube da Pele continua ao lado (Clube da Pele em Dia). "Glow 365" segue como nome do
  módulo; a equivalência exata Glow 365 = plano anual de pele continua sem confirmação
  (GLOW_365_STATUS='unconfirmed' no código).

## Procedimentos e precificação (em Gestão) — fórmula exata do painel
- Hora clínica = (custos fixos + lucro desejado) ÷ (dias/mês × horas/dia).
  Base levantada: custos fixos R$ 5.080,30 + lucro R$ 10.000,00 = R$ 15.080,30;
  20 dias × 6 h = 120 h; hora = R$ 125,67.
- Por procedimento: A = minutos; B = A÷60; C = 125,67 × B (tempo); G = soma dos
  insumos; O = outros custos; D = 6%×K (imposto), E = 2%×K (inadimplência),
  F = 12%×K (cartão) — total 20% sobre K; H = C+D+E+F+G+O (custo total);
  I = margem do procedimento (20%–45%); J = H×I; K = H×(1+I), forma fechada
  K = ((C+G+O)×(1+I)) ÷ (1 − 0,20×(1+I)); lucro atual Q = preço atual L − H.
- Conferência (botox terço superior e nefertite, 60 min, 40%): C 125,67; G 265,04;
  K = (390,71×1,40)÷(1−0,20×1,40) = 759,71; H 542,65; atual 990,00; lucro 447,35.
- "Preços para revisar" = sugerido K MAIOR que o atual L.
- Simulador: procedimento + quantidade; faturamento = qtd × preço atual;
  lucro = qtd × lucro atual.
- Campos editáveis por procedimento: tempo, preço atual, margem %, insumos
  (nome, quantidade, unidade, custo unitário) e quantidades, outros custos.
- Cadência (novidade do CRM, não existe no painel): por procedimento, editável —
  dias das mensagens pós-procedimento, dias para avisar que venceu, dias para
  retorno, dias para nova sessão. Reaproveita as réguas existentes
  (PROCEDURE_CATALOG): posDias substitui os dias padrão; avisoVencimentoDias
  adiciona etapa de aviso; retornoDias adiciona etapa de retorno; novaSessaoDias
  substitui a manutenção (meses/dias). Salva no item do catálogo; o motor
  (procedurePlan) aplica o override; sem override, vale o padrão.
- VALORES (confirmado pela Geane em 08/12/2026 — lista de 21 procedimentos É a
  que ela usa, pode replicar): a base (12 custos fixos, lucro desejado, 20 dias,
  6 h/dia) vem pré-preenchida com os valores do painel, editável. Os 21
  procedimentos vêm com tempo, margem, preço atual e insumos do painel
  publicado (lido como literal de dados, sem executar JS): `lib/procedure-pricing.js`
  extrai `procedureCosts` e anexa minutos/margem/outros/insumos a cada item;
  em produção chegam pelo leitor do painel; na prévia, pelo seed local
  `scripts/pricing-panel-seed.mjs` (não vai para produção). Conferência: botox
  terço superior G R$ 265,04, K R$ 759,71, H R$ 542,65, lucro R$ 447,35;
  Peim e Limpeza de pele com preço para revisar. O motor arredonda cada imposto
  para centavos, então K/H podem diferir do painel em poucos centavos.
- CLUBES NA PRECIFICAÇÃO: o painel tem composição só do Clube da pele (14
  insumos, R$ 1.075,61, "Não precificado" — sem preço sugerido, só custo da
  composição). O Clube do Botox NÃO tem composição no painel (0 ocorrências de
  "clube do botox" no bundle lido em 09/12/2026): fica com a lista vazia,
  editável. A composição do Clube da pele vai para o clube padrão
  (Clube da Pele em Dia, id `club-skin`) em `buildClinicCatalog`.
- TAXA DE CARTÃO: mantida em 12% — valor máximo, conservador, a pedido dela
  (a taxa atual está um pouco menor). 6% imposto + 2% inadimplência + 12%
  cartão = 20% sobre o preço sugerido.

## Avisos (tela nova)
- Agrega: tarefas vencidas, confirmações de hoje, renovações de clube (≤45 dias),
  recebíveis vencidos, procedimentos vencidos sem retorno. Contagem no sino.
- Lógica pura em `public/avisos-lib.js` (ESM + globalThis), testada em Node.

## Arquivos
- Novos: `lib/procedure-costing.js` (fórmula + cadência + base), `public/avisos-lib.js`,
  `public/avisos-ui.js`, `public/pricing-ui.js`, `public/grade-clinica.css`,
  `scripts/grade-clinica.test.mjs`, `scripts/pricing-panel-seed.mjs` (só prévia).
- Alterados: `lib/procedure-pricing.js` (lê `procedureCosts` do painel: minutos,
  margem, outros custos e insumos; nomes com espaços normalizados),
  `lib/clinic-settings.js` (campos novos no item do catálogo +
  PRICING_BASIS_CATALOG_ID; Clube da Pele em Dia herda a composição do
  "Clube da pele" publicado), `lib/clinic-settings-repository.js` (base separada
  na leitura + ação `clinic-pricing-basis-save` via `apply_clinic_catalog`,
  id reservado `pricing-basis`), `lib/relationship-engine.js` (override de
  cadência no procedurePlan + threading + catálogo efetivo),
  `scripts/complete-routine-preview.mjs` (pricingBasis em memória + ação + seed
  do painel como catálogo publicado + composição do clube na fixture),
  `scripts/deployment-files.mjs` (6 arquivos novos no manifesto),
  `public/index.html` (sino + CSS + ASSET_VERSION 2026-12-08.4),
  `public/app.js` (rotas gestao/avisos, aliases, bundles),
  `public/premium-ui.js` (seis itens + utilidades), `public/dashboard-ui.js`
  (padrão Dia/Semana por viewport + ramo gestao), `public/finance-ui.js`
  (ramo gestao), `public/relationship-ui.js` (abas em Pacientes + clubes +
  cobrança), `scripts/deployment-files.mjs` (novos arquivos no manifesto).
- Base de precificação: linha reservada `pricing-basis` na tabela clinic_catalog
  (upsert genérico `apply_clinic_catalog`, com trava otimista e auditoria);
  `readClinicSettings` separa a linha dos itens do catálogo.

## Prévia no celular
- Servidor de prévia local em `http://127.0.0.1:3344` (dados fictícios, sem
  banco, sem escrita em produção). Capturas em
  `~/workspace/crm-transfer/revisao-2026-12-08/grade-clinica/` (desktop 1440×900
  e mobile 390×844, 21 imagens + `relatorio-capturas.json`).
- Túnel público para o celular: cloudflared bloqueado pelo proxy de saída
  (api.trycloudflare.com devolve 403); SSH direto resetado pelo proxy. O túnel
  via Pinggy (SSH na porta 443 pelo proxy) foi tentado e a aprovação expirou
  sem resposta — NÃO foi executado e não deve ser repetido sem a Geane pedir.
  Sem túnel no momento: a prévia só abre nesta VM. Opções para o pai decidir
  com ela: (a) aprovar a tentativa do túnel Pinggy; (b) ver a prévia pelo
  navegador da VM; (c) deploy de preview numa branch que não seja a main —
  só com variáveis de ambiente isoladas, nunca apontando para o banco de
  produção. NUNCA apontar prévia pública para o banco de produção.
- Ajustes visuais feitos após as capturas: "Sem horário" sem quebrar a palavra
  na agenda; busca do topbar a 390px (o botão "Tema escuro" some do topbar no
  celular — a troca continua no Início); título "Avisos" sem duplicar.

## Verificação
- `npm run check` verde (testes incluem a fórmula com os números de conferência
  do botox e a regra de revisar).
- Capturas Playwright: Início, Agenda, Pacientes (+ aba clubes), Relacionamento,
  Gestão (+ precificação), Avisos — desktop 1440×900 e celular 390×844;
  conferir overflow horizontal, botão Hoje e sino sempre visíveis.
