/* ============================================================================
   ACAR™ · Diagnóstico v2 · cópia do D1 para o Google Sheets (espelho)
   ----------------------------------------------------------------------------
   O D1 é a fonte principal. A planilha é só um espelho: nada é lido de volta
   da planilha para o banco, e nenhuma falha do Google afeta o cadastro.

   Quando roda:
     - logo após cada cadastro, em segundo plano (ctx.waitUntil), sem atrasar a
       resposta ao visitante;
     - a cada 10 minutos (Cron Trigger), reenviando tudo o que ainda está pendente.

   Como evita linhas duplicadas na planilha:
     1. Trava no D1 (sync_trava): só uma rodada por vez.
     2. Antes de gravar, lê a coluna A (ID) da aba e grava apenas IDs que ainda
        não estão lá. Se o Google gravou mas a confirmação se perdeu, a rodada
        seguinte encontra o ID na planilha e só marca como copiado.
     3. Só marca como copiado (sheets_copiado_em) depois que o Google confirma
        o número exato de linhas gravadas.

   Esta função NUNCA lança erro: qualquer falha vira status no D1 e um código
   técnico no log (sem dados pessoais).
   ========================================================================== */
import { googleConfig, listarAbas, criarAbas, lerValores, escreverValores, anexarLinhas } from "./google.js";
import { agoraIso } from "./sessao.js";

const LOTE = 200;              // registros por gravação
const LOTES_POR_RODADA = 5;    // até 1.000 registros por aba em cada rodada
const TRAVA_MS = 120 * 1000;   // a trava expira sozinha em 2 minutos (renovada a cada gravação)
const LIMITE_CELULA = 45000;   // o Google aceita até 50.000 caracteres por célula
const HISTORICO_DIAS = 30;

const FMT_BRASILIA = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
});
function brasilia(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d) ? "" : FMT_BRASILIA.format(d).replace(",", "");
}
function celula(v) {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return s.length > LIMITE_CELULA ? "[conteúdo maior que o limite da planilha: consultar o D1]" : s;
}

/* ---------- Abas da planilha ---------- */
export const ABAS = [
  {
    nome: "Cadastros", tabela: "leads", campo: "cadastros",
    cabecalho: ["ID do lead", "Recebido em (UTC)", "Recebido em (Brasília)", "Nome", "E-mail", "WhatsApp", "País do WhatsApp",
      "Consentimento em (UTC)", "Versão do consentimento", "CTA de origem", "Página de origem",
      "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"],
    pendentes: `SELECT id, criado_em, nome, email, whatsapp_e164, whatsapp_pais, consentimento_em, consentimento_versao,
                       cta_origem, pagina_origem, utm_source, utm_medium, utm_campaign, utm_content, utm_term
                FROM leads WHERE sheets_copiado_em IS NULL ORDER BY criado_em, id LIMIT ?1`,
    linha: (r) => [r.id, r.criado_em, brasilia(r.criado_em), r.nome, r.email, r.whatsapp_e164, r.whatsapp_pais,
      r.consentimento_em, r.consentimento_versao, r.cta_origem, r.pagina_origem,
      r.utm_source, r.utm_medium, r.utm_campaign, r.utm_content, r.utm_term].map(celula)
  },
  {
    nome: "Eventos", tabela: "eventos", campo: "eventos",
    cabecalho: ["ID do evento", "Data (UTC)", "Data (Brasília)", "ID do lead", "Tipo", "Detalhe"],
    pendentes: `SELECT id, criado_em, lead_id, tipo, detalhe FROM eventos
                WHERE sheets_copiado_em IS NULL ORDER BY id LIMIT ?1`,
    linha: (r) => [r.id, r.criado_em, brasilia(r.criado_em), r.lead_id, r.tipo, r.detalhe].map(celula)
  },
  {
    // Preparada agora; recebe dados quando a ferramenta for integrada.
    nome: "Resultados", tabela: "resultados", campo: "resultados",
    cabecalho: ["ID do resultado", "Concluído em (UTC)", "Concluído em (Brasília)", "ID do lead", "Versão da ferramenta",
      "Resumo (JSON)", "Respostas (JSON)"],
    pendentes: `SELECT id, criado_em, lead_id, versao_ferramenta, resumo, respostas FROM resultados
                WHERE sheets_copiado_em IS NULL ORDER BY criado_em, id LIMIT ?1`,
    linha: (r) => [r.id, r.criado_em, brasilia(r.criado_em), r.lead_id, r.versao_ferramenta, r.resumo, r.respostas].map(celula)
  }
];

/* ---------- Trava (uma rodada por vez) ---------- */
async function travar(db, dono) {
  const r = await db
    .prepare(`INSERT INTO sync_trava (nome, dono, ate) VALUES ('sheets', ?1, ?2)
              ON CONFLICT (nome) DO UPDATE SET dono = excluded.dono, ate = excluded.ate WHERE sync_trava.ate < ?3
              RETURNING dono`)
    .bind(dono, new Date(Date.now() + TRAVA_MS).toISOString(), agoraIso())
    .first();
  return !!(r && r.dono === dono);
}
async function renovar(db, dono) {
  const r = await db.prepare("UPDATE sync_trava SET ate = ?1 WHERE nome = 'sheets' AND dono = ?2")
    .bind(new Date(Date.now() + TRAVA_MS).toISOString(), dono).run();
  if (!r.meta || r.meta.changes !== 1) throw new Error("trava_perdida");
}
async function destravar(db, dono) {
  await db.prepare("DELETE FROM sync_trava WHERE nome = 'sheets' AND dono = ?1").bind(dono).run();
}

/* ---------- Preparação da planilha (abas e cabeçalhos) ----------
   Conferida em TODA rodada (não fica em memória): se alguém editar ou reordenar
   o cabeçalho de uma aba, nada é gravado até que ele volte a ser o esperado. */
