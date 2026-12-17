// ---------------------------------------------------------------------------
// Para onde vai a transferência para humano (perna do especialista).
//
// O app (NextVoice, /api/quota/check) manda por número chamado:
//   transferNumber   → destino padrão
//   transferMap      → destino por EQUIPE ({ "financeiro": "6302", ... }, chaves já normalizadas)
//   transferTrunk    → tronco de saída na VM
//   transferCallerId → BINA da perna; "cliente" = mostrar o número de quem ligou
//                      (só serve em tronco por IP, ex.: Yeastar ↔ VM; tronco registrado exige a identidade)
// O agente chama `transferir_humano` com { equipe } (opcional). Sem equipe ou equipe fora do mapa → padrão.
// ---------------------------------------------------------------------------

// "Autorização" → "autorizacao" (igual ao equipeKey do app)
const equipeKey = (raw) => String(raw || '')
  .normalize('NFD')
  .replace(/[̀-ͯ]/g, '')
  .toLowerCase()
  .replace(/\s+/g, ' ')
  .trim();

// Acha a equipe no mapa: chave exata; senão, a chave que contém (ou está contida em) o que o agente disse
// ("equipe de autorização" → "autorizacao"; "Acolhimento" → "acolhimento e ouvidoria").
const destinoDaEquipe = (map, equipe) => {
  if (!map || typeof map !== 'object') return null;
  const k = equipeKey(equipe);
  if (!k) return null;
  if (map[k]) return map[k];
  const achou = Object.keys(map).find((chave) => k.includes(chave) || chave.includes(k));
  return achou ? map[achou] : null;
};

// Número para o createCall: ramal/fila interna curta vai como está ("6302");
// número externo vai em E.164 com "+" (o tronco registrado espera assim).
const formataDestino = (raw) => {
  const d = String(raw || '').replace(/\D/g, '');
  if (!d) return null;
  if (String(raw).trim().startsWith('+')) return '+' + d;
  return d.length <= 6 ? d : '+' + d;
};

// BINA da perna: "cliente" → número de quem ligou (sem o 55, como a central espera); senão o configurado.
const binaDaPerna = (callerIdCfg, quemLigou, fallback) => {
  if (callerIdCfg === 'cliente') {
    const d = String(quemLigou || '').replace(/\D/g, '');
    const nacional = d.length >= 12 && d.startsWith('55') ? d.slice(2) : d;
    return nacional || fallback;
  }
  return callerIdCfg || fallback;
};

// Ramal pedido pela pessoa (ferramenta transferir_ramal), como discar o ramal na URA.
// Só ramal interno: 3 a 5 dígitos, sem começar com 0 (nada de número externo/0800).
const ramalValido = (raw) => {
  const d = String(raw || '').replace(/\D/g, '');
  return /^[1-9]\d{2,4}$/.test(d) ? d : null;
};

// Destino com menu que pede teclas (0800/0300: a central nacional do Sebrae pede o CPF digitado).
// Na transferência por conferência, as teclas de quem ligou só chegam ao destino com distributeDtmf.
const destinoComMenu = (raw) => {
  const d = String(raw || '').replace(/\D/g, '');
  return /^(55)?0?[38]00\d{7}$/.test(d);
};

module.exports = { equipeKey, destinoDaEquipe, formataDestino, binaDaPerna, ramalValido, destinoComMenu };
