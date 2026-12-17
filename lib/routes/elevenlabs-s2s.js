const { destinoDaEquipe, formataDestino, binaDaPerna, ramalValido, destinoComMenu } = require('../transfer-destino');
const { ContadorDeAtivas, lotado, falhaDaIA } = require('../transbordo');
const { RelogioDaFala, EsperaDaTransferencia } = require('../fala');
const { gerarChamandoWav } = require('../chamando');
const { PendentesRefer, verboRefer, resultadoDoRefer } = require('../refer');
const { eventoDaFerramenta } = require('../evento-ferramenta');
const { dentroDoHorario } = require('../horario');
const { variaveisDoNumero } = require('../caller');
const { primeiraFalaDaSaida } = require('../primeira-fala');
const CHAMANDO_WAV = gerarChamandoWav();
// Transferências por REFER em andamento (call_sid → destino, plano B). Ver lib/refer.js.
const pendentesRefer = new PendentesRefer();
// Se a ferramenta de transferência chega ANTES da frase de confirmação, espera até isto
// pela frase (agent_response) antes de pôr o cliente na conferência.
// A cada quanto a espera da transferência confere se a despedida terminou (lib/fala.js EsperaDaTransferencia).
const ESPERA_TICK_MS = 100;

// Números (chamados) onde a transferência (a) espera a fala do agente terminar antes de
// pôr o cliente na conferência e (b) aceita `transferir_ramal` (ir direto a um ramal, como
// na URA). Começa só na Unimed PB (2101-3000); env TRANSFER_RAMAL_NUMEROS amplia.
const NUMEROS_RAMAL_E_ESPERA = new Set((process.env.TRANSFER_RAMAL_NUMEROS || '4621013000')
  .split(',').map((s) => {
    const d = s.replace(/\D/g, '');
    return d.length >= 12 && d.startsWith('55') ? d.slice(2) : d;
  }).filter(Boolean));
// Números de ENTRADA cuja transferência passa as teclas de quem ligou para o destino (distributeDtmf).
// A Bel do Sebrae (41 3330-5800): o destino é a fila do 3CX do Sebrae, que no recesso encaminha para o
// 0800 nacional, e o 0800 pede o CPF digitado. Destinos 0800/0300 passam as teclas em qualquer número.
const NUMEROS_COM_TECLAS = new Set((process.env.TRANSFER_TECLAS_NUMEROS || '4133305800')
  .split(',').map((s) => {
    const d = s.replace(/\D/g, '');
    return d.length >= 12 && d.startsWith('55') ? d.slice(2) : d;
  }).filter(Boolean));

// Ligações RECEBIDAS em andamento com a IA, por número chamado (para o limite de
// simultâneas do transbordo). Vale por instância da ponte (o Railway roda uma só).
const ativasComIA = new ContadorDeAtivas();

// Cache em memória: call_sid → { nome, empresa }
const contactCache = new Map();

// Limite de minutos (entrada): consulta saldo e reporta uso ao app NextVoice.
const QUOTA_BASE = process.env.NEXTVOICE_API_URL; // ex.: https://voice.nextcomm.com.br
const QUOTA_SECRET = process.env.QUOTA_API_SECRET;

// ---------------------------------------------------------------------------
// Transferência para atendente humano — via CONFERÊNCIA.
// Por quê conferência e não `dial`: o verbo `dial` do jambonz, a partir de uma
// chamada de ENTRADA + tronco registrado, roteia o outdial pro SBC errado e toma
// 404 (limitação do jambonz-mini; comprovado). Então em vez de o cliente discar,
// nós: (1) pomos o CLIENTE numa conferência, e (2) criamos a perna do ESPECIALISTA
// pelo caminho que funciona (createCall na admin API) entrando na MESMA conferência.
// Os dois se encontram na conferência. A BINA (callerId) TEM que ser a identidade
// REGISTRADA do tronco ("4133305800" SEM o 55) — senão o softswitch dá "403 auth ID".
// O redirect do Jambonz só aceita call_hook HTTP; hooks residuais do LLM (/final)
// são buscados como HTTP na nova base — por isso a rota coringa que devolve [].
const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL || 'https://elevenlabs-s2s-example-production.up.railway.app';
const JAMBONZ_ADMIN_URL = process.env.JAMBONZ_ADMIN_API_URL || 'http://177.126.247.130:3000/v1';
const JAMBONZ_ADMIN_TOKEN = process.env.JAMBONZ_ADMIN_API_TOKEN || '7e7b32aa-a29f-4f29-8386-bdbe1f27e4ef';
const JAMBONZ_VM_ACCOUNT = process.env.JAMBONZ_VM_ACCOUNT_SID || '9351f46a-678c-43f5-b8a6-d4eb58d131af';

// Destino/tronco/BINA da transferência: o normal é vir POR NÚMERO do app
// (/api/quota/check → transferNumber/transferTrunk/transferCallerId), resolvido em
// session:new e guardado em session.locals.transfer. As envs abaixo são só o
// fallback legado (Bel) para quando o app estiver fora. Assim, cadastrar a
// transferência de um cliente novo é só preencher o campo na tela de Números —
// nada de mexer aqui.
const TRANSFER_NUMBER = process.env.TRANSFER_NUMBER || '+551135121849';   // especialista humano
const TRANSFER_CALLER_ID = process.env.TRANSFER_CALLER_ID || '4133305800'; // bina = identidade registrada (SEM 55)
const TRANSFER_TRUNK = process.env.TRANSFER_TRUNK || 'Bel-Sebrae';         // tronco de saída na VM

