'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { RelogioDaFala, CARACTERES_POR_SEGUNDO, FOLGA_MS, ESPERA_MAXIMA_MS } = require('../lib/fala');

const dur = (chars) => Math.round(chars * 1000 / CARACTERES_POR_SEGUNDO);

test('relógio da fala: espera a frase terminar, com folga', () => {
  const r = new RelogioDaFala();
  assert.equal(r.restante(1000), 0); // nada falado
  r.falou(140, 10000);               // 140 caracteres ≈ 10 s
  assert.equal(r.restante(14000), 10000 + dur(140) - 14000 + FOLGA_MS);
  assert.equal(r.restante(10000 + dur(140) + 1), 0); // já terminou
});

test('relógio da fala: falas em sequência tocam em fila', () => {
  const r = new RelogioDaFala();
  r.falou(70, 0);
  r.falou(70, 1000); // começa antes de a primeira acabar: vai para o fim da fila
  assert.equal(r.restante(1000), dur(70) * 2 - 1000 + FOLGA_MS);
});

test('relógio da fala: interrupção para o áudio na hora; espera tem teto', () => {
  const r = new RelogioDaFala();
  r.falou(140, 0);
  r.interrompeu(2000);
  assert.equal(r.restante(2500), 0);
  const longa = new RelogioDaFala();
  longa.falou(5000, 0);
  assert.equal(longa.restante(0), ESPERA_MAXIMA_MS);
});

// ── Espera da transferência: as 5 ligações reais da Ana de 09/12/2026 (eventos do feature-server, t0 = ferramenta) ──
const { EsperaDaTransferencia, ESPERA_FALA_MS, MARGEM_MS, TETO_MS } = require('../lib/fala');

/** Roda a espera com os eventos (ms relativos a t0) e devolve quando transferiria. */
function quandoTransfere(estado, eventos, ate = TETO_MS + 1000) {
  const e = new EsperaDaTransferencia(0, estado);
  const fila = [...eventos].sort((a, b) => a.t - b.t);
  for (let t = 0; t <= ate; t += 100) {
    while (fila.length && fila[0].t <= t) {
      const ev = fila.shift();
      if (ev.fala) e.fala(ev.t, ev.fala); else e.parou(ev.t);
    }
    const d = e.decidir(t);
    if (d.transferir) return { t, motivo: d.motivo };
  }
  return null;
}

test('ligação 1 e 3: despedida junto com a ferramenta → transfere quando o áudio dela para (+ margem), não antes', () => {
  // lig. 1: agent_response 132 chars 1 ms antes da ferramenta; playback_stopped 5,2 s depois
  const l1 = quandoTransfere({ ultimaFala: { em: -1, chars: 132 }, tocando: true }, [{ t: 5231, parou: true }]);
  assert.ok(l1.t >= 5231 + MARGEM_MS && l1.t < 5231 + MARGEM_MS + 200, JSON.stringify(l1));
  assert.equal(l1.motivo, 'despedida terminou');
  // lig. 3: 129 chars junto; o áudio (com a frase anterior na fila) parou 6,96 s depois. Antes: 10,5 s de espera.
  const l3 = quandoTransfere({ ultimaFala: { em: -4, chars: 129 }, tocando: true }, [{ t: 6961, parou: true }]);
  assert.ok(l3.t >= 6961 + MARGEM_MS && l3.t < 6961 + MARGEM_MS + 200, JSON.stringify(l3));
});

test('ligação 2 e 4: a frase vem DEPOIS da ferramenta → espera ela começar e terminar de tocar', () => {
  // lig. 2: nada tocando em t0; o texto da frase chega 4,2 s depois (fim da geração) e o áudio para aos 9 s
  const l2 = quandoTransfere({ ultimaFala: { em: -6000, chars: 90 }, tocando: false }, [{ t: 4200, fala: 140 }, { t: 9000, parou: true }]);
  assert.ok(l2.t >= 9000 + MARGEM_MS, JSON.stringify(l2)); // antes: 1,2 s (cortou "Vou te passar para...")
  // lig. 4: a frase chega 3 s depois e toca até 8 s
  const l4 = quandoTransfere({ tocando: false }, [{ t: 3000, fala: 120 }, { t: 8000, parou: true }]);
  assert.ok(l4.t >= 8000 + MARGEM_MS, JSON.stringify(l4));
});

test('ligação 5: o fim da fala ANTERIOR não conta; espera a despedida que vem depois', () => {
  // a fala anterior (85 chars, 2,8 s antes) ainda tocava e parou 0,2 s depois da ferramenta; a despedida chega 4,5 s depois
  const l5 = quandoTransfere({ ultimaFala: { em: -2797, chars: 85 }, tocando: true },
    [{ t: 202, parou: true }, { t: 4500, fala: 130 }, { t: 10000, parou: true }]);
  assert.ok(l5.t >= 10000 + MARGEM_MS, JSON.stringify(l5));
});

test('sem despedida nenhuma: transfere depois da janela, e não enquanto toca', () => {
  const nada = quandoTransfere({ tocando: false }, []);
  assert.ok(nada.t >= ESPERA_FALA_MS && nada.t < ESPERA_FALA_MS + 200, JSON.stringify(nada));
  assert.equal(nada.motivo, 'sem despedida');
  // ainda tocando a fala anterior além da janela: espera ela parar
  const tocando = quandoTransfere({ ultimaFala: { em: -5000, chars: 300 }, tocando: true }, [{ t: 9000, parou: true }]);
  assert.ok(tocando.t >= 9000, JSON.stringify(tocando));
});

test('quem ligou interrompeu a despedida: o áudio parou, transfere logo', () => {
  const r = quandoTransfere({ ultimaFala: { em: 0, chars: 140 }, tocando: true }, [{ t: 2000, parou: true }]);
  assert.ok(r.t >= 2000 + MARGEM_MS && r.t < 2000 + MARGEM_MS + 200, JSON.stringify(r));
});

test('sem o aviso de fim do áudio: vale a estimativa lenta; e o teto segura tudo', () => {
  const est = quandoTransfere({ ultimaFala: { em: 0, chars: 120 }, tocando: true }, []);
  assert.equal(est.motivo, 'estimativa (sem aviso de fim do áudio)');
  assert.ok(est.t >= 10000 + 1500 && est.t <= 12000, JSON.stringify(est)); // 120 chars a 12/s = 10 s + 1,5 s
  const longa = quandoTransfere({ ultimaFala: { em: 0, chars: 2000 }, tocando: true }, []);
  assert.equal(longa.motivo, 'teto');
  assert.equal(longa.t, TETO_MS);
});
