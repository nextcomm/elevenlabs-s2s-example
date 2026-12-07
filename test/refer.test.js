const test = require('node:test');
const assert = require('node:assert/strict');
const { PendentesRefer, verboRefer, resultadoDoRefer } = require('../lib/refer');

test('verbo sip:refer: só o número (o SBC põe o endereço da central) ou destino@central', () => {
  const v = verboRefer({ destino: '1200', referHost: null, sid: 'abc 1', base: 'https://ponte' });
  assert.deepEqual(v, {
    verb: 'sip:refer',
    referTo: '1200',
    actionHook: 'https://ponte/transfer-refer-fim?sid=abc%201',
    eventHook: 'https://ponte/transfer-refer-evento?sid=abc%201',
  });
  assert.equal(verboRefer({ destino: '9995', referHost: '177.126.247.81:5060', sid: 's', base: 'https://p' }).referTo,
    'sip:9995@177.126.247.81:5060');
});

test('resultado: 202 + NOTIFY 2xx = transferiu; recusa ou NOTIFY de erro = falhou', () => {
  assert.equal(resultadoDoRefer({ refer_status: 202, final_referred_call_status: 200 }).estado, 'transferiu');
  assert.equal(resultadoDoRefer({ refer_status: '202', final_referred_call_status: '200' }).estado, 'transferiu');
  assert.equal(resultadoDoRefer({ refer_status: 202, final_referred_call_status: 404 }).estado, 'falhou');
  assert.equal(resultadoDoRefer({ refer_status: 202, final_referred_call_status: 486 }).estado, 'falhou');
  assert.equal(resultadoDoRefer({ refer_status: 405 }).estado, 'falhou'); // central não aceita REFER
  assert.equal(resultadoDoRefer({ refer_status: 603 }).estado, 'falhou');
  assert.equal(resultadoDoRefer({}).estado, 'falhou');
  assert.equal(resultadoDoRefer(null).estado, 'falhou');
});

test('resultado: 202 sem NOTIFY final em 15 s = sem confirmação (a central já ficou com a ligação)', () => {
  const r = resultadoDoRefer({ refer_status: 202 });
  assert.equal(r.estado, 'sem-confirmacao');
  assert.equal(r.referStatus, 202);
  assert.equal(r.finalStatus, null);
});

test('pendentes: guarda, lê, apaga e esquece depois do prazo', () => {
  let agora = 1000;
  const p = new PendentesRefer(500, () => agora);
  p.guardar('a', { destino: '1200' });
  assert.deepEqual(p.ler('a'), { destino: '1200' });
  agora = 1400;
  assert.ok(p.ler('a'));
  agora = 1600;
  assert.equal(p.ler('a'), null); // venceu
  p.guardar('b', { destino: '3000' });
  p.apagar('b');
  assert.equal(p.ler('b'), null);
  assert.equal(p.ler(undefined), null);
});