// Cria a perna do ESPECIALISTA via admin API (createCall — caminho de SAÍDA que
// funciona), com call_hook que a faz entrar na conferência `conf`. É como driblamos
// o 404 do verbo `dial` a partir de chamada de entrada. `cfg` traz o destino
// resolvido por número (com fallback nas envs).
async function createSpecialistLeg(conf, cfg, logger) {
  // O app guarda o destino em dígitos ("551135121849"); a chamada validada usa
  // E.164 com "+". Normaliza: se vier só dígitos, prefixa "+" (o operador coloca
  // DDI+DDD, conforme o placeholder da tela). O fallback de env já vem com "+".
  // Fila/ramal interno curto (ex.: "6302", tronco por IP com a Yeastar) vai sem "+".
  const rawNumber = (cfg && cfg.number) || TRANSFER_NUMBER;
  const number = formataDestino(rawNumber) || TRANSFER_NUMBER;
  const trunk = (cfg && cfg.trunk) || TRANSFER_TRUNK;
  // "cliente" = a perna mostra o número de quem ligou (só em tronco por IP).
  const callerId = binaDaPerna(cfg && cfg.callerId, cfg && cfg.quemLigou, TRANSFER_CALLER_ID);
  const callHook = `${PUBLIC_BASE_URL}/transfer-conf?conf=${encodeURIComponent(conf)}`;

  // Caminho principal: o NextVoice cria a perna na VM. A API da VM (:3000) só aceita
  // o IP da VPS do NextVoice (firewall de 29/10/2026) — daqui do Railway o createCall
  // não chegava. E o NextVoice tenta de novo quando o Jambonz da VM recusa na hora
  // (404 do sbc-inbound). Ver lib/vm-perna.ts no NextVoice.
  if (QUOTA_BASE && QUOTA_SECRET) {
    try {
      const r = await fetch(`${QUOTA_BASE}/api/vm/perna`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-quota-secret': QUOTA_SECRET },
        body: JSON.stringify({ from: callerId, number, trunk, callHook }),
        signal: AbortSignal.timeout(25000)
      });
      const j = await r.json().catch(() => ({}));
      logger.info({ conf, status: r.status, to: number, trunk, callerId, sid: j.sid, tentativas: j.tentativas,
        callStatus: j.callStatus, erro: j.erro }, 'createSpecialistLeg: perna pedida ao NextVoice');
      // 404 = NextVoice sem a rota (versão antiga): cai no caminho direto
      if (r.status !== 404) return { ok: r.ok && j.ok !== false, callStatus: j.callStatus || null };
    } catch (err) {
      logger.info({ err: err && err.message }, 'createSpecialistLeg: NextVoice falhou, tentando direto na VM');
    }
  }

  const url = `${JAMBONZ_ADMIN_URL}/Accounts/${JAMBONZ_VM_ACCOUNT}/Calls`;
  const body = {
    from: callerId,
    to: { type: 'phone', number, trunk },
    call_hook: { url: callHook, method: 'POST' },
    // exigidos pela API junto com call_hook (o dial/conference não os usa):
    speech_synthesis_vendor: 'google',
    speech_synthesis_language: 'pt-BR',
    speech_synthesis_voice: 'pt-BR-Wavenet-A',
    speech_recognizer_vendor: 'google',
    speech_recognizer_language: 'pt-BR'
  };
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${JAMBONZ_ADMIN_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000)
  });
  logger.info({ conf, status: r.status, to: number, trunk, callerId }, 'createSpecialistLeg: perna do especialista criada');
  return { ok: r.ok, callStatus: null };
}

// ---------------------------------------------------------------------------
// Receptivo: agente e saudação por DID.
// Na ENTRADA não existe `tag` (ele só vem no createCall), então a chamada não
// diz qual agente usar — quem resolve isso é o número chamado (session.to).
// Configurável por env, com os defaults abaixo:
//   INBOUND_AGENT_MAP={"554135146137":"agent_xxx"}
//   INBOUND_GREETING_MAP={"554135146137":"Oi! Como posso ajudar?"}
// A saudação vai como first_message override — o MESMO canal já usado para
// injetar o nome nas campanhas. Assim o agente no portal fica INTOCADO e o
// mesmo agente serve para ligar e para receber.
// O Jambonz entrega o `to` em formato nacional ("4135146137"), então as chaves
// são normalizadas dos dois lados (com ou sem o DDI 55).
// ---------------------------------------------------------------------------
// Vazios de proposito: quem manda e a tela de Numeros do NextVoice (via
// /api/quota/check). As envs abaixo sao so escape hatch se o app estiver fora.
const DEFAULT_INBOUND_AGENTS = {};
const DEFAULT_INBOUND_GREETINGS = {};

const normalizeDid = (n) => {
  const d = String(n || '').replace(/\D/g, '');
  return d.length >= 12 && d.startsWith('55') ? d.slice(2) : d;
};

const parseDidMap = (raw, defaults) => {
  const merged = { ...defaults };
  try {
    if (raw) Object.assign(merged, JSON.parse(raw));
  } catch (err) {
    // JSON inválido na env: mantém os defaults em vez de derrubar o processo.
  }
  const out = {};
  for (const [k, v] of Object.entries(merged)) {
    if (v) out[normalizeDid(k)] = v;
  }
  return out;
};

// Agentes que conduzem a própria abertura (ex.: roteiro com gatekeeper, que espera o
// hotel atender e pede o responsável). Neles a ponte NÃO injeta a saudação pronta
// "Olá! Falo com X, da Y?", que atropelaria o roteiro. Lista por env, separada por
// vírgula; o padrão é a RL Carvalho 1.3.
// SEMPRE fora da saudação pronta, com ou sem a env: agentes de COBRANÇA. Neles "Falo com X, da Y?"
// expõe o nome do devedor junto com a empresa para quem atender, antes de confirmar a identidade
// (10/12/2026: a Clara disse "Falo com <nome completo>, da Ivai Cobranças?" a 2 pessoas).
// A primeira fala do próprio agente ("Alô! Eu falo com {{nome}}?") segue o roteiro dele.
const SEMPRE_SEM_SAUDACAO_PRONTA = [
  'agent_9201m5acq0gffwb9b8c146a0sc6s', // Clara 2.0 Ativa
  // Olga 2 da RL (11/12/2026, cópia da 1.3 para o produto novo): conduz a própria abertura, como a 1.3
  'agent_3601m9k9hjvke2camrdtew8a5q9c',
];
// Agentes cuja ligação de SAÍDA começa sem a pausa de 1 s depois do atender (ver o comentário no .answer()).
const SEM_PAUSA_NA_SAIDA = new Set([
  'agent_9201m5acq0gffwb9b8c146a0sc6s', // Clara 2.0 Ativa
  // Olga da RL Carvalho (11/12/2026): no celular a pessoa dizia "Oi? Oi?" e desligava antes de ouvir a abertura
  'agent_4301m3sejs2hfqpa6djr3evmv5ew', // R L Carvalho 1.3
  'agent_7701krnzterte5ka2q1csdck90x0', // R L Carvalho 1.2
  'agent_3601m9k9hjvke2camrdtew8a5q9c', // R L Carvalho – Olga 2 (produto novo)
]);
const SKIP_GREETING_AGENTS = new Set([
  ...(process.env.SKIP_GREETING_OVERRIDE_AGENTS || 'agent_4301m3sejs2hfqpa6djr3evmv5ew')
    .split(',').map((s) => s.trim()).filter(Boolean),
  ...SEMPRE_SEM_SAUDACAO_PRONTA,
]);

