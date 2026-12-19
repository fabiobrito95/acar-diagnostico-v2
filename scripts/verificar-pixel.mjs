#!/usr/bin/env node
/* ============================================================================
   ACAR™ · Diagnóstico v2 · verificação do Meta Pixel (ID 535225338892600)
   Uso:  npm install  &&  npm run verificar:pixel

   Sobe o Worker local com o mesmo comando do "dev:local" (banco e porta próprios)
   e percorre a jornada no Chrome real, contando os eventos enviados ao Meta.

   Sem internet neste teste: o script oficial do Meta (connect.facebook.net/
   en_US/fbevents.js) é substituído por um SIMULADOR que só registra cada chamada
   de fbq() e envia um pedido para www.facebook.com/tr por evento "track", como o
   script real. Os pedidos para /tr são interceptados e contados. Ou seja: o teste
   confere O QUE a página pede ao Pixel e QUANTAS vezes; não confere o
   recebimento pelo Meta (isso se confere no Gerenciador de Eventos / Pixel Helper).

   Grupos:
     P. Código instalado (arquivos)
     Q. Landing: PageView, pop-up, dados recusados (sem Lead)
     R. Cadastro concluído: redirecionamento e Lead único
     S. Proteção contra repetição e contra acesso sem cadastro
     U. Celular (390 px, toque)
   Sai com código 1 se qualquer teste for reprovado.
   ========================================================================== */
