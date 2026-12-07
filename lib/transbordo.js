// ---------------------------------------------------------------------------
// TRANSBORDO: quando a IA não pode atender uma ligação RECEBIDA, ela vai para uma
// pessoa (ex.: a Telefonista da Unimed PB, fila 3000) em vez de cair.
//
// Dois gatilhos, ambos configurados por número no receptivo do NextVoice
// (overflowNumber + maxConcurrent, devolvidos pelo /api/quota/check):
//   1. limite de ligações simultâneas com a IA neste número atingido;
//   2. falha da ElevenLabs — ao conectar ou no meio da conversa.
// Sem overflowNumber, nada muda (avisa o erro e desliga, como antes).
// ---------------------------------------------------------------------------

/** Ligações com a IA em andamento, por número chamado (só nesta instância da ponte). */
class ContadorDeAtivas {
  constructor() { this.mapa = new Map(); }
  total(chave) { return this.mapa.get(chave) || 0; }
  entrar(chave) { const n = this.total(chave) + 1; this.mapa.set(chave, n); return n; }
  sair(chave) {
    const n = Math.max(0, this.total(chave) - 1);
    if (n) this.mapa.set(chave, n); else this.mapa.delete(chave);
    return n;
  }
}

/** Lotou? Só vale com destino de transbordo e limite configurados. */
function lotado(cfg, ativas) {
  if (!cfg || !cfg.overflowNumber) return false;
  const max = Number(cfg.maxConcurrent);
  if (!Number.isInteger(max) || max <= 0) return false;
  return ativas >= max;
}

// Motivos de fim do verbo `llm` (feature-server do Jambonz, elevenlabs_s2s.js) que são
// FALHA da IA. 'disconnect from remote end' também é o fim normal (a ElevenLabs fecha
// depois do end_call), então só conta como falha se a conversa nem chegou a começar.
const FALHAS = new Set(['connection failure', 'server error', 'server failure']);

// 'normal conversation end' é o motivo PADRÃO do verbo llm no Jambonz (elevenlabs_s2s.js):
// ele só muda em desconexão ou falha de conexão. Quando a ElevenLabs RECUSA o registro da
// chamada (agente inexistente, chave, cota, erro 5xx), o verbo termina com esse padrão, sem
// nenhum evento da conversa. Visto em 07/12/2026 pelo diagnóstico no número de teste: agente
// inválido → /final com "normal conversation end", call_status "in-progress", zero eventos.
// Então: motivo padrão (ou vazio) + conversa que nunca começou + quem ligou ainda na linha
// = falha. Uma transferência (conversa já começou) ou quem desligou antes (call_status
// 'completed') não entram.
function falhaDaIA(completionReason, conversaComecou, callStatus) {
  const motivo = String(completionReason || '');
  if (FALHAS.has(motivo) || motivo.startsWith('connection failure')) return true;
  if (motivo === 'disconnect from remote end' && !conversaComecou) return true;
  if ((!motivo || motivo === 'normal conversation end') && !conversaComecou && callStatus !== 'completed') {
    return true;
  }
  return false;
}

module.exports = { ContadorDeAtivas, lotado, falhaDaIA };
