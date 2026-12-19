/* ============================================================================
   POST /api/v2/resultado · grava o resultado do Diagnóstico ACAR (Etapa 5)
   ----------------------------------------------------------------------------
   Entrada (JSON, até 24 KB): { diagnostico_id, respostas }
     respostas = blocos profile, aq, at, cv, rt da ferramenta (texto como digitado).

   - A pessoa é identificada SOMENTE pelo cookie de acesso. Nenhum identificador
     enviado pelo navegador é usado para associar o resultado (campos extras são
     recusados). Sem acesso válido: 401.
   - O servidor NÃO confia no resultado calculado pelo navegador: recalcula com o
     mesmo motor da ferramenta (src/lib/motor-acar.js) a partir das respostas.
   - ID do resultado = hash(lead + respostas). Mesmas respostas da mesma pessoa
     (recarregar, clicar de novo, reiniciar e responder igual) → mesmo ID → nada
     novo é gravado. Respostas diferentes → novo resultado.
   - Grava resultado + evento "conclusao" juntos; a cópia para o Google Sheets
     roda em segundo plano (falhas do Google não afetam a resposta).

   Saída: 200 { ok: true, novo: true|false }. Nunca devolve dados de outra pessoa.
   ========================================================================== */
import { json, lerJson, origemPermitida } from "../lib/http.js";
import { validarSessao, cookieApagado, sha256Hex, agoraIso } from "../lib/sessao.js";
import { validarResultado, canonico } from "../lib/validacao-resultado.js";
import { executarMotor, MOTOR } from "../lib/motor-acar.js";
import { sincronizar } from "../lib/sincronizar.js";

export const VERSAO_FERRAMENTA = "acar-1.0";
const MAX_BYTES = 24 * 1024;
const ORDEM = [["aq", "aquisicao"], ["cv", "conversao"], ["at", "atendimento"], ["rt", "retencao"]];
const PILAR_NOME = { aq: "Aquisição", cv: "Conversão", at: "Atendimento", rt: "Retenção" };
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** Resumo do diagnóstico (o que vai para a coluna "Resumo" da planilha). */
export function montarResumo(r, diagnosticoId, estado) {
  const { m, F, st } = r;
  const plano = F.filter((f) => f.sev !== "baixa").concat(F.filter((f) => f.sev === "baixa"));
  return {
    diagnostico_id: diagnosticoId,
    negocio: { nome: estado.profile.nome, segmento: r.segmento, periodo: r.periodo, moeda: estado.profile.moeda },
    pilares: Object.fromEntries(ORDEM.map(([k, nome]) => [nome, st[k].l])),
    gargalo_principal: F[0] ? { id: F[0].id, pilar: PILAR_NOME[F[0].pilar], gravidade: MOTOR.SEV_LABEL[F[0].sev], titulo: F[0].titulo } : null,
    plano_prioritario: plano.slice(0, 3).map((f) => f.acao),
    achados: F.map((f) => ({ id: f.id, pilar: PILAR_NOME[f.pilar], gravidade: MOTOR.SEV_LABEL[f.sev], titulo: f.titulo })),
    indicadores: {
      leads: num(m.L), vendas: num(m.vendas), investimento: num(m.inv), custo_por_lead: num(m.cpl), custo_por_venda: num(m.cpv),
      taxa_atendimento: num(m.taxaAtend), leads_nao_atendidos: num(m.naoAtend), tempo_primeira_resposta_min: num(m.tempoMin),
      taxa_qualificacao: num(m.taxaQual), taxa_agendamento: num(m.taxaAgend), taxa_comparecimento: num(m.taxaComp),
      taxa_fechamento: num(m.taxaFech), taxa_conversao: num(m.taxaConv), clientes_recorrentes: num(m.recorrentes), taxa_recompra: num(m.recompra)
    },
    inconsistencias: m.inc.length
  };
}

export async function postResultado(request, env, ctx) {
  if (!origemPermitida(request, env)) return json(403, { ok: false, error: "origem_nao_permitida" });

  let sessao;
  try {
    sessao = await validarSessao(env.DB, request, env);
  } catch (err) {
    console.error("[resultado] erro_sessao", err && err.name ? err.name : "erro");
    return json(500, { ok: false, error: "erro_interno" });
  }
  if (sessao.estado !== "valida") {
    const resp = json(401, { ok: false, error: "sessao_invalida" });
    if (sessao.estado === "invalida") resp.headers.append("Set-Cookie", cookieApagado(env, request));
    return resp;
  }

  const lido = await lerJson(request, MAX_BYTES);
  if (lido.erro) return lido.erro;
  for (const k of Object.keys(lido.body)) {
    if (k !== "diagnostico_id" && k !== "respostas") return json(422, { ok: false, error: "validacao", campo: k });
  }
  const v = validarResultado(lido.body);
  if (v.erro) return json(422, { ok: false, error: "validacao", campo: v.erro });

  try {
    // Estado completo como a ferramenta monta (campos ausentes recebem o valor inicial).
    const estado = MOTOR.merge(MOTOR.fresh(), JSON.parse(JSON.stringify(v.respostas)));
    const respostas = { profile: estado.profile, aq: estado.aq, at: estado.at, cv: estado.cv, rt: estado.rt };
    const textoRespostas = canonico(respostas);
    const resultado = executarMotor(estado);
    const resumo = montarResumo(resultado, v.diagnosticoId, estado);
    const id = "res_" + (await sha256Hex(sessao.leadId + "\n" + textoRespostas)).slice(0, 40);

    const [ins] = await env.DB.batch([
      env.DB.prepare(`INSERT INTO resultados (id, lead_id, versao_ferramenta, resumo, respostas) VALUES (?1, ?2, ?3, ?4, ?5)
                      ON CONFLICT DO NOTHING`)
        .bind(id, sessao.leadId, VERSAO_FERRAMENTA, JSON.stringify(resumo), textoRespostas),
      env.DB.prepare(`INSERT INTO eventos (lead_id, tipo, detalhe, criado_em) VALUES (?1, 'conclusao', ?2, ?3) ON CONFLICT DO NOTHING`)
        .bind(sessao.leadId, "resultado:" + id, agoraIso())
    ]);
    const novo = !!(ins.meta && ins.meta.changes === 1);
    if (novo && ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(sincronizar(env, "cadastro"));
    return json(200, { ok: true, novo });
  } catch (err) {
    console.error("[resultado] falha_gravacao", err && err.name ? err.name : "erro");
    return json(500, { ok: false, error: "erro_interno" });
  }
}
