/* ============================================================================
   ACAR™ · Diagnóstico v2 · área administrativa (consulta dos leads no D1)
   ----------------------------------------------------------------------------
   Rotas (todas geradas aqui, nenhuma página estática):
     GET  /admin                 → entrar (sem acesso) ou lista de cadastros, 50 por página (?pagina=N)
     POST /admin/entrar          → confere a senha e cria o acesso administrativo
     POST /admin/sair            → encerra o acesso administrativo
     GET  /admin/lead/<lead_id>  → ficha completa de um cadastro (eventos e diagnósticos)
     GET  /admin/leads.csv       → exporta todos os cadastros em CSV (Excel em português)

   Segurança:
     - Senha SOMENTE no secret ADMIN_SENHA do Worker (painel da Cloudflare ou
       `wrangler secret put ADMIN_SENHA --env teste`). Nunca no código, no GitHub
       ou no navegador. Sem o secret, ou com menos de 20 caracteres, a área fica
       DESATIVADA (503): nunca abre sem senha.
     - Comparação da senha em tempo constante; resposta igual para qualquer erro,
       com espera fixa, para dificultar tentativas em série.
     - Acesso: cookie __Host-acar_admin (HttpOnly, Secure, SameSite=Strict, 8 h),
       assinado com HMAC-SHA-256 usando uma chave derivada da senha. Trocar a
       senha encerra todos os acessos abertos. O cookie não contém dados pessoais.
     - POST só da própria origem (Origin). Páginas sem cache, sem indexação, sem
       JavaScript e sem incorporação em outros sites (CSP).
     - Nenhum dado pessoal em URLs: a ficha usa só o lead_id (UUID aleatório).
     - CSV protegido contra fórmulas (células iniciadas por = + - @ recebem ').
   ========================================================================== */
import { SECURITY_HEADERS, origemPermitida } from "../lib/http.js";
import { cookieLocal, sha256Hex } from "../lib/sessao.js";

export const ADMIN_COOKIE = "__Host-acar_admin";
export const ADMIN_COOKIE_LOCAL = "acar_admin_local";   // só no teste local por http:// (mesma regra do cookie de acesso)
export const ADMIN_SESSAO_SEGUNDOS = 8 * 60 * 60;
export const ADMIN_SENHA_MINIMA = 20;
const POR_PAGINA = 50;
const ESPERA_ERRO_MS = 900;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const CABECALHOS_ADMIN = {
  ...SECURITY_HEADERS,
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  // "same-origin": nada vaza para outros sites, e o navegador envia o Origin no formulário de entrada
  // (com "no-referrer" o Chrome envia Origin: null e o login seria recusado).
  "Referrer-Policy": "same-origin"
};

/* ---------- Senha e cookie ---------- */
export function senhaConfigurada(env) {
  const s = env && typeof env.ADMIN_SENHA === "string" ? env.ADMIN_SENHA : "";
  return s.length >= ADMIN_SENHA_MINIMA ? s : null;
}
const nomeCookie = (env, request) => (cookieLocal(env, request) ? ADMIN_COOKIE_LOCAL : ADMIN_COOKIE);
const atributos = (env, request) => (cookieLocal(env, request) ? "HttpOnly; SameSite=Strict" : "HttpOnly; Secure; SameSite=Strict");

