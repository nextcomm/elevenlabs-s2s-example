'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { gerarChamandoWav, TAXA, FREQ } = require('../lib/chamando');

test('chamando: WAV de 5 s (1 s de 425 Hz + 4 s de silêncio), 8 kHz mono 16 bits', () => {
  const w = gerarChamandoWav();
  assert.equal(w.toString('ascii', 0, 4), 'RIFF');
  assert.equal(w.toString('ascii', 8, 12), 'WAVE');
  assert.equal(w.readUInt32LE(24), TAXA);
  assert.equal(w.readUInt16LE(22), 1);
  assert.equal(w.length, 44 + TAXA * 5 * 2);
  // há som no primeiro segundo e silêncio depois
  let somNo1 = 0, somDepois = 0;
  for (let i = 0; i < TAXA; i++) somNo1 = Math.max(somNo1, Math.abs(w.readInt16LE(44 + i * 2)));
  for (let i = TAXA + 10; i < TAXA * 5; i++) somDepois = Math.max(somDepois, Math.abs(w.readInt16LE(44 + i * 2)));
  assert.ok(somNo1 > 5000);
  assert.equal(somDepois, 0);
  // ~425 cruzamentos de zero para cima em 1 s
  let cruz = 0;
  for (let i = 1; i < TAXA; i++) if (w.readInt16LE(44 + (i - 1) * 2) < 0 && w.readInt16LE(44 + i * 2) >= 0) cruz++;
  assert.ok(Math.abs(cruz - FREQ) <= 3, `cruzamentos ${cruz}`);
});
