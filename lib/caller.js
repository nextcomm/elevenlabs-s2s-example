// Número de quem ligou, já pronto para o agente: o modelo erra ao tirar dígitos de {{caller_id}} (nos testes da Ana
// da Unimed, 7766 virou "sete, seis, seis" e "oito, sete, seis, seis"). A ponte calcula e manda:
//   caller_celular       "sim" | "nao"   (celular brasileiro: 11 dígitos sem o 55, com o 9 depois do DDD)
//   caller_final         "7766"          (os 4 últimos dígitos)
//   caller_final_falado  "sete, sete, seis, seis"  (para falar sem o agente contar dígitos)

const DIGITO = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'];

/** Só dígitos, sem o 55 do Brasil e sem o 0 da discagem nacional. */
function nacional(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) d = d.slice(2);
  else if (d.startsWith('0') && (d.length === 11 || d.length === 12)) d = d.slice(1);
  return d;
}

const ehCelular = (raw) => {
  const d = nacional(raw);
  return d.length === 11 && d[2] === '9';
};

/** As variáveis do número de quem ligou. Vazio (sem nada) se não houver pelo menos 4 dígitos. */
function variaveisDoNumero(raw) {
  const d = nacional(raw);
  if (d.length < 4) return {};
  const final = d.slice(-4);
  return {
    caller_celular: ehCelular(raw) ? 'sim' : 'nao',
    caller_final: final,
    caller_final_falado: final.split('').map((c) => DIGITO[Number(c)]).join(', '),
  };
}

module.exports = { nacional, ehCelular, variaveisDoNumero };
