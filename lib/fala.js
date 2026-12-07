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

module.exports = { RelogioDaFala, CARACTERES_POR_SEGUNDO, FOLGA_MS, ESPERA_MAXIMA_MS };
