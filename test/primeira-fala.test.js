const { test } = require('node:test');
const assert = require('node:assert');
const { primeiraFalaDaSaida } = require('../lib/primeira-fala');

test('saída com nv_primeira_fala: usa a fala pronta (limpa)', () => {
  assert.strictEqual(
    primeiraFalaDaSaida({ nv_primeira_fala: '  Alô! Aqui é a Clara, assistente virtual, retornando como combinado.\n Eu falo com Daniel? ' }, false),
    'Alô! Aqui é a Clara, assistente virtual, retornando como combinado. Eu falo com Daniel?',
  );
});

test('sem a variável, vazia, ou na entrada: nada muda', () => {
  assert.strictEqual(primeiraFalaDaSaida({ nome: 'Daniel' }, false), null);
  assert.strictEqual(primeiraFalaDaSaida({ nv_primeira_fala: '   ' }, false), null);
  assert.strictEqual(primeiraFalaDaSaida({ nv_primeira_fala: 'Oi' }, true), null);
  assert.strictEqual(primeiraFalaDaSaida(undefined, false), null);
});

test('fala comprida é cortada em 400', () => {
  assert.strictEqual(primeiraFalaDaSaida({ nv_primeira_fala: 'a'.repeat(1000) }, false).length, 400);
});
