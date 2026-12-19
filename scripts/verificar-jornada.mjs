#!/usr/bin/env node
/* ============================================================================
   ACAR™ · Diagnóstico v2 · verificação da JORNADA LOCAL de ponta a ponta
   Uso:  npm install  &&  npm run verificar:jornada

   Roda o comando de teste local de verdade (o "dev:local" do package.json, só
   com pasta de banco e porta próprias) e percorre a jornada no Chrome real,
   acessando pelo IP da máquina na rede (como num celular): é por esse caminho
   que o cookie de acesso era descartado e a ferramenta não abria.

   Grupos:
     K. Regra do cookie (produção x teste local)
     L. Comando de teste local (dev:local)
     M. Jornada: botões → pop-up → cadastro → D1 → sessão → /ferramenta/ → diagnóstico
     N. Quem já tem acesso não se cadastra de novo; quem não tem volta ao pop-up
     O. Console e requisições sem erros
   Sai com código 1 se qualquer teste for reprovado.
   ========================================================================== */
import { execFileSync, spawn } from "node:child_process";
import { rmSync, existsSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER = path.join(ROOT, "node_modules", ".bin", "wrangler");
const PERSIST = path.join(ROOT, ".wrangler", "verificacao-jornada");
const PORT = 8789;
const ENV = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1", WRANGLER_HIDE_BANNER: "true" };

const results = [];
function record(grupo, nome, ok, detalhe = "") {
  results.push({ grupo, nome, ok: !!ok, detalhe });
  console.log(`${ok ? "APROVADO " : "REPROVADO"} | ${grupo} | ${nome}${detalhe ? " | " + String(detalhe).slice(0, 220) : ""}`);
}
if (!existsSync(WRANGLER)) { console.error("Dependências ausentes. Rode primeiro: npm install"); process.exit(2); }
const { chromium } = await import("playwright-core");
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
async function aguardar(cond, ms = 15000) { const fim = Date.now() + ms; while (Date.now() < fim) { if (await cond()) return true; await esperar(400); } return false; }

// IP da máquina na rede (o mesmo endereço que um celular usaria)
const IP = Object.values(networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal)?.address || null;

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

/* ---------- K. Regra do cookie ---------- */
const K = "K. Cookie";
const { cookieDeAcesso, cookieApagado, lerToken } = await import(pathToFileURL(path.join(ROOT, "src", "lib", "sessao.js")).href);
const req = (url, cookie) => new Request(url, { headers: cookie ? { Cookie: cookie } : {} });
const T = "A".repeat(43);
const prodHttps = cookieDeAcesso(T, {}, req("https://fabiosbrito.com/api/v2/lead"));
record(K, "Produção (HTTPS): cookie __Host-acar_acesso com HttpOnly, Secure e SameSite=Lax", prodHttps === `__Host-acar_acesso=${T}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`, prodHttps.replace(T, "<token>"));
const localHttpsLigado = cookieDeAcesso(T, { AMBIENTE_LOCAL: "true" }, req("https://exemplo.workers.dev/api/v2/lead"));
record(K, "HTTPS continua com a regra de produção mesmo se AMBIENTE_LOCAL estiver ligado", localHttpsLigado.startsWith("__Host-acar_acesso=") && localHttpsLigado.includes("Secure"), "Secure");
const semVar = cookieDeAcesso(T, {}, req("http://192.168.0.10:8787/api/v2/lead"));
record(K, "http:// sem AMBIENTE_LOCAL: regra de produção (nada muda no Worker publicado)", semVar.startsWith("__Host-acar_acesso=") && semVar.includes("Secure"), "Secure");
const outrosValores = ["TRUE", "1", "sim", ""].every((v) => cookieDeAcesso(T, { AMBIENTE_LOCAL: v }, req("http://localhost:8787/")).includes("Secure"));
record(K, "Só o valor exato \"true\" ativa o modo local", outrosValores, "TRUE, 1, sim e vazio: produção");
const local = cookieDeAcesso(T, { AMBIENTE_LOCAL: "true" }, req("http://192.168.0.10:8787/api/v2/lead"));
record(K, "Teste local por http://: cookie acar_acesso_local com HttpOnly e SameSite=Lax (sem Secure)", local === `acar_acesso_local=${T}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax`, local.replace(T, "<token>"));
record(K, "Apagar o cookie usa o mesmo nome e atributos", cookieApagado({ AMBIENTE_LOCAL: "true" }, req("http://localhost/")) === "acar_acesso_local=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax" &&
  cookieApagado({}, req("https://fabiosbrito.com/")) === "__Host-acar_acesso=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax", "ok");
record(K, "Em produção, o cookie local é ignorado (não serve como acesso)", lerToken(req("https://fabiosbrito.com/ferramenta/", `acar_acesso_local=${T}`), { AMBIENTE_LOCAL: "true" }) === null && lerToken(req("http://x/", `acar_acesso_local=${T}`), {}) === null, "sem acesso");
record(K, "No teste local, o cookie de produção também é ignorado (cada modo lê só o seu)", lerToken(req("http://localhost/", `__Host-acar_acesso=${T}`), { AMBIENTE_LOCAL: "true" }) === null && lerToken(req("http://localhost/", `acar_acesso_local=${T}`), { AMBIENTE_LOCAL: "true" }) === T, "ok");

/* ---------- L. Comando dev:local ---------- */
const L = "L. dev:local";
const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
const script = pkg.scripts["dev:local"] || "";
record(L, "Comando dev:local cria as tabelas e liga captação e modo local SÓ no teste local", /wrangler d1 migrations apply DB --local/.test(script) && /wrangler dev .*--var CAPTACAO_ATIVA:true/.test(script) && /--var AMBIENTE_LOCAL:true/.test(script), script);
const wr = readFileSync(path.join(ROOT, "wrangler.jsonc"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
record(L, "Configuração do Worker publicado não liga captação nem modo local", !/"vars"\s*:/.test(wr) && !/AMBIENTE_LOCAL|CAPTACAO_ATIVA/.test(wr), "wrangler.jsonc sem vars");
record(L, "npm run dev (sem :local) continua com a captação desligada", pkg.scripts.dev === "wrangler dev", pkg.scripts.dev);

// Executa o próprio dev:local (com banco e porta deste teste)
rmSync(PERSIST, { recursive: true, force: true });
const [cmdMig, cmdDev] = script.split("&&").map((s) => s.trim().split(/\s+/).slice(1));   // tira "wrangler"
try { execFileSync(WRANGLER, [...cmdMig, "--persist-to", PERSIST], { cwd: ROOT, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { /* conferido abaixo pelas tabelas */ }
const tabelas = d1("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").map((r) => r.name);
record(L, "Migrações aplicadas pelo dev:local (tabelas criadas)", ["acessos", "eventos", "leads", "resultados"].every((t) => tabelas.includes(t)), tabelas.filter((t) => !t.startsWith("_") && t !== "d1_migrations" && t !== "sqlite_sequence").join(", "));
let log = "";
const dev = spawn(WRANGLER, [...cmdDev, "--persist-to", PERSIST, "--port", String(PORT), "--ip", "0.0.0.0"], { cwd: ROOT, env: ENV, stdio: ["ignore", "pipe", "pipe"] });
dev.stdout.on("data", (d) => (log += d)); dev.stderr.on("data", (d) => (log += d));
let pronto = false;
for (let i = 0; i < 90 && !pronto; i++) { try { pronto = (await fetch(`http://127.0.0.1:${PORT}/robots.txt`)).ok; } catch (e) { /* aguardando */ } if (!pronto) await esperar(1000); }
record(L, "Worker local no ar com o comando dev:local", pronto, `porta ${PORT}`);

const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }) });
const problemas = [];   // console e requisições
async function contexto(base) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", locale: "pt-BR" });
  await ctx.route((u) => u.hostname !== new URL(base).hostname, (r) => r.abort());   // sem internet (Google Fonts)
  return ctx;
}
async function pagina(ctx, base, rotulo) {
  const p = await ctx.newPage();
  const host = new URL(base).host;
  p.on("pageerror", (e) => problemas.push(`${rotulo} · erro JS: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/net::ERR_FAILED|ERR_BLOCKED/.test(m.text())) problemas.push(`${rotulo} · console: ${m.text()}`); });
  p.on("response", (r) => { const u = new URL(r.url()); if (u.host === host && r.status() >= 400) problemas.push(`${rotulo} · HTTP ${r.status()} ${u.pathname}`); });
  p.on("requestfailed", (r) => { if (new URL(r.url()).host === host) problemas.push(`${rotulo} · falhou ${r.url()}`); });
  return p;
}

try {
  for (const [rotulo, host] of [["IP da máquina", IP], ["localhost", "localhost"]]) {
    if (!host) { console.log(`PULADO    | M. Jornada | sem IP de rede nesta máquina: acesso pelo IP não testado`); continue; }
    const BASE = `http://${host}:${PORT}`;
    const M = `M. Jornada (${rotulo})`, N = `N. Acesso (${rotulo})`;
    const ctx = await contexto(BASE);
    const p = await pagina(ctx, BASE, rotulo);
    const arquivos = new Map();
    p.on("response", (r) => { const u = new URL(r.url()); if (u.pathname.startsWith("/ferramenta/")) arquivos.set(u.pathname, r.status()); });
    await p.goto(BASE + "/", { waitUntil: "load" });
    await esperar(500);

    // Todos os botões de diagnóstico abrem o pop-up (sem sessão)
    const total = await p.locator('[data-cta="diagnostico"]').count();
    let abriram = 0;
    for (let i = 0; i < total; i++) {
      await p.evaluate((i) => document.querySelectorAll('[data-cta="diagnostico"]')[i].click(), i);
      if (await p.waitForSelector("#cadastro[open]", { timeout: 4000 }).then(() => true).catch(() => false)) abriram++;
      await p.keyboard.press("Escape"); await esperar(120);
    }
    record(M, `Os ${total} botões "Fazer diagnóstico" abrem o pop-up de cadastro`, total === 10 && abriram === total, `${abriram}/${total}`);

    // Cadastro pelo botão principal
    await p.click('.hero [data-cta="diagnostico"]');
    await p.waitForSelector("#cadastro[open]");
    const email = `jornada.${rotulo === "localhost" ? "localhost" : "ip"}.${Date.now()}@exemplo.com`;
    await p.fill("#cad-nome", "Jornada Local"); await p.fill("#cad-whatsapp", rotulo === "localhost" ? "(11) 98765-2222" : "(11) 98765-3333"); await p.fill("#cad-email", email); await p.check("#cad-consentimento");
    const respLead = p.waitForResponse((r) => r.url().endsWith("/api/v2/lead"));
    const nav = p.waitForURL(/\/ferramenta\/$/, { timeout: 20000 }).then(() => true).catch(() => false);
    await p.click(".cad__enviar");
    const rl = await respLead;
    const redirecionou = await nav;
    record(M, "Cadastro concluído (POST /api/v2/lead → 200)", rl.status() === 200, `HTTP ${rl.status()}`);
    const lead = d1(`SELECT id, whatsapp_e164 FROM leads WHERE email = ${q(email)}`)[0];
    record(M, "Cadastro registrado no D1", !!lead, lead ? `${lead.whatsapp_e164}` : "não encontrado");
    const acesso = lead ? d1(`SELECT count(*) AS n FROM acessos WHERE lead_id = ${q(lead.id)} AND revogado_em IS NULL AND expira_em > strftime('%Y-%m-%dT%H:%M:%fZ','now')`)[0].n : 0;
    record(M, "Sessão criada no D1 (acesso válido por 30 dias)", acesso >= 1, `${acesso} acesso(s)`);
    const ck = (await ctx.cookies()).find((c) => c.name === "acar_acesso_local");
    record(M, "Cookie de acesso aceito pelo navegador (HttpOnly, invisível ao JavaScript)", !!ck && ck.httpOnly && !(await p.evaluate(() => document.cookie)).includes("acar"), ck ? `${ck.name} · httpOnly ${ck.httpOnly}` : "descartado pelo navegador");
    record(M, "Redirecionamento automático para /ferramenta/", redirecionou, p.url());
    const sessao = await p.evaluate(async () => (await fetch("/api/v2/sessao")).json());
    record(M, "Sessão validada pelo servidor (GET /api/v2/sessao)", sessao.acesso === true, JSON.stringify(sessao));
    await esperar(600);
    record(M, "Arquivos da ferramenta carregados (página, motor e integração)", arquivos.get("/ferramenta/") === 200 && arquivos.get("/ferramenta/motor.js") === 200 && arquivos.get("/ferramenta/integracao.js") === 200,
      [...arquivos].map(([k, v]) => `${k} ${v}`).join(" · "));
    const tela = await p.evaluate(() => ({ titulo: document.title, h2: (document.querySelector(".hero h2") || {}).textContent || "", motor: typeof window.DC === "object" && typeof window.calc === "function" }));
    record(M, "Ferramenta completa aberta (tela inicial e motor de cálculo prontos)", tela.titulo === "Diagnóstico ACAR™ | BRT Agência" && tela.h2.includes("perdendo oportunidades") && tela.motor, tela.titulo);
    await p.click('.hero-cta [data-go="1"]'); await esperar(500);
    const etapa1 = (await p.textContent(".step-head")).replace(/\s+/g, " ");
    const inicio = lead ? await aguardar(() => d1(`SELECT count(*) AS n FROM eventos WHERE lead_id = ${q(lead.id)} AND tipo = 'inicio'`)[0].n === 1) : false;
    record(M, "Diagnóstico iniciado (primeira etapa aberta e início registrado no D1)", /Conte um pouco sobre o seu negócio/.test(etapa1) && inicio, etapa1.slice(0, 50));
    // Preenche e conclui pelos botões da própria ferramenta
    await p.fill('[data-bind="profile.nome"]', "Clínica Jornada"); await p.selectOption('[data-bind="profile.segmento"]', "estetica");
    await p.selectOption('[data-bind="profile.periodo"]', "30"); await p.fill('[data-bind="profile.atendentes"]', "2");
    await p.click('[data-nav="next"]'); await esperar(300);
    await p.fill('[data-bind="aq.leads"]', "300"); await p.fill('[data-bind="aq.investimento"]', "2000");
    for (let i = 0; i < 3; i++) { await p.click('[data-nav="next"]'); await esperar(300); }
    const respRes = p.waitForResponse((r) => r.url().endsWith("/api/v2/resultado"), { timeout: 15000 });
    await p.click('[data-nav="next"]');
    const devolutiva = await p.waitForSelector(".res-head", { timeout: 5000 }).then(() => true).catch(() => false);
    const rr = await respRes.catch(() => null);
    record(M, "Diagnóstico concluído: devolutiva exibida e resultado salvo no D1", devolutiva && rr && rr.status() === 200 && d1(`SELECT count(*) AS n FROM resultados WHERE lead_id = ${q(lead.id)}`)[0].n === 1,
      `devolutiva ${devolutiva} · resultado HTTP ${rr && rr.status()}`);

    // N. Quem já tem acesso vai direto; quem não tem volta ao pop-up
    await p.goto(BASE + "/", { waitUntil: "load" }); await esperar(600);
    let diretos = 0;
    for (let i = 0; i < total; i++) {
      await p.goto(BASE + "/", { waitUntil: "load" }); await esperar(300);
      const foi = p.waitForURL(/\/ferramenta\/$/, { timeout: 8000 }).then(() => true).catch(() => false);
      await p.evaluate((i) => document.querySelectorAll('[data-cta="diagnostico"]')[i].click(), i);
      if (await foi) diretos++;
    }
    record(N, `Com acesso válido, os ${total} botões levam direto à ferramenta, sem novo cadastro`, diretos === total && d1(`SELECT count(*) AS n FROM leads WHERE email = ${q(email)}`)[0].n === 1, `${diretos}/${total}`);
    record(N, "Ferramenta mantém o progresso ao voltar", (await p.evaluate(() => DC.state.maxStep)) === 6, "devolutiva disponível");
    const ctx2 = await contexto(BASE); const p2 = await pagina(ctx2, BASE, rotulo + " sem sessão");
    const r303 = await fetch(BASE + "/ferramenta/", { redirect: "manual" });
    record(N, "Sem sessão: /ferramenta/ responde 303 para /?cadastro=1", r303.status === 303 && r303.headers.get("location") === "/?cadastro=1", `${r303.status} → ${r303.headers.get("location")}`);
    for (const arq of ["/ferramenta/motor.js", "/ferramenta/integracao.js"]) {
      const r = await fetch(BASE + arq, { redirect: "manual" });
      record(N, `Sem sessão: ${arq} também bloqueado`, r.status === 303, `${r.status}`);
    }
    await p2.goto(BASE + "/ferramenta/");
    const popup = await p2.waitForSelector("#cadastro[open]", { timeout: 6000 }).then(() => true).catch(() => false);
    record(N, "Sem sessão no navegador: volta à landing com o pop-up aberto", popup && new URL(p2.url()).pathname === "/" && !p2.url().includes("cadastro=1"), p2.url());
    await ctx2.addCookies([{ name: "acar_acesso_local", value: "A".repeat(43), url: BASE, httpOnly: true }]);
    await p2.goto(BASE + "/ferramenta/");
    record(N, "Cookie inválido: acesso negado e cookie apagado", new URL(p2.url()).pathname === "/" && !(await ctx2.cookies()).some((c) => c.name === "acar_acesso_local"), p2.url());
    await ctx2.close(); await ctx.close();
  }

  const O = "O. Sem erros";
  record(O, "Nenhum erro de JavaScript, de console ou requisição com falha na jornada", problemas.length === 0, problemas.slice(0, 4).join(" | ") || "nenhum");
  const vazou = ["@exemplo.com", "Jornada Local", "98765-", "acar_acesso_local=A"].filter((s) => log.includes(s));
  record(O, "Logs do Worker sem dados pessoais nem token", vazou.length === 0, vazou.join(", ") || "limpos");
} catch (err) {
  record("Execução", "Testes executados até o fim", false, (err && err.message ? err.message : String(err)).split("\n")[0]);
} finally {
  await browser.close();
  await new Promise((r) => { dev.once("exit", r); dev.kill("SIGTERM"); setTimeout(r, 5000); });
}

const aprovados = results.filter((r) => r.ok).length, reprovados = results.length - aprovados;
console.log(`\nResumo: ${aprovados} aprovados · ${reprovados} reprovados · ${results.length} testes`);
setTimeout(() => process.exit(reprovados ? 1 : 0), 500);
