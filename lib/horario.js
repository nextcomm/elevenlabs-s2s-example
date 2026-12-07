// ---------------------------------------------------------------------------
// Horário em que a central de quem ligou transfere para as filas ("seg-sex 07:30-18:00", fuso de São
// Paulo). Vem por número do /api/quota/check (transferHours) e vira a variável `central_no_horario`
// do agente, para a Ana transferir exatamente quando a URA transferia.
// Visto em 07/12/2026 no registro de chamadas da Yeastar da Unimed PB: a URA atende as filas de seg a
// sex, das 07:30 às 18:00, e no feriado como num dia normal. O /contexto do Gestão usa 8h e fecha no
// feriado (é o horário do chat do WhatsApp), o que deixaria ~120 ligações por mês sem transferência.
// ---------------------------------------------------------------------------
const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];

/** Dia da semana (0 = domingo) e minuto do dia em São Paulo. */
function agoraEmSaoPaulo(d) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
  const p = {};
  for (const x of f.formatToParts(d)) p[x.type] = x.value;
  const dia = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  return { dia, minuto: Number(p.hour) * 60 + Number(p.minute) };
}

/** true/false se `agora` está no horário; null se o horário não é válido. */
function dentroDoHorario(spec, agora = new Date()) {
  const m = /^([a-z]{3})-([a-z]{3}) (\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(String(spec || '').trim().toLowerCase());
  if (!m) return null;
  const de = DIAS.indexOf(m[1]), ate = DIAS.indexOf(m[2]);
  if (de < 0 || ate < 0) return null;
  const ini = Number(m[3]) * 60 + Number(m[4]), fim = Number(m[5]) * 60 + Number(m[6]);
  const { dia, minuto } = agoraEmSaoPaulo(agora);
  const diaOk = de <= ate ? dia >= de && dia <= ate : dia >= de || dia <= ate;
  return diaOk && minuto >= ini && minuto < fim;
}

module.exports = { dentroDoHorario };
