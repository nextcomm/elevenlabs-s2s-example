// Primeira fala pronta que o NextVoice manda numa ligação de SAÍDA (11/12/2026): a ligação de retorno agendado
// ("Alô! Aqui é a Clara, assistente virtual, retornando como combinado. Eu falo com Daniel?") chega em
// nv_primeira_fala. Vale só para ESTA ligação, inclusive nos agentes que conduzem a própria abertura (a Clara):
// o agente no portal não muda. Na entrada nunca vale (quem manda na abertura da entrada é a tela de Números).
const LIMITE = 400;

function primeiraFalaDaSaida(customerData, isInbound) {
  if (isInbound) return null;
  const v = customerData && customerData.nv_primeira_fala;
  if (typeof v !== 'string') return null;
  const t = v.replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, LIMITE) : null;
}

module.exports = { primeiraFalaDaSaida };
