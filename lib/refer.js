// ---------------------------------------------------------------------------
// Transferência por SIP REFER: a ponte DEVOLVE a ligação para a central de quem ligou, que liga para a
// fila/ramal. A VM e a IA saem da ligação. É o modo "refer" do número (/api/quota/check → transferVia).
//
// Por quê: na conferência a ligação fica na VM e a perna da pessoa volta para a central. Na Unimed PB
// (Yeastar com licença de 16 ligações simultâneas), cada ligação transferida passava a ocupar 2 da licença
// (a entrada que foi para a Ana e a perna que voltou), e os picos iriam a 17–22. Com o REFER fica 1.
//
// Como o jambonz trata o verbo `sip:refer` (lido no feature-server e no sbc-inbound da VM, 07/12/2026):
// - referTo só com o número → o feature-server monta sip:<número>@<SBC> e o SBC troca o endereço pelo de
//   quem mandou a ligação (a central, porta incluída). Com referHost a ponte manda o URI pronto, intocado.
// - actionHook recebe `refer_status` (resposta ao REFER) e, quando a central manda o NOTIFY final,
//   `final_referred_call_status`. Sem NOTIFY final em 15 s, vem só o `refer_status`.
// ---------------------------------------------------------------------------

/** Ligações com REFER em andamento: call_sid → o que é preciso para o REFER e para o plano B. */
class PendentesRefer {
  constructor(prazoMs = 10 * 60 * 1000, relogio = () => Date.now()) {
    this.prazoMs = prazoMs;
    this.relogio = relogio;
    this.mapa = new Map();
  }
  guardar(sid, dados) {
    this.mapa.set(sid, { dados, ate: this.relogio() + this.prazoMs });
    // limpeza preguiçosa dos vencidos
    if (this.mapa.size > 200) for (const [k, v] of this.mapa) if (v.ate < this.relogio()) this.mapa.delete(k);
  }
  ler(sid) {
    if (!sid) return null;
    const e = this.mapa.get(sid);
    if (!e) return null;
    if (e.ate < this.relogio()) { this.mapa.delete(sid); return null; }
    return e.dados;
  }
  apagar(sid) { this.mapa.delete(sid); }
}

/** O verbo `sip:refer` para mandar a ligação para `destino` (fila/ramal da central). */
function verboRefer({ destino, referHost, sid, base }) {
  const q = `?sid=${encodeURIComponent(sid)}`;
  return {
    verb: 'sip:refer',
    referTo: referHost ? `sip:${destino}@${referHost}` : String(destino),
    actionHook: `${base}/transfer-refer-fim${q}`,
    eventHook: `${base}/transfer-refer-evento${q}`,
  };
}

/**
 * Lê o actionHook do `sip:refer`.
 * - transferiu: a central aceitou (202) e o NOTIFY final foi 2xx;
 * - falhou: a central recusou o REFER, ou o NOTIFY final foi erro (ramal que não existe, ocupado…);
 * - sem-confirmacao: aceitou (202), mas o NOTIFY final não chegou em 15 s. A central já ficou com a
 *   ligação; criar outra perna aqui faria tocar alguém à toa.
 */
function resultadoDoRefer(body) {
  const b = body || {};
  const referStatus = Number(b.refer_status ?? b.referStatus) || null;
  const finalRaw = b.final_referred_call_status ?? b.finalReferredCallStatus;
  const finalStatus = finalRaw === undefined || finalRaw === null || finalRaw === '' ? null : Number(finalRaw);
  let estado;
  if (!referStatus || referStatus < 200 || referStatus >= 300) estado = 'falhou';
  else if (finalStatus === null) estado = 'sem-confirmacao';
  else estado = finalStatus >= 200 && finalStatus < 300 ? 'transferiu' : 'falhou';
  return { estado, referStatus, finalStatus };
}

module.exports = { PendentesRefer, verboRefer, resultadoDoRefer };
