// ---------------------------------------------------------------------------
// Tom de "chamando" (ringback) do Brasil, para quem liga não ficar no silêncio enquanto
// a pessoa da transferência ainda não atendeu: 425 Hz, 1 s ligado e 4 s desligado.
// Gerado aqui (WAV PCM 8 kHz mono 16 bits, um ciclo de 5 s) e servido pela ponte em
// /audio/chamando.wav; o verbo `play` repete o ciclo.
// Visto em 07/12/2026: o Ricardo ficou 29 s mudo na conferência enquanto o 9995 tocava.
// ---------------------------------------------------------------------------

const TAXA = 8000;
const FREQ = 425;
const LIGADO_S = 1;
const DESLIGADO_S = 4;
const AMPLITUDE = 0.25 * 32767; // ~ -12 dBFS

function gerarChamandoWav() {
  const amostras = TAXA * (LIGADO_S + DESLIGADO_S);
  const dados = Buffer.alloc(amostras * 2);
  const ligadas = TAXA * LIGADO_S;
  const rampa = Math.round(TAXA * 0.01); // 10 ms de rampa para não estalar
  for (let i = 0; i < ligadas; i++) {
    let ganho = 1;
    if (i < rampa) ganho = i / rampa;
    else if (i > ligadas - rampa) ganho = (ligadas - i) / rampa;
    const v = Math.round(AMPLITUDE * ganho * Math.sin(2 * Math.PI * FREQ * i / TAXA));
    dados.writeInt16LE(v, i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + dados.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(TAXA, 24); h.writeUInt32LE(TAXA * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(dados.length, 40);
  return Buffer.concat([h, dados]);
}

module.exports = { gerarChamandoWav, TAXA, FREQ };
