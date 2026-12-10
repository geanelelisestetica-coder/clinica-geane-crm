// Seed do painel de precificação para a PRÉVIA isolada (não vai para produção).
// Fonte (leitura apenas, sem executar JS): painel publicado em
// https://painel-precificacao-geane.vercel.app/ — bundle lido em 2026-12-09.
// Lista confirmada pela Geane em 2026-12-08: 21 procedimentos + Clube da pele.
// O Clube do Botox tem duas variantes no painel dela — "Clube 2x" e "Clube 3x"
// — mas a composição delas só existe no navegador do computador dela (o painel
// salva os dados só no navegador local): o bundle publicado só traz o Clube da
// pele, com 14 insumos e R$ 1.075,61. NÃO inventar a composição do 2x/3x: no
// catálogo elas ficam com a lista vazia, editável, até a Geane exportar o JSON
// do painel (Dados e backup → exportar JSON) ou informar os insumos.
// Em produção os mesmos dados chegam pelo leitor do painel
// (lib/procedure-pricing.js), sem este arquivo.
// Conferência da fórmula (base R$ 125,67/h): botox terço superior G R$ 265,04,
// K R$ 759,71, H R$ 542,65, lucro R$ 447,35; Peim e Limpeza de pele com
// preço para revisar. Taxa de cartão mantida em 12% (valor máximo,
// conservador, a pedido da Geane) — 6% imposto + 2% inadimplência + 12% cartão.
export const PRICING_PANEL_SEED = [
 {
  "id": "pricing-003",
  "name": "Preenchimento",
  "procedureKey": "filler",
  "price": 1100,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 90,
  "marginPercent": 40,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 5,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Lidocaina com vaso",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 500
   },
   {
    "id": "insumo-4",
    "name": "Cotonete",
    "quantity": 3,
    "unit": "Unidades",
    "unitCostCents": 7
   },
   {
    "id": "insumo-5",
    "name": "Seringa Botox",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 170
   },
   {
    "id": "insumo-6",
    "name": "Seringa 3ml",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 33
   },
   {
    "id": "insumo-7",
    "name": "Lidocaina sem vaso",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 43.9
   },
   {
    "id": "insumo-8",
    "name": "Acido hialuronico",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30000
   },
   {
    "id": "insumo-9",
    "name": "Agulha 22g",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-10",
    "name": "Touca",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-11",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-12",
    "name": "Luva",
    "quantity": 4,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-13",
    "name": "Lençol",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-14",
    "name": "Band aid liquido",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 320
   },
   {
    "id": "insumo-15",
    "name": "canula",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 1390
   }
  ]
 },
 {
  "id": "pricing-004",
  "name": "Botox terço superior e nefertite",
  "procedureKey": "botox",
  "price": 990,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 60,
  "marginPercent": 40,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-4",
    "name": "Clorexidina",
    "quantity": 5,
    "unit": "ml",
    "unitCostCents": 10
   },
   {
    "id": "insumo-5",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-6",
    "name": "Luva",
    "quantity": 4,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-7",
    "name": "Lençol",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-8",
    "name": "Seringa 3ml",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 33
   },
   {
    "id": "insumo-9",
    "name": "Agulha 22g",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-10",
    "name": "Soro 10 ml",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 200
   },
   {
    "id": "insumo-11",
    "name": "Seringa Botox",
    "quantity": 4,
    "unit": "Unidades",
    "unitCostCents": 170
   },
   {
    "id": "insumo-12",
    "name": "Toxina botulínica Nabota 200u",
    "quantity": 55,
    "unit": "Unidades",
    "unitCostCents": 450
   }
  ]
 },
 {
  "id": "pricing-005",
  "name": "Bioestimulador redenx e sculptra",
  "procedureKey": "biostimulator",
  "price": 2500,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 60,
  "marginPercent": 38,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 20,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-4",
    "name": "Clorexidina",
    "quantity": 5,
    "unit": "ml",
    "unitCostCents": 10
   },
   {
    "id": "insumo-5",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-6",
    "name": "Luva",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-7",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-8",
    "name": "Seringa 3ml",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 33
   },
   {
    "id": "insumo-9",
    "name": "Agulha 22g",
    "quantity": 3,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-10",
    "name": "NCTC",
    "quantity": 5,
    "unit": "ml",
    "unitCostCents": 5040
   },
   {
    "id": "insumo-11",
    "name": "Torneira 3 vias",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 100
   },
   {
    "id": "insumo-12",
    "name": "Redenx",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 90000
   },
   {
    "id": "insumo-13",
    "name": "canula",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 1390
   },
   {
    "id": "insumo-14",
    "name": "Cotonete",
    "quantity": 3,
    "unit": "Unidades",
    "unitCostCents": 7
   },
   {
    "id": "insumo-15",
    "name": "Band aid liquido",
    "quantity": 2,
    "unit": "ml",
    "unitCostCents": 320
   },
   {
    "id": "insumo-16",
    "name": "Seringa Botox",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 170
   },
   {
    "id": "insumo-17",
    "name": "Lidocaina sem vaso",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 43.9
   }
  ]
 },
 {
  "id": "pricing-006",
  "name": "Bioestimulador radiesse",
  "procedureKey": "biostimulator",
  "price": 1900,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 60,
  "marginPercent": 40,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-4",
    "name": "Clorexidina",
    "quantity": 5,
    "unit": "ml",
    "unitCostCents": 10
   },
   {
    "id": "insumo-5",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-6",
    "name": "Luva",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-7",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-8",
    "name": "Seringa 3ml",
    "quantity": 3,
    "unit": "Unidades",
    "unitCostCents": 33
   },
   {
    "id": "insumo-9",
    "name": "Agulha 22g",
    "quantity": 3,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-10",
    "name": "NCTC",
    "quantity": 1.5,
    "unit": "ml",
    "unitCostCents": 5040
   },
   {
    "id": "insumo-11",
    "name": "Torneira 3 vias",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 100
   },
   {
    "id": "insumo-12",
    "name": "Radiesse",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 72000
   },
   {
    "id": "insumo-13",
    "name": "canula",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 1390
   },
   {
    "id": "insumo-14",
    "name": "Cotonete",
    "quantity": 3,
    "unit": "Unidades",
    "unitCostCents": 7
   },
   {
    "id": "insumo-15",
    "name": "Band aid liquido",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 320
   },
   {
    "id": "insumo-16",
    "name": "Seringa Botox",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 170
   },
   {
    "id": "insumo-17",
    "name": "Lidocaina sem vaso",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 43.9
   }
  ]
 },
 {
  "id": "pricing-007",
  "name": "Argibenone+ GHK +PN",
  "procedureKey": "other",
  "price": 1100,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 40,
  "marginPercent": 40,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-4",
    "name": "Clorexidina",
    "quantity": 5,
    "unit": "ml",
    "unitCostCents": 10
   },
   {
    "id": "insumo-5",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-6",
    "name": "Luva",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-7",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-8",
    "name": "Seringa 1ml",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 35
   },
   {
    "id": "insumo-9",
    "name": "Agulha 22g",
    "quantity": 3,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-10",
    "name": "NCTC",
    "quantity": 0.5,
    "unit": "ml",
    "unitCostCents": 5040
   },
   {
    "id": "insumo-11",
    "name": "Argibenone",
    "quantity": 0.5,
    "unit": "sessões",
    "unitCostCents": 22500
   },
   {
    "id": "insumo-12",
    "name": "Ghk-cu",
    "quantity": 0.4,
    "unit": "ml",
    "unitCostCents": 29750
   },
   {
    "id": "insumo-13",
    "name": "canula",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 1390
   },
   {
    "id": "insumo-14",
    "name": "Cotonete",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 7
   },
   {
    "id": "insumo-15",
    "name": "Band aid liquido",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 320
   },
   {
    "id": "insumo-16",
    "name": "Seringa Botox",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 170
   },
   {
    "id": "insumo-17",
    "name": "Lidocaina sem vaso",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 43.9
   },
   {
    "id": "insumo-18",
    "name": "PN",
    "quantity": 0.4,
    "unit": "ml",
    "unitCostCents": 29750
   },
   {
    "id": "insumo-19",
    "name": "Cartucho smart gr",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 2499
   }
  ]
 },
 {
  "id": "pricing-008",
  "name": "Argibenone",
  "procedureKey": "other",
  "price": 600,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 40,
  "marginPercent": 40,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-4",
    "name": "Clorexidina",
    "quantity": 5,
    "unit": "ml",
    "unitCostCents": 10
   },
   {
    "id": "insumo-5",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-6",
    "name": "Luva",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-7",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-8",
    "name": "Seringa 1ml",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 35
   },
   {
    "id": "insumo-9",
    "name": "Agulha 22g",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-10",
    "name": "NCTC",
    "quantity": 0.5,
    "unit": "ml",
    "unitCostCents": 5040
   },
   {
    "id": "insumo-11",
    "name": "Argibenone",
    "quantity": 0.5,
    "unit": "sessões",
    "unitCostCents": 22500
   },
   {
    "id": "insumo-12",
    "name": "Lidocaina sem vaso",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 43.9
   },
   {
    "id": "insumo-13",
    "name": "canula",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 1390
   },
   {
    "id": "insumo-14",
    "name": "Cotonete",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 7
   },
   {
    "id": "insumo-15",
    "name": "Band aid liquido",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 320
   },
   {
    "id": "insumo-16",
    "name": "Seringa Botox",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 170
   },
   {
    "id": "insumo-17",
    "name": "Cartucho smart gr",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 2499
   }
  ]
 },
 {
  "id": "pricing-009",
  "name": "GhK +PDRN",
  "procedureKey": "other",
  "price": 900,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 40,
  "marginPercent": 40,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-4",
    "name": "Clorexidina",
    "quantity": 5,
    "unit": "ml",
    "unitCostCents": 10
   },
   {
    "id": "insumo-5",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-6",
    "name": "Luva",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-7",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-8",
    "name": "Seringa 1ml",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 35
   },
   {
    "id": "insumo-9",
    "name": "Agulha 22g",
    "quantity": 3,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-10",
    "name": "Ghk-cu",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 29750
   },
   {
    "id": "insumo-11",
    "name": "PDRN",
    "quantity": 0.5,
    "unit": "sessões",
    "unitCostCents": 8953
   },
   {
    "id": "insumo-12",
    "name": "Lidocaina sem vaso",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 43.9
   },
   {
    "id": "insumo-13",
    "name": "Seringa Botox",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 170
   },
   {
    "id": "insumo-14",
    "name": "Cartucho smart gr",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 2499
   }
  ]
 },
 {
  "id": "pricing-010",
  "name": "Ghk+PN (bigode chines)",
  "procedureKey": "other",
  "price": 800,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 40,
  "marginPercent": 45,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-4",
    "name": "Clorexidina",
    "quantity": 5,
    "unit": "ml",
    "unitCostCents": 10
   },
   {
    "id": "insumo-5",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-6",
    "name": "Luva",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-7",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-8",
    "name": "Seringa 1ml",
    "quantity": 3,
    "unit": "Unidades",
    "unitCostCents": 35
   },
   {
    "id": "insumo-9",
    "name": "Agulha 22g",
    "quantity": 4,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-10",
    "name": "Ghk-cu",
    "quantity": 0.4,
    "unit": "ml",
    "unitCostCents": 29750
   },
   {
    "id": "insumo-11",
    "name": "PN",
    "quantity": 0.4,
    "unit": "ml",
    "unitCostCents": 29750
   },
   {
    "id": "insumo-12",
    "name": "PDRN",
    "quantity": 0.4,
    "unit": "sessões",
    "unitCostCents": 8953
   },
   {
    "id": "insumo-13",
    "name": "Cartucho smart gr",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 2499
   }
  ]
 },
 {
  "id": "pricing-011",
  "name": "Protocolo perioral",
  "procedureKey": "other",
  "price": 1600,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 60,
  "marginPercent": 45,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 15,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-4",
    "name": "Clorexidina",
    "quantity": 5,
    "unit": "ml",
    "unitCostCents": 10
   },
   {
    "id": "insumo-5",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-6",
    "name": "Luva",
    "quantity": 4,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-7",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-8",
    "name": "Seringa 1ml",
    "quantity": 3,
    "unit": "Unidades",
    "unitCostCents": 35
   },
   {
    "id": "insumo-9",
    "name": "Agulha 22g",
    "quantity": 3,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-10",
    "name": "Ghk-cu",
    "quantity": 0.4,
    "unit": "ml",
    "unitCostCents": 29750
   },
   {
    "id": "insumo-11",
    "name": "PN",
    "quantity": 0.4,
    "unit": "ml",
    "unitCostCents": 29750
   },
   {
    "id": "insumo-12",
    "name": "PDRN",
    "quantity": 0.5,
    "unit": "sessões",
    "unitCostCents": 8953
   },
   {
    "id": "insumo-13",
    "name": "canula",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 1390
   },
   {
    "id": "insumo-14",
    "name": "Cotonete",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 7
   },
   {
    "id": "insumo-15",
    "name": "Band aid liquido",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 320
   },
   {
    "id": "insumo-16",
    "name": "Seringa Botox",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 170
   },
   {
    "id": "insumo-17",
    "name": "Cartucho smart gr",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 2499
   },
   {
    "id": "insumo-18",
    "name": "Skinbooster",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30000
   }
  ]
 },
 {
  "id": "pricing-012",
  "name": "Skin booster",
  "procedureKey": "other",
  "price": 870,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 40,
  "marginPercent": 40,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Lidocaina com vaso",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 500
   },
   {
    "id": "insumo-4",
    "name": "Cotonete",
    "quantity": 3,
    "unit": "Unidades",
    "unitCostCents": 7
   },
   {
    "id": "insumo-5",
    "name": "Seringa Botox",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 170
   },
   {
    "id": "insumo-6",
    "name": "Seringa 3ml",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 33
   },
   {
    "id": "insumo-7",
    "name": "Lidocaina sem vaso",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 43.9
   },
   {
    "id": "insumo-8",
    "name": "Skinbooster",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30000
   },
   {
    "id": "insumo-9",
    "name": "Agulha 22g",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-10",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-11",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-12",
    "name": "Luva",
    "quantity": 4,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-13",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-14",
    "name": "Band aid liquido",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 320
   },
   {
    "id": "insumo-15",
    "name": "canula",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 1390
   }
  ]
 },
 {
  "id": "pricing-013",
  "name": "Lhalapeel + GhK",
  "procedureKey": "other",
  "price": 800,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 40,
  "marginPercent": 35,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-4",
    "name": "Clorexidina",
    "quantity": 5,
    "unit": "ml",
    "unitCostCents": 10
   },
   {
    "id": "insumo-5",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-6",
    "name": "Luva",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-7",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-8",
    "name": "Seringa 1ml",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 35
   },
   {
    "id": "insumo-9",
    "name": "Agulha 22g",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-10",
    "name": "Ghk-cu",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 29750
   },
   {
    "id": "insumo-11",
    "name": "Lhala peel",
    "quantity": 1,
    "unit": "sessões",
    "unitCostCents": 1413.75
   },
   {
    "id": "insumo-12",
    "name": "Cartucho smart gr",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 2499
   }
  ]
 },
 {
  "id": "pricing-014",
  "name": "Peeling comum",
  "procedureKey": "peeling",
  "price": 270,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 40,
  "marginPercent": 30,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 30,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-4",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-5",
    "name": "Luva",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-6",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-7",
    "name": "Peelings",
    "quantity": 3,
    "unit": "sessões",
    "unitCostCents": 2000
   }
  ]
 },
 {
  "id": "pricing-015",
  "name": "Botox full face e bruxismo",
  "procedureKey": "botox",
  "price": 1500,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 60,
  "marginPercent": 40,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-4",
    "name": "Clorexidina",
    "quantity": 5,
    "unit": "ml",
    "unitCostCents": 10
   },
   {
    "id": "insumo-5",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-6",
    "name": "Luva",
    "quantity": 4,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-7",
    "name": "Lençol",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-8",
    "name": "Seringa 3ml",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 33
   },
   {
    "id": "insumo-9",
    "name": "Agulha 22g",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-10",
    "name": "Soro 10 ml",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 200
   },
   {
    "id": "insumo-11",
    "name": "Seringa Botox",
    "quantity": 4,
    "unit": "Unidades",
    "unitCostCents": 170
   },
   {
    "id": "insumo-12",
    "name": "Toxina botulínica Nabota 200u",
    "quantity": 100,
    "unit": "Unidades",
    "unitCostCents": 450
   }
  ]
 },
 {
  "id": "pricing-016",
  "name": "Botox area pequena",
  "procedureKey": "botox",
  "price": 300,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 30,
  "marginPercent": 40,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-4",
    "name": "Clorexidina",
    "quantity": 5,
    "unit": "ml",
    "unitCostCents": 10
   },
   {
    "id": "insumo-5",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-6",
    "name": "Luva",
    "quantity": 4,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-7",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-8",
    "name": "Seringa 3ml",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 33
   },
   {
    "id": "insumo-9",
    "name": "Agulha 22g",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-10",
    "name": "Soro 10 ml",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 200
   },
   {
    "id": "insumo-11",
    "name": "Seringa Botox",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 170
   },
   {
    "id": "insumo-12",
    "name": "Toxina botulínica Nabota 200u",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 450
   }
  ]
 },
 {
  "id": "pricing-017",
  "name": "Microagulhamento",
  "procedureKey": "microneedling",
  "price": 360,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 40,
  "marginPercent": 40,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-4",
    "name": "Clorexidina",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 10
   },
   {
    "id": "insumo-5",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-6",
    "name": "Luva",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-7",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-8",
    "name": "Seringa 1ml",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 35
   },
   {
    "id": "insumo-9",
    "name": "Agulha 22g",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-10",
    "name": "NCTC",
    "quantity": 0.5,
    "unit": "ml",
    "unitCostCents": 5040
   },
   {
    "id": "insumo-11",
    "name": "PDRN",
    "quantity": 0.5,
    "unit": "sessões",
    "unitCostCents": 8953
   },
   {
    "id": "insumo-12",
    "name": "Cartucho smart gr",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 2499
   }
  ]
 },
 {
  "id": "pricing-018",
  "name": "Lipo enzimática",
  "procedureKey": "other",
  "price": 330,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 60,
  "marginPercent": 30,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 20,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Seringa 3ml",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 33
   },
   {
    "id": "insumo-4",
    "name": "Seringa 10ml",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 33
   },
   {
    "id": "insumo-5",
    "name": "Lidocaina sem vaso",
    "quantity": 2,
    "unit": "ml",
    "unitCostCents": 43.9
   },
   {
    "id": "insumo-6",
    "name": "Agulha 21g",
    "quantity": 3,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-7",
    "name": "Agulha 30 g",
    "quantity": 4,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-8",
    "name": "Enzimas",
    "quantity": 0.5,
    "unit": "sessões",
    "unitCostCents": 10000
   },
   {
    "id": "insumo-9",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-10",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-11",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-12",
    "name": "Luva",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 25
   }
  ]
 },
 {
  "id": "pricing-019",
  "name": "Capilar",
  "procedureKey": "hair",
  "price": 360,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 40,
  "marginPercent": 30,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Seringa 3ml",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 33
   },
   {
    "id": "insumo-4",
    "name": "Lidocaina sem vaso",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 43.9
   },
   {
    "id": "insumo-5",
    "name": "Agulha 21g",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-6",
    "name": "Agulha 30 g",
    "quantity": 3,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-7",
    "name": "Enzimas",
    "quantity": 0.5,
    "unit": "sessões",
    "unitCostCents": 10000
   },
   {
    "id": "insumo-8",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-9",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-10",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-11",
    "name": "Luva",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-12",
    "name": "Cartucho smart gr",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 2499
   }
  ]
 },
 {
  "id": "pricing-020",
  "name": "Peim",
  "procedureKey": "other",
  "price": 200,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 60,
  "marginPercent": 20,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 10,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Seringa 3ml",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 33
   },
   {
    "id": "insumo-4",
    "name": "Glicose 75%",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 379
   },
   {
    "id": "insumo-5",
    "name": "Lidocaina sem vaso",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 43.9
   },
   {
    "id": "insumo-6",
    "name": "Agulha 21g",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-7",
    "name": "Agulha Lebel",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 125
   },
   {
    "id": "insumo-8",
    "name": "Luva",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-9",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-10",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-11",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-12",
    "name": "Luva",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 25
   }
  ]
 },
 {
  "id": "pricing-021",
  "name": "Limpeza de pele",
  "procedureKey": "cleansing",
  "price": 210,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 90,
  "marginPercent": 20,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 40,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Álcool",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-3",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-4",
    "name": "Clorexidina",
    "quantity": 1,
    "unit": "ml",
    "unitCostCents": 10
   },
   {
    "id": "insumo-5",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-6",
    "name": "Luva",
    "quantity": 4,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-7",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-8",
    "name": "Limpeza de pele",
    "quantity": 1,
    "unit": "sessões",
    "unitCostCents": 2000
   }
  ]
 },
 {
  "id": "pricing-022",
  "name": "Fotobiomodulação",
  "procedureKey": "other",
  "price": 150,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 30,
  "marginPercent": 35,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-2",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-3",
    "name": "Gase",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 6.4
   }
  ]
 },
 {
  "id": "pricing-023",
  "name": "lhalapeel",
  "procedureKey": "peeling",
  "price": 300,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": 60,
  "marginPercent": 40,
  "otherCostsCents": 0,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Gase",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-2",
    "name": "Máscara",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-3",
    "name": "Touca",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-4",
    "name": "Luva",
    "quantity": 2,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-5",
    "name": "Lençol",
    "quantity": 1,
    "unit": "Unidades",
    "unitCostCents": 269.9
   },
   {
    "id": "insumo-6",
    "name": "Lhala peel",
    "quantity": 1,
    "unit": "sessões",
    "unitCostCents": 1413.75
   }
  ]
 },
 {
  "id": "procedure-027",
  "name": "Clube da pele",
  "procedureKey": "other",
  "price": null,
  "sessions": null,
  "isCombo": false,
  "source": "https://painel-precificacao-geane.vercel.app/",
  "minutes": null,
  "marginPercent": null,
  "otherCostsCents": null,
  "insumos": [
   {
    "id": "insumo-1",
    "name": "Cartucho smart gr",
    "quantity": 6,
    "unit": "Unidades",
    "unitCostCents": 2499
   },
   {
    "id": "insumo-2",
    "name": "PDRN",
    "quantity": 6,
    "unit": "sessões",
    "unitCostCents": 8953
   },
   {
    "id": "insumo-3",
    "name": "NCTC",
    "quantity": 2,
    "unit": "ml",
    "unitCostCents": 5040
   },
   {
    "id": "insumo-4",
    "name": "Peelings",
    "quantity": 3,
    "unit": "sessões",
    "unitCostCents": 2000
   },
   {
    "id": "insumo-5",
    "name": "Limpeza de pele",
    "quantity": 4,
    "unit": "sessões",
    "unitCostCents": 2000
   },
   {
    "id": "insumo-6",
    "name": "Mesotox",
    "quantity": 2,
    "unit": "ml",
    "unitCostCents": 4120
   },
   {
    "id": "insumo-7",
    "name": "Seringa 1ml",
    "quantity": 12,
    "unit": "Unidades",
    "unitCostCents": 35
   },
   {
    "id": "insumo-8",
    "name": "Agulha 21g",
    "quantity": 20,
    "unit": "Unidades",
    "unitCostCents": 12
   },
   {
    "id": "insumo-9",
    "name": "Touca",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-10",
    "name": "Máscara",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 30
   },
   {
    "id": "insumo-11",
    "name": "Luva",
    "quantity": 20,
    "unit": "Unidades",
    "unitCostCents": 25
   },
   {
    "id": "insumo-12",
    "name": "Gase",
    "quantity": 300,
    "unit": "Unidades",
    "unitCostCents": 6.4
   },
   {
    "id": "insumo-13",
    "name": "Álcool",
    "quantity": 100,
    "unit": "ml",
    "unitCostCents": 1.5
   },
   {
    "id": "insumo-14",
    "name": "Lençol",
    "quantity": 10,
    "unit": "Unidades",
    "unitCostCents": 269.9
   }
  ]
 }
];
