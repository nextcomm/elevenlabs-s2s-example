const test = require('node:test');
const assert = require('node:assert/strict');
const { ContadorDeAtivas, lotado, falhaDaIA } = require('../lib/transbordo');

test('contador entra e sai por número, sem ficar negativo', () => {
  const c = new ContadorDeAtivas();
  assert.equal(c.entrar('4621013000'), 1);
  assert.equal(c.entrar('4621013000'), 2);
  assert.equal(c.entrar('4133305800'), 1);
  assert.equal(c.sair('4621013000'), 1);
  assert.equal(c.sair('4621013000'), 0);
  assert.equal(c.sair('4621013000'), 0);
  assert.equal(c.total('4133305800'), 1);
});

test('lotado só com destino e limite configurados', () => {
  assert.equal(lotado({ overflowNumber: '3000', maxConcurrent: 2 }, 2), true);
  assert.equal(lotado({ overflowNumber: '3000', maxConcurrent: 2 }, 1), false);
  assert.equal(lotado({ overflowNumber: null, maxConcurrent: 2 }, 5), false); // sem destino: segue como antes
  assert.equal(lotado({ overflowNumber: '3000', maxConcurrent: null }, 50), false); // sem limite
  assert.equal(lotado(null, 50), false);
});

test('falha da IA: conexão e erro do servidor sempre; desconexão só antes de a conversa começar', () => {
  assert.equal(falhaDaIA('connection failure', false), true);
  assert.equal(falhaDaIA('connection failure - ECONNRESET', true), true);
  assert.equal(falhaDaIA('server error', true), true);
  assert.equal(falhaDaIA('server failure', true), true);
  assert.equal(falhaDaIA('disconnect from remote end', false), true);
  assert.equal(falhaDaIA('disconnect from remote end', true), false); // fim normal (end_call)
  assert.equal(falhaDaIA('client error calling function', true), false);
});

test('falha da IA: ElevenLabs recusou o registro (llm termina com o motivo padrão, sem eventos)', () => {
  // 07/12/2026, agente inválido: /final com "normal conversation end", call_status in-progress, 0 eventos
  assert.equal(falhaDaIA('normal conversation end', false, 'in-progress'), true);
  assert.equal(falhaDaIA(undefined, false, 'in-progress'), true);
  assert.equal(falhaDaIA('', false, undefined), true);
  // a conversa já tinha começado (ex.: transferência redireciona o llm): fim normal
  assert.equal(falhaDaIA('normal conversation end', true, 'in-progress'), false);
  assert.equal(falhaDaIA(undefined, true, 'in-progress'), false);
  // quem ligou desligou antes de a IA atender: não cria perna para ninguém
  assert.equal(falhaDaIA('normal conversation end', false, 'completed'), false);
  assert.equal(falhaDaIA(undefined, false, 'completed'), false);
});