const INBOUND_AGENTS = parseDidMap(process.env.INBOUND_AGENT_MAP, DEFAULT_INBOUND_AGENTS);
const INBOUND_GREETINGS = parseDidMap(process.env.INBOUND_GREETING_MAP, DEFAULT_INBOUND_GREETINGS);

const inboundAgentFor = (to) => INBOUND_AGENTS[normalizeDid(to)] || null;
const inboundGreetingFor = (to) => INBOUND_GREETINGS[normalizeDid(to)] || null;

// callSid/from: o app registra a ligacao recebida para ela aparecer AO VIVO na
// Central de ligacoes (e a transcricao ao vivo ter onde gravar). App antigo ignora.
async function quotaCheck(number, callSid, from) {
  if (!QUOTA_BASE || !QUOTA_SECRET || !number) return null;
  const extra =
    (callSid ? `&call_sid=${encodeURIComponent(callSid)}` : '') +
    (from ? `&from=${encodeURIComponent(from)}` : '');
  try {
    const r = await fetch(`${QUOTA_BASE}/api/quota/check?number=${encodeURIComponent(number)}${extra}`, {
      headers: { 'x-quota-secret': QUOTA_SECRET },
      signal: AbortSignal.timeout(5000)
    });
    if (!r.ok) return null;
    return await r.json();
  } catch (err) {
    return null; // fail open — não bloqueia entrada se o app estiver fora
  }
}

// Transcrição ao vivo: cada fala (cliente/agente) vai pro app NextVoice, que
// alimenta o painel "Chamadas ao vivo". Fire-and-forget, nunca bloqueia o áudio.
function extractTurn(evt) {
  if (!evt || typeof evt !== 'object') return null;
  if (evt.type === 'user_transcript') {
    const text = evt.user_transcription_event && evt.user_transcription_event.user_transcript;
    if (text && String(text).trim()) return { role: 'user', text: String(text).trim() };
  }
  if (evt.type === 'agent_response') {
    const text = evt.agent_response_event && evt.agent_response_event.agent_response;
    if (text && String(text).trim()) return { role: 'agent', text: String(text).trim() };
  }
  return null;
}

function pushLiveTranscript(callSid, turn) {
  if (!QUOTA_BASE || !QUOTA_SECRET || !callSid || !turn) return;
  fetch(`${QUOTA_BASE}/api/live-transcript`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-quota-secret': QUOTA_SECRET },
    body: JSON.stringify({ call_sid: callSid, role: turn.role, text: turn.text }),
    signal: AbortSignal.timeout(3000)
  }).catch(() => { /* fail open */ });
}

// Eventos ao vivo que não são fala (painel "Ana ao vivo" do NextVoice, 14/12/2026): a ferramenta que voltou
// (nome + ok/erro), o pedido e o resultado da transferência, o transbordo. Fire-and-forget, como a transcrição.
function pushLiveEvent(callSid, evento) {
  if (!QUOTA_BASE || !QUOTA_SECRET || !callSid || !evento) return;
  fetch(`${QUOTA_BASE}/api/live-event`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-quota-secret': QUOTA_SECRET },
    body: JSON.stringify({ call_sid: callSid, ...evento }),
    signal: AbortSignal.timeout(3000)
  }).catch(() => { /* fail open */ });
}