import { execFileSync, spawn } from "node:child_process";
import { rmSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER = path.join(ROOT, "node_modules", ".bin", "wrangler");
const PERSIST = path.join(ROOT, ".wrangler", "verificacao-pixel");
const PORT = 8791;
const BASE = `http://localhost:${PORT}`;
const PIXEL_ID = "535225338892600";
const ENV = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1", WRANGLER_HIDE_BANNER: "true" };

const results = [];
function record(grupo, nome, ok, detalhe = "") {
  results.push({ grupo, nome, ok: !!ok, detalhe });
  console.log(`${ok ? "APROVADO " : "REPROVADO"} | ${grupo} | ${nome}${detalhe ? " | " + String(detalhe).slice(0, 220) : ""}`);
}
if (!existsSync(WRANGLER)) { console.error("Dependências ausentes. Rode primeiro: npm install"); process.exit(2); }
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const ler = (...p) => readFileSync(path.join(ROOT, ...p), "utf8");

/* ---------- P. Código instalado ---------- */
const P = "P. Código";
const landing = ler("public", "index.html");
const ferr = ler("public", "ferramenta", "index.html");
const cad = ler("public", "cadastro.js");
const leadJs = ler("public", "ferramenta", "pixel-lead.js");
const BLOCO = /<!-- Meta Pixel Code -->[\s\S]*?<!-- End Meta Pixel Code -->/g;
const OFICIAL = readFileSync(path.join(ROOT, "public", "index.html"), "utf8").match(BLOCO)?.[0] || "";
for (const [nome, html] of [["landing (public/index.html)", landing], ["ferramenta (public/ferramenta/index.html)", ferr]]) {
  const blocos = html.match(BLOCO) || [];
  const inits = (html.match(/fbq\(\s*['"]init['"]/g) || []).length;
  const ids = [...html.matchAll(/fbq\(\s*['"]init['"]\s*,\s*['"](\d+)['"]/g)].map((m) => m[1]);
  record(P, `${nome}: código-base do Pixel uma única vez, dentro do <head>`, blocos.length === 1 && inits === 1 && html.indexOf(blocos[0]) < html.indexOf("</head>"), `${blocos.length} bloco(s) · ${inits} init`);
  record(P, `${nome}: ID ${PIXEL_ID} no init e no <noscript>`, ids.length === 1 && ids[0] === PIXEL_ID && html.includes(`tr?id=${PIXEL_ID}&ev=PageView&noscript=1`), ids.join(", "));
  record(P, `${nome}: PageView uma vez no código`, (html.match(/fbq\(\s*['"]track['"]\s*,\s*['"]PageView['"]/g) || []).length === 1, "fbq('track', 'PageView')");
}
record(P, "Mesmo código oficial nas duas páginas (byte a byte)", (ferr.match(BLOCO) || [])[0] === OFICIAL && OFICIAL.includes("connect.facebook.net/en_US/fbevents.js"), "fbevents.js");
record(P, "Nenhum Lead na landing nem no pop-up (cadastro.js)", !/['"]Lead['"]/.test(landing) && !/fbq\s*\(/.test(cad), "sem fbq no cadastro.js");
record(P, "Pop-up só marca o cadastro depois da resposta 200 { ok: true } do servidor",
  /res\.status === 200 && res\.j\.ok === true\) \{\s*sessao\.estado = "valida";[\s\S]{0,400}sessionStorage\.setItem\("acar_lead_pendente", ultimoEnvio\.id\)/.test(cad) && (cad.match(/acar_lead_pendente/g) || []).length === 2, "uma gravação, no bloco de sucesso");
record(P, "Lead só existe em pixel-lead.js, carregado pela /ferramenta/ logo após o código-base",
  (leadJs.match(/fbq\("track", "Lead"\)/g) || []).length === 1 && ferr.indexOf('<script src="/ferramenta/pixel-lead.js"></script>') > ferr.indexOf("<!-- End Meta Pixel Code -->") && !/['"]Lead['"]/.test(ferr.replace(/<!--[\s\S]*?-->/g, "")), "1 chamada");
record(P, "Nenhum outro sistema de rastreamento foi adicionado ou removido", !/gtag\(|googletagmanager|dataLayer/.test(landing + ferr), "sem Google Tag / GTM");

/* ---------- Worker local ---------- */
const pkg = JSON.parse(ler("package.json"));
const [cmdMig, cmdDev] = pkg.scripts["dev:local"].split("&&").map((s) => s.trim().split(/\s+/).slice(1));
rmSync(PERSIST, { recursive: true, force: true });
execFileSync(WRANGLER, [...cmdMig, "--persist-to", PERSIST], { cwd: ROOT, env: ENV, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
const dev = spawn(WRANGLER, [...cmdDev, "--persist-to", PERSIST, "--port", String(PORT)], { cwd: ROOT, env: ENV, stdio: ["ignore", "pipe", "pipe"] });
dev.stdout.on("data", (d) => (log += d)); dev.stderr.on("data", (d) => (log += d));
let pronto = false;
for (let i = 0; i < 90 && !pronto; i++) { try { pronto = (await fetch(`${BASE}/robots.txt`)).ok; } catch (e) { /* aguardando */ } if (!pronto) await esperar(1000); }
if (!pronto) { record("Q. Landing", "Worker local no ar", false, log.slice(-300)); dev.kill(); process.exit(1); }

/* ---------- Navegador com simulador do Pixel ---------- */
const SIMULADOR = `(function(){var f=window.fbq;if(!f)return;window.__pixel=window.__pixel||[];
function exec(a){a=[].slice.call(a);window.__pixel.push(a);
 if(a[0]==="init")window.__pixelId=a[1];
 if(a[0]==="track"){var i=new Image();i.src="https://www.facebook.com/tr?id="+encodeURIComponent(window.__pixelId||"")+"&ev="+encodeURIComponent(a[1])+"&dl="+encodeURIComponent(location.pathname)+"&n="+Math.random();}}
var q=f.queue.slice();f.queue=[];f.callMethod=function(){exec(arguments)};q.forEach(exec);})();`;
const { chromium } = await import("playwright-core");
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }) });
const errosJs = [];

async function novoContexto(opcoes = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", locale: "pt-BR", ...opcoes });
  const envios = [];   // pedidos ao Meta: { ev, id, pagina }
  ctx.envios = envios; ctx.scripts = 0; ctx.docs = {};   // páginas realmente carregadas do servidor, por caminho
  ctx.on("response", (r) => { if (r.request().resourceType() === "document" && r.status() === 200) { const k = new URL(r.url()).pathname; ctx.docs[k] = (ctx.docs[k] || 0) + 1; } });
  await ctx.route((u) => u.hostname !== "localhost", async (r) => {
    const u = new URL(r.request().url());
    if (u.hostname === "connect.facebook.net" && u.pathname === "/en_US/fbevents.js") { ctx.scripts++; return r.fulfill({ status: 200, contentType: "application/javascript", body: SIMULADOR }); }
    if (u.hostname === "www.facebook.com" && u.pathname === "/tr") {
      envios.push({ ev: u.searchParams.get("ev"), id: u.searchParams.get("id"), pagina: u.searchParams.get("dl") });
      return r.fulfill({ status: 200, contentType: "image/gif", body: Buffer.from("R0lGODlhAQABAAAAACw=", "base64") });
    }
    return r.abort();   // demais endereços externos (Google Fonts): sem internet
  });
  return ctx;
}
async function novaPagina(ctx, rotulo) {
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errosJs.push(`${rotulo}: ${e.message}`));
  return p;
}
const conta = (ctx, ev, pagina) => ctx.envios.filter((e) => e.ev === ev && (!pagina || e.pagina === pagina)).length;
const chamadas = (p) => p.evaluate(() => (window.__pixel || []).map((a) => a.slice(0, 2).join(":")));
const resumo = (ctx) => { const m = {}; ctx.envios.forEach((e) => { const k = `${e.ev}@${e.pagina}`; m[k] = (m[k] || 0) + 1; }); return JSON.stringify(m); };

async function preencher(p, email, whats) {
  await p.fill("#cad-nome", "Teste Pixel"); await p.fill("#cad-whatsapp", whats); await p.fill("#cad-email", email); await p.check("#cad-consentimento");
}

try {
  /* ---------- Q. Landing ---------- */
  const Q = "Q. Landing";
  const ctx = await novoContexto();
  const p = await novaPagina(ctx, "desktop");
  await p.goto(BASE + "/", { waitUntil: "load" }); await esperar(1500);
  let c = await chamadas(p);
  record(Q, "PageView enviado uma vez ao carregar a landing", conta(ctx, "PageView", "/") === 1, resumo(ctx));
  record(Q, `Pixel iniciado uma única vez com o ID ${PIXEL_ID}`, c.filter((x) => x.startsWith("init")).length === 1 && c.includes("init:" + PIXEL_ID) && ctx.envios.every((e) => e.id === PIXEL_ID), c.join(" · "));
  record(Q, "Script oficial do Meta pedido uma única vez", ctx.scripts === 1, `${ctx.scripts} pedido(s)`);
  record(Q, "Nenhum Lead ao carregar a landing", conta(ctx, "Lead") === 0, "0");

  await p.click('.hero [data-cta="diagnostico"]');
  await p.waitForSelector("#cadastro[open]"); await esperar(800);
  record(Q, "Clicar no botão e abrir o pop-up não dispara Lead", conta(ctx, "Lead") === 0 && ctx.envios.length === 1, resumo(ctx));
  await p.fill("#cad-nome", "Teste Pixel"); await p.fill("#cad-email", "parcial@exemplo"); await esperar(500);
  record(Q, "Começar a preencher não dispara Lead", conta(ctx, "Lead") === 0 && ctx.envios.length === 1, resumo(ctx));

  // Envio inválido barrado no navegador (campos obrigatórios / formato)
  let posts = 0; p.on("request", (r) => { if (r.url().endsWith("/api/v2/lead") && r.method() === "POST") posts++; });
  await p.click(".cad__enviar"); await esperar(4000);
  record(Q, "Enviar dados inválidos (barrados no formulário) não dispara Lead", conta(ctx, "Lead") === 0 && posts === 0 && (await p.isVisible("#cadastro[open]")),
    `${posts} envio(s) ao servidor · pop-up aberto`);

  // Envio recusado pelo SERVIDOR (campo invisível anti-robô preenchido → 400)
  await preencher(p, `recusado.${Date.now()}@exemplo.com`, "(11) 98765-4401");
  await p.evaluate(() => { document.querySelector('[name="website"]').value = "robo"; });
  const r400 = p.waitForResponse((r) => r.url().endsWith("/api/v2/lead"), { timeout: 15000 });
  await p.click(".cad__enviar");
  const st400 = (await r400).status(); await esperar(1500);
  const marca400 = await p.evaluate(() => sessionStorage.getItem("acar_lead_pendente"));
  record(Q, "Cadastro recusado pelo servidor não dispara Lead nem marca o cadastro", st400 === 400 && conta(ctx, "Lead") === 0 && marca400 === null && new URL(p.url()).pathname === "/",
    `HTTP ${st400} · marca ${marca400} · página ${new URL(p.url()).pathname}`);
  record(Q, "Clicar em enviar não dispara Lead (só a página de destino dispara)", ctx.envios.every((e) => e.ev !== "Lead"), resumo(ctx));

  /* ---------- R. Cadastro concluído ---------- */
  const R = "R. Cadastro concluído";
  await p.goto(BASE + "/", { waitUntil: "load" }); await esperar(800);
  await p.click('.hero [data-cta="diagnostico"]'); await p.waitForSelector("#cadastro[open]");
  await preencher(p, `pixel.${Date.now()}@exemplo.com`, "(11) 98765-4402");
  const r200 = p.waitForResponse((r) => r.url().endsWith("/api/v2/lead"), { timeout: 15000 });
  const leadAntes = { n: 0 };
  p.on("request", (r) => { if (r.url().endsWith("/api/v2/lead")) leadAntes.n = conta(ctx, "Lead"); });
  const nav = p.waitForURL(/\/ferramenta\/$/, { timeout: 20000 }).then(() => true).catch(() => false);
  await p.click(".cad__enviar");
  const st200 = (await r200).status();
  record(R, "Nenhum Lead até a resposta do servidor (no momento do envio: 0)", leadAntes.n === 0, `${leadAntes.n}`);
  const foi = await nav; await esperar(1500);
  record(R, "Cadastro salvo (200) e redirecionamento para /ferramenta/", st200 === 200 && foi, `HTTP ${st200} · ${p.url()}`);
  record(R, "Lead enviado uma única vez na chegada à /ferramenta/", conta(ctx, "Lead") === 1 && conta(ctx, "Lead", "/ferramenta/") === 1, resumo(ctx));
  record(R, "PageView também na /ferramenta/ (uma vez)", conta(ctx, "PageView", "/ferramenta/") === 1, resumo(ctx));
  c = await chamadas(p);
  record(R, "Na /ferramenta/: um init, um PageView e um Lead, nessa ordem", JSON.stringify(c) === JSON.stringify(["init:" + PIXEL_ID, "track:PageView", "track:Lead"]), c.join(" · "));
  record(R, "Marca do cadastro apagada depois do disparo", (await p.evaluate(() => sessionStorage.getItem("acar_lead_pendente"))) === null, "removida");

  /* ---------- S. Repetição e acesso sem cadastro ---------- */
  const S = "S. Proteção";
  await p.reload({ waitUntil: "load" }); await esperar(1200);
  record(S, "Atualizar a /ferramenta/ não dispara outro Lead", conta(ctx, "Lead") === 1 && conta(ctx, "PageView", "/ferramenta/") === 2, resumo(ctx));
  await p.reload({ waitUntil: "load" }); await esperar(1200);
  record(S, "Segunda atualização: continua um único Lead", conta(ctx, "Lead") === 1, resumo(ctx));
  await p.goBack({ waitUntil: "load" }).catch(() => {}); await esperar(1200); await p.goForward({ waitUntil: "load" }).catch(() => {}); await esperar(1200);
  record(S, "Voltar e avançar no navegador não dispara outro Lead", conta(ctx, "Lead") === 1, resumo(ctx));
  await p.goto(BASE + "/", { waitUntil: "load" }); await esperar(600);
  const direto = p.waitForURL(/\/ferramenta\/$/, { timeout: 10000 }).then(() => true).catch(() => false);
  await p.click('.hero [data-cta="diagnostico"]');
  const voltou = await direto; await esperar(1200);
  record(S, "Quem já tem acesso volta pela landing direto à ferramenta: sem novo Lead", voltou && conta(ctx, "Lead") === 1, resumo(ctx));
  const aba2 = await novaPagina(ctx, "nova aba");
  await aba2.goto(BASE + "/ferramenta/", { waitUntil: "load" }); await esperar(1200);
  record(S, "Abrir a /ferramenta/ em outra aba (mesma sessão) não dispara Lead", conta(ctx, "Lead") === 1, resumo(ctx));
  // Mesmo envio_id reaparecendo (ex.: marca regravada por engano): bloqueado pela lista da aba
  await p.evaluate(() => { const l = JSON.parse(sessionStorage.getItem("acar_lead_disparados") || "[]"); sessionStorage.setItem("acar_lead_pendente", l[0] || ""); });
  await p.reload({ waitUntil: "load" }); await esperar(1200);
  record(S, "O mesmo cadastro nunca gera dois Leads (envio_id já disparado é ignorado)", conta(ctx, "Lead") === 1, resumo(ctx));
  record(S, "Em toda a jornada, nenhum evento duplicado por carregamento (1 PageView por página aberta)",
    conta(ctx, "PageView", "/") === ctx.docs["/"] && conta(ctx, "PageView", "/ferramenta/") === ctx.docs["/ferramenta/"] && ctx.scripts === ctx.docs["/"] + ctx.docs["/ferramenta/"],
    resumo(ctx) + ` · páginas carregadas ${JSON.stringify(ctx.docs)} · script ${ctx.scripts}x`);

  // Sem cadastro: marca forjada no navegador, sem sessão → servidor não entrega a página
  const ctx3 = await novoContexto(); const p3 = await novaPagina(ctx3, "sem cadastro");
  await p3.goto(BASE + "/", { waitUntil: "load" }); await esperar(500);
  await p3.evaluate(() => sessionStorage.setItem("acar_lead_pendente", "11111111-2222-4333-8444-555555555555"));
  await p3.goto(BASE + "/ferramenta/", { waitUntil: "load" }); await esperar(1500);
  record(S, "Abrir /ferramenta/ sem cadastro (mesmo com marca forjada) não dispara Lead: volta para a landing", conta(ctx3, "Lead") === 0 && new URL(p3.url()).pathname === "/", `página ${new URL(p3.url()).pathname} · ${resumo(ctx3)}`);
  const ctx4 = await novoContexto(); const p4 = await novaPagina(ctx4, "url direta");
  await p4.goto(BASE + "/ferramenta/pixel-lead.js", { waitUntil: "load" }); await esperar(300);
  record(S, "Arquivo do Lead também exige sessão (sem cadastro: redireciona)", new URL(p4.url()).pathname === "/" && conta(ctx4, "Lead") === 0, new URL(p4.url()).pathname + new URL(p4.url()).search);
  await ctx3.close(); await ctx4.close(); await ctx.close();

  /* ---------- U. Celular ---------- */
  const U = "U. Celular";
  const ctxM = await novoContexto({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1" });
  const m = await novaPagina(ctxM, "celular");
  await m.goto(BASE + "/", { waitUntil: "load" }); await esperar(1200);
  record(U, "PageView uma vez na landing no celular", conta(ctxM, "PageView", "/") === 1 && conta(ctxM, "Lead") === 0, resumo(ctxM));
  await m.tap('.hero [data-cta="diagnostico"]'); await m.waitForSelector("#cadastro[open]"); await esperar(500);
  record(U, "Tocar no botão e abrir o pop-up no celular não dispara Lead", conta(ctxM, "Lead") === 0, resumo(ctxM));
  await preencher(m, `pixel.celular.${Date.now()}@exemplo.com`, "(11) 98765-4403");
  const navM = m.waitForURL(/\/ferramenta\/$/, { timeout: 20000 }).then(() => true).catch(() => false);
  await m.tap(".cad__enviar"); const foiM = await navM; await esperar(1500);
  record(U, "Cadastro no celular: redireciona e envia um único Lead", foiM && conta(ctxM, "Lead") === 1 && conta(ctxM, "Lead", "/ferramenta/") === 1, resumo(ctxM));
  await m.reload({ waitUntil: "load" }); await esperar(1200);
  record(U, "Atualizar no celular não repete o Lead", conta(ctxM, "Lead") === 1, resumo(ctxM));
  await ctxM.close();

  record("U. Celular", "Sem erros de JavaScript nas páginas durante os testes", errosJs.length === 0, errosJs.slice(0, 3).join(" | ") || "nenhum");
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
