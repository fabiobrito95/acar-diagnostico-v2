/* ============================================================================
   POST /api/v2/lead · cadastro do pop-up
   ----------------------------------------------------------------------------
   Entrada (JSON):
     nome, email, whatsapp, whatsapp_pais (ISO, ex.: "BR"), consentimento (true),
     envio_id (UUID v4 gerado no navegador ao abrir o pop-up), t (ms desde que o
     formulário foi aberto), website (campo invisível, deve vir vazio),
     cta_origem, pagina_origem, utm_source/medium/campaign/content/term (opcionais).

   Regras:
     - Recusa tudo (503) enquanto CAPTACAO_ATIVA não for "true".
     - Exige Origin do próprio site, JSON e no máximo 4 KB.
     - Validação no servidor; WhatsApp internacional validado com libphonenumber-js
       e gravado em E.164 com o país do número.
     - Mesmo envio_id com os mesmos dados (clique duplo, nova tentativa): devolve o
       mesmo resultado, sem criar nada além de um novo acesso.
     - Mesmo envio_id com dados diferentes: 409 (nunca reaproveitado para outra pessoa).
     - Mesmo e-mail E mesmo WhatsApp de um cadastro existente: mesma pessoa →
       reaproveita o lead_id e registra o evento "retorno".
     - Só o e-mail OU só o WhatsApp coincide: cria um cadastro NOVO e registra o
       conflito em lead_conflitos. Pessoas nunca são mescladas automaticamente.
     - Cadastro, evento, conflitos e acesso são gravados numa única transação.

   Depois de gravar, dispara a cópia para o Google Sheets em segundo plano
   (Etapa 3). Falhas do Google nunca afetam o cadastro.

   Saída: 200 { ok: true } + cookie de acesso. A resposta é IDÊNTICA para
   cadastro novo, retorno e repetição: não revela se a pessoa já existia.
   Nenhum lead_id, token ou dado pessoal vai no corpo da resposta ou na URL.
   ========================================================================== */
import { json, lerJson, origemPermitida } from "../lib/http.js";
import { validarCadastro } from "../lib/validacao.js";
import { prepararSessao, cookieDeAcesso, agoraIso } from "../lib/sessao.js";
import { captacaoAtiva, MAX_BODY_BYTES, CONSENTIMENTO_VERSAO, MAX_CONFLITOS } from "../lib/config.js";
import { sincronizar } from "../lib/sincronizar.js";

const ERRO_ENVIO_DUPLICADO = "UNIQUE constraint failed: leads.envio_id";
const ERRO_PESSOA_DUPLICADA = "UNIQUE constraint failed: leads.email, leads.whatsapp_e164";
const ERRO_RETORNO_DUPLICADO = "UNIQUE constraint failed: eventos.lead_id, eventos.detalhe";

class EnvioConflitante extends Error {}

function mensagem(err) {
  return String((err && (err.message || (err.cause && err.cause.message))) || "");
}

/** Procura um envio já processado. Devolve o lead_id se os dados coincidem,
 *  lança EnvioConflitante se o mesmo envio_id veio com outra pessoa, ou null. */
async function envioJaProcessado(db, d) {
  const marca = "envio:" + d.envio_id;
  const linha =
    (await db.prepare("SELECT id AS lead_id, email, whatsapp_e164 FROM leads WHERE envio_id = ?1").bind(d.envio_id).first()) ||
    (await db
      .prepare("SELECT l.id AS lead_id, l.email, l.whatsapp_e164 FROM eventos e JOIN leads l ON l.id = e.lead_id WHERE e.tipo = 'retorno' AND e.detalhe = ?1 LIMIT 1")
      .bind(marca)
      .first());
  if (!linha) return null;
  if (linha.email !== d.email || linha.whatsapp_e164 !== d.whatsapp_e164) throw new EnvioConflitante();
  return linha.lead_id;
}

/** Executa o cadastro e devolve o token de acesso. Repete com segurança se outro
 *  pedido simultâneo gravar primeiro (o banco decide quem chegou antes). */
