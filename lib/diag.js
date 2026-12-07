// ---------------------------------------------------------------------------
// DIAGNÓSTICO TEMPORÁRIO (07/12/2026) — REMOVER depois.
// Só para o número de teste da Unimed (DIAG_NUMBERS, padrão 554621013000): registra o que
// chega no /final e nos eventos, para entender por que o transbordo por falha da IA não
// dispara na produção. Manda um GET para o /api/health do NextVoice com um resumo na query
// (fica no log do nginx da .56). Sem transcrição, sem áudio, sem números de telefone.
// Nunca atrapalha a ligação: dispara e esquece, e qualquer erro é engolido.
// ---------------------------------------------------------------------------

const NUMEROS = new Set((process.env.DIAG_NUMBERS || '554621013000')
  .split(',').map((s) => s.replace(/\D/g, '')).filter(Boolean));

function diag(session, etapa, dados = {}) {
  try {
    const base = process.env.NEXTVOICE_API_URL;
    const to = String((session && session.to) || '').replace(/\D/g, '');
    if (!base || !NUMEROS.has(to)) return;
    const obj = { c: String(session.call_sid || '').slice(0, 8), e: etapa, ...dados };
    const q = encodeURIComponent(JSON.stringify(obj).slice(0, 1500));
    fetch(`${base}/api/health?diag=${q}`, { signal: AbortSignal.timeout(3000) }).catch(() => {});
  } catch (e) { /* diagnóstico nunca atrapalha */ }
}

module.exports = { diag, NUMEROS };
