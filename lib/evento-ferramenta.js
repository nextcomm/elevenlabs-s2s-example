// A ferramenta da ElevenLabs que acabou de voltar (evento agent_tool_response, repassado pelo Jambonz): só o nome e
// ok/erro, sem o resultado. Vai ao NextVoice como evento ao vivo (painel "Ana ao vivo", 14/12/2026).
function eventoDaFerramenta(evt) {
  if (!evt || evt.type !== 'agent_tool_response') return null;
  const r = evt.agent_tool_response || evt.agent_tool_response_event || {};
  if (!r.tool_name) return null;
  return { tipo: 'ferramenta', nome: String(r.tool_name).slice(0, 60), erro: r.is_error === true };
}

module.exports = { eventoDaFerramenta };
