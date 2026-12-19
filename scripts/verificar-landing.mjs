#!/usr/bin/env node
/* ============================================================================
   ACAR™ · Diagnóstico v2 · verificação da Etapa 4 (landing + pop-up de cadastro)
   Uso:  npm install  &&  npm run verificar:landing

   Roda num navegador Chrome real (sem janela), contra o Worker local. Usa o
   Chrome instalado no computador; para apontar outro, defina CHROME_PATH.
   O Google é substituído por um Google FALSO em 127.0.0.1 (como na Etapa 3).

   Grupos:
     T. Preservação da landing (copy, estrutura e visual)
     U. Arquivos do pop-up servidos pelo Worker
     V. Pop-up: abertura, campos, acessibilidade e validações
     W. Captação desligada
     X. Cadastro, sessão, redirecionamento e planilha
     Y. Simulador financeiro independente do cadastro
     Z. Responsividade do pop-up
   Sai com código 1 se qualquer teste for reprovado.
   ========================================================================== */
import { execFileSync, spawn } from "node:child_process";
import { rmSync, existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createHash, generateKeyPairSync, randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER = path.join(ROOT, "node_modules", ".bin", "wrangler");
const PERSIST = path.join(ROOT, ".wrangler", "verificacao-landing");
const CAPTURAS = path.join(ROOT, ".wrangler", "capturas-landing");
const PORT = 8794;
const GPORT = 9124;
const BASE = `http://127.0.0.1:${PORT}`;
const GBASE = `http://127.0.0.1:${GPORT}`;
const ENV = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1", WRANGLER_HIDE_BANNER: "true" };
const HASH_APROVADO = "d98434c5279f0491d652b7270b2e9def3e4934cd856f817340e7d094ebdde847";
// Caminhos relativos: funcionam no Worker, com o arquivo aberto direto e numa subpasta.
const LINHA_CSS = '<link rel="stylesheet" href="cadastro.css">\n';
const LINHA_JS = '<script src="cadastro.js" defer></script>\n';

const results = [];
function record(grupo, nome, ok, detalhe = "") {
  results.push({ grupo, nome, ok: !!ok, detalhe });
  console.log(`${ok ? "APROVADO " : "REPROVADO"} | ${grupo} | ${nome}${detalhe ? " | " + detalhe : ""}`);
}
if (!existsSync(WRANGLER)) { console.error("Dependências ausentes. Rode primeiro: npm install"); process.exit(2); }
let chromium;
try { ({ chromium } = await import("playwright-core")); } catch (e) { console.error("playwright-core ausente. Rode: npm install"); process.exit(2); }
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
async function aguardar(cond, ms = 20000) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) { if (await cond()) return true; await esperar(400); }
  return false;
}

/* ============================== Google falso (mínimo) ============================== */
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" });
const G = { abas: new Map(), fora: false };
const corpo = (req) => new Promise((r) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => r(d)); });
const resp = (res, s, o) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
const google = createServer(async (req, res) => {
  const url = new URL(req.url, GBASE);
  const b = await corpo(req);
  if (G.fora) return resp(res, 503, { error: "UNAVAILABLE" });
  if (url.pathname === "/token") return resp(res, 200, { access_token: "tok-teste", expires_in: 3600 });
  const pre = "/v4/spreadsheets/planilha-landing";
  if (!url.pathname.startsWith(pre)) return resp(res, 404, {});
  const resto = url.pathname.slice(pre.length);
  if (resto === "") return resp(res, 200, { sheets: [...G.abas.keys()].map((title) => ({ properties: { title } })) });
  if (resto === ":batchUpdate") { for (const r of JSON.parse(b).requests) G.abas.set(r.addSheet.properties.title, []); return resp(res, 200, {}); }
  const bruto = resto.slice("/values/".length);
  const i = bruto.indexOf(":");
  const m = decodeURIComponent(i === -1 ? bruto : bruto.slice(0, i)).match(/^'(.+)'!(.+)$/);
  const linhas = G.abas.get(m[1]);
  if (req.method === "GET") return resp(res, 200, { values: m[2] === "1:1" ? linhas.slice(0, 1) : linhas.slice(1).map((l) => [l[0]]) });
  const v = JSON.parse(b).values;
  if (req.method === "PUT") { if (linhas.length) linhas[0] = v[0]; else linhas.push(...v); return resp(res, 200, {}); }
  linhas.push(...v);
  return resp(res, 200, { updates: { updatedRows: v.length } });
});
await new Promise((r) => google.listen(GPORT, "127.0.0.1", r));
const linhasAba = (n) => (G.abas.get(n) || []).slice(1);

/* ============================== Worker e banco locais ============================== */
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
let dev = null, log = "";
async function iniciar(vars) {
  mkdirSync(PERSIST, { recursive: true });
  const arq = path.join(PERSIST, "teste.env");
  writeFileSync(arq, Object.entries(vars).map(([k, v]) => `${k}="${String(v).replace(/\n/g, "\\n")}"`).join("\n") + "\n");
  dev = spawn(WRANGLER, ["dev", "--port", String(PORT), "--ip", "127.0.0.1", "--persist-to", PERSIST, "--env-file", arq],
    { cwd: ROOT, env: ENV, stdio: ["ignore", "pipe", "pipe"] });
  dev.stdout.on("data", (d) => (log += d)); dev.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 90; i++) { try { if ((await fetch(BASE + "/robots.txt")).ok) return true; } catch (e) { /* aguardando */ } await esperar(1000); }
  return false;
}
async function parar() {
  if (!dev) return;
  const p = dev; dev = null;
  await new Promise((r) => { p.once("exit", r); p.kill("SIGTERM"); setTimeout(r, 5000); });
}

/* ============================== Navegador ============================== */
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }) });
/* A página /ferramenta/ só será criada na Etapa 5. Nos testes, cada navegação para
   ela é repassada ao Worker REAL (com o cookie do navegador) e a resposta é anotada:
     303 → acesso NEGADO (o navegador segue o redirecionamento para /?cadastro=1);
     outra → acesso LIBERADO; como a página ainda não existe, o Worker responde 404 e
             o navegador exibe uma página provisória só do teste, para o fluxo seguir. */
