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
