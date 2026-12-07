const { test } = require('node:test');
const assert = require('node:assert');
const { nacional, ehCelular, variaveisDoNumero } = require('../lib/caller');

test('nacional: tira o 55 e o 0 da discagem', () => {
  assert.strictEqual(nacional('+5546999887766'), '46999887766');
  assert.strictEqual(nacional('41996309895'), '41996309895');
  assert.strictEqual(nacional('046999887766'), '46999887766');
  assert.strictEqual(nacional('554632201234'), '4632201234');
});

test('celular: 11 dígitos com o 9 depois do DDD', () => {
  assert.strictEqual(ehCelular('+5546999887766'), true);
  assert.strictEqual(ehCelular('4632201234'), false);
  assert.strictEqual(ehCelular('9995'), false);
});

test('final e final falado, sem pular dígito repetido', () => {
  assert.deepStrictEqual(variaveisDoNumero('+5546999887766'), {
    caller_celular: 'sim', caller_final: '7766', caller_final_falado: 'sete, sete, seis, seis',
  });
  assert.deepStrictEqual(variaveisDoNumero('554632201234'), {
    caller_celular: 'nao', caller_final: '1234', caller_final_falado: 'um, dois, três, quatro',
  });
  assert.strictEqual(variaveisDoNumero('41996309805').caller_final_falado, 'nove, oito, zero, cinco');
});

test('sem número (ou curto demais): nada', () => {
  assert.deepStrictEqual(variaveisDoNumero(''), {});
  assert.deepStrictEqual(variaveisDoNumero(null), {});
  assert.deepStrictEqual(variaveisDoNumero('123'), {});
});