const FERR = [];
async function novaPagina(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", locale: "pt-BR", ...opts });
  await ctx.route((u) => u.pathname === "/ferramenta/" || u.pathname === "/ferramenta", async (route) => {
    const r = await route.fetch({ maxRedirects: 0 });
    FERR.push(r.status());
    if (r.status() === 303) return route.fulfill({ response: r });
    return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>teste</title><p id=\"ferramenta-teste\">acesso liberado</p>" });
  });
  const page = await ctx.newPage();
  const erros = [];
  page.on("pageerror", (e) => erros.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/fonts\.(googleapis|gstatic)|ERR_|Failed to load resource/.test(m.text())) erros.push(m.text()); });
  return { ctx, page, erros };
}
// O Google Fonts é bloqueado nos testes (sem internet); a página usa as fontes de reserva.
async function bloquearExternos(page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
}
const dialogAberto = (page) => page.evaluate(() => !!(document.getElementById("cadastro") && document.getElementById("cadastro").open));
async function preencher(page, d) {
  await page.fill("#cad-nome", d.nome ?? "");
  if (d.pais) await page.selectOption("#cad-pais", d.pais);
  await page.fill("#cad-whatsapp", d.whatsapp ?? "");
  await page.fill("#cad-email", d.email ?? "");
  if (d.consentimento) await page.check("#cad-consentimento"); else await page.uncheck("#cad-consentimento");
}
async function abrirPeloHero(page) {
  await page.click('.hero [data-cta="diagnostico"]');
  await page.waitForSelector("#cadastro[open]", { timeout: 5000 });
}
const textoErro = (page, id) => page.textContent(`#cad-${id}-erro`);

/* ============================== Execução ============================== */
rmSync(PERSIST, { recursive: true, force: true });
rmSync(CAPTURAS, { recursive: true, force: true });
mkdirSync(CAPTURAS, { recursive: true });
execFileSync(WRANGLER, ["d1", "migrations", "apply", "DB", "--local", "--persist-to", PERSIST], { cwd: ROOT, env: ENV, stdio: ["ignore", "pipe", "pipe"] });

const ORIGINAL_PATH = path.join(ROOT, "public", "index.html");
const atual = readFileSync(ORIGINAL_PATH, "utf8");

