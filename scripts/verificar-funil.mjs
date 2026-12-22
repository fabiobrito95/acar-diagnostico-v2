#!/usr/bin/env node
/* ============================================================================
   ACAR™ · Diagnóstico v2 · verificação do FUNIL COMPLETO (rotas, Pixel e admin)
   Uso:  npm install  &&  npm run verificar:funil

   Sobe o Worker local com o comando do "dev:local" (banco e porta próprios, e uma
   senha administrativa aleatória gerada só para este teste) e percorre no Chrome:
     1 landing · 2 PageView · 3 pop-up · 4 cadastro · 5 D1 · 6 Lead · 7 diagnóstico
     8 etapas com endereço próprio · 9 voltar/avançar · 10 conclusão · 11 devolutiva
     12 PDF · 13 atualizar (sessão e resultado) · 14 área administrativa e CSV
   O script do Meta é substituído pelo mesmo simulador do verificar:pixel (sem internet):
   confere o que a página pede ao Pixel, não o recebimento pelo Meta.

   Grupos:
     V. Área administrativa (unidade: senha, cookie, escape, CSV)
     W. Jornada e rotas
     X. Pixel durante a jornada
     Y. Área administrativa no Worker
   Sai com código 1 se qualquer teste for reprovado.
   ========================================================================== */
