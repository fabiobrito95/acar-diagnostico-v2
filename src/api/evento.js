/* ============================================================================
   POST /api/v2/evento · registra o INÍCIO do diagnóstico (Etapa 5)
   ----------------------------------------------------------------------------
   Entrada (JSON, até 1 KB): { tipo: "inicio", diagnostico_id: UUID v4 }
   - A pessoa é identificada SOMENTE pelo cookie de acesso. Sem acesso: 401.
   - Só "inicio" é aceito aqui; a conclusão é registrada por /api/v2/resultado,
     junto com o resultado.
   - Um início por tentativa: o mesmo diagnostico_id repetido (recarregar,
     voltar) não cria outro evento (índice único da migração 0004).
   ========================================================================== */
import { json, lerJson, origemPermitida } from "../lib/http.js";
import { validarSessao, cookieApagado, agoraIso } from "../lib/sessao.js";
import { UUID_V4 } from "../lib/validacao-resultado.js";
import { sincronizar } from "../lib/sincronizar.js";

export async function postEvento(request, env, ctx) {
  if (!origemPermitida(request, env)) return json(403, { ok: false, error: "origem_nao_permitida" });

  let sessao;
  try {
    sessao = await validarSessao(env.DB, request, env);
  } catch (err) {
    console.error("[evento] erro_sessao", err && err.name ? err.name : "erro");
    return json(500, { ok: false, error: "erro_interno" });
  }
  if (sessao.estado !== "valida") {
    const resp = json(401, { ok: false, error: "sessao_invalida" });
    if (sessao.estado === "invalida") resp.headers.append("Set-Cookie", cookieApagado(env, request));
    return resp;
  }

  const lido = await lerJson(request, 1024);
  if (lido.erro) return lido.erro;
  const b = lido.body;
  if (Object.keys(b).some((k) => k !== "tipo" && k !== "diagnostico_id")) return json(422, { ok: false, error: "validacao" });
  if (b.tipo !== "inicio" || typeof b.diagnostico_id !== "string" || !UUID_V4.test(b.diagnostico_id)) {
    return json(422, { ok: false, error: "validacao" });
  }

  try {
    const r = await env.DB
      .prepare(`INSERT INTO eventos (lead_id, tipo, detalhe, criado_em) VALUES (?1, 'inicio', ?2, ?3) ON CONFLICT DO NOTHING`)
      .bind(sessao.leadId, "diagnostico:" + b.diagnostico_id, agoraIso())
      .run();
    const novo = !!(r.meta && r.meta.changes === 1);
    if (novo && ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(sincronizar(env, "cadastro"));
    return json(200, { ok: true });
  } catch (err) {
    console.error("[evento] falha_gravacao", err && err.name ? err.name : "erro");
    return json(500, { ok: false, error: "erro_interno" });
  }
}