try {
  /* ---------- T. Preservação da landing (estático) ---------- */
  const T = "T. Preservação";
  // Mudanças aprovadas sobre a landing: as 2 linhas do pop-up (Etapa 4) e o bloco de
  // tipografia no fim da folha de estilo (ajuste de legibilidade de 18/12/2026).
  const mBloco = atual.match(/\n\/\* =+\n   AJUSTE DE TIPOGRAFIA E LEGIBILIDADE[\s\S]*?(?=<\/style>)/);
  const BLOCO_TIPO = mBloco ? mBloco[0] : "";
  // Código-base oficial do Meta Pixel (18/12/2026), inserido antes do cadastro.css no <head>.
  const BLOCO_PIXEL = (atual.match(/<!-- Meta Pixel Code -->[\s\S]*?<!-- End Meta Pixel Code -->\n/) || [""])[0];
  const semLinhas = atual.replace(LINHA_CSS, "").replace(LINHA_JS, "").replace(BLOCO_TIPO, "").replace(BLOCO_PIXEL, "");
  const hashSem = createHash("sha256").update(semLinhas, "utf8").digest("hex");
  record(T, "Sem as 2 linhas do pop-up, o bloco de tipografia e o código do Meta Pixel, o index.html é byte a byte a versão aprovada", !!BLOCO_TIPO && hashSem === HASH_APROVADO, hashSem.slice(0, 16));
  record(T, "Mudanças no index.html: só as 2 linhas do pop-up, o bloco de tipografia e o código do Meta Pixel no <head>",
    !!BLOCO_PIXEL && atual.length - semLinhas.length === LINHA_CSS.length + LINHA_JS.length + BLOCO_TIPO.length + BLOCO_PIXEL.length && atual.includes(BLOCO_PIXEL + LINHA_CSS + "</head>") && atual.includes(LINHA_JS + "</body>") && atual.includes(BLOCO_TIPO + "</style>"),
    `+${atual.length - semLinhas.length} bytes`);
  const declaracoes = [...BLOCO_TIPO.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([a-z-]+)\s*:\s*[^;{}]+[;}]/g)].map((m) => m[1]);
  const foraTipo = [...new Set(declaracoes)].filter((x) => !["font-size", "line-height", "text-wrap", "max-width"].includes(x));
  record(T, "Bloco de tipografia só mexe em tamanho, entrelinha, quebra de linha e largura de texto", declaracoes.length > 0 && foraTipo.length === 0, foraTipo.length ? "fora do escopo: " + foraTipo.join(", ") : [...new Set(declaracoes)].join(", "));
  const css = readFileSync(path.join(ROOT, "public", "cadastro.css"), "utf8");
  const seletores = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@keyframes[^{]+\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, "")
    .match(/(^|})\s*([^{}@]+)\{/g).map((s) => s.replace(/^}?\s*/, "").replace(/\{$/, "").trim())
    .flatMap((s) => s.split(",").map((x) => x.trim())).filter(Boolean);
  const fora = seletores.filter((s) => !/^(\.cad(__|\[|::|\s|$)|html\.cad-aberto(\s|$))/.test(s));
  record(T, "cadastro.css só estiliza o pop-up (nenhuma regra atinge a landing)", fora.length === 0, fora.length ? fora.join(" ; ") : `${seletores.length} seletores, todos .cad`);
  const js = readFileSync(path.join(ROOT, "public", "cadastro.js"), "utf8");
  const urls = [...js.matchAll(/https?:\/\/[^\s"')]+/g)].map((m) => m[0]);
  record(T, "cadastro.js não chama nenhum endereço externo (só /api/v2/ do próprio site)", urls.length === 0 && /"\/api\/v2\/lead"/.test(js) && /"\/api\/v2\/sessao"/.test(js), urls.join(", ") || "nenhum");
  // Única exceção de armazenamento (Meta Pixel, 18/12/2026): a marca do cadastro concluído na aba,
  // com o envio_id (UUID aleatório). Nenhum dado pessoal, cookie ou localStorage.
  const usosStorage = js.match(/sessionStorage[^;]*;/g) || [];
  record(T, "cadastro.js não contém segredos nem lê cookies; só guarda na aba o envio_id do cadastro concluído (Meta Pixel)",
    !/document\.cookie|localStorage|PRIVATE KEY|GOOGLE_/.test(js) && usosStorage.length === 1 && usosStorage[0] === 'sessionStorage.setItem("acar_lead_pendente", ultimoEnvio.id);', usosStorage.join(" ") || "nenhum");

  /* ---------- U, V e W: captação desligada ---------- */
  record("U. Arquivos", "Worker inicia com a captação DESLIGADA", await iniciar({ CAPTACAO_ATIVA: "false" }));
  const U = "U. Arquivos";
  for (const [arq, tipo] of [["/cadastro.js", "javascript"], ["/cadastro.css", "text/css"]]) {
    const r = await fetch(BASE + arq);
    const corpoArq = await r.text();
    record(U, `${arq} servido com o tipo certo e cabeçalhos de segurança`,
      r.status === 200 && (r.headers.get("content-type") || "").includes(tipo) && r.headers.get("x-content-type-options") === "nosniff" && corpoArq === readFileSync(path.join(ROOT, "public", arq.slice(1)), "utf8"),
      `${r.status} ${r.headers.get("content-type")}`);
  }
  const land = await fetch(BASE + "/");
  record(U, "Landing servida idêntica ao public/index.html", Buffer.from(await land.arrayBuffer()).equals(readFileSync(ORIGINAL_PATH)), String(land.status));

  // Comparação visual: mesma página com o index.html ORIGINAL aprovado x o atual
  const T2 = "T. Preservação";
  const original = semLinhas;
  async function estilos(html) {
    const { ctx, page } = await novaPagina();
    await bloquearExternos(page);
    if (html) await page.route(BASE + "/", (r) => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html }));
    await page.goto(BASE + "/", { waitUntil: "load" });
    await page.evaluate(() => document.querySelectorAll(".reveal").forEach((e) => e.classList.add("is-visible")));
    await esperar(800);
    const r = await page.evaluate(() => {
      const props = ["font-family", "font-size", "font-weight", "line-height", "color", "background-color", "background-image", "margin-top", "margin-bottom", "padding-top", "padding-left", "border-top-color", "border-radius", "display", "text-transform", "letter-spacing"];
      const els = [...document.querySelectorAll("body *")].filter((e) => !e.closest("#cadastro") && !e.closest("#hx-scene") && !e.closest(".proof-panel") && e.tagName !== "SCRIPT" && e.tagName !== "LINK");
      const assinatura = els.map((e) => { const s = getComputedStyle(e); return e.tagName + "|" + props.map((p) => s.getPropertyValue(p)).join("|"); });
      const texto = document.querySelector("main").innerText;
      return { n: els.length, assinatura, texto, altura: document.documentElement.scrollHeight, ctas: document.querySelectorAll('[data-cta="diagnostico"]').length,
        secoes: [...document.querySelectorAll("main > section")].map((s) => s.id) };
    });
    await page.screenshot({ path: path.join(CAPTURAS, html ? "landing-original-1440.png" : "landing-atual-1440.png") });
    await ctx.close();
    return r;
  }
  const eo = await estilos(original);
  const ea = await estilos(null);
  // Por propriedade: tamanho de fonte e entrelinha podem mudar (ajuste de tipografia); o resto, não.
  const props = ["font-family", "font-size", "font-weight", "line-height", "color", "background-color", "background-image", "margin-top", "margin-bottom", "padding-top", "padding-left", "border-top-color", "border-radius", "display", "text-transform", "letter-spacing"];
  const mudou = {};
  eo.assinatura.forEach((s, i) => { const a = s.split("|"), b = (ea.assinatura[i] || "").split("|"); props.forEach((p, k) => {
    if (a[k + 1] === b[k + 1]) return;
    // letter-spacing é definido em "em" na folha original: o valor em px acompanha o tamanho da fonte.
    // Só conta como mudança se a proporção letter-spacing / font-size mudou.
    if (p === "letter-spacing") { const r = (x) => (parseFloat(x[k + 1]) || 0) / parseFloat(x[props.indexOf("font-size") + 1]); if (Math.abs(r(a) - r(b)) < 0.0005) { mudou["letter-spacing (proporcional à fonte)"] = (mudou["letter-spacing (proporcional à fonte)"] || 0) + 1; return; } }
    mudou[p] = (mudou[p] || 0) + 1; }); });
  const difs = Object.entries(mudou).filter(([p]) => !["font-size", "line-height", "letter-spacing (proporcional à fonte)"].includes(p)).reduce((t, [, n]) => t + n, 0);
  record(T2, "Copy idêntica: todo o texto visível da página igual ao da versão aprovada", eo.texto === ea.texto, `${eo.texto.length} caracteres`);
  record(T2, "Mesmas seções, na mesma ordem", JSON.stringify(eo.secoes) === JSON.stringify(ea.secoes), `${ea.secoes.length} seções: ${ea.secoes.join(", ")}`);
  record(T2, "Mesmos 10 botões de diagnóstico", eo.ctas === ea.ctas && ea.ctas === 10, `${ea.ctas}`);
  record(T2, "Visual preservado: cores, fontes, pesos, espaçamentos e componentes iguais ao original (só tamanho e entrelinha ajustados)",
    eo.n === ea.n && difs === 0, `${ea.n} elementos · mudanças: ${Object.entries(mudou).map(([p, n]) => p + " " + n).join(", ") || "nenhuma"}`);
  record(T2, "Página não ficou mais alta (títulos ocupam menos espaço)", ea.altura <= eo.altura, `${eo.altura}px → ${ea.altura}px`);

  // V. Pop-up
  const V = "V. Pop-up";
  {
    const { ctx, page, erros } = await novaPagina();
    await bloquearExternos(page);
    const pedidos = [];
    page.on("request", (r) => { if (r.url().includes("/api/")) pedidos.push(r.method() + " " + new URL(r.url()).pathname); });
    await page.goto(BASE + "/", { waitUntil: "load" });
    await esperar(500);
    record(V, "Ao carregar, verifica o acesso (GET /api/v2/sessao) e nada mais", pedidos.length === 1 && pedidos[0] === "GET /api/v2/sessao", pedidos.join(", "));
    record(V, "Pop-up fechado ao carregar a página", !(await dialogAberto(page)), "fechado");
    const total = await page.locator('[data-cta="diagnostico"]').count();
    let abriram = 0, toast = 0;
    for (let i = 0; i < total; i++) {
      await page.evaluate((i) => document.querySelectorAll('[data-cta="diagnostico"]')[i].click(), i);
      await page.waitForSelector("#cadastro[open]", { timeout: 4000 }).then(() => abriram++).catch(() => {});
      if (await page.evaluate(() => document.getElementById("toast").classList.contains("is-visible"))) toast++;
      await page.keyboard.press("Escape");
      await esperar(150);
    }
    record(V, "Os 10 botões de diagnóstico abrem o pop-up", abriram === total && total === 10, `${abriram}/${total}`);
    record(V, "O aviso antigo (\"ainda será conectado\") não aparece mais", toast === 0, `aparições: ${toast}`);
    await abrirPeloHero(page);
    const info = await page.evaluate(() => {
      const d = document.getElementById("cadastro");
      const lab = (id) => { const l = document.querySelector(`label[for="${id}"]`); return l ? l.textContent.trim() : ""; };
      const b = d.querySelector('button[type="submit"]');
      return {
        foco: document.activeElement && document.activeElement.id,
        titulo: d.querySelector("#cad-titulo").textContent, modal: d.matches(":modal"),
        nome: lab("cad-nome"), wa: lab("cad-whatsapp"), email: lab("cad-email"), pais: document.getElementById("cad-pais").value,
        nPaises: document.querySelectorAll("#cad-pais option").length, aceite: document.getElementById("cad-consentimento").checked,
        botaoTexto: b.textContent.trim(), botaoHtml: b.innerHTML, botaoClasse: b.className,
        armadilhaVisivel: document.querySelector(".cad__armadilha").getBoundingClientRect().left > -1000,
        rolagemTravada: getComputedStyle(document.documentElement).overflow === "hidden"
      };
    });
    record(V, "Abre como janela modal, com título e foco no campo Nome", info.modal && info.foco === "cad-nome", `${info.titulo} · foco: ${info.foco}`);
    record(V, "Campos com rótulo: Nome, WhatsApp, E-mail e consentimento", info.nome === "Nome e sobrenome" && info.wa === "WhatsApp" && info.email === "E-mail", `${info.nome} | ${info.wa} | ${info.email}`);
    record(V, "WhatsApp com Brasil pré-selecionado e todos os 245 países (12 destacados no topo)", info.pais === "BR" && info.nPaises === 245, `${info.pais} · ${info.nPaises} opções`);
    record(V, "Consentimento desmarcado por padrão", info.aceite === false, String(info.aceite));
    record(V, "Botão de envio no padrão da landing, só texto (sem setas, símbolos ou ícones)",
      /btn btn--gold btn--lg/.test(info.botaoClasse) && !/<svg|<img|<i[ >]/.test(info.botaoHtml) && /^[\p{L} ]+$/u.test(info.botaoTexto), info.botaoTexto);
    record(V, "Campo contra robôs fora da tela; rolagem da página travada com o pop-up aberto", !info.armadilhaVisivel && info.rolagemTravada, "ok");
    await page.keyboard.press("Escape");
    record(V, "Tecla Esc fecha o pop-up", !(await dialogAberto(page)), "fechado");
    await abrirPeloHero(page);
    await page.click(".cad__fechar");
    record(V, "Botão Fechar fecha o pop-up", !(await dialogAberto(page)), "fechado");
    await abrirPeloHero(page);
    await page.mouse.click(10, 10);
    record(V, "Clique fora do painel fecha o pop-up", !(await dialogAberto(page)), "fechado");
    await esperar(150);
    record(V, "Rolagem da página liberada ao fechar", await page.evaluate(() => getComputedStyle(document.documentElement).overflow !== "hidden"), "ok");

    // Validações no navegador (nada é enviado)
    await abrirPeloHero(page);
    const antes = pedidos.length;
    await page.click(".cad__enviar");
    const e1 = { nome: await textoErro(page, "nome"), wa: await textoErro(page, "whatsapp"), email: await textoErro(page, "email"), ac: await textoErro(page, "consentimento") };
    record(V, "Envio vazio: mensagem em cada campo e nada enviado ao servidor",
      e1.nome === "Informe seu nome." && e1.wa === "Informe seu WhatsApp." && e1.email === "Informe seu e-mail." && e1.ac === "É necessário aceitar para continuar." && pedidos.length === antes,
      `${e1.nome} | ${e1.wa} | ${e1.email} | ${e1.ac}`);
    record(V, "Foco vai para o primeiro campo com erro", (await page.evaluate(() => document.activeElement.id)) === "cad-nome", "cad-nome");
    record(V, "Campos com erro marcados para leitores de tela (aria-invalid)", (await page.getAttribute("#cad-nome", "aria-invalid")) === "true", "ok");
    await preencher(page, { nome: "Ana", whatsapp: "11 9abc", email: "ana@", consentimento: true });
    await page.click(".cad__enviar");
    const e2 = { nome: await textoErro(page, "nome"), wa: await textoErro(page, "whatsapp"), email: await textoErro(page, "email") };
    record(V, "Nome sem sobrenome, WhatsApp com letras e e-mail incompleto são apontados",
      e2.nome === "Informe nome e sobrenome." && e2.wa === "Use apenas números no WhatsApp." && e2.email === "Informe um e-mail válido." && pedidos.length === antes,
      `${e2.nome} | ${e2.wa} | ${e2.email}`);
    await page.fill("#cad-nome", "Ana Souza");
    record(V, "Mensagem some ao corrigir o campo", (await textoErro(page, "nome")) === "", "ok");
    record(V, "Sem erros de JavaScript na página", erros.length === 0, erros.join(" | ").slice(0, 200) || "nenhum");
    await ctx.close();
  }

  // W. Captação desligada: o pop-up informa e nada é gravado
  const W = "W. Captação desligada";
  {
    const { ctx, page } = await novaPagina();
    await bloquearExternos(page);
    await page.goto(BASE + "/", { waitUntil: "load" });
    await abrirPeloHero(page);
    await preencher(page, { nome: "Ana Souza", whatsapp: "(11) 98123-4567", email: "ana@exemplo.com", consentimento: true });
    const respP = page.waitForResponse((r) => r.url().endsWith("/api/v2/lead"));
    await page.click(".cad__enviar");
    const r = await respP;
    await page.waitForFunction(() => document.querySelector(".cad__status").textContent.length > 0);
    record(W, "API responde 503 (captacao_desativada) e o pop-up avisa que o cadastro não está disponível",
      r.status() === 503 && (await page.textContent(".cad__status")) === "O cadastro ainda não está disponível. Tente novamente mais tarde.", `${r.status()} · ${await page.textContent(".cad__status")}`);
    record(W, "Visitante continua na landing, com o pop-up aberto e os dados preenchidos", new URL(page.url()).pathname === "/" && (await dialogAberto(page)) && (await page.inputValue("#cad-email")) === "ana@exemplo.com", page.url());
    record(W, "Nenhum cookie de acesso criado", (await ctx.cookies()).length === 0, `${(await ctx.cookies()).length} cookies`);
    record(W, "Nada gravado no D1", d1("SELECT count(*) AS n FROM leads")[0].n === 0, "leads: 0");
    record(W, "Botão volta ao normal para nova tentativa", (await page.textContent(".cad__enviar")).trim() === "Acessar o diagnóstico" && !(await page.isDisabled(".cad__enviar")), "ok");
    await ctx.close();
  }
  await parar();

  /* ---------- X. Captação ligada (somente no ambiente local de teste) ---------- */
  const X = "X. Cadastro";
  record(X, "Worker inicia com a captação ligada SÓ neste teste local e o Google falso", await iniciar({
    CAPTACAO_ATIVA: "true", GOOGLE_SERVICE_ACCOUNT_EMAIL: "acar-teste@projeto-teste.iam.gserviceaccount.com",
    GOOGLE_PRIVATE_KEY: PEM, GOOGLE_SHEET_ID: "planilha-landing", GOOGLE_ENDPOINT_TESTE: GBASE
  }));
  const A = { ctx: null, page: null };
  {
    const { ctx, page, erros } = await novaPagina();
    A.ctx = ctx; A.page = page;
    await bloquearExternos(page);
    const enviados = [];
    page.on("request", (r) => { if (r.url().endsWith("/api/v2/lead")) enviados.push(JSON.parse(r.postData() || "{}")); });
    await page.goto(BASE + "/?utm_source=instagram&utm_medium=stories&utm_campaign=acar-teste", { waitUntil: "load" });
    await abrirPeloHero(page);
    // Servidor: número inválido e número 0800 (passam pelo navegador, o servidor recusa)
    await preencher(page, { nome: "Bruna Lima", whatsapp: "11 1234", email: "bruna@exemplo.com", consentimento: true });
    await page.click(".cad__enviar");
    await page.waitForFunction(() => document.getElementById("cad-whatsapp-erro").textContent.length > 0, null, { timeout: 15000 });
    record(X, "Número inválido: o servidor recusa (422) e a mensagem aparece no campo WhatsApp",
      (await textoErro(page, "whatsapp")) === "Confira o número do WhatsApp, com DDD ou código de área.", await textoErro(page, "whatsapp"));
    await page.fill("#cad-whatsapp", "0800 702 7979");
    await page.click(".cad__enviar");
    await page.waitForFunction(() => document.getElementById("cad-whatsapp-erro").textContent === "Este número não pode ser usado como WhatsApp.", null, { timeout: 15000 }).catch(() => {});
    record(X, "Número 0800: recusado pelo servidor com a mensagem certa", (await textoErro(page, "whatsapp")) === "Este número não pode ser usado como WhatsApp.", await textoErro(page, "whatsapp"));
    record(X, "Nada gravado nas tentativas recusadas", d1("SELECT count(*) AS n FROM leads")[0].n === 0, "leads: 0");

    // Cadastro válido (Portugal), com duplo clique
    await preencher(page, { nome: "Bruna Lima", pais: "PT", whatsapp: "912 345 678", email: "Bruna@Exemplo.com", consentimento: true });
    const t0 = Date.now();
    const nav = page.waitForURL(/\/ferramenta\/$/, { timeout: 20000 });
    await page.dblclick(".cad__enviar");
    const rotuloEnviando = (await page.textContent(".cad__enviar")).trim();
    await nav;
    const corpoEnv = enviados[enviados.length - 1] || {};
    record(X, "Durante o envio, o botão mostra \"Enviando...\" e fica bloqueado", rotuloEnviando === "Enviando...", rotuloEnviando);
    record(X, "Após o cadastro, o visitante é levado para /ferramenta/", new URL(page.url()).pathname === "/ferramenta/", `${page.url()} em ${Date.now() - t0} ms`);
    const st = FERR[FERR.length - 1];
    record(X, "O servidor liberou o acesso (não devolveu para /?cadastro=1)", !page.url().includes("cadastro=1") && st !== 303,
      `resposta do Worker: HTTP ${st}${st === 404 ? " (acesso liberado; a página da ferramenta só existe a partir da Etapa 5)" : ""}`);
    record(X, "Dados enviados: campos, envio_id UUID v4, tempo ≥ 3 s, origem e UTMs",
      corpoEnv.nome === "Bruna Lima" && corpoEnv.whatsapp_pais === "PT" && corpoEnv.consentimento === true && /^[0-9a-f-]{36}$/.test(corpoEnv.envio_id || "") &&
      corpoEnv.t >= 3000 && corpoEnv.website === "" && corpoEnv.cta_origem === "hero" && corpoEnv.pagina_origem === "/" &&
      corpoEnv.utm_source === "instagram" && corpoEnv.utm_medium === "stories" && corpoEnv.utm_campaign === "acar-teste",
      `t=${corpoEnv.t} · cta=${corpoEnv.cta_origem} · utm=${corpoEnv.utm_source}/${corpoEnv.utm_medium}/${corpoEnv.utm_campaign}`);
    const envios = new Set(enviados.slice(-3).map((e) => e.envio_id));
    const leads = d1("SELECT * FROM leads");
    record(X, "Clique duplo não duplica o cadastro (1 lead no D1)", leads.length === 1, `leads: ${leads.length} · envios distintos: ${envios.size}`);
    const L = leads[0] || {};
    record(X, "D1: nome, e-mail em minúsculas, WhatsApp em E.164 e país do número",
      L.nome === "Bruna Lima" && L.email === "bruna@exemplo.com" && L.whatsapp_e164 === "+351912345678" && L.whatsapp_pais === "PT", `${L.email} ${L.whatsapp_e164} ${L.whatsapp_pais}`);
    record(X, "D1: consentimento, origem e UTMs gravados", !!L.consentimento_em && L.cta_origem === "hero" && L.utm_source === "instagram" && L.utm_campaign === "acar-teste", `${L.consentimento_versao} · ${L.cta_origem}`);
    record(X, "D1: evento \"cadastro\" e 1 acesso (sessão) criados",
      d1(`SELECT count(*) AS n FROM eventos WHERE lead_id = '${L.id}' AND tipo = 'cadastro'`)[0].n === 1 && d1(`SELECT count(*) AS n FROM acessos WHERE lead_id = '${L.id}'`)[0].n >= 1, "ok");
    const ck = (await ctx.cookies()).find((c) => c.name === "__Host-acar_acesso");
    record(X, "Cookie de acesso seguro: HttpOnly, Secure, SameSite=Lax, válido por 30 dias",
      !!ck && ck.httpOnly && ck.secure && ck.sameSite === "Lax" && ck.path === "/" && Math.abs(ck.expires - (Date.now() / 1000 + 2592000)) < 120,
      ck ? `httpOnly ${ck.httpOnly} · secure ${ck.secure} · ${ck.sameSite} · ${Math.round((ck.expires - Date.now() / 1000) / 86400)} dias` : "ausente");
    record(X, "Token invisível para o JavaScript da página e fora da URL",
      !(await page.evaluate(() => document.cookie)).includes("acar") && !page.url().includes(ck ? ck.value : "x"), "document.cookie sem o token");
    const ok = await aguardar(() => linhasAba("Cadastros").length === 1, 20000);
    const linha = linhasAba("Cadastros")[0] || [];
    record(X, "Google Sheets (falso): cadastro copiado para a aba Cadastros", ok && linha[0] === L.id && linha[4] === "bruna@exemplo.com" && linha[5] === "+351912345678", `linhas: ${linhasAba("Cadastros").length}`);
    record(X, "Google Sheets (falso): evento copiado para a aba Eventos", linhasAba("Eventos").some((l) => l[3] === L.id && l[4] === "cadastro"), `linhas: ${linhasAba("Eventos").length}`);
    record(X, "D1 marca o cadastro como copiado para a planilha", !!d1(`SELECT sheets_copiado_em FROM leads WHERE id = '${L.id}'`)[0].sheets_copiado_em, "ok");

    // Volta à landing com acesso válido: não preenche de novo
    await page.goto(BASE + "/", { waitUntil: "load" });
    await esperar(600);
    const nav2 = page.waitForURL(/\/ferramenta\/$/, { timeout: 10000 }).then(() => true).catch(() => false);
    await page.click('#diagnostico [data-cta="diagnostico"]');
    const foi = await nav2;
    record(X, "Com acesso válido, o botão leva direto à /ferramenta/ sem abrir o pop-up", foi && (await page.evaluate(() => !!document.getElementById("ferramenta-teste"))) && FERR[FERR.length - 1] !== 303, page.url());
    record(X, "Nenhum novo cadastro ao voltar", d1("SELECT count(*) AS n FROM leads")[0].n === 1, "leads: 1");
    await page.goto(BASE + "/ferramenta/");
    const st2 = FERR[FERR.length - 1];
    record(X, "Acesso direto à /ferramenta/ com sessão: liberado (sem redirecionar)", new URL(page.url()).pathname === "/ferramenta/" && st2 !== 303, `resposta do Worker: HTTP ${st2}`);
    record(X, "Sem erros de JavaScript", erros.length === 0, erros.join(" | ").slice(0, 200) || "nenhum");
  }

  // Outro navegador, sem cookie: /ferramenta/ devolve para a landing com o pop-up aberto
  {
    const { ctx, page } = await novaPagina();
    await bloquearExternos(page);
    await page.goto(BASE + "/ferramenta/?utm_source=x", { waitUntil: "load" });
    await page.waitForSelector("#cadastro[open]", { timeout: 6000 }).catch(() => {});
    record(X, "Sem sessão, /ferramenta/ é negada (303) e leva à landing com o pop-up aberto", FERR[FERR.length - 1] === 303 && new URL(page.url()).pathname === "/" && (await dialogAberto(page)), page.url());
    record(X, "O parâmetro cadastro=1 é removido do endereço", !page.url().includes("cadastro=1"), page.url());

    // Mesma pessoa (mesmo e-mail e WhatsApp, digitados de outro jeito): retorno, sem novo lead
    const enviados = [];
    page.on("request", (r) => { if (r.url().endsWith("/api/v2/lead")) enviados.push(JSON.parse(r.postData() || "{}")); });
    await preencher(page, { nome: "Bruna Lima", whatsapp: "+351 912 345 678", email: "bruna@exemplo.com", consentimento: true });
    const nav3 = page.waitForURL(/\/ferramenta\/$/, { timeout: 20000 }).then(() => true).catch(() => false);
    await page.click(".cad__enviar");
    record(X, "Mesma pessoa em outro navegador: acesso liberado sem criar outro cadastro",
      (await nav3) && d1("SELECT count(*) AS n FROM leads")[0].n === 1 && d1("SELECT count(*) AS n FROM eventos WHERE tipo = 'retorno'")[0].n === 1, "leads: 1 · retorno: 1");
    record(X, "Origem registrada como acesso à ferramenta", (enviados[0] || {}).cta_origem === "acesso-ferramenta", (enviados[0] || {}).cta_origem);
    await ctx.close();
  }

  // Google fora do ar: o cadastro continua funcionando
  {
    G.fora = true;
    const { ctx, page } = await novaPagina();
    await bloquearExternos(page);
    await page.goto(BASE + "/", { waitUntil: "load" });
    await page.click('.method__cta [data-cta="diagnostico"]');
    await page.waitForSelector("#cadastro[open]");
    await preencher(page, { nome: "Carla Dias", whatsapp: "21 99876-5432", email: "carla@exemplo.com", consentimento: true });
    const nav4 = page.waitForURL(/\/ferramenta\/$/, { timeout: 20000 }).then(() => true).catch(() => false);
    await page.click(".cad__enviar");
    record(X, "Google fora do ar: cadastro concluído e visitante levado à /ferramenta/", await nav4, page.url());
    await esperar(2000);
    const c = d1("SELECT whatsapp_e164, cta_origem, sheets_copiado_em, sheets_tentativas FROM leads WHERE email = 'carla@exemplo.com'")[0] || {};
    record(X, "Google fora do ar: cadastro no D1, pendente para o reenvio automático", c.whatsapp_e164 === "+5521998765432" && c.sheets_copiado_em === null && c.sheets_tentativas >= 1,
      `${c.whatsapp_e164} · origem ${c.cta_origem} · tentativas ${c.sheets_tentativas}`);
    G.fora = false;
    await ctx.close();
  }

  // Falha de rede: mensagem e nova tentativa
  {
    const { ctx, page } = await novaPagina();
    await bloquearExternos(page);
    await page.goto(BASE + "/", { waitUntil: "load" });
    await abrirPeloHero(page);
    await page.route("**/api/v2/lead", (r) => r.abort("connectionrefused"));
    await preencher(page, { nome: "Diego Alves", whatsapp: "31 98888-7777", email: "diego@exemplo.com", consentimento: true });
    await page.click(".cad__enviar");
    await page.waitForFunction(() => document.querySelector(".cad__status").textContent.length > 0, null, { timeout: 15000 });
    record(X, "Sem conexão: mensagem clara e o pop-up continua aberto com os dados",
      (await page.textContent(".cad__status")) === "Não foi possível concluir agora. Verifique sua conexão e tente novamente." && (await page.inputValue("#cad-nome")) === "Diego Alves", await page.textContent(".cad__status"));
    await page.unroute("**/api/v2/lead");
    const nav5 = page.waitForURL(/\/ferramenta\/$/, { timeout: 20000 }).then(() => true).catch(() => false);
    await page.click(".cad__enviar");
    record(X, "Nova tentativa após a conexão voltar: cadastro concluído", (await nav5) && d1("SELECT count(*) AS n FROM leads WHERE email = 'diego@exemplo.com'")[0].n === 1, page.url());
    await ctx.close();
  }

  /* ---------- Y. Simulador independente ---------- */
  const Y = "Y. Simulador";
  {
    const { ctx, page, erros } = await novaPagina();
    await bloquearExternos(page);
    const api = [];
    page.on("request", (r) => { if (r.url().includes("/api/")) api.push(new URL(r.url()).pathname); });
    await page.goto(BASE + "/", { waitUntil: "load" });
    await esperar(800);
    const antes = api.length;
    await page.locator("#simulacao").scrollIntoViewIfNeeded();
    const fat0 = await page.textContent("#o-fat");
    await page.fill("#in-contatos", "200"); await page.fill("#in-agendados", "80"); await page.fill("#in-compareceram", "40"); await page.fill("#in-fechados", "10"); await page.fill("#in-ticket", "2000");
    await page.locator("#in-ticket").dispatchEvent("input");
    await esperar(500);
    const fat1 = await page.textContent("#o-fat");
    record(Y, "Simulador calcula normalmente (10 × R$ 2.000 = R$ 20.000)", /20\.000/.test(fat1 || ""), `${fat0} → ${fat1}`);
    record(Y, "Usar o simulador não faz nenhuma chamada ao servidor", api.length === antes, `chamadas: ${api.length - antes}`);
    await abrirPeloHero(page);
    await page.keyboard.press("Escape");
    record(Y, "Abrir e fechar o pop-up não altera a simulação", (await page.textContent("#o-fat")) === fat1 && (await page.inputValue("#in-contatos")) === "200", await page.textContent("#o-fat"));
    record(Y, "O pop-up não envia dados da simulação", !(await page.evaluate(() => /contatos|agendados|ticket/.test(document.getElementById("cadastro").outerHTML))), "ok");
    await ctx.close();

    // Com a API inacessível, o simulador continua funcionando
    const b = await novaPagina();
    await bloquearExternos(b.page);
    await b.page.route("**/api/**", (r) => r.abort("connectionrefused"));
    await b.page.goto(BASE + "/", { waitUntil: "load" });
    await b.page.fill("#in-fechados", "8"); await b.page.fill("#in-ticket", "1500");
    await b.page.locator("#in-ticket").dispatchEvent("input");
    await esperar(400);
    record(Y, "Com o servidor inacessível, o simulador continua calculando (8 × R$ 1.500)", /12\.000/.test(await b.page.textContent("#o-fat")), await b.page.textContent("#o-fat"));
    await b.page.click('.hero [data-cta="diagnostico"]');
    await b.page.waitForSelector("#cadastro[open]", { timeout: 4000 }).catch(() => {});
    record(Y, "Com o servidor inacessível, o pop-up ainda abre (o cadastro mostra erro só ao enviar)", await dialogAberto(b.page), "aberto");
    record(Y, "Sem erros de JavaScript", erros.length === 0 && b.erros.length === 0, [...erros, ...b.erros].join(" | ").slice(0, 200) || "nenhum");
    await b.ctx.close();
  }

  /* ---------- Z. Responsividade ---------- */
  const Z = "Z. Responsivo";
  for (const [w, h, nome] of [[320, 640, "320 (celular pequeno)"], [375, 667, "375 (iPhone SE)"], [390, 844, "390 (iPhone 14)"], [768, 1024, "768 (tablet)"], [1440, 900, "1440 (desktop)"]]) {
    const { ctx, page } = await novaPagina({ viewport: { width: w, height: h }, isMobile: w < 768, hasTouch: w < 768, deviceScaleFactor: 1 });
    await bloquearExternos(page);
    await page.goto(BASE + "/", { waitUntil: "load" });
    await abrirPeloHero(page);
    await esperar(400);
    await page.fill("#cad-nome", "A");
    await page.click(".cad__enviar");
    await esperar(200);
    await page.screenshot({ path: path.join(CAPTURAS, `popup-${w}.png`) });
    const m = await page.evaluate(() => {
      const p = document.querySelector(".cad__painel").getBoundingClientRect();
      const doc = document.documentElement;
      const entradas = [...document.querySelectorAll("#cadastro input:not([type=checkbox]):not([name=website]), #cadastro select")];
      const btn = document.querySelector(".cad__enviar");
      const painel = document.querySelector(".cad__painel");
      painel.scrollTop = painel.scrollHeight;
      const b = btn.getBoundingClientRect();
      const larguras = [...document.querySelectorAll("#cadastro *")].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && !e.closest(".cad__armadilha")).length;
      return {
        dentro: p.left >= 0 && p.right <= window.innerWidth + 0.5 && p.top >= -0.5 && p.bottom <= window.innerHeight + 0.5,
        semRolagemLateral: doc.scrollWidth <= window.innerWidth, fonteMin: Math.min(...entradas.map((e) => parseFloat(getComputedStyle(e).fontSize))),
        alvoMin: Math.min(...entradas.map((e) => e.getBoundingClientRect().height), b.height),
        botaoVisivel: b.bottom <= window.innerHeight + 0.5 && b.top >= 0, vazando: larguras
      };
    });
    record(Z, `${nome}: pop-up inteiro dentro da tela, sem rolagem lateral`, m.dentro && m.semRolagemLateral && m.vazando === 0, `painel ok: ${m.dentro} · elementos vazando: ${m.vazando}`);
    record(Z, `${nome}: campos com fonte ≥ 16px (sem zoom no iPhone) e áreas de toque ≥ 44px`, m.fonteMin >= 16 && m.alvoMin >= 44, `fonte ${m.fonteMin}px · menor alvo ${Math.round(m.alvoMin)}px`);
    record(Z, `${nome}: botão de envio alcançável (rolando dentro do pop-up)`, m.botaoVisivel, "ok");
    await ctx.close();
  }

  /* ---------- P. Landing aberta fora do servidor do projeto ----------
     Antes, cadastro.css e cadastro.js eram carregados por caminho absoluto (/cadastro.js):
     com o arquivo aberto direto ou numa subpasta, o navegador não os encontrava e os botões
     mostravam o aviso antigo de CONFIG.diagnosticoUrl. */
  const Pf = "P. Fora do servidor";
  const estatico = createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    if (!u.pathname.startsWith("/uma/subpasta/")) { res.writeHead(404); return res.end(); }
    const arq = path.join(ROOT, "public", decodeURIComponent(u.pathname.slice("/uma/subpasta/".length)) || "index.html");
    if (!arq.startsWith(path.join(ROOT, "public")) || !existsSync(arq)) { res.writeHead(404); return res.end(); }
    const tipo = arq.endsWith(".js") ? "text/javascript" : arq.endsWith(".css") ? "text/css" : "text/html; charset=utf-8";
    res.writeHead(200, { "Content-Type": tipo }); res.end(readFileSync(arq));
  });
  await new Promise((r) => estatico.listen(5599, "127.0.0.1", r));
  for (const [rotulo, url] of [["arquivo aberto direto", pathToFileURL(ORIGINAL_PATH).href], ["servidor comum, numa subpasta", "http://127.0.0.1:5599/uma/subpasta/index.html"]]) {
    const { ctx, page, erros } = await novaPagina();
    await bloquearExternos(page);
    const arquivos = [];
    page.on("response", (r) => { if (/cadastro\.(js|css)$/.test(r.url())) arquivos.push(r.status()); });
    page.on("requestfailed", (r) => { if (/cadastro\.(js|css)$/.test(r.url())) arquivos.push("falhou"); });
    await page.goto(url, { waitUntil: "load" }); await esperar(600);
    let abriram = 0, aviso = 0;
    const n = await page.locator('[data-cta="diagnostico"]').count();
    for (let i = 0; i < n; i++) {
      await page.evaluate((i) => document.querySelectorAll('[data-cta="diagnostico"]')[i].click(), i);
      await esperar(350);
      if (await dialogAberto(page)) abriram++;
      if (await page.evaluate(() => document.getElementById("toast").classList.contains("is-visible") && /diagnosticoUrl/.test(document.getElementById("toast").textContent))) aviso++;
      await page.keyboard.press("Escape"); await esperar(120);
    }
    record(Pf, `${rotulo}: cadastro.css e cadastro.js encontrados`, arquivos.length === 2 && arquivos.every((s) => s === 200 || (url.startsWith("file:") && s === 0)), arquivos.join(", ") || "sem resposta registrada");
    record(Pf, `${rotulo}: os ${n} botões abrem o pop-up e o aviso antigo não aparece`, n === 10 && abriram === n && aviso === 0, `pop-up ${abriram}/${n} · aviso antigo ${aviso}`);
    // Sem o servidor do projeto, a consulta de acesso (/api/v2/sessao) não tem para onde ir: o navegador
    // a bloqueia e o cadastro.js segue sem ela (abre o pop-up). Qualquer outro erro reprova.
    const outros = erros.filter((e) => !/\/api\/v2\/sessao/.test(e));
    record(Pf, `${rotulo}: pop-up com o estilo do cadastro.css e sem erros de JavaScript`, (await page.evaluate(() => { const d = document.querySelector(".cad__painel"); return d ? getComputedStyle(d).borderRadius : ""; })) === "24px" && outros.length === 0,
      outros.join(" | ") || (erros.length ? "ok (só a consulta de acesso, sem servidor)" : "ok"));
    await ctx.close();
  }
  estatico.close();
} catch (err) {
  record("Execução", "Testes executados até o fim", false, err.message.split("\n")[0]);
} finally {
  await parar();
  await browser.close();
  google.close();
}

const sensiveis = ["bruna@exemplo.com", "Bruna Lima", "912 345 678", "+351912345678", "BEGIN PRIVATE KEY"];
const vazou = sensiveis.filter((s) => log.includes(s));
record("X. Cadastro", "Logs do Worker sem dados pessoais nem chave", vazou.length === 0, vazou.join(", ") || "limpos");

const aprovados = results.filter((r) => r.ok).length;
const reprovados = results.length - aprovados;
console.log(`\nCapturas de tela: ${path.relative(ROOT, CAPTURAS)}/`);
console.log(`Resumo: ${aprovados} aprovados · ${reprovados} reprovados · ${results.length} testes`);
setTimeout(() => process.exit(reprovados ? 1 : 0), 500);