async function quotaReport(callSid, number, seconds) {
  if (!QUOTA_BASE || !QUOTA_SECRET || !(seconds > 0) || (!callSid && !number)) return;
  try {
    await fetch(`${QUOTA_BASE}/api/quota/usage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-quota-secret': QUOTA_SECRET },
      body: JSON.stringify({ call_sid: callSid, number, seconds }),
      signal: AbortSignal.timeout(5000)
    });
  } catch (err) { /* fail open */ }
}

const service = ({logger, makeService, app}) => {
  const svc = makeService({path: '/elevenlabs-s2s'});

  // Endpoint HTTP para receber dados do contato antes da chamada
  app.post('/contact-data', (req, res) => {
    const { call_sid, nome, empresa } = req.body;
    if (!call_sid) return res.sendStatus(400);
    contactCache.set(call_sid, { nome, empresa });
    logger.info({ call_sid, nome, empresa }, 'contact-data registrado');
    res.sendStatus(200);
  });

  // Sonda de deploy (sem segredos): confirma qual build está no ar e quais DIDs
  // têm agente de entrada configurado.
  app.get('/health', (req, res) => {
    res.json({
      ok: true,
      inbound_dids: Object.keys(INBOUND_AGENTS),
      fallback_agent: process.env.ELEVENLABS_AGENT_ID ? 'set' : 'unset'
    });
  });

  // Rota HTTP da conferência de transferência. Recebe tanto o CLIENTE (via redirect
  // do onToolCall) quanto o ESPECIALISTA (via createCall) — os dois entram na MESMA
  // conferência `conf` e conversam. startConferenceOnEnter: quem chega primeiro abre a
  // sala e espera; endConferenceOnExit: quando um sai, encerra a sala.
  // quem=cliente (só nos números com espera): o cliente NÃO abre a sala; espera ouvindo o
  // tom de chamando até a pessoa atender (a perna dela abre a sala).
  app.post('/transfer-conf', (req, res) => {
    const conf = req.query.conf || 'xfer-default';
    const clienteEspera = req.query.quem === 'cliente';
    // dtmf=1: o destino tem menu que pede teclas (0800 do Sebrae pede o CPF digitado); as teclas
    // de quem ligou passam para a outra perna. Sem isso a conferência engole as teclas.
    const teclas = req.query.dtmf === '1';
    logger.info({ conf, clienteEspera, teclas }, 'transfer-conf: entrando na conferencia');
    res.json([
      {
        verb: 'conference',
        name: conf,
        beep: false,
        startConferenceOnEnter: !clienteEspera,
        ...(clienteEspera && { waitHook: `${PUBLIC_BASE_URL}/conf-espera` }),
        ...(teclas && { distributeDtmf: true }),
        endConferenceOnExit: true,
        maxParticipants: 3
      }
    ]);
  });

  // O que o cliente ouve enquanto espera a pessoa atender: o tom de chamando, em ciclo.
  app.post('/conf-espera', (req, res) => {
    res.json([{ verb: 'play', url: `${PUBLIC_BASE_URL}/audio/chamando.wav`, loop: 40 }]);
  });
  app.get('/audio/chamando.wav', (req, res) => {
    res.set({ 'content-type': 'audio/wav', 'cache-control': 'public, max-age=86400' });
    res.send(CHAMANDO_WAV);
  });

  // REFER (modo "refer" do número): o cliente chega aqui pelo redirect do onToolCall e a ponte devolve
  // o verbo sip:refer para a central de quem ligou. Ver lib/refer.js.
  app.post('/transfer-refer', (req, res) => {
    const sid = req.query.sid;
    const p = pendentesRefer.ler(sid);
    if (!p) {
      logger.info({ sid }, 'transfer-refer: sem transferência pendente (ponte reiniciou?), encerrando');
      return res.json([]);
    }
    const v = verboRefer({ destino: p.destino, referHost: p.base.referHost, sid, base: PUBLIC_BASE_URL });
    logger.info({ sid, referTo: v.referTo, motivo: p.motivo }, 'transfer-refer: mandando REFER para a central');
    res.json([v]);
  });

  // Fim do REFER. Transferiu (ou a central ficou com a ligação sem confirmar): a ponte sai ([] encerra a
  // perna da VM). Falhou: tenta a reserva (Telefonista, no ramal pedido) por REFER e, se falhar de novo,
  // cai no caminho antigo, a conferência com a perna da pessoa.
  app.post('/transfer-refer-fim', (req, res) => {
    const sid = req.query.sid;
    const p = pendentesRefer.ler(sid);
    const r = resultadoDoRefer(req.body);
    logger.info({ sid, ...r, destino: p && p.destino, motivo: p && p.motivo }, 'transfer-refer: resultado do REFER');
    if (!p || r.estado !== 'falhou') {
      if (p) pushLiveEvent(sid, { tipo: 'transferencia_resultado', estado: 'transferiu', destino: p.destino });
      pendentesRefer.apagar(sid);
      return res.json([]);
    }
    if (p.reserva && !p.usouReserva) {
      pushLiveEvent(sid, { tipo: 'transferencia_resultado', estado: 'reserva', destino: p.destino });
      p.destino = p.reserva;
      p.usouReserva = true;
      logger.info({ sid, reserva: p.reserva }, 'transfer-refer: destino não completou, REFER para a reserva');
      return res.json([verboRefer({ destino: p.destino, referHost: p.base.referHost, sid, base: PUBLIC_BASE_URL })]);
    }
    pendentesRefer.apagar(sid);
    logger.info({ sid, destino: p.destino }, 'transfer-refer: REFER falhou, indo pela conferência');
    pushLiveEvent(sid, { tipo: 'transferencia_resultado', estado: 'conferencia', destino: p.destino });
    createSpecialistLeg(p.conf, { ...p.base, number: p.destino }, logger)
      .then((perna) => pushLiveEvent(sid, { tipo: 'transferencia_resultado', estado: pernaFalhou(perna) ? 'falhou' : 'tocando', destino: p.destino }))
      .catch((err) => logger.info({ err }, 'transfer-refer: falha ao criar a perna do plano B'));
    res.json([{ verb: 'conference', ...opcoesDaConferencia(p.conf, p.clienteEspera) }]);
  });

  // NOTIFY da central durante o REFER (100, 180, 200…): só registro.
  app.post('/transfer-refer-evento', (req, res) => {
    logger.info({ sid: req.query.sid, evento: req.body && req.body.event, status: req.body && req.body.call_status },
      'transfer-refer: NOTIFY da central');
    res.json({});
  });

  // Coringa: depois do handover para /transfer-conf, o Jambonz pode buscar hooks
  // residuais do LLM (ex.: /final, /event) como HTTP na nova base — o que dava 404.
  // Aqui devolvemos [] (sem mais verbos) para qualquer POST não mapeado, deixando a
  // conferência seguir. Fica por ÚLTIMO.
  app.post(['/final', '/event', '/toolCall'], (req, res) => res.json([]));

  svc.on('session:new', async (session, path) => {
    session.locals = { ...session.locals,
      transcripts: [],
      logger: logger.child({call_sid: session.call_sid})
    };
    session.locals.logger.info({session, path}, `new incoming call: ${session.call_sid}`);

    const isInbound = session.direction === 'inbound';

    // ENTRADA: uma unica consulta ao app traz o receptivo do numero (agente +
    // saudacao, configurados na tela de Numeros) E o saldo de minutos.
    let inbound = null;
    if (isInbound) {
      inbound = await quotaCheck(session.to, session.call_sid, session.from);
      if (inbound && inbound.ownerFound && inbound.allowed === false) {
        session.locals.logger.info({ to: session.to }, 'limite de minutos esgotado — recusando entrada');
        session.hangup().send();
        return;
      }
      if (inbound && inbound.ownerFound &&
          typeof inbound.remainingSeconds === 'number' && inbound.remainingSeconds > 0) {
        session.locals.remainingSeconds = inbound.remainingSeconds; // agendar corte
      }
      // Transferência para humano DESTE número (configurada na tela de Números):
      // destino + tronco + BINA. Se o app não trouxe a BINA, usa o próprio número
      // chamado (identidade registrada do tronco). O onToolCall lê isto; sem config
      // do app, cai no fallback de env (Bel legado).
      session.locals.transfer = {
        number: (inbound && inbound.transferNumber) || null,
        // destino por equipe (o agente diz a equipe em transferir_humano)
        map: (inbound && inbound.transferMap) || null,
        trunk: (inbound && inbound.transferTrunk) || null,
        callerId: (inbound && inbound.transferCallerId) || normalizeDid(session.to) || null,
        quemLigou: session.from || null,
        // "refer" = devolve a ligação para a central (lib/refer.js); null = conferência na VM
        via: (inbound && inbound.transferVia) || null,
        referHost: (inbound && inbound.referHost) || null,
      };
      // Transbordo DESTE número: para onde vai a ligação quando a IA não pode atender
      // (lotou ou a ElevenLabs falhou). Sem overflowNumber, nada muda.
      session.locals.transbordo = {
        overflowNumber: (inbound && inbound.overflowNumber) || null,
        maxConcurrent: (inbound && inbound.maxConcurrent) || null,
      };
    } else if (session.direction === 'outbound' && session.from) {
      // SAÍDA (campanha): o destino da transferência vem do cadastro do número de ORIGEM (o mesmo da entrada:
      // mapa por equipe, destino padrão, tronco e BINA da perna). Sem call_sid, o app não registra a ligação
      // como entrada ao vivo. Na saída é sempre conferência (sem REFER). Sem cadastro, segue como antes (env).
      // Ex.: campanha do NextVoice saindo por um ramal do Connext, transferindo para um ramal/fila dele.
      const origem = await quotaCheck(session.from, null, null);
      if (origem && (origem.transferNumber || origem.transferMap)) {
        session.locals.transfer = {
          number: origem.transferNumber || null,
          map: origem.transferMap || null,
          trunk: origem.transferTrunk || null,
          callerId: origem.transferCallerId || normalizeDid(session.from) || null,
          quemLigou: session.to || null,
          via: null,
          referHost: null,
        };
        session.locals.logger.info({ from: session.from, destino: origem.transferNumber, trunk: origem.transferTrunk },
          'saída: transferência pelo cadastro do número de origem');
      }
    }

    // Dados por chamada chegam via `tag` no createCall → expostos como
    // session.customerData (NÃO env_vars, que é config da aplicação no portal).
    // Ordem: agente da chamada (saida) → receptivo configurado no app (entrada)
    // → mapa por env → agente fixo.
    const agentDoApp = isInbound && inbound ? inbound.inboundAgentId : null;
    const agentDoEnv = isInbound ? inboundAgentFor(session.to) : null;
    const agent_id = session.customerData?.agent_id || agentDoApp || agentDoEnv ||
      process.env.ELEVENLABS_AGENT_ID;
    const api_key = process.env.ELEVENLABS_API_KEY;

    if (isInbound) {
      session.locals.logger.info(
        {to: session.to, agent_id, origem: agentDoApp ? 'app' : (agentDoEnv ? 'env' : 'fixo')},
        'chamada de entrada: agente resolvido'
      );
    }

    // Busca dados do contato pelo call_sid (registrado pelo CampaignManager)
    const contactData = contactCache.get(session.call_sid) || {};
    const nome = contactData.nome || session.customerData?.nome || 'cliente';
    const empresa = contactData.empresa || session.customerData?.empresa || '';

    // Variáveis dinâmicas: repassa TODO o customerData (menos o agent_id de controle)
    // como dynamic_variables pro agente, sobrepondo nome/empresa já resolvidos.
    const cd = session.customerData || {};
    // eslint-disable-next-line no-unused-vars
    const { agent_id: _ctrlAgentId, ...extraVars } = cd;
    const dynamicVars = { ...extraVars, nome, empresa };

    // Número de quem ligou (só ENTRADA). O Jambonz recebe o número no INVITE
    // (session.from), mas a ElevenLabs não fica sabendo: por este caminho (WebSocket)
    // ela não preenche system__caller_id e a conversa chegava "sem identificação".
    // Vai como variável {{caller_id}} (o agente pode usar no roteiro e nas ferramentas)
    // e como user_id, que é onde o número aparece na conversa dentro da ElevenLabs.
    // Aceite dos dois campos testado direto na ElevenLabs em 23/11/2026.
    const callerNumber = isInbound && session.from ? String(session.from) : null;
    if (callerNumber) {
      dynamicVars.caller_id = callerNumber;
      dynamicVars.called_number = String(session.to || '');
      // O final do número já pronto (o agente erra ao contar dígitos): caller_celular, caller_final, caller_final_falado.
      Object.assign(dynamicVars, variaveisDoNumero(callerNumber));
      // crm_phone = "telefone do contato da ligação" em todo o NextVoice (painel,
      // planilha exportada, card de CRM). Na entrada o contato é quem ligou; sem isto
      // o painel mostrava a ligação recebida sem número. Só preenche se vier vazio.
      if (!dynamicVars.crm_phone) dynamicVars.crm_phone = callerNumber;
    }
    // Horário em que a central deste número transfere (o mesmo da URA): o agente decide transferir
    // por esta variável. Só vai quando o número tem transferHours (lib/horario.js).
    if (isInbound && inbound && inbound.transferHours) {
      const dentro = dentroDoHorario(inbound.transferHours);
      if (dentro !== null) dynamicVars.central_no_horario = dentro ? 'sim' : 'nao';
    }

    // Saudação pronta: quando a chamada traz um nome de verdade, injetamos
    // "Olá! Falo com X, da Y?" via first_message override (mesmo canal
    // conversation_initiation_client_data). Nasceu como workaround porque, na época,
    // {{nome}} não era substituído no prompt; hoje a substituição funciona por este
    // canal (verificado em 30/09/2026 na RL Carvalho 1.3), e a saudação pronta segue
    // só porque os agentes antigos dependem dela. Agentes que conduzem a própria
    // abertura (SKIP_GREETING_AGENTS) não recebem o override. Sem nome, não sobrescreve.
    const clientData = { dynamic_variables: dynamicVars };
    if (callerNumber) clientData.user_id = callerNumber;
    const hasName = nome && nome !== 'cliente';
    if (hasName && !SKIP_GREETING_AGENTS.has(agent_id)) {
      const saudacao = empresa
        ? `Olá! Falo com ${nome}, da ${empresa}?`
        : `Olá! Falo com ${nome}?`;
      clientData.conversation_config_override = { agent: { first_message: saudacao } };
    } else if (isInbound) {
      // Entrada: quem ligou foi o cliente. O first_message do agente é escrito
      // para SAÍDA ("desculpa ligar de surpresa"), o que soa quebrado no receptivo.
      // Trocamos a abertura só NESTA chamada — o agente no portal continua
      // idêntico e segue servindo para ligar.
      const saudacao = (inbound && inbound.inboundGreeting) || inboundGreetingFor(session.to);
      if (saudacao) {
        clientData.conversation_config_override = { agent: { first_message: saudacao } };
      }
    }

    // Retorno agendado do NextVoice (11/12/2026): a ligação traz a primeira fala pronta (sem escritório nem
    // assunto antes de a pessoa confirmar o nome). Só nesta ligação de saída; vale também para a Clara.
    const primeiraFala = primeiraFalaDaSaida(cd, isInbound);
    if (primeiraFala) {
      clientData.conversation_config_override = { agent: { first_message: primeiraFala } };
    }

    // Remove do cache após usar
    contactCache.delete(session.call_sid);

    session.locals.logger.info({ clientData }, 'dados de inicialização para esta chamada');

    session
      .on('/event', onEvent.bind(null, session))
      .on('/toolCall', onToolCall.bind(null, session))
      .on('/final', onFinal.bind(null, session))
      .on('close', onClose.bind(null, session))
      .on('error', onError.bind(null, session));

    // TRANSBORDO por lotação: este número já tem o máximo de ligações com a IA → a
    // ligação vai direto para a pessoa (sem ElevenLabs e sem contar minutos de IA).
    const chaveAtivas = isInbound ? normalizeDid(session.to) : null;
    if (isInbound && agent_id && lotado(session.locals.transbordo, ativasComIA.total(chaveAtivas))) {
      session.locals.logger.info({ to: session.to, ativas: ativasComIA.total(chaveAtivas),
        max: session.locals.transbordo.maxConcurrent }, 'transbordo: número lotado, sem IA');
      session.answer();
      transbordar(session, 'lotado');
      session.hangup().send();
      return;
    }
    if (isInbound && agent_id) {
      ativasComIA.entrar(chaveAtivas);
      session.locals.contouAtiva = chaveAtivas;
    }

    // Mede TODA chamada: entrada pelo número chamado (to), saída pela bina (from).
    session.locals.meterNumber = session.direction === 'inbound' ? session.to : session.from;
    session.locals.startedAt = Date.now();

    if (!agent_id) {
      session.locals.logger.info('missing env ELEVENLABS_AGENT_ID, hanging up');
      session.hangup().send();
    } else {
      // Ligação de SAÍDA dos agentes em SEM_PAUSA_NA_SAIDA (por ora só a Clara): sem a pausa de 1 s. A pessoa já
      // atendeu e a mídia está aberta; a pausa só aumentava o silêncio depois do "alô" (10/12/2026, teste pela Connext:
      // ~3 s de silêncio = 1,15 s de sinalização da operadora + 1 s desta pausa + ~0,9 s para a ElevenLabs abrir e
      // falar). Na entrada e nos outros agentes, nada muda.
      (session.direction === 'outbound' && SEM_PAUSA_NA_SAIDA.has(agent_id)
        ? session.answer()
        : session.answer().pause({length: 1}))
        .llm({
          vendor: 'elevenlabs',
          model: 'eleven_turbo_v2_5',
          auth: {
            agent_id,
            ...(api_key && {api_key})
          },
          actionHook: '/final',
          eventHook: '/event',
          toolHook: '/toolCall',
          // O Jambonz só repassa 4 eventos por padrão. "output_audio.playback_stopped" (o áudio parou de tocar
          // para quem ligou) e "interruption" fazem a transferência esperar a despedida terminar (lib/fala.js).
          // "agent_tool_response" (a ferramenta voltou: nome + ok/erro) alimenta o painel "Ana ao vivo" do NextVoice.
          events: ['conversation_initiation_metadata', 'user_transcript', 'agent_response', 'client_tool_call',
            'interruption', 'output_audio.playback_stopped', 'agent_tool_response'],
          llmOptions: {
            input_sample_rate: 16000,
            output_sample_rate: 16000,
            conversation_initiation_client_data: clientData
          }
        })
        .hangup()
        .send();

      // Corte por saldo: encerra a ligação quando os minutos restantes acabam.
      if (session.locals.remainingSeconds) {
        session.locals.hangupTimer = setTimeout(() => {
          try {
            session.locals.logger.info('limite de minutos atingido — encerrando ligação');
            session.hangup().send();
          } catch (e) { /* já encerrada */ }
        }, session.locals.remainingSeconds * 1000);
      }
    }
  });
};

// Libera a vaga da IA deste número (uma vez só por ligação).
function liberarVagaDaIA(session) {
  if (session.locals && session.locals.contouAtiva) {
    ativasComIA.sair(session.locals.contouAtiva);
    session.locals.contouAtiva = null;
  }
}

// A perna da pessoa (createSpecialistLeg) não saiu: recusada, ocupado, sem resposta.
function pernaFalhou(r) {
  return !r || r.ok === false || ['failed', 'busy', 'no-answer'].includes(r.callStatus);
}

// Opções do verbo `conference` da transferência. Nos números com espera, o cliente não abre a sala:
// ouve o chamando até a pessoa atender (a perna dela abre a sala).
function opcoesDaConferencia(conf, clienteEspera) {
  return { name: conf, beep: false, startConferenceOnEnter: !clienteEspera,
    ...(clienteEspera && { waitHook: `${PUBLIC_BASE_URL}/conf-espera` }),
    endConferenceOnExit: true, maxParticipants: 3 };
}

// Manda a ligação para o destino de transbordo do número, acrescentando o verbo na sessão:
// - modo "refer": sip:refer para a central de quem ligou (a VM e a IA saem);
// - senão: cria a perna da pessoa (createCall na VM, tronco e BINA do número) e põe o cliente na
//   conferência onde vai esperar por ela.
function transbordar(session, motivo) {
  const {logger} = session.locals;
  const base = session.locals.transfer || {};
  const destino = session.locals.transbordo.overflowNumber;
  pushLiveEvent(session.call_sid, { tipo: 'transbordo', motivo: String(motivo).slice(0, 60), destino });
  const conf = `xfer-${session.call_sid}`;
  const clienteEspera = NUMEROS_RAMAL_E_ESPERA.has(normalizeDid(session.to));
  if (base.via === 'refer') {
    pendentesRefer.guardar(session.call_sid, { destino, reserva: null, base, conf, clienteEspera, motivo: `transbordo: ${motivo}` });
    // eslint-disable-next-line no-unused-vars
    const { verb, ...refer } = verboRefer({ destino, referHost: base.referHost, sid: session.call_sid, base: PUBLIC_BASE_URL });
    logger.info({ motivo, destino, referTo: refer.referTo }, 'transbordo: ligação vai para a pessoa por REFER');
    session.sip_refer(refer);
    return;
  }
  const cfg = { ...base, number: destino };
  createSpecialistLeg(conf, cfg, logger).catch((err) =>
    logger.info({ err }, 'transbordo: falha ao criar a perna da pessoa'));
  logger.info({ conf, motivo, destino: cfg.number, trunk: cfg.trunk }, 'transbordo: ligação vai para a pessoa');
  session.conference(opcoesDaConferencia(conf, clienteEspera));
}

const onFinal = async(session, evt) => {
  const {logger} = session.locals;
  logger.info(`got actionHook: ${JSON.stringify(evt)}`);
  liberarVagaDaIA(session);
  // TRANSBORDO por falha: a ElevenLabs não conectou, deu erro ou caiu antes de a
  // conversa começar → a ligação vai para a pessoa, em vez de "ocorreu um erro".
  const t = session.locals.transbordo;
  if (t && t.overflowNumber &&
      falhaDaIA(evt.completion_reason, session.locals.conversaComecou, evt.call_status)) {
    logger.info({ motivo: evt.completion_reason, conversaComecou: !!session.locals.conversaComecou,
      callStatus: evt.call_status }, 'transbordo: falha da IA');
    transbordar(session, `falha da IA: ${evt.completion_reason}`);
    session.hangup();
    session.reply();
    return;
  }
  if (['server failure', 'server error'].includes(evt.completion_reason)) {
    session.say({text: 'Desculpe, ocorreu um erro. Tente novamente.'});
    session.hangup();
  }
  session.reply();
};

const onEvent = async(session, evt) => {
  const {logger} = session.locals;
  logger.info(`got eventHook: ${JSON.stringify(evt)}`);
  // Relógio da fala do agente (para a transferência não cortar a frase; ver lib/fala.js)
  const agora = Date.now();
  if (evt && evt.type === 'agent_response') {
    const texto = evt.agent_response_event && evt.agent_response_event.agent_response;
    if (texto) {
      if (!session.locals.fala) session.locals.fala = new RelogioDaFala();
      session.locals.fala.falou(String(texto).length, agora);
      session.locals.ultimaFala = { em: agora, chars: String(texto).length };
      session.locals.tocando = true;
      if (session.locals.esperaTransfer) session.locals.esperaTransfer.fala(agora, String(texto).length);
    }
  } else if (evt && (evt.type === 'interruption' || evt.type === 'output_audio.playback_stopped')) {
    // o áudio do agente parou de tocar para quem ligou (terminou ou foi interrompido)
    if (evt.type === 'interruption' && session.locals.fala) session.locals.fala.interrompeu(agora);
    session.locals.tocando = false;
    if (session.locals.esperaTransfer) session.locals.esperaTransfer.parou(agora);
  }
  // Qualquer evento da ElevenLabs = a conversa começou (para o transbordo distinguir
  // falha de conexão do fim normal depois do end_call).
  if (evt && evt.type) session.locals.conversaComecou = true;
  const turn = extractTurn(evt);
  if (turn) pushLiveTranscript(session.call_sid, turn);
  const ferr = eventoDaFerramenta(evt);
  if (ferr) pushLiveEvent(session.call_sid, ferr);
};

const onToolCall = async(session, evt) => {
  const {logger} = session.locals;
  logger.info({evt}, 'got toolHook');
  const {name, args, tool_call_id} = evt || {};

  // Client tool `registrar_dado`: o agente registra um campo coletado NO MEIO da
  // conversa (extração EL-nativa). Repassa pro app e confirma pro agente seguir.
  if (name === 'registrar_dado') {
    let ok = false;
    try {
      if (QUOTA_BASE && QUOTA_SECRET) {
        const r = await fetch(`${QUOTA_BASE}/api/live-data`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-quota-secret': QUOTA_SECRET },
          body: JSON.stringify({
            call_sid: session.call_sid,
            campo: args && args.campo,
            valor: args && args.valor
          }),
          signal: AbortSignal.timeout(4000)
        });
        ok = r.ok;
      }
    } catch (err) {
      logger.info({err}, 'registrar_dado: falha ao repassar pro app');
    }
    session.sendToolOutput(tool_call_id, {
      type: 'client_tool_result',
      tool_call_id,
      result: ok ? 'registrado' : 'falha ao registrar (siga a conversa normalmente)',
      is_error: false
    });
    return;
  }

  // Transferência para humano — via CONFERÊNCIA (ver comentário no topo do arquivo).
  // (1) criamos a perna do ESPECIALISTA (createCall, caminho de saída que funciona) que
  // entra na conferência `conf`; (2) REDIRECIONAMOS o CLIENTE para a MESMA conferência.
  // A client tool tem expects_response=false → não enviamos sendToolOutput (dava TypeError).
  if (name === 'transfer_to_number' || name === 'transferir_humano' || name === 'transferir_ramal') {
    const conf = `xfer-${session.call_sid}`;
    liberarVagaDaIA(session); // a IA sai da ligação: a vaga do limite de simultâneas fica livre
    const base = session.locals.transfer || {};
    const numeroComRamal = NUMEROS_RAMAL_E_ESPERA.has(normalizeDid(session.to));
    let cfg;
    let reserva = null; // para onde vai se a perna do ramal não completar
    let equipe = null;
    let daEquipe = null;
    if (name === 'transferir_ramal' && numeroComRamal) {
      // RAMAL pedido pela pessoa (como discar o ramal na URA). Ramal inválido → Telefonista.
      const ramal = ramalValido(args && args.ramal);
      const telefonista = destinoDaEquipe(base.map, 'telefonista') || base.number;
      cfg = { ...base, number: ramal || telefonista };
      reserva = ramal ? telefonista : null;
    } else {
      // destino resolvido por número (app) com fallback nas envs; se o agente disse a
      // equipe e o número tem mapa por equipe, vai para a fila/ramal daquela equipe.
      equipe = args && args.equipe;
      daEquipe = destinoDaEquipe(base.map, equipe);
      cfg = daEquipe ? { ...base, number: daEquipe } : base;
    }
    // Modo "refer" do número: a central de quem ligou fica com a ligação (lib/refer.js). Nada de perna
    // nem conferência na VM; o plano B (reserva, conferência) fica guardado para o fim do REFER.
    const porRefer = base.via === 'refer' && Boolean(cfg.number);
    pushLiveEvent(session.call_sid, { tipo: 'transferencia', ferramenta: name, equipe: equipe || null,
      ramal: name === 'transferir_ramal' ? String((args && args.ramal) || '') : null, destino: cfg.number || TRANSFER_NUMBER || null, porRefer });
    let call_hook;
    if (porRefer) {
      pendentesRefer.guardar(session.call_sid, { destino: cfg.number, reserva, base, conf,
        clienteEspera: numeroComRamal, motivo: name });
      call_hook = `${PUBLIC_BASE_URL}/transfer-refer?sid=${encodeURIComponent(session.call_sid)}`;
    } else {
      // perna do especialista já (começa a tocar enquanto a frase termina) — fire-and-forget.
      // Ramal que não completa (a central recusou, ocupado) → perna para a Telefonista.
      createSpecialistLeg(conf, cfg, logger)
        .then((r) => {
          if (reserva && r && (r.ok === false || ['failed', 'busy', 'no-answer'].includes(r.callStatus))) {
            logger.info({ conf, ramal: cfg.number, callStatus: r.callStatus, reserva },
              'transferindo: ramal não completou, indo para a Telefonista');
            pushLiveEvent(session.call_sid, { tipo: 'transferencia_resultado', estado: 'reserva', destino: cfg.number });
            return createSpecialistLeg(conf, { ...base, number: reserva }, logger)
              .then((r2) => pushLiveEvent(session.call_sid, { tipo: 'transferencia_resultado', estado: pernaFalhou(r2) ? 'falhou' : 'tocando', destino: reserva }));
          }
          pushLiveEvent(session.call_sid, { tipo: 'transferencia_resultado', estado: pernaFalhou(r) ? 'falhou' : 'tocando', destino: cfg.number || TRANSFER_NUMBER || null });
        })
        .catch((err) => logger.info({ err }, 'falha ao criar perna do especialista'));
      // cliente entra na conferência — no número com espera, só depois de a frase terminar,
      // e lá ouve o chamando até a pessoa atender (quem=cliente)
      call_hook = `${PUBLIC_BASE_URL}/transfer-conf?conf=${encodeURIComponent(conf)}` +
        (numeroComRamal ? '&quem=cliente' : '') +
        (destinoComMenu(cfg.number || TRANSFER_NUMBER) || NUMEROS_COM_TECLAS.has(normalizeDid(session.to)) ? '&dtmf=1' : '');
    }
    const redirecionar = (esperaMs) => {
      logger.info({ conf, call_hook, call_sid: session.call_sid, tool: name, equipe: equipe || null,
        porEquipe: !!daEquipe, destino: cfg.number || TRANSFER_NUMBER, esperaFalaMs: esperaMs, porRefer },
      porRefer ? 'transferindo: cliente vai para a central por REFER' : 'transferindo: cliente entrando na conferencia');
      setTimeout(() => {
        try {
          session.injectCommand('redirect', { call_hook });
        } catch (err) {
          logger.info({ err }, 'falha ao injetar redirect de transferência');
        }
      }, esperaMs);
    };
    if (!numeroComRamal) {
      redirecionar(0);
    } else if (!session.locals.esperaTransfer) {
      // Espera a despedida do agente terminar de tocar (output_audio.playback_stopped) antes de transferir,
      // com teto. Ver EsperaDaTransferencia em lib/fala.js (09/12/2026: 3 de 5 despedidas cortadas).
      const t0 = Date.now();
      const espera = new EsperaDaTransferencia(t0, { ultimaFala: session.locals.ultimaFala, tocando: session.locals.tocando });
      session.locals.esperaTransfer = espera;
      session.locals.esperaTimer = setInterval(() => {
        const d = espera.decidir(Date.now());
        if (!d.transferir) return;
        clearInterval(session.locals.esperaTimer);
        session.locals.esperaTimer = null;
        session.locals.esperaTransfer = null;
        logger.info({ esperouMs: Date.now() - t0, motivo: d.motivo }, 'transferindo: a despedida do agente terminou');
        redirecionar(0);
      }, ESPERA_TICK_MS);
    }
    return;
  }

  // Tool desconhecida: responde pra conversa não travar.
  if (tool_call_id) {
    session.sendToolOutput(tool_call_id, {
      type: 'client_tool_result',
      tool_call_id,
      result: 'tool não suportada neste canal',
      is_error: true
    });
  }
};

const onClose = (session, code, reason) => {
  const {logger} = session.locals;
  logger.info({code, reason}, `session ${session.call_sid} closed`);
  liberarVagaDaIA(session);
  // A ligação acabou enquanto a transferência esperava a despedida: nada a transferir.
  if (session.locals.esperaTimer) {
    clearInterval(session.locals.esperaTimer);
    session.locals.esperaTimer = null;
    session.locals.esperaTransfer = null;
  }
  // Cancela o timer de corte e reporta os minutos consumidos (entrada).
  if (session.locals.hangupTimer) {
    clearTimeout(session.locals.hangupTimer);
    session.locals.hangupTimer = null;
  }
  if (session.locals.startedAt) {
    const seconds = Math.round((Date.now() - session.locals.startedAt) / 1000);
    quotaReport(session.call_sid, session.locals.meterNumber, seconds);
  }
};

const onError = (session, err) => {
  const {logger} = session.locals;
  logger.info({err}, `session ${session.call_sid} received error`);
};

module.exports = service;
