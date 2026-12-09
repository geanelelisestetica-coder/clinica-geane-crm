// Progresso de sessões no formato pedido pela Geane: "1/3 sessões realizadas"
// — sessões feitas sobre o total do plano, visível de relance. Vale para
// clubes e para combos, na tela de Clubes e na ficha da paciente.
// Carregado como script clássico; no Node, o teste importa o arquivo e
// lê globalThis.GeaneSessionProgress. Sem DOM: dá para testar em Node.
(function () {
  // done/total; sem total conhecido, não há o que mostrar (null).
  // Number(null) é 0 — por isso o nulo é recusado antes de converter.
  function formatSessionProgress(done, total) {
    if (done == null || total == null) return null;
    const doneNumber = Number(done), totalNumber = Number(total);
    if (!Number.isFinite(doneNumber) || !Number.isFinite(totalNumber)) return null;
    if (!Number.isInteger(totalNumber) || totalNumber <= 0) return null;
    if (!Number.isInteger(doneNumber) || doneNumber < 0) return null;
    return doneNumber + '/' + totalNumber + ' ' + (totalNumber === 1 ? 'sessão realizada' : 'sessões realizadas');
  }

  globalThis.GeaneSessionProgress = { formatSessionProgress };
})();
