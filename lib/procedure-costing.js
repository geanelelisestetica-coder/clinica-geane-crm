// A fórmula de precificação é compartilhada com o navegador, por isso
// vive em public/pricing-lib.js (módulo ESM carregado pelo app). Este
// arquivo só reexporta para o código do servidor (motor, repositório,
// testes), mantendo uma única definição do cálculo.
export * from '../public/pricing-lib.js';
