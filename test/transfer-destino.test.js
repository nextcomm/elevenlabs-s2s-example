// node --test   (sem dependência: usa o runner do próprio Node)
const test = require('node:test');
const assert = require('node:assert/strict');
const { equipeKey, destinoDaEquipe, formataDestino, binaDaPerna, ramalValido } = require('../lib/transfer-destino');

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

test('ramalValido: só ramal interno de 3 a 5 dígitos, sem começar com 0', () => {
  assert.equal(ramalValido('9995'), '9995');
  assert.equal(ramalValido('ramal 9 9 9 5'), '9995');
  assert.equal(ramalValido(' 1200 '), '1200');
  assert.equal(ramalValido('300'), '300');
  assert.equal(ramalValido('12'), null);          // curto demais
  assert.equal(ramalValido('123456'), null);      // longo demais (número externo)
  assert.equal(ramalValido('0800'), null);        // começa com 0
  assert.equal(ramalValido('41999998888'), null); // celular
  assert.equal(ramalValido(''), null);
  assert.equal(ramalValido(undefined), null);
});

test('destinoComMenu: 0800/0300 (com ou sem 55, com ou sem +) pedem teclas; o resto não', () => {
  const { destinoComMenu } = require('../lib/transfer-destino');
  assert.equal(destinoComMenu('558005700800'), true);
  assert.equal(destinoComMenu('+558005700800'), true);
  assert.equal(destinoComMenu('08005700800'), true);
  assert.equal(destinoComMenu('0800 570 0800'), true);
  assert.equal(destinoComMenu('03003030303'), true);
  assert.equal(destinoComMenu('551135121849'), false);
  assert.equal(destinoComMenu('+551135121849'), false);
  assert.equal(destinoComMenu('6302'), false);
  assert.equal(destinoComMenu('5541980012345'), false);
  assert.equal(destinoComMenu(null), false);
});