function b64url(buf) {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function chave(senha) {
  // Chave de assinatura derivada da senha (nunca a própria senha).
  const material = new TextEncoder().encode("acar-admin-v1|" + senha);
  const dig = await crypto.subtle.digest("SHA-256", material);
  return crypto.subtle.importKey("raw", dig, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}
async function assinar(senha, texto) {
  return b64url(await crypto.subtle.sign("HMAC", await chave(senha), new TextEncoder().encode(texto)));
}
function iguais(a, b) {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  if (ea.length !== eb.length) return false;
  if (crypto.subtle.timingSafeEqual) return crypto.subtle.timingSafeEqual(ea, eb);
  let d = 0; for (let i = 0; i < ea.length; i++) d |= ea[i] ^ eb[i];
  return d === 0;
}
async function senhaConfere(env, tentativa) {
  const senha = senhaConfigurada(env);
  if (!senha || typeof tentativa !== "string" || !tentativa) return false;
  // Compara os hashes (mesmo tamanho), em tempo constante.
  return iguais(await sha256Hex("acar-admin|" + tentativa), await sha256Hex("acar-admin|" + senha));
}
async function cookieAdmin(env, request) {
  const exp = Math.floor(Date.now() / 1000) + ADMIN_SESSAO_SEGUNDOS;
  const valor = `${exp}.${await assinar(senhaConfigurada(env), "admin|" + exp)}`;
  return `${nomeCookie(env, request)}=${valor}; Path=/; Max-Age=${ADMIN_SESSAO_SEGUNDOS}; ${atributos(env, request)}`;
}
function cookieAdminApagado(env, request) {
  return `${nomeCookie(env, request)}=; Path=/; Max-Age=0; ${atributos(env, request)}`;
}
export async function adminAutenticado(request, env) {
  const senha = senhaConfigurada(env);
  if (!senha) return false;
  const nome = nomeCookie(env, request);
  let valor = null;
  for (const parte of (request.headers.get("Cookie") || "").split(";")) {
    const i = parte.indexOf("=");
    if (i > 0 && parte.slice(0, i).trim() === nome) valor = parte.slice(i + 1).trim();
  }
  const m = valor && /^(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(valor);
  if (!m) return false;
  const exp = Number(m[1]);
  if (exp < Math.floor(Date.now() / 1000) || exp > Math.floor(Date.now() / 1000) + ADMIN_SESSAO_SEGUNDOS + 60) return false;
  return iguais(m[2], await assinar(senha, "admin|" + exp));
}

/* ---------- Respostas ---------- */
function html(status, corpo, extra = {}) {
  return new Response(corpo, { status, headers: { "Content-Type": "text/html; charset=utf-8", ...CABECALHOS_ADMIN, ...extra } });
}
function irPara(local, extra = {}) {
  return new Response(null, { status: 303, headers: { Location: local, ...CABECALHOS_ADMIN, ...extra } });
}
const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const FMT = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
function dataBr(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d) ? "" : FMT.format(d).replace(",", "");
}

const ESTILO = `
*{box-sizing:border-box}body{margin:0;background:#0B0B0C;color:#F3EEE7;font:15px/1.5 Manrope,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
a{color:#E9C995}main{max-width:1180px;margin:0 auto;padding:28px 20px 60px}
header{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;margin-bottom:22px}
h1{font:400 1.7rem/1.2 "DM Serif Display",Georgia,serif;margin:0}h2{font:400 1.25rem/1.3 "DM Serif Display",Georgia,serif;margin:28px 0 10px}
.sub{color:#B9B0A4;font-size:.9rem;margin:4px 0 0}
.acoes{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.btn{display:inline-block;border:1px solid rgba(233,201,149,.45);background:transparent;color:#E9C995;border-radius:999px;padding:9px 18px;font:600 .9rem Manrope,system-ui,sans-serif;text-decoration:none;cursor:pointer}
.btn--ouro{background:#E2BE86;color:#1A130A;border-color:#E2BE86}
.tabela{width:100%;overflow-x:auto;border:1px solid rgba(233,201,149,.16);border-radius:14px}
table{width:100%;border-collapse:collapse;min-width:820px}th,td{text-align:left;padding:10px 12px;border-bottom:1px solid rgba(185,176,164,.14);vertical-align:top;font-size:.9rem}
th{color:#B9B0A4;font-weight:600;font-size:.78rem;text-transform:uppercase;letter-spacing:.06em;background:#141416}tr:last-child td{border-bottom:0}
.tag{display:inline-block;padding:2px 9px;border-radius:999px;font-size:.75rem;font-weight:700;background:rgba(143,135,124,.18);color:#CFC6BA}
.tag--ok{background:rgba(31,183,116,.16);color:#5FD8A0}.tag--meio{background:rgba(227,169,43,.16);color:#F0C063}
.ficha{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
.campo{background:#141416;border:1px solid rgba(233,201,149,.12);border-radius:12px;padding:12px 14px}.campo small{display:block;color:#B9B0A4;font-size:.75rem;text-transform:uppercase;letter-spacing:.06em}
.campo b{font-weight:600;word-break:break-word}
.paginas{display:flex;gap:10px;align-items:center;margin-top:16px;color:#B9B0A4;font-size:.9rem}
.caixa{max-width:420px;margin:12vh auto 0;background:#141416;border:1px solid rgba(233,201,149,.2);border-radius:18px;padding:28px}
label{display:block;font-weight:600;margin:16px 0 6px}input[type=password]{width:100%;padding:12px 14px;border-radius:10px;border:1px solid rgba(233,201,149,.3);background:#0B0B0C;color:#F3EEE7;font-size:1rem}
.erro{color:#F58AA0;font-size:.9rem;margin:12px 0 0}pre{white-space:pre-wrap;word-break:break-word;background:#141416;border-radius:12px;padding:12px;font-size:.8rem;color:#CFC6BA}
`;
function pagina(titulo, corpo) {
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>${esc(titulo)} · Admin ACAR™</title><style>${ESTILO}</style></head><body>${corpo}</body></html>`;
}
function telaEntrar(erro) {
  return pagina("Entrar", `<main><div class="caixa"><h1>Área administrativa</h1><p class="sub">Diagnóstico ACAR™ · BRT Agência</p>
<form method="post" action="/admin/entrar"><label for="senha">Senha</label><input id="senha" name="senha" type="password" autocomplete="current-password" required autofocus>
${erro ? `<p class="erro" role="alert">${esc(erro)}</p>` : ""}<p style="margin-top:18px"><button class="btn btn--ouro" type="submit">Entrar</button></p></form></div></main>`);
}
const desativada = () => html(503, pagina("Desativada", `<main><div class="caixa"><h1>Área administrativa desativada</h1>
<p class="sub">A senha administrativa (secret ADMIN_SENHA, com pelo menos ${ADMIN_SENHA_MINIMA} caracteres) ainda não foi configurada neste Worker.</p></div></main>`));
const barraTopo = (titulo, sub) => `<header><div><h1>${esc(titulo)}</h1>${sub ? `<p class="sub">${sub}</p>` : ""}</div>
<div class="acoes"><a class="btn" href="/admin">Cadastros</a><a class="btn btn--ouro" href="/admin/leads.csv">Exportar CSV</a>
<form method="post" action="/admin/sair" style="margin:0"><button class="btn" type="submit">Sair</button></form></div></header>`;

/* ---------- Consultas ---------- */
const SQL_LISTA = `
SELECT l.id, l.criado_em, l.nome, l.email, l.whatsapp_e164, l.whatsapp_pais, l.cta_origem,
       (SELECT count(*) FROM eventos e WHERE e.lead_id = l.id AND e.tipo = 'inicio')  AS inicios,
       (SELECT count(*) FROM resultados r WHERE r.lead_id = l.id)                    AS diagnosticos,
       (SELECT max(r.criado_em) FROM resultados r WHERE r.lead_id = l.id)           AS ultimo_diagnostico
FROM leads l ORDER BY l.criado_em DESC, l.id LIMIT ?1 OFFSET ?2`;

function situacao(r) {
  if (r.diagnosticos > 0) return `<span class="tag tag--ok">Concluiu (${r.diagnosticos})</span>`;
  if (r.inicios > 0) return `<span class="tag tag--meio">Iniciou</span>`;
  return `<span class="tag">Só cadastro</span>`;
}

async function lista(request, env) {
  const url = new URL(request.url);
  const pag = Math.max(1, Math.min(100000, parseInt(url.searchParams.get("pagina") || "1", 10) || 1));
  const total = (await env.DB.prepare("SELECT count(*) AS n FROM leads").first()).n || 0;
  const linhas = (await env.DB.prepare(SQL_LISTA).bind(POR_PAGINA, (pag - 1) * POR_PAGINA).all()).results || [];
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const corpo = linhas.length
    ? `<div class="tabela"><table><thead><tr><th>Entrada (Brasília)</th><th>Nome</th><th>E-mail</th><th>WhatsApp</th><th>Botão de origem</th><th>Diagnóstico</th><th></th></tr></thead><tbody>
${linhas.map((r) => `<tr><td>${esc(dataBr(r.criado_em))}</td><td>${esc(r.nome)}</td><td>${esc(r.email)}</td><td>${esc(r.whatsapp_e164)} <span class="sub">${esc(r.whatsapp_pais)}</span></td><td>${esc(r.cta_origem || "")}</td><td>${situacao(r)}</td><td><a href="/admin/lead/${esc(r.id)}">Ver ficha</a></td></tr>`).join("\n")}
</tbody></table></div>
<div class="paginas">${pag > 1 ? `<a class="btn" href="/admin?pagina=${pag - 1}">Anteriores</a>` : ""}<span>Página ${pag} de ${paginas}</span>${pag < paginas ? `<a class="btn" href="/admin?pagina=${pag + 1}">Próximos</a>` : ""}</div>`
    : `<p class="sub">Nenhum cadastro ${total ? "nesta página" : "ainda"}.</p>`;
  return html(200, pagina("Cadastros", `<main>${barraTopo("Cadastros", `${total} cadastro(s) no banco D1 · mais recentes primeiro`)}${corpo}</main>`));
}

async function ficha(env, id) {
  const l = await env.DB.prepare("SELECT * FROM leads WHERE id = ?1").bind(id).first();
  if (!l) return html(404, pagina("Não encontrado", `<main>${barraTopo("Cadastro não encontrado", "")}</main>`));
  const ev = (await env.DB.prepare("SELECT criado_em, tipo FROM eventos WHERE lead_id = ?1 ORDER BY criado_em, id").bind(id).all()).results || [];
  const rs = (await env.DB.prepare("SELECT id, criado_em, versao_ferramenta, resumo FROM resultados WHERE lead_id = ?1 ORDER BY criado_em DESC").bind(id).all()).results || [];
  const cf = (await env.DB.prepare("SELECT lead_id, lead_existente_id, motivo FROM lead_conflitos WHERE lead_id = ?1 OR lead_existente_id = ?1").bind(id).all()).results || [];
  const campo = (rotulo, valor) => `<div class="campo"><small>${esc(rotulo)}</small><b>${esc(valor || "—")}</b></div>`;
  const TIPO = { cadastro: "Cadastro", retorno: "Novo acesso com os mesmos dados", inicio: "Iniciou o diagnóstico", conclusao: "Concluiu o diagnóstico" };
  const resumoDe = (r) => { try { return JSON.parse(r.resumo); } catch (e) { return {}; } };
  const corpo = `<main>${barraTopo(l.nome, `Entrada em ${esc(dataBr(l.criado_em))} (Brasília)`)}
<div class="ficha">${campo("Nome", l.nome)}${campo("E-mail", l.email)}${campo("WhatsApp", l.whatsapp_e164)}${campo("País do WhatsApp", l.whatsapp_pais)}
${campo("Data de entrada (Brasília)", dataBr(l.criado_em))}${campo("Data de entrada (UTC)", l.criado_em)}${campo("Identificador do lead", l.id)}
${campo("Consentimento", `${dataBr(l.consentimento_em)} · versão ${l.consentimento_versao}`)}${campo("Botão de origem", l.cta_origem)}${campo("Página de origem", l.pagina_origem)}
${campo("utm_source", l.utm_source)}${campo("utm_medium", l.utm_medium)}${campo("utm_campaign", l.utm_campaign)}${campo("utm_content", l.utm_content)}${campo("utm_term", l.utm_term)}</div>
<h2>Histórico</h2>${ev.length ? `<div class="tabela"><table><thead><tr><th>Quando (Brasília)</th><th>O que aconteceu</th></tr></thead><tbody>${ev.map((e) => `<tr><td>${esc(dataBr(e.criado_em))}</td><td>${esc(TIPO[e.tipo] || e.tipo)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="sub">Sem eventos.</p>`}
<h2>Diagnósticos concluídos</h2>${rs.length ? rs.map((r) => { const s = resumoDe(r); const p = s.pilares || {}; return `<div class="campo" style="margin-bottom:12px"><small>${esc(dataBr(r.criado_em))} · ${esc((s.negocio && s.negocio.nome) || "")}</small>
<b>${Object.entries(p).map(([k, v]) => `${esc(k)}: ${esc(v)}`).join(" · ") || "—"}</b>${s.gargalo_principal ? `<p class="sub">Gargalo principal: ${esc(s.gargalo_principal.titulo)} (${esc(s.gargalo_principal.pilar)}, ${esc(s.gargalo_principal.gravidade)})</p>` : ""}
<details><summary class="sub">Resumo completo (JSON)</summary><pre>${esc(JSON.stringify(s, null, 2))}</pre></details></div>`; }).join("") : `<p class="sub">Nenhum diagnóstico concluído.</p>`}
${cf.length ? `<h2>Coincidências com outros cadastros</h2><p class="sub">${cf.map((c) => `${c.motivo === "mesmo_email" ? "Mesmo e-mail" : "Mesmo WhatsApp"}: <a href="/admin/lead/${esc(c.lead_id === id ? c.lead_existente_id : c.lead_id)}">outro cadastro</a>`).join(" · ")}</p>` : ""}
</main>`;
  return html(200, pagina(l.nome, corpo));
}

/* ---------- CSV ---------- */
function celulaCsv(v) {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;           // impede que o Excel trate o texto como fórmula
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const COLUNAS = ["lead_id", "data_entrada_brasilia", "data_entrada_utc", "nome", "email", "whatsapp", "pais_whatsapp", "consentimento_em", "consentimento_versao",
  "botao_origem", "pagina_origem", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term",
  "iniciou_diagnostico", "diagnosticos_concluidos", "ultimo_diagnostico_brasilia", "negocio_informado", "gargalo_principal"];
async function exportarCsv(env) {
  const rows = (await env.DB.prepare(`
    SELECT l.*,
      (SELECT count(*) FROM eventos e WHERE e.lead_id = l.id AND e.tipo = 'inicio') AS inicios,
      (SELECT count(*) FROM resultados r WHERE r.lead_id = l.id) AS diagnosticos,
      (SELECT r.criado_em FROM resultados r WHERE r.lead_id = l.id ORDER BY r.criado_em DESC LIMIT 1) AS ultimo_em,
      (SELECT r.resumo FROM resultados r WHERE r.lead_id = l.id ORDER BY r.criado_em DESC LIMIT 1) AS ultimo_resumo
    FROM leads l ORDER BY l.criado_em DESC, l.id`).all()).results || [];
  const linhas = rows.map((l) => {
    let s = {}; try { s = l.ultimo_resumo ? JSON.parse(l.ultimo_resumo) : {}; } catch (e) { s = {}; }
    return [l.id, dataBr(l.criado_em), l.criado_em, l.nome, l.email, l.whatsapp_e164, l.whatsapp_pais, l.consentimento_em, l.consentimento_versao,
      l.cta_origem, l.pagina_origem, l.utm_source, l.utm_medium, l.utm_campaign, l.utm_content, l.utm_term,
      l.inicios > 0 ? "sim" : "não", l.diagnosticos, dataBr(l.ultimo_em), (s.negocio && s.negocio.nome) || "", (s.gargalo_principal && s.gargalo_principal.titulo) || ""].map(celulaCsv).join(";");
  });
  const corpo = "\uFEFF" + [COLUNAS.join(";"), ...linhas].join("\r\n") + "\r\n";
  const hoje = new Date().toISOString().slice(0, 10);
  return new Response(corpo, { status: 200, headers: { ...CABECALHOS_ADMIN, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="leads-acar-${hoje}.csv"` } });
}

/* ---------- Roteador ---------- */
export async function handleAdmin(request, env, path) {
  if (!senhaConfigurada(env)) return desativada();
  const metodo = request.method;

  if (path === "/admin/entrar") {
    if (metodo !== "POST") return irPara("/admin");
    if (!origemPermitida(request, env)) return html(403, telaEntrar("Pedido recusado. Abra a página de entrada e tente de novo."));
    let senha = "";
    try {
      const tipo = (request.headers.get("Content-Type") || "").toLowerCase();
      if (!tipo.startsWith("application/x-www-form-urlencoded") || Number(request.headers.get("Content-Length") || 0) > 2048) throw new Error("formato");
      const texto = await request.text();
      if (texto.length > 2048) throw new Error("tamanho");
      senha = new URLSearchParams(texto).get("senha") || "";
    } catch (e) { senha = ""; }
    if (await senhaConfere(env, senha)) return irPara("/admin", { "Set-Cookie": await cookieAdmin(env, request) });
    await new Promise((r) => setTimeout(r, ESPERA_ERRO_MS));
    return html(401, telaEntrar("Senha incorreta."));
  }
  if (path === "/admin/sair") {
    if (metodo !== "POST" || !origemPermitida(request, env)) return irPara("/admin");
    return irPara("/admin", { "Set-Cookie": cookieAdminApagado(env, request) });
  }

  const autenticado = await adminAutenticado(request, env);
  if (metodo !== "GET" && metodo !== "HEAD") return html(405, pagina("Método não permitido", "<main><p>Método não permitido.</p></main>"), { Allow: "GET" });
  if (!autenticado) {
    if (path === "/admin") return html(200, telaEntrar(""));
    return irPara("/admin");   // fichas e CSV nunca abrem sem acesso
  }
  try {
    if (path === "/admin") return await lista(request, env);
    if (path === "/admin/leads.csv") return await exportarCsv(env);
    const m = /^\/admin\/lead\/([^/]+)$/.exec(path);
    if (m && UUID.test(m[1])) return await ficha(env, m[1]);
  } catch (err) {
    console.error("[admin] erro_consulta", err && err.name ? err.name : "erro");
    return html(500, pagina("Erro", `<main>${barraTopo("Erro ao consultar o banco", "Tente novamente em instantes.")}</main>`));
  }
  return html(404, pagina("Não encontrado", `<main>${barraTopo("Página não encontrada", "")}</main>`));
}