async function prepararPlanilha(cfg) {
  const existentes = await listarAbas(cfg);
  await criarAbas(cfg, ABAS.map((a) => a.nome).filter((n) => !existentes.includes(n)));
  for (const aba of ABAS) {
    const linha1 = (await lerValores(cfg, aba.nome, "1:1"))[0] || [];
    if (linha1.length === 0) {
      await escreverValores(cfg, aba.nome, "A1", [aba.cabecalho]);
    } else if (JSON.stringify(linha1) !== JSON.stringify(aba.cabecalho)) {
      // Nunca grava numa aba com colunas diferentes das esperadas (evita dados desalinhados).
      throw new Error("sheets_cabecalho_divergente");
    }
  }
}

/* ---------- Uma aba ---------- */
async function sincronizarAba(db, cfg, aba, dono) {
  let novos = 0;
  let existentes = 0;
  for (let i = 0; i < LOTES_POR_RODADA; i++) {
    const { results: linhas } = await db.prepare(aba.pendentes).bind(LOTE).all();
    if (!linhas || linhas.length === 0) break;
    try {
      const naPlanilha = new Set((await lerValores(cfg, aba.nome, "A2:A")).map((r) => String(r[0])));
      const faltam = linhas.filter((r) => !naPlanilha.has(String(r.id)));
      if (faltam.length) {
        await renovar(db, dono);
        const confirmadas = await anexarLinhas(cfg, aba.nome, faltam.map(aba.linha));
        if (confirmadas !== faltam.length) throw new Error("sheets_append_sem_confirmacao");
      }
      const agora = agoraIso();
      await db.batch(linhas.map((r) =>
        db.prepare(`UPDATE ${aba.tabela} SET sheets_copiado_em = ?1, sheets_erro = NULL WHERE id = ?2`).bind(agora, r.id)));
      novos += faltam.length;
      existentes += linhas.length - faltam.length;
    } catch (err) {
      const codigo = codigoErro(err);
      await db.batch(linhas.map((r) =>
        db.prepare(`UPDATE ${aba.tabela} SET sheets_tentativas = sheets_tentativas + 1, sheets_erro = ?1 WHERE id = ?2`).bind(codigo, r.id)));
      throw err;
    }
    if (linhas.length < LOTE) break;
  }
  return { novos, existentes };
}

/* Falha antes de chegar às abas (Google fora do ar, credencial recusada, cabeçalho
   alterado): registra a tentativa em todos os pendentes, para o status no D1 mostrar
   o motivo. Os registros continuam pendentes e voltam na próxima rodada. */
async function marcarFalhaPendentes(db, codigo) {
  await db.batch(ABAS.map((a) =>
    db.prepare(`UPDATE ${a.tabela} SET sheets_tentativas = sheets_tentativas + 1, sheets_erro = ?1 WHERE sheets_copiado_em IS NULL`).bind(codigo)));
}

function codigoErro(err) {
  const m = String((err && err.message) || "");
  return /^[a-z0-9_]{1,60}$/.test(m) ? m : "erro_interno";
}

async function registrarExecucao(db, e) {
  await db.prepare(`INSERT INTO sync_execucoes (iniciado_em, terminado_em, origem, status, erro, cadastros, eventos, resultados, ja_existentes)
                    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`)
    .bind(e.inicio, agoraIso(), e.origem, e.status, e.erro || null, e.cadastros || 0, e.eventos || 0, e.resultados || 0, e.ja_existentes || 0)
    .run();
}

/**
 * Rodada de sincronização. origem: "cadastro" (logo após um cadastro) ou "agendado" (a cada 10 min).
 * Devolve { status, erro?, ... }. Nunca lança erro.
 */
export async function sincronizar(env, origem) {
  const db = env.DB;
  const inicio = agoraIso();
  try {
    const cfg = googleConfig(env);
    if (!cfg) {
      await registrarExecucao(db, { inicio, origem, status: "nao_configurado" });
      return { status: "nao_configurado" };
    }
    const dono = crypto.randomUUID();
    if (!(await travar(db, dono))) {
      await registrarExecucao(db, { inicio, origem, status: "ignorado_trava" });
      return { status: "ignorado_trava" };
    }
    const resumo = { cadastros: 0, eventos: 0, resultados: 0, ja_existentes: 0 };
    try {
      try {
        await prepararPlanilha(cfg);
      } catch (err) {
        await marcarFalhaPendentes(db, codigoErro(err));
        throw err;
      }
      for (const aba of ABAS) {
        const r = await sincronizarAba(db, cfg, aba, dono);
        resumo[aba.campo] += r.novos;
        resumo.ja_existentes += r.existentes;
      }
      await registrarExecucao(db, { inicio, origem, status: "ok", ...resumo });
      return { status: "ok", ...resumo };
    } catch (err) {
      const erro = codigoErro(err);
      console.error("[sheets] erro", erro);
      await registrarExecucao(db, { inicio, origem, status: "erro", erro, ...resumo });
      return { status: "erro", erro, ...resumo };
    } finally {
      await destravar(db, dono);
    }
  } catch (err) {
    console.error("[sheets] falha_interna", codigoErro(err));
    return { status: "erro", erro: "falha_interna" };
  }
}

/** Limpeza do histórico de execuções (roda junto com o agendamento). */
export async function limparHistorico(env) {
  try {
    const limite = new Date(Date.now() - HISTORICO_DIAS * 86400000).toISOString();
    await env.DB.prepare("DELETE FROM sync_execucoes WHERE iniciado_em < ?1").bind(limite).run();
  } catch (err) {
    console.error("[sheets] falha_limpeza", codigoErro(err));
  }
}
