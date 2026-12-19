#!/usr/bin/env node
/* ============================================================================
   ACAR™ · Diagnóstico v2 · verificação da Etapa 2 (cadastro e acesso)
   Uso:  npm install  &&  npm run verificar:cadastro

   Tudo roda LOCALMENTE, num banco D1 descartável em .wrangler/verificacao-cadastro/.
   Não usa conta do Cloudflare, não publica nada e não toca em bancos reais.

   Grupos:
     F. Trava de captação (CAPTACAO_ATIVA desligada)
     G. Proteções do endpoint (origem, formato, tamanho, robôs)
     H. Validação dos dados (mensagens por campo)
     I. Cadastro e WhatsApp internacional (o que é gravado)
     J. Sessão, cookie e acesso à /ferramenta/
     K. Duplicidade, retorno e conflitos (sem mesclar pessoas)
     L. Pedidos simultâneos
     M. Privacidade (respostas e logs sem dados pessoais)
   Sai com código 1 se qualquer teste for reprovado.
   ========================================================================== */
import { execFileSync, spawn } from "node:child_process";
import { rmSync, existsSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER = path.join(ROOT, "node_modules", ".bin", "wrangler");
const PERSIST = path.join(ROOT, ".wrangler", "verificacao-cadastro");
const PORT = 8796;
const BASE = `http://127.0.0.1:${PORT}`;
const ORIGIN = BASE;
const ENV = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1", WRANGLER_HIDE_BANNER: "true" };
const COOKIE = "__Host-acar_acesso";

const results = [];
function record(grupo, nome, ok, detalhe = "") {
  results.push({ grupo, nome, ok: !!ok, detalhe });
  console.log(`${ok ? "APROVADO " : "REPROVADO"} | ${grupo} | ${nome}${detalhe ? " | " + detalhe : ""}`);
}
if (!existsSync(WRANGLER)) { console.error("Dependências ausentes. Rode primeiro: npm install"); process.exit(2); }

/* ---------- banco local ---------- */
/* Consulta o banco local. O Worker local e esta consulta abrem o mesmo arquivo SQLite;
   se ele estiver ocupado naquele instante (SQLITE_BUSY), tenta de novo (só nos testes). */
function d1(sql) {
  for (let i = 0; ; i++) {
    try { return d1Uma(sql); } catch (err) {
      const msg = String((err && (err.stderr || err.stdout)) || "") + String(err && err.message);
      if (i >= 5 || !/SQLITE_BUSY|database is locked/.test(msg)) throw err;
      execFileSync("sleep", ["0.4"]);
    }
  }
}
function d1Uma(sql) {
  const out = execFileSync(WRANGLER, ["d1", "execute", "DB", "--local", "--persist-to", PERSIST, "--json", "--command", sql],
    { cwd: ROOT, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const json = JSON.parse(out.slice(out.indexOf("[")));
  return (json[0] && json[0].results) || [];
}
const q = (v) => "'" + String(v).replace(/'/g, "''") + "'";
const sha = (s) => createHash("sha256").update(s).digest("hex");

/* ---------- servidor local ---------- */
let dev = null;
let log = "";
async function iniciar(captacao) {
  log = "";
  dev = spawn(WRANGLER, ["dev", "--port", String(PORT), "--ip", "127.0.0.1", "--persist-to", PERSIST, "--var", `CAPTACAO_ATIVA:${captacao}`],
    { cwd: ROOT, env: ENV, stdio: ["ignore", "pipe", "pipe"] });
  dev.stdout.on("data", (d) => (log += d));
  dev.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 90; i++) {
    try { const r = await fetch(BASE + "/robots.txt"); if (r.ok) return true; } catch (e) { /* aguardando */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}
async function parar() {
  if (!dev) return;
  const p = dev; dev = null;
  await new Promise((res) => { p.once("exit", res); p.kill("SIGTERM"); setTimeout(res, 5000); });
}

/* ---------- pedidos ---------- */
let seq = 0;
function pessoa(extra = {}) {
  seq++;
  return {
    nome: `Pessoa Teste${String.fromCharCode(65 + (seq % 26))}`,
    email: `pessoa${seq}@exemplo.com`,
    whatsapp: `11 98${String(1000000 + seq).slice(-7)}`.replace(/^(\d\d \d{5})(\d{4})$/, "$1-$2"),
    whatsapp_pais: "BR",
    consentimento: true,
    envio_id: randomUUID(),
    t: 5000,
    website: "",
    ...extra
  };
}
async function post(body, { origin = ORIGIN, tipo = "application/json", cru = null, cookie = null } = {}) {
  const headers = {};
  if (origin) headers["Origin"] = origin;
  if (tipo) headers["Content-Type"] = tipo;
  if (cookie) headers["Cookie"] = cookie;
  const r = await fetch(BASE + "/api/v2/lead", { method: "POST", headers, body: cru !== null ? cru : JSON.stringify(body), redirect: "manual" });
  const texto = await r.text();
  let json = null; try { json = JSON.parse(texto); } catch (e) { /* não é JSON */ }
  const setCookie = r.headers.get("set-cookie") || "";
  const m = setCookie.match(new RegExp(COOKIE + "=([^;]*)"));
  return { status: r.status, json, texto, headers: r.headers, setCookie, token: m ? m[1] : null };
}
async function get(caminho, token, extraCookie) {
  const headers = {};
  if (token !== undefined && token !== null) headers["Cookie"] = `${COOKIE}=${token}`;
  if (extraCookie) headers["Cookie"] = extraCookie;
  const r = await fetch(BASE + caminho, { headers, redirect: "manual" });
  const texto = await r.text();
  let json = null; try { json = JSON.parse(texto); } catch (e) { /* não é JSON */ }
  return { status: r.status, json, texto, headers: r.headers, setCookie: r.headers.get("set-cookie") || "" };
}
const contarLeads = () => d1("SELECT count(*) AS n FROM leads")[0].n;

/* ============================== F. Trava de captação ============================== */
rmSync(PERSIST, { recursive: true, force: true });
execFileSync(WRANGLER, ["d1", "migrations", "apply", "DB", "--local", "--persist-to", PERSIST],
  { cwd: ROOT, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const migs = d1("SELECT name FROM d1_migrations ORDER BY id").map((r) => r.name);
record("F. Trava", "Migrações aplicadas no banco de teste", migs.join(",") === "0001_inicial.sql,0002_pessoa_unica.sql,0003_sincronizacao.sql,0004_diagnostico.sql", migs.join(", "));

try {
  let ok = await iniciar("false");
  record("F. Trava", "Worker inicia com CAPTACAO_ATIVA=false", ok);
  const r = await post(pessoa());
  record("F. Trava", "Cadastro válido recusado com a captação desligada", r.status === 503 && r.json && r.json.error === "captacao_desativada" && !r.token, `${r.status} ${r.texto}`);
  const sF = await get("/api/v2/sessao");
  record("F. Trava", "Sessão sem cookie responde acesso:false", sF.status === 200 && sF.json && sF.json.acesso === false, `${sF.status} ${sF.texto}`);
  await parar();
  record("F. Trava", "Nenhum cadastro gravado com a captação desligada", contarLeads() === 0, "leads: " + contarLeads());

  ok = await iniciar("true");
  record("F. Trava", "Worker inicia com CAPTACAO_ATIVA=true", ok);
  if (!ok) throw new Error("worker_nao_iniciou");

  /* ============================== G. Proteções ============================== */
  const G = "G. Proteções";
  const prot = async (nome, resp, status, erro) =>
    record(G, nome, resp.status === status && resp.json && resp.json.error === erro && !resp.token, `${resp.status} ${resp.texto}`);
  await prot("Sem cabeçalho Origin", await post(pessoa(), { origin: null }), 403, "origem_nao_permitida");
  await prot("Origin de outro site", await post(pessoa(), { origin: "https://site-malicioso.example" }), 403, "origem_nao_permitida");
  await prot("Content-Type text/plain", await post(pessoa(), { tipo: "text/plain" }), 415, "formato_invalido");
  await prot("Formulário comum (x-www-form-urlencoded)", await post(null, { tipo: "application/x-www-form-urlencoded", cru: "nome=Ana" }), 415, "formato_invalido");
  await prot("Corpo maior que 4 KB", await post(pessoa({ utm_term: "x".repeat(5000) })), 413, "envio_muito_grande");
  await prot("JSON malformado", await post(null, { cru: "{nome:" }), 400, "json_invalido");
  await prot("JSON em formato de lista", await post(null, { cru: "[1,2]" }), 400, "json_invalido");
  await prot("JSON nulo", await post(null, { cru: "null" }), 400, "json_invalido");
  await prot("Campo invisível preenchido (robô)", await post(pessoa({ website: "http://spam" })), 400, "envio_recusado");
  await prot("Envio rápido demais (t < 3 s)", await post(pessoa({ t: 1200 })), 400, "envio_recusado");
  await prot("Sem tempo de preenchimento", await post(pessoa({ t: undefined })), 400, "envio_recusado");
  record(G, "Nenhum cadastro gravado pelos pedidos recusados", contarLeads() === 0, "leads: " + contarLeads());

  /* ============================== H. Validação ============================== */
  const H = "H. Validação";
  const val = async (nome, extra, campo) => {
    const r = await post(pessoa(extra));
    const ok = r.status === 422 && r.json && r.json.error === "validacao" && r.json.campos && typeof r.json.campos[campo] === "string" && !r.token;
    record(H, `${nome} → campo "${campo}"`, ok, `${r.status} ${r.json && r.json.campos ? JSON.stringify(r.json.campos) : r.texto}`);
  };
  await val("Nome vazio", { nome: "   " }, "nome");
  await val("Só o primeiro nome", { nome: "Ana" }, "nome");
  await val("Nome com números", { nome: "Ana 123" }, "nome");
  await val("Nome com símbolos", { nome: "Ana <b>Souza</b>" }, "nome");
  await val("Nome com mais de 120 caracteres", { nome: "Ana " + "Souza".repeat(30) }, "nome");
  await val("Nome com caractere de controle", { nome: "Ana\u0000 Souza" }, "nome");
  await val("Nome que não é texto", { nome: 123 }, "nome");
  await val("E-mail vazio", { email: "" }, "email");
  await val("E-mail sem @", { email: "anaexemplo.com" }, "email");
  await val("E-mail com espaço", { email: "ana souza@exemplo.com" }, "email");
  await val("E-mail com pontos seguidos", { email: "ana..souza@exemplo.com" }, "email");
  await val("E-mail sem domínio completo", { email: "ana@exemplo" }, "email");
  await val("E-mail com dois @", { email: "ana@@exemplo.com" }, "email");
  await val("WhatsApp vazio", { whatsapp: "" }, "whatsapp");
  await val("WhatsApp com letras", { whatsapp: "11 9abcd-8888" }, "whatsapp");
  await val("WhatsApp brasileiro curto demais", { whatsapp: "11 9999-888" }, "whatsapp");
  await val("WhatsApp com + no meio", { whatsapp: "55+11999998888" }, "whatsapp");
  await val("Número gratuito 0800 (não é WhatsApp)", { whatsapp: "0800 702 7979" }, "whatsapp");
  await val("Número de tarifa especial do Reino Unido", { whatsapp: "+44 909 876 5432", whatsapp_pais: "" }, "whatsapp");
  await val("Número internacional sem país (+800)", { whatsapp: "+800 1234 5678", whatsapp_pais: "" }, "whatsapp");
  await val("País inexistente com número local", { whatsapp_pais: "XX" }, "whatsapp_pais");
  await val("País ausente com número local", { whatsapp_pais: "" }, "whatsapp_pais");
  await val("Consentimento falso", { consentimento: false }, "consentimento");
  await val("Consentimento como texto \"true\"", { consentimento: "true" }, "consentimento");
  await val("Consentimento ausente", { consentimento: undefined }, "consentimento");
  await val("envio_id fora do padrão", { envio_id: "123" }, "envio_id");
  {
    const r = await post(pessoa({ nome: "Ana", email: "x", whatsapp: "1", consentimento: false }));
    const c = r.json && r.json.campos ? Object.keys(r.json.campos).sort().join(",") : "";
    record(H, "Vários erros ao mesmo tempo voltam juntos", r.status === 422 && c === "consentimento,email,nome,whatsapp", `${r.status} campos: ${c}`);
  }
  record(H, "Nenhum cadastro gravado pelos envios inválidos", contarLeads() === 0, "leads: " + contarLeads());

  /* ============================== I. Cadastro e WhatsApp internacional ============================== */
  const I = "I. Cadastro";
  const ana = pessoa({
    nome: "  Ana   Souza  ", email: "  Ana.Souza@Exemplo.COM ", whatsapp: "(11) 98123-4567", cta_origem: "hero",
    pagina_origem: "/", utm_source: "instagram", utm_medium: "stories", utm_campaign: "acar-dez", utm_content: "video-1", utm_term: "clinica"
  });
  const rAna = await post(ana);
  record(I, "Cadastro novo aceito (200, corpo {\"ok\":true})", rAna.status === 200 && rAna.texto === '{"ok":true}', `${rAna.status} ${rAna.texto}`);
  const ck = rAna.setCookie;
  const atributos = ["HttpOnly", "Secure", "SameSite=Lax", "Path=/", "Max-Age=2592000"];
  record(I, "Cookie __Host-acar_acesso com HttpOnly, Secure, SameSite=Lax, Path=/ e 30 dias",
    ck.startsWith(COOKIE + "=") && atributos.every((a) => ck.includes(a)) && !/Domain=/i.test(ck), ck.replace(/=[A-Za-z0-9_-]{43}/, "=<token>"));
  record(I, "Token com 43 caracteres (32 bytes aleatórios)", /^[A-Za-z0-9_-]{43}$/.test(rAna.token || ""), (rAna.token || "").length + " caracteres");
  const lAna = d1(`SELECT * FROM leads WHERE email = 'ana.souza@exemplo.com'`)[0] || {};
  record(I, "lead_id gerado no servidor (UUID)", /^[0-9a-f-]{36}$/.test(lAna.id || ""), lAna.id || "ausente");
  record(I, "Nome normalizado (espaços extras removidos)", lAna.nome === "Ana Souza", JSON.stringify(lAna.nome));
  record(I, "E-mail normalizado (minúsculas, sem espaços)", lAna.email === "ana.souza@exemplo.com", lAna.email);
  record(I, "WhatsApp gravado em E.164 com o país", lAna.whatsapp_e164 === "+5511981234567" && lAna.whatsapp_pais === "BR", `${lAna.whatsapp_e164} ${lAna.whatsapp_pais}`);
  record(I, "Consentimento registrado (data e versão do texto)", !!lAna.consentimento_em && lAna.consentimento_versao === "pendente-rascunho-1", `${lAna.consentimento_em} · ${lAna.consentimento_versao}`);
  record(I, "Origem e UTMs gravados", lAna.cta_origem === "hero" && lAna.pagina_origem === "/" && lAna.utm_source === "instagram" && lAna.utm_term === "clinica",
    `${lAna.cta_origem} ${lAna.pagina_origem} ${lAna.utm_source}/${lAna.utm_medium}/${lAna.utm_campaign}/${lAna.utm_content}/${lAna.utm_term}`);
  const evAna = d1(`SELECT tipo, detalhe FROM eventos WHERE lead_id = ${q(lAna.id)}`);
  record(I, "Evento \"cadastro\" registrado", evAna.length === 1 && evAna[0].tipo === "cadastro" && evAna[0].detalhe === "envio:" + ana.envio_id, JSON.stringify(evAna));
  const acAna = d1(`SELECT token_hash FROM acessos WHERE lead_id = ${q(lAna.id)}`);
  record(I, "Acesso gravado só como hash SHA-256 do token", acAna.length === 1 && acAna[0].token_hash === sha(rAna.token), acAna.length + " acesso(s)");
  const vazado = d1(`SELECT count(*) AS n FROM acessos WHERE token_hash = ${q(rAna.token)} OR lead_id = ${q(rAna.token)}`)[0].n
    + d1(`SELECT count(*) AS n FROM eventos WHERE detalhe LIKE ${q("%" + rAna.token + "%")}`)[0].n;
  record(I, "O token em si não aparece em nenhuma tabela", vazado === 0, "ocorrências: " + vazado);
  const rCta = await post(pessoa({ cta_origem: "<script>", pagina_origem: "https://outro.site/x", utm_source: "  ok\u0007 " }));
  const lCta = d1(`SELECT cta_origem, pagina_origem, utm_source FROM leads ORDER BY criado_em DESC LIMIT 1`)[0];
  record(I, "Origem fora do padrão é descartada; UTM é limpo", rCta.status === 200 && lCta.cta_origem === null && lCta.pagina_origem === null && lCta.utm_source === "ok", JSON.stringify(lCta));

  const intl = [
    ["Portugal", "912 345 678", "PT", "+351912345678", "PT"],
    ["Espanha", "612 34 56 78", "ES", "+34612345678", "ES"],
    ["França", "06 12 34 56 78", "FR", "+33612345678", "FR"],
    ["Bélgica", "0470 12 34 56", "BE", "+32470123456", "BE"],
    ["Países Baixos", "06 12345678", "NL", "+31612345678", "NL"],
    ["Reino Unido", "07400 123456", "GB", "+447400123456", "GB"],
    ["Estados Unidos (com +1)", "+1 213 373 4253", "", "+12133734253", "US"],
    ["Brasil fixo", "21 3333-4444", "BR", "+552133334444", "BR"],
    ["Número +55 com Portugal selecionado", "+55 11 98765-4321", "PT", "+5511987654321", "BR"]
  ];
  for (const [pais, numero, sel, e164, esperado] of intl) {
    const p = pessoa({ whatsapp: numero, whatsapp_pais: sel });
    const r = await post(p);
    const l = d1(`SELECT whatsapp_e164, whatsapp_pais FROM leads WHERE email = ${q(p.email)}`)[0] || {};
    record(I, `WhatsApp ${pais}: "${numero}"`, r.status === 200 && l.whatsapp_e164 === e164 && l.whatsapp_pais === esperado, `${r.status} → ${l.whatsapp_e164} ${l.whatsapp_pais}`);
  }

  /* ============================== J. Sessão e acesso ============================== */
  const J = "J. Sessão";
  let s = await get("/api/v2/sessao", rAna.token);
  record(J, "Sessão com cookie válido → acesso:true", s.status === 200 && s.texto === '{"ok":true,"acesso":true}' && !s.setCookie, `${s.status} ${s.texto}`);
  const uso = d1(`SELECT ultimo_uso_em FROM acessos WHERE token_hash = ${q(sha(rAna.token))}`)[0];
  record(J, "Último uso do acesso registrado", !!(uso && uso.ultimo_uso_em), uso ? uso.ultimo_uso_em : "ausente");
  s = await get("/api/v2/sessao");
  record(J, "Sem cookie → acesso:false (sem apagar nada)", s.status === 200 && s.json.acesso === false && !s.setCookie, `${s.status} ${s.texto}`);
  s = await get("/api/v2/sessao", "valor-fora-do-formato");
  record(J, "Cookie fora do formato → acesso:false e cookie apagado", s.json && s.json.acesso === false && /Max-Age=0/.test(s.setCookie), s.setCookie);
  s = await get("/api/v2/sessao", "A".repeat(43));
  record(J, "Token desconhecido → acesso:false e cookie apagado", s.json && s.json.acesso === false && /Max-Age=0/.test(s.setCookie), s.setCookie);
  s = await get("/api/v2/sessao", null, `outro=1; ${COOKIE}=${rAna.token}; mais=2`);
  record(J, "Cookie de acesso entre outros cookies é reconhecido", s.json && s.json.acesso === true, s.texto);

  let f = await get("/ferramenta/", rAna.token);
  record(J, "/ferramenta/ com sessão válida é liberada (não redireciona)", f.status !== 303 && !f.headers.get("location"),
    `${f.status} (a página provisória entra na Etapa 5; por isso 404 do arquivo estático)`);
  record(J, "/ferramenta/ liberada sem cache compartilhado e com cabeçalhos de segurança",
    f.headers.get("cache-control") === "private, no-store" && f.headers.get("x-frame-options") === "DENY" && f.headers.get("x-content-type-options") === "nosniff",
    `cache-control: ${f.headers.get("cache-control")}`);
  f = await get("/ferramenta/");
  record(J, "/ferramenta/ sem cookie → volta para /?cadastro=1", f.status === 303 && f.headers.get("location") === "/?cadastro=1" && !f.setCookie, `${f.status} → ${f.headers.get("location")}`);
  f = await get("/ferramenta/", "A".repeat(43));
  record(J, "/ferramenta/ com token desconhecido → volta e apaga o cookie", f.status === 303 && /Max-Age=0/.test(f.setCookie), `${f.status} ${f.setCookie}`);

  // Sessão vencida e revogada (alteradas direto no banco de teste)
  const venc = pessoa(); const rVenc = await post(venc);
  d1(`UPDATE acessos SET criado_em = '2000-01-01T00:00:00.000Z', expira_em = '2000-01-31T00:00:00.000Z' WHERE token_hash = ${q(sha(rVenc.token))}`);
  s = await get("/api/v2/sessao", rVenc.token);
  record(J, "Sessão vencida → acesso:false e cookie apagado", s.json && s.json.acesso === false && /Max-Age=0/.test(s.setCookie), s.texto);
  f = await get("/ferramenta/", rVenc.token);
  record(J, "/ferramenta/ com sessão vencida → volta para a landing", f.status === 303, `${f.status}`);
  const rev = pessoa(); const rRev = await post(rev);
  d1(`UPDATE acessos SET revogado_em = '2026-01-01T00:00:00.000Z' WHERE token_hash = ${q(sha(rRev.token))}`);
  s = await get("/api/v2/sessao", rRev.token);
  record(J, "Sessão revogada → acesso:false e cookie apagado", s.json && s.json.acesso === false && /Max-Age=0/.test(s.setCookie), s.texto);
  f = await get("/ferramenta/", rRev.token);
  record(J, "/ferramenta/ com sessão revogada → volta para a landing", f.status === 303, `${f.status}`);
  const lRev = d1(`SELECT lead_id FROM acessos WHERE token_hash = ${q(sha(rRev.token))}`)[0];
  record(J, "Cada token pertence só ao seu lead", lRev && lRev.lead_id !== lAna.id, "tokens de pessoas diferentes apontam para leads diferentes");

  /* ============================== K. Duplicidade, retorno e conflitos ============================== */
  const K = "K. Duplicidade";
  const totalAntes = contarLeads();
  const rRep = await post(ana); // mesmo envio, mesmos dados
  record(K, "Mesmo envio repetido (clique duplo) → 200 e nenhum cadastro novo", rRep.status === 200 && contarLeads() === totalAntes, `${rRep.status} · leads ${totalAntes} → ${contarLeads()}`);
  const evRep = d1(`SELECT tipo, count(*) AS n FROM eventos WHERE lead_id = ${q(lAna.id)} GROUP BY tipo`);
  record(K, "Repetição não duplica o evento de cadastro", JSON.stringify(evRep) === JSON.stringify([{ tipo: "cadastro", n: 1 }]), JSON.stringify(evRep));
  s = await get("/api/v2/sessao", rRep.token);
  record(K, "Repetição entrega um novo acesso válido para a mesma pessoa", s.json && s.json.acesso === true &&
    d1(`SELECT lead_id FROM acessos WHERE token_hash = ${q(sha(rRep.token))}`)[0].lead_id === lAna.id, s.texto);

  const rOutro = await post({ ...ana, nome: "Outra Pessoa", email: "outra@exemplo.com", whatsapp: "11 97777-6666" });
  record(K, "Mesmo envio_id com outra pessoa → 409, nada criado", rOutro.status === 409 && rOutro.json.error === "envio_conflitante" && !rOutro.token && contarLeads() === totalAntes,
    `${rOutro.status} ${rOutro.texto}`);

  const retorno = pessoa({ nome: "Ana Souza", email: "ANA.SOUZA@exemplo.com", whatsapp: "+55 11 98123 4567", whatsapp_pais: "BR" });
  const rRet = await post(retorno);
  record(K, "Mesma pessoa, novo envio (e-mail em maiúsculas, WhatsApp com outra formatação) → retorno",
    rRet.status === 200 && contarLeads() === totalAntes, `${rRet.status} · leads ${contarLeads()}`);
  record(K, "Resposta do retorno é idêntica à de um cadastro novo (não revela que a pessoa existia)", rRet.texto === rAna.texto && !!rRet.token, rRet.texto);
  let evRet = d1(`SELECT count(*) AS n FROM eventos WHERE lead_id = ${q(lAna.id)} AND tipo = 'retorno'`)[0].n;
  record(K, "Evento \"retorno\" registrado no lead original", evRet === 1, "retornos: " + evRet);
  await post(retorno); // repete o mesmo envio do retorno
  evRet = d1(`SELECT count(*) AS n FROM eventos WHERE lead_id = ${q(lAna.id)} AND tipo = 'retorno'`)[0].n;
  record(K, "Repetição do mesmo retorno não duplica o evento", evRet === 1, "retornos: " + evRet);
  const lAnaDepois = d1(`SELECT nome, email, whatsapp_e164 FROM leads WHERE id = ${q(lAna.id)}`)[0];
  record(K, "Dados do cadastro original não são alterados pelo retorno", JSON.stringify(lAnaDepois) === JSON.stringify({ nome: "Ana Souza", email: "ana.souza@exemplo.com", whatsapp_e164: "+5511981234567" }), JSON.stringify(lAnaDepois));

  const soEmail = pessoa({ nome: "Ana Lúcia Souza", email: "ana.souza@exemplo.com", whatsapp: "11 97000-1111" });
  const rSoEmail = await post(soEmail);
  const lSoEmail = d1(`SELECT id FROM leads WHERE whatsapp_e164 = '+5511970001111'`)[0];
  const cSoEmail = lSoEmail ? d1(`SELECT lead_existente_id, motivo FROM lead_conflitos WHERE lead_id = ${q(lSoEmail.id)}`) : [];
  record(K, "Só o e-mail coincide → cadastro NOVO (pessoa diferente, sem mesclar)", rSoEmail.status === 200 && lSoEmail && lSoEmail.id !== lAna.id, lSoEmail ? "novo lead criado" : "não criado");
  record(K, "Conflito \"mesmo_email\" registrado apontando para o cadastro original",
    cSoEmail.length === 1 && cSoEmail[0].motivo === "mesmo_email" && cSoEmail[0].lead_existente_id === lAna.id, JSON.stringify(cSoEmail.map((c) => c.motivo)));
  record(K, "O acesso do novo cadastro não pertence ao cadastro original",
    d1(`SELECT lead_id FROM acessos WHERE token_hash = ${q(sha(rSoEmail.token))}`)[0].lead_id === lSoEmail.id, "acesso ligado ao novo lead");

  const soWa = pessoa({ nome: "Carla Dias", email: "carla.dias@exemplo.com", whatsapp: "(11) 98123-4567" });
  const rSoWa = await post(soWa);
  const lSoWa = d1(`SELECT id FROM leads WHERE email = 'carla.dias@exemplo.com'`)[0];
  const cSoWa = lSoWa ? d1(`SELECT lead_existente_id, motivo FROM lead_conflitos WHERE lead_id = ${q(lSoWa.id)}`) : [];
  record(K, "Só o WhatsApp coincide → cadastro NOVO, conflito \"mesmo_whatsapp\"",
    rSoWa.status === 200 && lSoWa && cSoWa.length === 1 && cSoWa[0].motivo === "mesmo_whatsapp" && cSoWa[0].lead_existente_id === lAna.id, JSON.stringify(cSoWa.map((c) => c.motivo)));

  const misto = pessoa({ nome: "Bruno Lima", email: "carla.dias@exemplo.com", whatsapp: "11 97000-1111" }); // e-mail da Carla + WhatsApp da Ana Lúcia
  const rMisto = await post(misto);
  const lMisto = d1(`SELECT id FROM leads WHERE nome = 'Bruno Lima'`)[0];
  const cMisto = lMisto ? d1(`SELECT motivo FROM lead_conflitos WHERE lead_id = ${q(lMisto.id)} ORDER BY motivo`).map((c) => c.motivo) : [];
  record(K, "E-mail de uma pessoa e WhatsApp de outra → cadastro NOVO com 2 conflitos",
    rMisto.status === 200 && lMisto && cMisto.join(",") === "mesmo_email,mesmo_whatsapp", JSON.stringify(cMisto));

  /* ============================== L. Pedidos simultâneos ============================== */
  const L = "L. Simultâneos";
  const dup = pessoa({ nome: "Dora Alves", email: "dora@exemplo.com", whatsapp: "11 96000-2222" });
  const rs = await Promise.all(Array.from({ length: 10 }, () => post(dup)));
  const nDora = d1(`SELECT count(*) AS n FROM leads WHERE email = 'dora@exemplo.com'`)[0].n;
  const evDora = d1(`SELECT count(*) AS n FROM eventos e JOIN leads l ON l.id = e.lead_id WHERE l.email = 'dora@exemplo.com' AND e.tipo = 'cadastro'`)[0].n;
  record(L, "10 envios simultâneos idênticos → todos 200, 1 cadastro, 1 evento", rs.every((r) => r.status === 200) && nDora === 1 && evDora === 1,
    `status: ${[...new Set(rs.map((r) => r.status))].join(",")} · leads ${nDora} · cadastros ${evDora}`);
  const base = { nome: "Edu Ramos", email: "edu@exemplo.com", whatsapp: "11 95000-3333" };
  const rs2 = await Promise.all(Array.from({ length: 5 }, () => post(pessoa(base))));
  const nEdu = d1(`SELECT count(*) AS n FROM leads WHERE email = 'edu@exemplo.com'`)[0].n;
  const evEdu = d1(`SELECT e.tipo, count(*) AS n FROM eventos e JOIN leads l ON l.id = e.lead_id WHERE l.email = 'edu@exemplo.com' GROUP BY e.tipo ORDER BY e.tipo`);
  record(L, "5 envios simultâneos da mesma pessoa (envios diferentes) → 1 cadastro + 4 retornos",
    rs2.every((r) => r.status === 200) && nEdu === 1 && JSON.stringify(evEdu) === JSON.stringify([{ tipo: "cadastro", n: 1 }, { tipo: "retorno", n: 4 }]),
    `status: ${[...new Set(rs2.map((r) => r.status))].join(",")} · leads ${nEdu} · ${JSON.stringify(evEdu)}`);
  const conflDup = d1(`SELECT count(*) AS n FROM lead_conflitos c JOIN leads l ON l.id = c.lead_id WHERE l.email IN ('dora@exemplo.com','edu@exemplo.com')`)[0].n;
  record(L, "Envios simultâneos não geram conflitos falsos", conflDup === 0, "conflitos: " + conflDup);

  /* ============================== M. Privacidade ============================== */
  const M = "M. Privacidade";
  const respostas = [rAna, rRet, rSoEmail, rRep].map((r) => r.texto).join(" ");
  record(M, "Respostas do cadastro sem lead_id, token ou dados pessoais",
    !/ana|souza|exemplo|5511|\+55|[0-9a-f]{8}-[0-9a-f]{4}/i.test(respostas) && !respostas.includes(rAna.token), respostas.slice(0, 60));
  record(M, "Respostas da API sem cache", rAna.headers.get("cache-control") === "no-store", rAna.headers.get("cache-control"));
  await parar();
  const pessoais = ["ana.souza@exemplo.com", "Ana Souza", "98123-4567", "5511981234567", "carla.dias", "dora@exemplo.com", rAna.token];
  const noLog = pessoais.filter((p) => log.includes(p));
  record(M, "Logs do Worker sem e-mail, nome, WhatsApp ou token", noLog.length === 0, noLog.length ? "encontrado: " + noLog.join(", ") : "nenhum dado pessoal nos logs");
} catch (err) {
  record("Execução", "Testes HTTP executados até o fim", false, err.message);
} finally {
  await parar();
}

const aprovados = results.filter((r) => r.ok).length;
const reprovados = results.length - aprovados;
console.log(`\nResumo: ${aprovados} aprovados · ${reprovados} reprovados · ${results.length} testes`);
setTimeout(() => process.exit(reprovados ? 1 : 0), 500);