async function registrar(db, d) {
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    // 1. Repetição do mesmo envio
    const repetido = await envioJaProcessado(db, d);
    if (repetido) {
      const s = await prepararSessao(db, repetido);
      await s.stmt.run();
      return s.token;
    }

    // 2. Mesma pessoa (mesmo e-mail E mesmo WhatsApp) → retorno
    const pessoa = await db
      .prepare("SELECT id FROM leads WHERE email = ?1 AND whatsapp_e164 = ?2")
      .bind(d.email, d.whatsapp_e164)
      .first();
    if (pessoa) {
      const s = await prepararSessao(db, pessoa.id);
      try {
        await db.batch([
          db.prepare("INSERT INTO eventos (lead_id, tipo, detalhe) VALUES (?1, 'retorno', ?2)").bind(pessoa.id, "envio:" + d.envio_id),
          s.stmt
        ]);
        return s.token;
      } catch (err) {
        if (mensagem(err).includes(ERRO_RETORNO_DUPLICADO)) continue; // outro pedido igual gravou antes
        throw err;
      }
    }

    // 3. Pessoa nova. Coincidências parciais viram conflitos para revisão.
    const leadId = crypto.randomUUID();
    const parciais = await db
      .prepare(`SELECT id, (email = ?1) AS mesmo_email, (whatsapp_e164 = ?2) AS mesmo_whatsapp
                FROM leads WHERE email = ?1 OR whatsapp_e164 = ?2 ORDER BY criado_em LIMIT ?3`)
      .bind(d.email, d.whatsapp_e164, MAX_CONFLITOS)
      .all();
    const s = await prepararSessao(db, leadId);
    const comandos = [
      db.prepare(`INSERT INTO leads (id, envio_id, nome, email, whatsapp_e164, whatsapp_pais,
                    consentimento_em, consentimento_versao, cta_origem, pagina_origem,
                    utm_source, utm_medium, utm_campaign, utm_content, utm_term)
                  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`)
        .bind(leadId, d.envio_id, d.nome, d.email, d.whatsapp_e164, d.whatsapp_pais,
              agoraIso(), CONSENTIMENTO_VERSAO, d.cta_origem, d.pagina_origem,
              d.utm_source, d.utm_medium, d.utm_campaign, d.utm_content, d.utm_term),
      db.prepare("INSERT INTO eventos (lead_id, tipo, detalhe) VALUES (?1, 'cadastro', ?2)").bind(leadId, "envio:" + d.envio_id)
    ];
    for (const p of parciais.results || []) {
      if (p.mesmo_email) comandos.push(db.prepare("INSERT INTO lead_conflitos (lead_id, lead_existente_id, motivo) VALUES (?1, ?2, 'mesmo_email')").bind(leadId, p.id));
      if (p.mesmo_whatsapp) comandos.push(db.prepare("INSERT INTO lead_conflitos (lead_id, lead_existente_id, motivo) VALUES (?1, ?2, 'mesmo_whatsapp')").bind(leadId, p.id));
    }
    comandos.push(s.stmt);
    try {
      await db.batch(comandos); // transação única: grava tudo ou nada
      return s.token;
    } catch (err) {
      const m = mensagem(err);
      // Outro pedido simultâneo gravou o mesmo envio ou a mesma pessoa primeiro:
      // repete a análise, que agora encontrará o registro dele.
      if (m.includes(ERRO_ENVIO_DUPLICADO) || m.includes(ERRO_PESSOA_DUPLICADA)) continue;
      throw err;
    }
  }
  throw new Error("cadastro_sem_conclusao");
}

export async function postLead(request, env, ctx) {
  if (!captacaoAtiva(env)) return json(503, { ok: false, error: "captacao_desativada" });
  if (!origemPermitida(request, env)) return json(403, { ok: false, error: "origem_nao_permitida" });

  const lido = await lerJson(request, MAX_BODY_BYTES);
  if (lido.erro) return lido.erro;

  const v = validarCadastro(lido.body);
  if (v.robo) return json(400, { ok: false, error: "envio_recusado" });
  if (Object.keys(v.erros).length) return json(422, { ok: false, error: "validacao", campos: v.erros });

  try {
    const token = await registrar(env.DB, v.dados);
    // Cópia para o Google Sheets em segundo plano: não atrasa nem afeta a resposta.
    // Se falhar, o registro fica pendente no D1 e é reenviado pelo agendamento (10 min).
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(sincronizar(env, "cadastro"));
    return json(200, { ok: true }, { "Set-Cookie": cookieDeAcesso(token, env, request) });
  } catch (err) {
    if (err instanceof EnvioConflitante) return json(409, { ok: false, error: "envio_conflitante" });
    // Só um código técnico no log; nunca dados pessoais.
    console.error("[lead] falha_gravacao", err && err.name ? err.name : "erro");
    return json(500, { ok: false, error: "erro_interno" });
  }
}
