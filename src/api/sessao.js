/* ============================================================================
   GET /api/v2/sessao · o visitante já tem acesso válido?
   Como o cookie de acesso é HttpOnly, o JavaScript da landing não consegue lê-lo.
   Esta rota responde apenas { ok: true, acesso: true|false }, sem nenhum dado
   pessoal e sem o lead_id, para a landing decidir entre abrir o pop-up ou seguir
   direto para /ferramenta/. Cookie inválido, vencido ou revogado é apagado.
   ========================================================================== */
import { json } from "../lib/http.js";
import { validarSessao, cookieApagado } from "../lib/sessao.js";

export async function getSessao(request, env, ctx) {
  const s = await validarSessao(env.DB, request, env);
  if (s.estado === "valida") return json(200, { ok: true, acesso: true });
  const extra = s.estado === "invalida" ? { "Set-Cookie": cookieApagado(env, request) } : {};
  return json(200, { ok: true, acesso: false }, extra);
}
