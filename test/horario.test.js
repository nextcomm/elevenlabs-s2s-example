const test = require('node:test');
const assert = require('node:assert/strict');
const { dentroDoHorario } = require('../lib/horario');

// Datas em UTC; São Paulo = UTC-3. 07/12/2026 é segunda; 05/12 sábado; 06/12 domingo.
const sp = (iso) => new Date(`${iso}-03:00`);

test('URA da Unimed PB: seg a sex, 07:30 até 18:00 (fim exclusivo)', () => {
  const h = 'seg-sex 07:30-18:00';
  assert.equal(dentroDoHorario(h, sp('2026-12-07T07:29:59')), false);
  assert.equal(dentroDoHorario(h, sp('2026-12-07T07:30:00')), true);
  assert.equal(dentroDoHorario(h, sp('2026-12-07T12:00:00')), true);
  assert.equal(dentroDoHorario(h, sp('2026-12-07T17:59:59')), true);
  assert.equal(dentroDoHorario(h, sp('2026-12-07T18:00:00')), false);
  assert.equal(dentroDoHorario(h, sp('2026-12-11T10:00:00')), true); // sexta
  assert.equal(dentroDoHorario(h, sp('2026-12-05T10:00:00')), false); // sábado
  assert.equal(dentroDoHorario(h, sp('2026-12-06T10:00:00')), false); // domingo
});

test('feriado conta como dia normal (como a URA): 25/12/2026 é sexta', () => {
  assert.equal(dentroDoHorario('seg-sex 07:30-18:00', sp('2026-12-25T10:00:00')), true);
});

test('faixa de dias que vira a semana (sab-seg) e formato inválido', () => {
  assert.equal(dentroDoHorario('sab-seg 08:00-12:00', sp('2026-12-06T09:00:00')), true); // domingo
  assert.equal(dentroDoHorario('sab-seg 08:00-12:00', sp('2026-12-08T09:00:00')), false); // terça
  assert.equal(dentroDoHorario('qualquer coisa', sp('2026-12-07T10:00:00')), null);
  assert.equal(dentroDoHorario(null, sp('2026-12-07T10:00:00')), null);
});
