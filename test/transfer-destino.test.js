// node --test   (sem dependência: usa o runner do próprio Node)
const test = require('node:test');
const assert = require('node:assert/strict');
const { equipeKey, destinoDaEquipe, formataDestino, binaDaPerna } = require('../lib/transfer-destino');

const MAPA = { agendamentos: '6301', financeiro: '6302', autorizacao: '6303', 'acolhimento e ouvidoria': '6305' };

test('equipeKey normaliza como o app', () => {
  assert.equal(equipeKey('Autorização'), 'autorizacao');
  assert.equal(equipeKey('  Acolhimento   e Ouvidoria '), 'acolhimento e ouvidoria');
  assert.equal(equipeKey(undefined), '');
});

test('destinoDaEquipe: exato, por trecho, e nada quando não casa', () => {
  assert.equal(destinoDaEquipe(MAPA, 'Financeiro'), '6302');
  assert.equal(destinoDaEquipe(MAPA, 'equipe de Autorização'), '6303');
  assert.equal(destinoDaEquipe(MAPA, 'Acolhimento'), '6305');
  assert.equal(destinoDaEquipe(MAPA, 'Oncologia'), null);
  assert.equal(destinoDaEquipe(MAPA, ''), null);
  assert.equal(destinoDaEquipe(null, 'Financeiro'), null);
});

test('formataDestino: fila interna curta sem "+", número externo em E.164', () => {
  assert.equal(formataDestino('6302'), '6302');
  assert.equal(formataDestino('551135121849'), '+551135121849');
  assert.equal(formataDestino('+551135121849'), '+551135121849');
  assert.equal(formataDestino(''), null);
});

test('binaDaPerna: "cliente" usa quem ligou (sem 55); senão o configurado', () => {
  assert.equal(binaDaPerna('cliente', '+5546999112233', '4621013000'), '46999112233');
  assert.equal(binaDaPerna('cliente', '', '4621013000'), '4621013000');
  assert.equal(binaDaPerna('4133305800', '5546999112233', 'x'), '4133305800');
  assert.equal(binaDaPerna(null, '5546999112233', '4133305800'), '4133305800');
});
