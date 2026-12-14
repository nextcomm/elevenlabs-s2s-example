const test = require('node:test');
const assert = require('node:assert');
const { eventoDaFerramenta } = require('../lib/evento-ferramenta');

test('agent_tool_response vira evento de ferramenta (nome + ok/erro)', () => {
  assert.deepStrictEqual(
    eventoDaFerramenta({ type: 'agent_tool_response', agent_tool_response: { tool_name: 'buscar_horarios', tool_call_id: 'x', tool_type: 'webhook', is_error: false } }),
    { tipo: 'ferramenta', nome: 'buscar_horarios', erro: false });
  assert.deepStrictEqual(
    eventoDaFerramenta({ type: 'agent_tool_response', agent_tool_response: { tool_name: 'marcar_consulta', is_error: true } }),
    { tipo: 'ferramenta', nome: 'marcar_consulta', erro: true });
});

test('outros eventos e evento sem nome são ignorados', () => {
  assert.strictEqual(eventoDaFerramenta({ type: 'agent_response' }), null);
  assert.strictEqual(eventoDaFerramenta({ type: 'agent_tool_response', agent_tool_response: {} }), null);
  assert.strictEqual(eventoDaFerramenta(null), null);
});
