/* ============================================================================
   ACAR™ · Diagnóstico v2 · roteador do Cloudflare Worker
   Projeto independente do Worker antigo "acar-landing-page".

   Rotas:
     POST /api/v2/lead       → cadastro do pop-up                 (Etapa 2: implementado)
     GET  /api/v2/sessao     → o visitante já tem acesso válido?  (Etapa 2: implementado)
     POST /api/v2/evento     → início do diagnóstico              (Etapa 5: implementado)
     POST /api/v2/resultado  → resultado e conclusão do diagnóstico (Etapa 5: implementado)
     /api/*                  → 404 em JSON
     /ferramenta e /ferramenta/*
                             → exige sessão válida (cookie HttpOnly). Sem sessão,
                               ou com sessão vencida/revogada: volta para a landing
                               (/?cadastro=1) e o cookie inválido é apagado.
                               Com sessão válida: entrega a ferramenta (public/ferramenta/),
                               com a referência opaca do cadastro preenchida na página.
     /ferramenta/negocio, /aquisicao, /conversao, /atendimento, /retencao, /devolutiva
                             → mesmas regras; entregam a mesma página da ferramenta, que abre
                               a etapa correspondente (rotas reais: voltar, avançar e atualizar).
     /admin e /admin/*       → área administrativa protegida por senha (src/api/admin.js)
     todo o resto            → arquivos estáticos de public/

   Agendamento (Cron Trigger, a cada 10 minutos, ver wrangler.jsonc):
     copia para o Google Sheets tudo o que ainda está pendente no D1 (Etapa 3).

   O Worker roda antes dos arquivos estáticos apenas em /api/* e /ferramenta*
   (ver "run_worker_first" em wrangler.jsonc). As demais páginas são servidas
   diretamente pelo Cloudflare, sem passar por este código.
   ========================================================================== */

import { json, redirect, methodNotAllowed, SECURITY_HEADERS } from "./lib/http.js";
import { validarSessao, cookieApagado, sha256Hex } from "./lib/sessao.js";
import { LANDING_CADASTRO } from "./lib/config.js";
import { sincronizar, limparHistorico } from "./lib/sincronizar.js";
import { postLead } from "./api/lead.js";
import { getSessao } from "./api/sessao.js";
import { postEvento } from "./api/evento.js";
import { postResultado } from "./api/resultado.js";
import { handleAdmin } from "./api/admin.js";

/* Etapas da ferramenta com endereço próprio. Todas entregam public/ferramenta/index.html;
   a página abre a etapa pelo endereço (ver ACAR.rotas em public/ferramenta/integracao.js). */
export const ROTAS_FERRAMENTA = ["negocio", "aquisicao", "conversao", "atendimento", "retencao", "devolutiva"];

/* Tabela de rotas da API: caminho → { MÉTODO: função } */
const API_ROUTES = {
  "/api/v2/lead":      { POST: postLead },
  "/api/v2/sessao":    { GET: getSessao },
  "/api/v2/evento":    { POST: postEvento },
  "/api/v2/resultado": { POST: postResultado }
};

function normalizePath(pathname) {
  // "/api/v2/lead/" e "/api/v2/lead" são a mesma rota
  return pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

async function handleApi(request, env, ctx, path) {
  const route = API_ROUTES[path];
  if (!route) return json(404, { ok: false, error: "rota_inexistente" });
  const handler = route[request.method];
  if (!handler) return methodNotAllowed(Object.keys(route));
  try {
    return await handler(request, env, ctx);
  } catch (err) {
    // Registra só um código técnico; nunca o corpo do pedido ou dados pessoais.
    console.error("[api] erro_interno", path, err && err.name ? err.name : "erro");
    return json(500, { ok: false, error: "erro_interno" });
  }
}

async function handleFerramenta(request, env, ctx) {
  let sessao;
  try {
    sessao = await validarSessao(env.DB, request, env);
  } catch (err) {
    // Em caso de falha do banco, o acesso é negado (nunca liberado por erro).
    console.error("[ferramenta] erro_sessao", err && err.name ? err.name : "erro");
    sessao = { estado: "ausente" };
  }
  if (sessao.estado !== "valida") {
    const resp = redirect(LANDING_CADASTRO);
    if (sessao.estado === "invalida") resp.headers.append("Set-Cookie", cookieApagado(env, request));
    return resp;
  }
  // Sessão válida: entrega o arquivo de public/ferramenta/, sem cache compartilhado.
  // Etapas (/ferramenta/aquisicao etc.) recebem a mesma página da ferramenta; com barra no fim,
  // vão para o endereço sem barra (um endereço por etapa).
  const url = new URL(request.url);
  const etapa = /^\/ferramenta\/([a-z]+)\/?$/.exec(url.pathname);
  if (etapa && ROTAS_FERRAMENTA.includes(etapa[1])) {
    if (url.pathname.endsWith("/")) return redirect("/ferramenta/" + etapa[1] + url.search, 308);
    request = new Request(new URL("/ferramenta/", url), request);
  }
  const asset = await env.ASSETS.fetch(request);
  let resp = new Response(asset.body, asset);
  resp.headers.set("Cache-Control", "private, no-store");
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) resp.headers.set(k, v);
  // Página da ferramenta: preenche a referência opaca do cadastro (hash, não revela o lead_id).
  // Ela só separa o progresso salvo no navegador por pessoa; o servidor nunca a aceita como identificação.
  if ((resp.headers.get("Content-Type") || "").includes("text/html")) {
    const ref = (await sha256Hex("acar-ref|" + sessao.leadId)).slice(0, 24);
    resp = new HTMLRewriter().on('meta[name="acar-ref"]', { element(el) { el.setAttribute("content", ref); } }).transform(resp);
  }
  return resp;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = normalizePath(url.pathname);

    if (path === "/api" || path.startsWith("/api/")) {
      return handleApi(request, env, ctx, path);
    }

    if (path === "/admin" || path.startsWith("/admin/")) {
      try {
        return await handleAdmin(request, env, path);
      } catch (err) {
        console.error("[admin] erro_interno", err && err.name ? err.name : "erro");
        return json(500, { ok: false, error: "erro_interno" });
      }
    }

    if (path === "/ferramenta" || path.startsWith("/ferramenta/")) {
      return handleFerramenta(request, env, ctx);
    }

    return env.ASSETS.fetch(request);
  },

  /* Cron Trigger: reenvio automático para o Google Sheets a cada 10 minutos. */
  async scheduled(controller, env, ctx) {
    ctx.waitUntil((async () => {
      await sincronizar(env, "agendado");
      await limparHistorico(env);
    })());
  }
};