import { execFileSync, spawn } from "node:child_process";
import { rmSync, existsSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER = path.join(ROOT, "node_modules", ".bin", "wrangler");
const PERSIST = path.join(ROOT, ".wrangler", "verificacao-funil");
const PORT = 8793;
const BASE = `http://localhost:${PORT}`;
const PIXEL_ID = "535225338892600";
const SENHA = "teste-" + randomBytes(18).toString("base64url");   // só existe durante este teste
const ENV = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1", WRANGLER_HIDE_BANNER: "true" };

const results = [];
function record(grupo, nome, ok, detalhe = "") {
  results.push({ grupo, nome, ok: !!ok, detalhe });
  console.log(`${ok ? "APROVADO " : "REPROVADO"} | ${grupo} | ${nome}${detalhe ? " | " + String(detalhe).slice(0, 220) : ""}`);
}
if (!existsSync(WRANGLER)) { console.error("Dependências ausentes. Rode primeiro: npm install"); process.exit(2); }
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function d1Uma(sql) {
  const out = execFileSync(WRANGLER, ["d1", "execute", "DB", "--local", "--persist-to", PERSIST, "--json", "--command", sql],
    { cwd: ROOT, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const json = JSON.parse(out.slice(out.indexOf("["))); return (json[0] && json[0].results) || [];
}
function d1(sql) {
  for (let i = 0; ; i++) {
    try { return d1Uma(sql); } catch (err) {
      const msg = String((err && (err.stderr || err.stdout)) || "") + String(err && err.message);
      if (i >= 5 || !/SQLITE_BUSY|database is locked/.test(msg)) throw err;
      execFileSync("sleep", ["0.4"]);
    }
  }
}
const q = (v) => "'" + String(v).replace(/'/g, "''") + "'";

/* ---------- V. Área administrativa: unidade ---------- */
const V = "V. Admin (unidade)";
const admin = await import(pathToFileURL(path.join(ROOT, "src", "api", "admin.js")).href);
const reqAdmin = (url, init = {}) => new Request(url, init);
{
  const r1 = await admin.handleAdmin(reqAdmin("https://x.workers.dev/admin"), {}, "/admin");
  record(V, "Sem o secret ADMIN_SENHA a área fica desativada (503), nunca aberta", r1.status === 503 && !(await r1.text()).includes("<table"), `HTTP ${r1.status}`);
  const r2 = await admin.handleAdmin(reqAdmin("https://x.workers.dev/admin/leads.csv"), { ADMIN_SENHA: "curta-demais" }, "/admin/leads.csv");
  record(V, `Senha com menos de ${admin.ADMIN_SENHA_MINIMA} caracteres também desativa a área`, r2.status === 503, `HTTP ${r2.status}`);
  const envOk = { ADMIN_SENHA: SENHA, DB: null };
  const r3 = await admin.handleAdmin(reqAdmin("https://x.workers.dev/admin/leads.csv"), envOk, "/admin/leads.csv");
  record(V, "CSV sem acesso: redireciona para a entrada (não consulta o banco)", r3.status === 303 && r3.headers.get("location") === "/admin", `${r3.status} → ${r3.headers.get("location")}`);
  const forjado = `${Math.floor(Date.now() / 1000) + 3600}.${"A".repeat(43)}`;
  record(V, "Cookie forjado não dá acesso", !(await admin.adminAutenticado(reqAdmin("https://x/admin", { headers: { Cookie: `__Host-acar_admin=${forjado}` } }), envOk)), "recusado");
  const login = await admin.handleAdmin(reqAdmin("https://x.workers.dev/admin/entrar", { method: "POST", headers: { Origin: "https://x.workers.dev", "Content-Type": "application/x-www-form-urlencoded" }, body: "senha=" + encodeURIComponent(SENHA) }), envOk, "/admin/entrar");
  const ck = login.headers.get("set-cookie") || "";
  record(V, "Senha correta: cookie __Host-acar_admin com HttpOnly, Secure, SameSite=Strict e 8 horas", login.status === 303 && /^__Host-acar_admin=\d{10}\.[A-Za-z0-9_-]{43}; Path=\/; Max-Age=28800; HttpOnly; Secure; SameSite=Strict$/.test(ck), ck.replace(/=[^;]+/, "=<assinatura>"));
  const valor = ck.split(";")[0];
  record(V, "O cookie emitido é aceito", await admin.adminAutenticado(reqAdmin("https://x/admin", { headers: { Cookie: valor } }), envOk), "ok");
  record(V, "Trocar a senha encerra os acessos já abertos", !(await admin.adminAutenticado(reqAdmin("https://x/admin", { headers: { Cookie: valor } }), { ADMIN_SENHA: SENHA + "-nova" })), "recusado com a senha nova");
  const vencido = `${Math.floor(Date.now() / 1000) - 10}.${valor.split(".")[1]}`;
  record(V, "Cookie vencido não dá acesso", !(await admin.adminAutenticado(reqAdmin("https://x/admin", { headers: { Cookie: "__Host-acar_admin=" + vencido } }), envOk)), "recusado");
  const semOrigem = await admin.handleAdmin(reqAdmin("https://x.workers.dev/admin/entrar", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "senha=" + encodeURIComponent(SENHA) }), envOk, "/admin/entrar");
  record(V, "Entrar sem Origin do próprio site é recusado (403), mesmo com a senha certa", semOrigem.status === 403 && !semOrigem.headers.get("set-cookie"), `HTTP ${semOrigem.status}`);
  // Banco simulado com conteúdo perigoso: tudo deve sair escapado
  const linha = { id: "11111111-2222-4333-8444-555555555555", criado_em: "2026-12-18T20:00:00.000Z", nome: "<script>alert(1)</script>", email: "=HYPERLINK(\"x\")@a.com", whatsapp_e164: "+5511987654321", whatsapp_pais: "BR",
    cta_origem: "hero", inicios: 1, diagnosticos: 0, ultimo_diagnostico: null, consentimento_em: "2026-12-18T20:00:00.000Z", consentimento_versao: "v", pagina_origem: "/" };
  const DB = { prepare: () => ({ bind() { return this; }, first: async () => ({ n: 1 }), all: async () => ({ results: [linha] }) }) };
  const cookie = { headers: { Cookie: valor } };
  const lista = await admin.handleAdmin(reqAdmin("https://x.workers.dev/admin", cookie), { ADMIN_SENHA: SENHA, DB }, "/admin");
  const tl = await lista.text();
  record(V, "Lista escapa o conteúdo gravado (sem HTML ou script injetado)", lista.status === 200 && !tl.includes("<script>alert") && tl.includes("&lt;script&gt;alert(1)&lt;/script&gt;"), "escapado");
  record(V, "Cabeçalhos: sem cache, sem indexação, CSP sem scripts e sem incorporação", lista.headers.get("cache-control") === "private, no-store" && /noindex/.test(lista.headers.get("x-robots-tag")) &&
    /default-src 'none'/.test(lista.headers.get("content-security-policy")) && /frame-ancestors 'none'/.test(lista.headers.get("content-security-policy")) && !/<script/i.test(tl), lista.headers.get("content-security-policy"));
  const csv = await admin.handleAdmin(reqAdmin("https://x.workers.dev/admin/leads.csv", cookie), { ADMIN_SENHA: SENHA, DB }, "/admin/leads.csv");
  const tc = await csv.text();
  record(V, "CSV protegido contra fórmulas do Excel (célula iniciada por = recebe ')", tc.includes(`"'=HYPERLINK(""x"")@a.com"`), tc.split("\r\n")[1].slice(0, 120));
}

/* ---------- Worker local ---------- */
const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
const [cmdMig, cmdDev] = pkg.scripts["dev:local"].split("&&").map((s) => s.trim().split(/\s+/).slice(1));
rmSync(PERSIST, { recursive: true, force: true });
execFileSync(WRANGLER, [...cmdMig, "--persist-to", PERSIST], { cwd: ROOT, env: ENV, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
const dev = spawn(WRANGLER, [...cmdDev, "--var", "ADMIN_SENHA:" + SENHA, "--persist-to", PERSIST, "--port", String(PORT)], { cwd: ROOT, env: ENV, stdio: ["ignore", "pipe", "pipe"] });
dev.stdout.on("data", (d) => (log += d)); dev.stderr.on("data", (d) => (log += d));
let pronto = false;
for (let i = 0; i < 90 && !pronto; i++) { try { pronto = (await fetch(`${BASE}/robots.txt`)).ok; } catch (e) { /* aguardando */ } if (!pronto) await esperar(1000); }
if (!pronto) { record("W. Jornada", "Worker local no ar", false, log.slice(-300)); dev.kill(); process.exit(1); }

const SIMULADOR = `(function(){var f=window.fbq;if(!f)return;window.__pixel=window.__pixel||[];window.__dps=f.disablePushState===true;window.__doc=Math.random().toString(36).slice(2);
function exec(a){a=[].slice.call(a);window.__pixel.push(a);
 if(a[0]==="init")window.__pixelId=a[1];
 if(a[0]==="track"){var i=new Image();i.src="https://www.facebook.com/tr?id="+encodeURIComponent(window.__pixelId||"")+"&ev="+encodeURIComponent(a[1])+"&dl="+encodeURIComponent(location.pathname)+"&doc="+window.__doc+"&n="+Math.random();}}
var q=f.queue.slice();f.queue=[];f.callMethod=function(){exec(arguments)};q.forEach(exec);})();`;
const { chromium } = await import("playwright-core");
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }) });
const errosJs = [];

async function novoContexto(opcoes = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", locale: "pt-BR", acceptDownloads: true, ...opcoes });
  ctx.envios = []; ctx.docs = {}; ctx.urls = [];
  ctx.on("request", (r) => { const u = new URL(r.url()); if (u.hostname === "localhost") ctx.urls.push(u.pathname + u.search); });
  ctx.on("response", (r) => { if (r.request().resourceType() === "document" && r.status() === 200) { const k = new URL(r.url()).pathname; ctx.docs[k] = (ctx.docs[k] || 0) + 1; } });
  await ctx.route((u) => u.hostname !== "localhost", async (r) => {
    const u = new URL(r.request().url());
    if (u.hostname === "connect.facebook.net" && u.pathname === "/en_US/fbevents.js") return r.fulfill({ status: 200, contentType: "application/javascript", body: SIMULADOR });
    if (u.hostname === "www.facebook.com" && u.pathname === "/tr") { ctx.envios.push({ ev: u.searchParams.get("ev"), id: u.searchParams.get("id"), pagina: u.searchParams.get("dl"), doc: u.searchParams.get("doc") }); return r.fulfill({ status: 200, contentType: "image/gif", body: Buffer.from("R0lGODlhAQABAAAAACw=", "base64") }); }
    return r.abort();
  });
  return ctx;
}
const conta = (ctx, ev, pagina) => ctx.envios.filter((e) => e.ev === ev && (!pagina || e.pagina === pagina)).length;
const resumo = (ctx) => { const m = {}; ctx.envios.forEach((e) => { const k = `${e.ev}@${e.pagina}`; m[k] = (m[k] || 0) + 1; }); return JSON.stringify(m); };
const caminho = (p) => new URL(p.url()).pathname;
const etapaVisivel = async (p) => p.evaluate(() => ({ step: window.DC ? DC.state.step : null, head: ((document.querySelector(".step-head h2") || document.querySelector(".res-head") || document.querySelector(".hero h2") || {}).textContent || "").trim().slice(0, 60) }));

try {
  const W = "W. Jornada", X = "X. Pixel", Y = "Y. Admin (Worker)";
  const ctx = await novoContexto();
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errosJs.push(e.message));

  // 1–2. Landing e PageView
  await p.goto(BASE + "/", { waitUntil: "load" }); await esperar(1200);
  record(W, "1. Landing no endereço próprio (/)", caminho(p) === "/" && (await p.locator('[data-cta="diagnostico"]').count()) === 10, caminho(p));
  record(X, "2. PageView na primeira visita à landing (uma vez) e Pixel iniciado uma vez", conta(ctx, "PageView", "/") === 1 && (await p.evaluate(() => (window.__pixel || []).filter((a) => a[0] === "init").length)) === 1, resumo(ctx));
  record(X, "PageView automático do Meta em mudanças de histórico desligado (o envio é feito pelo código, sem duplicar)", await p.evaluate(() => window.__dps === true), "fbq.disablePushState = true");

  // 3–6. Pop-up, cadastro, D1 e Lead
  await p.click('.hero [data-cta="diagnostico"]'); await p.waitForSelector("#cadastro[open]"); await esperar(400);
  record(X, "3. Abrir o pop-up não dispara Lead", conta(ctx, "Lead") === 0, resumo(ctx));
  const email = `funil.${Date.now()}@exemplo.com`;
  await p.fill("#cad-nome", "Teste Funil"); await p.fill("#cad-whatsapp", "(11) 98765-5501"); await p.fill("#cad-email", email); await p.check("#cad-consentimento");
  record(X, "Preencher não dispara Lead", conta(ctx, "Lead") === 0, resumo(ctx));
  const rl = p.waitForResponse((r) => r.url().endsWith("/api/v2/lead"), { timeout: 15000 });
  const nav = p.waitForURL(/\/ferramenta\/$/, { timeout: 20000 }).then(() => true).catch(() => false);
  await p.click(".cad__enviar");
  const st = (await rl).status(); const foi = await nav; await esperar(1500);
  record(W, "4. Cadastro enviado e aceito (200), com redirecionamento para /ferramenta/", st === 200 && foi, `HTTP ${st} · ${caminho(p)}`);
  const lead = d1(`SELECT id, nome, email, whatsapp_e164, whatsapp_pais, criado_em, consentimento_em FROM leads WHERE email = ${q(email)}`)[0];
  record(W, "5. Gravado no D1 (tabela leads): nome, e-mail, WhatsApp, país, data de entrada e identificador", !!lead && lead.nome === "Teste Funil" && lead.whatsapp_e164 === "+5511987655501" && lead.whatsapp_pais === "BR" && /^\d{4}-\d\d-\d\dT/.test(lead.criado_em) && /^[0-9a-f-]{36}$/.test(lead.id),
    lead ? `${lead.id.slice(0, 8)}… · ${lead.whatsapp_e164} · ${lead.criado_em}` : "não encontrado");
  record(X, "6. Lead uma única vez, só depois do cadastro gravado, na chegada à /ferramenta/", conta(ctx, "Lead") === 1 && conta(ctx, "Lead", "/ferramenta/") === 1, resumo(ctx));

  // 7–8. Diagnóstico com endereço próprio por etapa
  const pv0 = conta(ctx, "PageView");
  await p.click('.hero-cta [data-go="1"]'); await esperar(500);
  record(W, "7. Entrar no diagnóstico: etapa 01 em /ferramenta/negocio", caminho(p) === "/ferramenta/negocio" && (await etapaVisivel(p)).step === 1, caminho(p));
  await p.fill('[data-bind="profile.nome"]', "Clínica Funil"); await p.selectOption('[data-bind="profile.segmento"]', "estetica");
  await p.selectOption('[data-bind="profile.periodo"]', "30"); await p.fill('[data-bind="profile.atendentes"]', "2");
  await p.click('[data-nav="next"]'); await esperar(400);
  const e2 = caminho(p);
  await p.fill('[data-bind="aq.leads"]', "300"); await p.fill('[data-bind="aq.investimento"]', "2000");
  await p.click('[data-nav="next"]'); await esperar(400); const e3 = caminho(p);
  await p.click('[data-nav="next"]'); await esperar(400); const e4 = caminho(p);
  await p.click('[data-nav="next"]'); await esperar(400); const e5 = caminho(p);
  record(W, "8. Cada etapa com endereço próprio (aquisição, conversão, atendimento, retenção)", e2 === "/ferramenta/aquisicao" && e3 === "/ferramenta/conversao" && e4 === "/ferramenta/atendimento" && e5 === "/ferramenta/retencao", [e2, e3, e4, e5].join(" → "));
  record(X, "PageView a cada troca de etapa (5 trocas → 5 PageViews), sem Lead extra", conta(ctx, "PageView") - pv0 === 5 && conta(ctx, "Lead") === 1, resumo(ctx));

  // 9. Voltar e avançar do navegador
  await p.goBack(); await esperar(500);
  const v1 = { url: caminho(p), ...(await etapaVisivel(p)) };
  await p.goBack(); await esperar(500);
  const v2 = { url: caminho(p), ...(await etapaVisivel(p)) };
  await p.goForward(); await esperar(500);
  const v3 = { url: caminho(p), ...(await etapaVisivel(p)) };
  record(W, "9. Voltar do navegador volta uma etapa por vez (retenção → atendimento → conversão)", v1.url === "/ferramenta/atendimento" && v1.step === 4 && v2.url === "/ferramenta/conversao" && v2.step === 3, `${v1.url} (${v1.step}) · ${v2.url} (${v2.step})`);
  record(W, "Avançar do navegador vai para a etapa seguinte", v3.url === "/ferramenta/atendimento" && v3.step === 4, `${v3.url} (${v3.step})`);
  record(X, "Voltar/avançar enviam um PageView por troca (3), sem duplicar", conta(ctx, "PageView") - pv0 === 8, resumo(ctx));
  await p.goForward(); await esperar(500);

  // 10–11. Concluir e ver a devolutiva
  const rr = p.waitForResponse((r) => r.url().endsWith("/api/v2/resultado"), { timeout: 15000 });
  await p.click('[data-nav="next"]');
  const devol = await p.waitForSelector(".res-head", { timeout: 6000 }).then(() => true).catch(() => false);
  const strr = (await rr.catch(() => null))?.status();
  await esperar(800);
  record(W, "10. Diagnóstico concluído (resultado salvo no D1)", strr === 200 && d1(`SELECT count(*) AS n FROM resultados WHERE lead_id = ${q(lead.id)}`)[0].n === 1, `HTTP ${strr}`);
  record(W, "11. Devolutiva em /ferramenta/devolutiva", devol && caminho(p) === "/ferramenta/devolutiva", caminho(p));

  // 12. PDF (arquivo real gerado no navegador; ver public/ferramenta/pdf.js)
  const Z = "Z. PDF";
  const apiDurantePdf = [];
  const contaApi = (r) => { if (new URL(r.url()).pathname.startsWith("/api/")) apiDurantePdf.push(r.method() + " " + new URL(r.url()).pathname); };
  await p.evaluate(() => { window.__impressoes = 0; window.print = () => { window.__impressoes++; }; });
  await p.click('[data-print="light"]'); await esperar(400);
  record(Z, "Imprimir relatório continua abrindo a impressão do navegador (sem mudança)", (await p.evaluate(() => window.__impressoes)) === 1, "window.print 1x");
  await p.evaluate(() => { window.__impressoes = 0; });
  const resultadosAntes = d1(`SELECT count(*) AS n FROM resultados`)[0].n, leadsAntes = d1(`SELECT count(*) AS n FROM leads`)[0].n;
  p.on("request", contaApi);
  const baixa = p.waitForEvent("download", { timeout: 120000 });
  const inicioPdf = Date.now();
  await p.click('[data-print="pdf"]');
  const durante = await p.evaluate(() => { const b = document.querySelector('[data-print="pdf"]'); return { t: b.textContent, d: b.disabled, busy: b.getAttribute("aria-busy") }; });
  const arqPdf = await baixa; const ms = Date.now() - inicioPdf;
  const bytes = readFileSync(await arqPdf.path());
  await esperar(500);
  p.off("request", contaApi);
  const aposPdf = await p.evaluate(() => { const b = document.querySelector('[data-print="pdf"]'); return { t: b.textContent, d: b.disabled, toast: document.getElementById("toast").textContent }; });
  const paginasPdf = (bytes.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
  const texto = bytes.toString("latin1");
  record(W, "12. Salvar em PDF: gera e baixa um arquivo PDF real no computador", bytes.slice(0, 5).toString() === "%PDF-" && paginasPdf >= 3 && bytes.length > 100000 && arqPdf.suggestedFilename() === "Diagnostico-ACAR-Clinica-Funil.pdf",
    `${arqPdf.suggestedFilename()} · ${paginasPdf} páginas · ${Math.round(bytes.length / 1024)} KB · ${(ms / 1000).toFixed(1)} s`);
  record(Z, "Páginas A4 com o relatório como imagem nítida (JPEG em 2x)", /\/MediaBox\s*\[0 0 595\.\d+ 841\.\d+\]/.test(texto) && /\/Filter\s*\/DCTDecode/.test(texto) && /\/Width 1436/.test(texto), "A4 · 1436 px de largura");
  record(Z, "Botão em carregamento durante a geração e restaurado no fim", durante.t === "Gerando PDF…" && durante.d === true && durante.busy === "true" && aposPdf.t === "Salvar em PDF" && aposPdf.d === false, `${durante.t} → ${aposPdf.t}`);
  record(Z, "Aviso de sucesso só depois do arquivo pronto", aposPdf.toast === "PDF gerado: Diagnostico-ACAR-Clinica-Funil.pdf. Confira a pasta de downloads.", aposPdf.toast);
  record(Z, "Salvar em PDF não abre mais a janela de impressão", (await p.evaluate(() => window.__impressoes)) === 0, "window.print 0x");
  record(Z, "Gerar o PDF não chama a API nem cria cadastro ou diagnóstico", apiDurantePdf.length === 0 && d1(`SELECT count(*) AS n FROM resultados`)[0].n === resultadosAntes && d1(`SELECT count(*) AS n FROM leads`)[0].n === leadsAntes, apiDurantePdf.join(", ") || "nenhuma chamada");
  record(Z, "Página da tela não muda (cópia invisível usada só para o PDF)", await p.evaluate(() => !document.documentElement.classList.contains("acar-pdf") && !document.querySelector("style[data-acar-pdf]") && !document.body.classList.contains("print-light")), "sem resíduos");
  // Celular: painel com ações tocadas pelo próprio usuário
  for (const [rot, ua, vp] of [["iPhone (emulação)", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1", { width: 390, height: 844 }],
                               ["Android (emulação)", "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36", { width: 412, height: 915 }]]) {
    const cm = await novoContexto({ viewport: vp, isMobile: true, hasTouch: true, userAgent: ua, storageState: await ctx.storageState() });
    await cm.addInitScript(() => { navigator.canShare = (d) => !!(d && d.files && d.files.length); navigator.share = async (d) => { window.__share = d.files.map((f) => [f.name, f.type, f.size]); }; });
    const m = await cm.newPage(); m.on("pageerror", (e) => errosJs.push(rot + ": " + e.message));
    await m.goto(BASE + "/ferramenta/devolutiva", { waitUntil: "load" }); await m.waitForSelector(".res-head");
    await m.tap('[data-print="pdf"]');
    const abriu = await m.waitForSelector("#acarPdfPainel.show", { timeout: 120000 }).then(() => true).catch(() => false);
    const info = abriu ? await m.evaluate(() => ({ info: document.querySelector('[data-pdf="info"]').textContent, dica: document.querySelector('[data-pdf="dica"]').textContent, abrir: document.querySelector('[data-pdf="abrir"]').getAttribute("href") || "" })) : {};
    record(Z, `${rot}: painel "Seu PDF está pronto" com nome, páginas e tamanho`, abriu && /^Diagnostico-ACAR-Clinica-Funil\.pdf · \d+ páginas · [\d,]+ (KB|MB)$/.test(info.info) && info.abrir.startsWith("blob:"), info.info || "painel não abriu");
    await m.tap('[data-pdf="compartilhar"]'); await esperar(400);
    const sh = await m.evaluate(() => window.__share || null);
    record(Z, `${rot}: Compartilhar envia o arquivo PDF à folha do sistema`, !!sh && sh[0][0] === "Diagnostico-ACAR-Clinica-Funil.pdf" && sh[0][1] === "application/pdf" && sh[0][2] > 100000, sh ? sh[0].join(" · ") : "não chamado");
    await m.tap('[data-print="pdf"]'); await m.waitForSelector("#acarPdfPainel.show", { timeout: 120000 });
    const dm = m.waitForEvent("download", { timeout: 20000 }); await m.tap('[data-pdf="baixar"]');
    const dd = await dm.catch(() => null); const bb = dd ? readFileSync(await dd.path()) : Buffer.alloc(0);
    record(Z, `${rot}: Baixar PDF entrega o arquivo`, !!dd && bb.slice(0, 5).toString() === "%PDF-" && dd.suggestedFilename() === "Diagnostico-ACAR-Clinica-Funil.pdf", dd ? `${dd.suggestedFilename()} · ${Math.round(bb.length / 1024)} KB` : "sem download");
    const aba = cm.waitForEvent("page", { timeout: 10000 }).catch(() => null); await m.tap('[data-pdf="abrir"]');
    record(Z, `${rot}: Abrir PDF abre o arquivo em nova aba`, !!(await aba), "nova aba");
    await cm.close();
  }
  // Compartilhamento nativo: cancelamento, erro e aparelho sem compartilhamento de arquivos (emulação)
  const iosUA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
  for (const [rot, init] of [
    ["cancelado pelo usuário", () => { navigator.canShare = () => true; navigator.share = async () => { throw new DOMException("cancelado", "AbortError"); }; }],
    ["recusado pelo sistema", () => { navigator.canShare = () => true; navigator.share = async () => { throw new DOMException("negado", "NotAllowedError"); }; }],
    ["indisponível no aparelho", () => { navigator.canShare = () => false; }]]) {
    const cs = await novoContexto({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: iosUA, storageState: await ctx.storageState() });
    await cs.addInitScript(init);
    const m = await cs.newPage();
    await m.goto(BASE + "/ferramenta/devolutiva", { waitUntil: "load" }); await m.waitForSelector(".res-head");
    await m.tap('[data-print="pdf"]'); await m.waitForSelector("#acarPdfPainel.show", { timeout: 120000 });
    const vis = await m.evaluate(() => getComputedStyle(document.querySelector('[data-pdf="compartilhar"]')).display !== "none");
    if (vis) { await m.evaluate(() => { document.getElementById("toast").textContent = ""; }); await m.tap('[data-pdf="compartilhar"]'); await esperar(500); }
    const est = await m.evaluate(() => ({ painel: !!document.querySelector("#acarPdfPainel.show"), toast: document.getElementById("toast").textContent, baixar: document.querySelector('[data-pdf="baixar"]').className, dica: document.querySelector('[data-pdf="dica"]').textContent, href: document.querySelector('[data-pdf="baixar"]').getAttribute("href") || "" }));
    const okCaso = rot === "cancelado pelo usuário" ? vis && est.painel && est.toast === ""
      : rot === "recusado pelo sistema" ? vis && est.painel && /O PDF continua pronto/.test(est.toast)
      : !vis && est.painel && /btn-primary/.test(est.baixar) && /Abrir PDF/.test(est.dica);
    record(Z, `iPhone (emulação), compartilhamento ${rot}: painel continua aberto com Baixar PDF e Abrir PDF`, okCaso && est.href.startsWith("blob:"), est.toast || est.dica);
    await cs.close();
  }
  // Aparelho com pouca memória: um desenho de várias páginas é recusado → refaz página por página
  const cmem = await novoContexto({ storageState: await ctx.storageState(), acceptDownloads: true });
  await cmem.addInitScript(() => {
    let atual; window.__recusados = 0;
    Object.defineProperty(window, "html2canvas", { configurable: true,
      get() { return atual; },
      set(v) { atual = typeof v === "function" ? (el, o) => (o && o.height > 1100 ? (window.__recusados++, Promise.reject(new Error("limite"))) : v(el, o)) : v; } });
  });
  const pm = await cmem.newPage();
  await pm.goto(BASE + "/ferramenta/devolutiva", { waitUntil: "load" }); await pm.waitForSelector(".res-head");
  const dmem = pm.waitForEvent("download", { timeout: 120000 }); await pm.click('[data-print="pdf"]');
  const amem = await dmem.catch(() => null); const bmem = amem ? readFileSync(await amem.path()) : Buffer.alloc(0);
  const pgMem = (bmem.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
  record(Z, "Pouca memória no aparelho: refaz página por página e entrega o mesmo número de páginas", !!amem && pgMem === paginasPdf && (await pm.evaluate(() => window.__recusados)) > 0, `${pgMem} páginas · ${await pm.evaluate(() => window.__recusados)} desenho(s) grande(s) recusado(s)`);
  await cmem.close();
  // Falha: biblioteca indisponível → aviso claro, botão volta, nada de mensagem de sucesso
  const cf = await novoContexto({ storageState: await ctx.storageState() });
  await cf.route(/\/ferramenta\/vendor\/jspdf/, (r) => r.abort());
  const f = await cf.newPage();
  await f.goto(BASE + "/ferramenta/devolutiva", { waitUntil: "load" }); await f.waitForSelector(".res-head");
  await f.click('[data-print="pdf"]'); await esperar(2500);
  const ef = await f.evaluate(() => ({ t: document.querySelector('[data-print="pdf"]').textContent, d: document.querySelector('[data-print="pdf"]').disabled, toast: document.getElementById("toast").textContent, painel: !!document.querySelector("#acarPdfPainel.show") }));
  record(Z, "Falha ao preparar o PDF: orientação para tentar de novo, sem aviso de sucesso", /Não foi possível preparar o PDF/.test(ef.toast) && ef.t === "Salvar em PDF" && ef.d === false && !ef.painel, ef.toast);
  await cf.close();

  // 13. Atualizar: sessão e resultado
  const leadAntes = conta(ctx, "Lead");
  await p.reload({ waitUntil: "load" }); await esperar(1200);
  const aposF5 = { url: caminho(p), res: await p.isVisible(".res-head") };
  const sessao = await p.evaluate(async () => (await fetch("/api/v2/sessao")).json());
  record(W, "13. Atualizar na devolutiva: continua em /ferramenta/devolutiva com o resultado e a sessão válida", aposF5.url === "/ferramenta/devolutiva" && aposF5.res && sessao.acesso === true, `${aposF5.url} · devolutiva ${aposF5.res} · sessão ${sessao.acesso}`);
  record(W, "Atualizar não duplica o resultado no D1", d1(`SELECT count(*) AS n FROM resultados WHERE lead_id = ${q(lead.id)}`)[0].n === 1, "1 resultado");
  record(X, "Atualizar não dispara outro Lead", conta(ctx, "Lead") === leadAntes && leadAntes === 1, resumo(ctx));
  await p.goto(BASE + "/ferramenta/conversao", { waitUntil: "load" }); await esperar(800);
  record(W, "Abrir direto o endereço de uma etapa já liberada (/ferramenta/conversao)", caminho(p) === "/ferramenta/conversao" && (await etapaVisivel(p)).step === 3, caminho(p));
  record(W, "O cadastro continua salvo depois de concluir o diagnóstico", d1(`SELECT count(*) AS n FROM leads WHERE id = ${q(lead.id)}`)[0].n === 1, "lead presente");

  // Voltar até a landing sem ficar preso
  let saiu = false;
  for (let i = 0; i < 20 && !saiu; i++) { await p.goBack().catch(() => {}); await esperar(250); saiu = caminho(p) === "/"; }
  record(W, "Voltar do navegador leva de volta à landing (não fica preso no diagnóstico)", saiu, caminho(p));
  const s1 = await fetch(BASE + "/ferramenta/aquisicao/", { redirect: "manual", headers: { Cookie: (await ctx.cookies()).map((c) => `${c.name}=${c.value}`).join("; ") } });
  record(W, "Endereço com barra no fim vai para o endereço sem barra (308)", s1.status === 308 && s1.headers.get("location") === "/ferramenta/aquisicao", `${s1.status} → ${s1.headers.get("location")}`);
  const s2 = await fetch(BASE + "/ferramenta/devolutiva", { redirect: "manual" });
  record(W, "Sem sessão, as rotas da ferramenta voltam para o cadastro (303 /?cadastro=1)", s2.status === 303 && s2.headers.get("location") === "/?cadastro=1", `${s2.status} → ${s2.headers.get("location")}`);
  const s3 = await fetch(BASE + "/ferramenta/qualquer-coisa", { redirect: "manual", headers: { Cookie: (await ctx.cookies()).map((c) => `${c.name}=${c.value}`).join("; ") } });
  record(W, "Endereço inexistente dentro da ferramenta: 404 (não abre a ferramenta)", s3.status === 404, `HTTP ${s3.status}`);
  const pii = ctx.urls.filter((u) => /funil\.|Teste%20Funil|Teste Funil|98765|%40|@/.test(u));
  record(W, "Nenhum dado pessoal nos endereços visitados", pii.length === 0, pii.join(" ") || `${ctx.urls.length} pedidos conferidos`);
  // Duplicidade: em cada carregamento de página, um PageView na abertura e depois só quando o endereço muda.
  const porDoc = {}; ctx.envios.filter((e) => e.ev === "PageView").forEach((e) => { (porDoc[e.doc] = porDoc[e.doc] || []).push(e.pagina); });
  const repetidos = Object.values(porDoc).filter((seq) => seq.some((x, i) => i > 0 && x === seq[i - 1]));
  const docsCarregados = Object.values(ctx.docs).reduce((a, b) => a + b, 0) - (ctx.docs["/admin"] || 0) - Object.keys(ctx.docs).filter((k) => k.startsWith("/admin/")).reduce((a, k) => a + ctx.docs[k], 0);
  record(X, "Sem eventos duplicados: um PageView por página carregada e um por troca de endereço, nunca dois seguidos no mesmo endereço",
    repetidos.length === 0 && Object.keys(porDoc).length === docsCarregados && ctx.envios.every((e) => e.id === PIXEL_ID), `${Object.keys(porDoc).length} carregamentos · ${conta(ctx, "PageView")} PageViews · ${repetidos.length} sequência(s) repetida(s)`);

  // Visitante novo tentando pular para a devolutiva
  const ctxN = await novoContexto(); const n = await ctxN.newPage();
  await n.goto(BASE + "/", { waitUntil: "load" }); await esperar(500);
  await n.click('.hero [data-cta="diagnostico"]'); await n.waitForSelector("#cadastro[open]");
  await n.fill("#cad-nome", "Teste Pulo"); await n.fill("#cad-whatsapp", "(11) 98765-5502"); await n.fill("#cad-email", `pulo.${Date.now()}@exemplo.com`); await n.check("#cad-consentimento");
  const navN = n.waitForURL(/\/ferramenta\/$/, { timeout: 20000 }).then(() => true).catch(() => false);
  await n.click(".cad__enviar"); await navN; await esperar(800);
  await n.goto(BASE + "/ferramenta/devolutiva", { waitUntil: "load" }); await esperar(800);
  record(W, "Quem ainda não concluiu não abre a devolutiva pelo endereço (volta para onde parou)", caminho(n) === "/ferramenta/" && (await etapaVisivel(n)).step === 0, caminho(n));
  await ctxN.close();

  // 14. Área administrativa no Worker
  const a = await ctx.newPage();
  const r0 = await a.goto(BASE + "/admin", { waitUntil: "load" });
  const t0 = await a.content();
  record(Y, "14. /admin sem acesso mostra só a tela de senha (nenhum dado)", r0.status() === 200 && (await a.isVisible('input[type="password"]')) && !t0.includes(email), `HTTP ${r0.status()}`);
  const rCsv = await fetch(BASE + "/admin/leads.csv", { redirect: "manual" });
  const rFicha = await fetch(BASE + "/admin/lead/" + lead.id, { redirect: "manual" });
  record(Y, "CSV e ficha sem acesso: redirecionam para a entrada", rCsv.status === 303 && rFicha.status === 303, `${rCsv.status} · ${rFicha.status}`);
  await a.fill('input[type="password"]', "senha-errada-com-mais-de-vinte"); await a.click('button[type="submit"]'); await a.waitForLoadState("load");
  record(Y, "Senha errada: recusada, sem dados", (await a.content()).includes("Senha incorreta") && !(await a.content()).includes(email), "Senha incorreta");
  await a.fill('input[type="password"]', SENHA); await a.click('button[type="submit"]'); await a.waitForLoadState("load"); await esperar(300);
  const ta = await a.content();
  const ckA = (await ctx.cookies()).find((c) => c.name === "acar_admin_local");
  record(Y, "Senha correta: lista de cadastros com o lead, data de entrada e situação do diagnóstico", ta.includes(email) && ta.includes("Teste Funil") && ta.includes("+5511987655501") && /Concluiu \(1\)/.test(ta), "lead na lista");
  record(Y, "Cookie administrativo HttpOnly e SameSite=Strict, invisível ao JavaScript", !!ckA && ckA.httpOnly && ckA.sameSite === "Strict" && !(await a.evaluate(() => document.cookie)).includes("admin"), ckA ? `${ckA.name} · ${ckA.sameSite}` : "ausente");
  await a.click(`a[href="/admin/lead/${lead.id}"]`); await a.waitForLoadState("load");
  const tf = await a.content();
  record(Y, "Ficha do cadastro: dados, data de entrada, identificador, histórico e diagnóstico concluído", caminho(a) === "/admin/lead/" + lead.id && tf.includes(email) && tf.includes(lead.id) && tf.includes("Iniciou o diagnóstico") && tf.includes("Clínica Funil"), caminho(a));
  const dl = a.waitForEvent("download", { timeout: 10000 });
  await a.click('a[href="/admin/leads.csv"]');
  const arq = await dl; const csvTxt = readFileSync(await arq.path(), "utf8");
  const linhasCsv = csvTxt.replace(/^\uFEFF/, "").trim().split(/\r\n/);
  const cab = linhasCsv[0].split(";"); const minha = linhasCsv.find((l) => l.includes(email)) || "";
  record(Y, "Exportação CSV: arquivo com cabeçalho e uma linha por cadastro (UTF-8 com BOM, separado por ;)", csvTxt.startsWith("\uFEFF") && cab[0] === "lead_id" && cab.includes("data_entrada_brasilia") && linhasCsv.length - 1 === d1("SELECT count(*) AS n FROM leads")[0].n && /^leads-acar-\d{4}-\d\d-\d\d\.csv$/.test(arq.suggestedFilename()),
    `${arq.suggestedFilename()} · ${linhasCsv.length - 1} cadastro(s)`);
  record(Y, "Linha do lead no CSV com nome, e-mail, WhatsApp, data e diagnóstico", minha.includes(lead.id) && minha.includes("Teste Funil") && minha.includes("+5511987655501") && minha.includes(";sim;1;") && minha.includes("Clínica Funil"), minha.slice(0, 140));
  const rH = await fetch(BASE + "/admin/leads.csv", { headers: { Cookie: `acar_admin_local=${ckA.value}` } });
  record(Y, "CSV sem cache e com cabeçalhos de segurança", rH.headers.get("cache-control") === "private, no-store" && /noindex/.test(rH.headers.get("x-robots-tag")) && /attachment/.test(rH.headers.get("content-disposition")), rH.headers.get("content-disposition"));
  const outra = await fetch(BASE + "/admin/entrar", { method: "POST", headers: { Origin: "https://site-externo.example", "Content-Type": "application/x-www-form-urlencoded" }, body: "senha=" + encodeURIComponent(SENHA), redirect: "manual" });
  record(Y, "Entrar a partir de outro site é recusado (403)", outra.status === 403 && !outra.headers.get("set-cookie"), `HTTP ${outra.status}`);
  await a.goto(BASE + "/admin", { waitUntil: "load" });
  await a.click('form[action="/admin/sair"] button'); await a.waitForLoadState("load");
  const depois = await fetch(BASE + "/admin/leads.csv", { redirect: "manual" });
  record(Y, "Sair encerra o acesso (volta a pedir a senha)", (await a.isVisible('input[type="password"]')) && !(await ctx.cookies()).some((c) => c.name === "acar_admin_local") && depois.status === 303, "senha pedida de novo");
  record(Y, "A área administrativa não afeta o visitante: a sessão do diagnóstico continua válida", (await p.evaluate(async () => (await fetch("/api/v2/sessao")).json())).acesso === true, "sessão ok");

  record(W, "Sem erros de JavaScript nas páginas", errosJs.length === 0, errosJs.slice(0, 3).join(" | ") || "nenhum");
  await ctx.close();
} catch (err) {
  record("Execução", "Teste interrompido por erro", false, err && err.message);
} finally {
  await browser.close().catch(() => {});
  dev.kill("SIGTERM");
  await esperar(800);
  rmSync(PERSIST, { recursive: true, force: true });
}

const falhas = results.filter((r) => !r.ok).length;
console.log(`\nResumo: ${results.length - falhas} aprovados · ${falhas} reprovados · ${results.length} testes`);
process.exit(falhas ? 1 : 0);
