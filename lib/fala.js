// ---------------------------------------------------------------------------
// Quando a fala do agente termina (estimativa), para a transferência não cortar a frase.
//
// A ElevenLabs manda o texto de cada fala (evento agent_response) quando ela começa, mas
// não avisa quando o áudio termina de tocar. O áudio toca em fila: cada fala começa quando
// a anterior acaba. Estimamos a duração pelo tamanho do texto. Uma interrupção de quem
// liga para o áudio na hora.
// Visto em 07/12/2026: a Ana disse "...vou te transferir para a nossa..." e a transferência
// entrou 4 s depois do começo da frase, cortando o fim.
// ---------------------------------------------------------------------------

// Calibrado na fala real da Ana (07/12/2026, 00:41): ~98 caracteres em ~5,9 s ≈ 16,6/s.
const CARACTERES_POR_SEGUNDO = 16;
const FOLGA_MS = 400;
const ESPERA_MAXIMA_MS = 15000;

class RelogioDaFala {
  constructor() { this.fim = 0; }
  /** O agente começou uma fala com `chars` caracteres em `agora` (ms). */
  falou(chars, agora) {
    const dur = Math.round((Number(chars) || 0) * 1000 / CARACTERES_POR_SEGUNDO);
    this.fim = Math.max(this.fim, agora) + dur;
  }
  /** Quem liga interrompeu: o áudio do agente para. */
  interrompeu(agora) { this.fim = Math.min(this.fim, agora); }
  /** Quanto falta (ms) para a fala terminar, com folga; 0 se já terminou. */
  restante(agora) {
    if (!this.fim || this.fim <= agora) return 0;
    return Math.min(ESPERA_MAXIMA_MS, this.fim - agora + FOLGA_MS);
  }
}

// ---------------------------------------------------------------------------
// Espera para transferir sem cortar a despedida do agente (09/12/2026).
//
// Visto nas 5 ligações reais da Ana no 2101-3000 (09/12): em 3 delas a frase "Vou te passar para..." foi cortada.
// A Ana chamou transferir_* e SÓ DEPOIS falou; a ponte esperava 1 s pela frase e transferia. A frase começa a tocar
// 1–3 s depois da ferramenta, e o texto dela (agent_response) só chega no FIM da geração, com o áudio já tocando.
// O Jambonz avisa quando o áudio para de tocar para quem ligou: output_audio.playback_stopped.
//
// Regra: a ferramenta chegou em t0. A DESPEDIDA é a fala que veio junto com ela (agent_response até JUNTO_MS antes)
// ou a primeira depois. Transfere quando o áudio parar depois da despedida (+ MARGEM_MS). Sem despedida, espera
// ESPERA_FALA_MS por ela e transfere se nada estiver tocando. Teto: TETO_MS depois de t0. Se o aviso de "parou" não
// vier, vale a estimativa pelo texto (devagar de propósito).
// ---------------------------------------------------------------------------
const JUNTO_MS = 600;
const ESPERA_FALA_MS = 7000;
const MARGEM_MS = 300;
const TETO_MS = 20000;
const CARACTERES_POR_SEGUNDO_LENTO = 12;
const FOLGA_ESTIMATIVA_MS = 1500;

class EsperaDaTransferencia {
  /**
   * @param {number} t0 quando a ferramenta de transferência chegou (ms)
   * @param {{ultimaFala?: {em:number, chars:number}|null, tocando?: boolean}} estado o que a sessão sabia em t0
   */
  constructor(t0, { ultimaFala = null, tocando = false } = {}) {
    this.t0 = t0;
    this.tocando = Boolean(tocando);
    this.despedida = ultimaFala && ultimaFala.em >= t0 - JUNTO_MS ? { em: ultimaFala.em, chars: ultimaFala.chars } : null;
    this.parouDepoisDaDespedida = null;
  }
  /** O agente falou (agent_response). */
  fala(agora, chars) {
    this.tocando = true;
    if (!this.despedida || this.parouDepoisDaDespedida !== null) {
      // a primeira fala depois da ferramenta (ou outra depois de a despedida terminar) passa a ser a despedida
      this.despedida = { em: agora, chars: Number(chars) || 0 };
      this.parouDepoisDaDespedida = null;
    }
  }
  /** O áudio parou de tocar para quem ligou (playback_stopped ou interrupção). */
  parou(agora) {
    this.tocando = false;
    if (this.despedida && this.parouDepoisDaDespedida === null && agora >= this.despedida.em) this.parouDepoisDaDespedida = agora;
  }
  /** Transfere agora? Devolve {transferir, motivo}. */
  decidir(agora) {
    if (agora - this.t0 >= TETO_MS) return { transferir: true, motivo: 'teto' };
    if (this.despedida) {
      if (this.parouDepoisDaDespedida !== null) {
        return agora >= this.parouDepoisDaDespedida + MARGEM_MS ? { transferir: true, motivo: 'despedida terminou' } : { transferir: false };
      }
      const fimEstimado = this.despedida.em + Math.round(this.despedida.chars * 1000 / CARACTERES_POR_SEGUNDO_LENTO) + FOLGA_ESTIMATIVA_MS;
      return agora >= fimEstimado ? { transferir: true, motivo: 'estimativa (sem aviso de fim do áudio)' } : { transferir: false };
    }
    if (agora - this.t0 < ESPERA_FALA_MS || this.tocando) return { transferir: false };
    return { transferir: true, motivo: 'sem despedida' };
  }
}

module.exports = {
  RelogioDaFala, CARACTERES_POR_SEGUNDO, FOLGA_MS, ESPERA_MAXIMA_MS,
  EsperaDaTransferencia, JUNTO_MS, ESPERA_FALA_MS, MARGEM_MS, TETO_MS,
};
