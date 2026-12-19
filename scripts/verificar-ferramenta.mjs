#!/usr/bin/env node
/* ============================================================================
   ACAR™ · Diagnóstico v2 · verificação da Etapa 5 (ferramenta integrada)
   Uso:  npm install  &&  npm run verificar:ferramenta

   Roda no Chrome (sem janela) contra o Worker local, com Google falso.
   A ferramenta ORIGINAL (referencia/diagnostico-original.html) é aberta no
   mesmo navegador para comparar, com os mesmos dados, cálculos, diagnóstico,
   telas e devolutiva.

   Grupos:
     A. Preservação do código (motor idêntico ao original, arquivos gerados)
     B. Equivalência original × integrada (8 cenários)
     C. Servidor recalcula igual ao navegador
     D. Jornada completa pelo navegador (cadastro → ferramenta → devolutiva)
     E. Duplicidades
     F. Segurança e proteção de acesso
     G. Falhas (Google, rede, sessão vencida)
     H. Identidade visual ACAR e marca
     I. Responsividade
   Sai com código 1 se qualquer teste for reprovado.
   ========================================================================== */
import { execFileSync, spawn } from "node:child_process";
import { rmSync, existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createHash, generateKeyPairSync, randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CENARIOS, TODOS_ACHADOS } from "./fixtures-diagnostico.mjs";
import { gerar as gerarMotor } from "./gerar-motor.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER = path.join(ROOT, "node_modules", ".bin", "wrangler");
const PERSIST = path.join(ROOT, ".wrangler", "verificacao-ferramenta");
const CAPTURAS = path.join(ROOT, ".wrangler", "capturas-ferramenta");
const PORT = 8790, GPORT = 9125;
const BASE = `http://127.0.0.1:${PORT}`, GBASE = `http://127.0.0.1:${GPORT}`;
const ORIGINAL_URL = BASE + "/__referencia-original__/";
const ENV = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1", WRANGLER_HIDE_BANNER: "true" };
const HASH_ORIGINAL = "bac86a4e4d6d6eab57a8265c7e1f8aec1bcdbbba4410b8b8f1d94e91e04ca64e";
// Landing aprovada (sem as 2 linhas que carregam cadastro.css e cadastro.js)
const HASH_LANDING_APROVADA = "d98434c5279f0491d652b7270b2e9def3e4934cd856f817340e7d094ebdde847";
const GERADO_EM = "2026-12-01T12:00:00.000Z";

const results = [];
function record(grupo, nome, ok, detalhe = "") {
  results.push({ grupo, nome, ok: !!ok, detalhe });
  console.log(`${ok ? "APROVADO " : "REPROVADO"} | ${grupo} | ${nome}${detalhe ? " | " + String(detalhe).slice(0, 220) : ""}`);
}
if (!existsSync(WRANGLER)) { console.error("Dependências ausentes. Rode primeiro: npm install"); process.exit(2); }
const { chromium } = await import("playwright-core");
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
async function aguardar(cond, ms = 20000) { const fim = Date.now() + ms; while (Date.now() < fim) { if (await cond()) return true; await esperar(400); } return false; }
const sha = (t) => createHash("sha256").update(t).digest("hex");

/* ============================== Google falso ============================== */
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" });
const G = { abas: new Map(), fora: false };
const lerCorpo = (req) => new Promise((r) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => r(d)); });
const resp = (res, s, o) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
const google = createServer(async (req, res) => {
  const url = new URL(req.url, GBASE); const b = await lerCorpo(req);
  if (G.fora) return resp(res, 503, {});
  if (url.pathname === "/token") return resp(res, 200, { access_token: "tok-teste", expires_in: 3600 });
  const pre = "/v4/spreadsheets/planilha-ferramenta"; if (!url.pathname.startsWith(pre)) return resp(res, 404, {});
  const resto = url.pathname.slice(pre.length);
  if (resto === "") return resp(res, 200, { sheets: [...G.abas.keys()].map((title) => ({ properties: { title } })) });
  if (resto === ":batchUpdate") { for (const r of JSON.parse(b).requests) G.abas.set(r.addSheet.properties.title, []); return resp(res, 200, {}); }
  const bruto = resto.slice("/values/".length); const i = bruto.indexOf(":");
  const m = decodeURIComponent(i === -1 ? bruto : bruto.slice(0, i)).match(/^'(.+)'!(.+)$/); const linhas = G.abas.get(m[1]);
  if (req.method === "GET") return resp(res, 200, { values: m[2] === "1:1" ? linhas.slice(0, 1) : linhas.slice(1).map((l) => [l[0]]) });
  const v = JSON.parse(b).values;
  if (req.method === "PUT") { if (linhas.length) linhas[0] = v[0]; else linhas.push(...v); return resp(res, 200, {}); }
  linhas.push(...v); return resp(res, 200, { updates: { updatedRows: v.length } });
});
await new Promise((r) => google.listen(GPORT, "127.0.0.1", r));
const linhasAba = (n) => (G.abas.get(n) || []).slice(1);

/* ============================== Worker e D1 ============================== */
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
  const json = JSON.parse(out.slice(out.indexOf("["))); return (json[0] && json[0].results) || [];
}
const q = (v) => "'" + String(v).replace(/'/g, "''") + "'";
let dev = null, log = "";
async function iniciar() {
  mkdirSync(PERSIST, { recursive: true });
  const arq = path.join(PERSIST, "teste.env");
  const vars = { CAPTACAO_ATIVA: "true", GOOGLE_SERVICE_ACCOUNT_EMAIL: "acar-teste@projeto-teste.iam.gserviceaccount.com", GOOGLE_PRIVATE_KEY: PEM, GOOGLE_SHEET_ID: "planilha-ferramenta", GOOGLE_ENDPOINT_TESTE: GBASE };
  writeFileSync(arq, Object.entries(vars).map(([k, v]) => `${k}="${String(v).replace(/\n/g, "\\n")}"`).join("\n") + "\n");
  dev = spawn(WRANGLER, ["dev", "--port", String(PORT), "--ip", "127.0.0.1", "--persist-to", PERSIST, "--env-file", arq], { cwd: ROOT, env: ENV, stdio: ["ignore", "pipe", "pipe"] });
  dev.stdout.on("data", (d) => (log += d)); dev.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 90; i++) { try { if ((await fetch(BASE + "/robots.txt")).ok) return true; } catch (e) { /* aguardando */ } await esperar(1000); }
  return false;
}
async function parar() { if (!dev) return; const p = dev; dev = null; await new Promise((r) => { p.once("exit", r); p.kill("SIGTERM"); setTimeout(r, 5000); }); }

/* ============================== Navegador ============================== */
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }) });
const ORIGINAL_HTML = readFileSync(path.join(ROOT, "referencia", "diagnostico-original.html"), "utf8");
const errosJS = [];
async function contexto(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", locale: "pt-BR", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());          // sem internet (Google Fonts bloqueado)
  await ctx.route(ORIGINAL_URL, (r) => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: ORIGINAL_HTML }));
  return ctx;
}
async function pagina(ctx, rotulo) {
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errosJS.push(`${rotulo}: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errosJS.push(`${rotulo}: ${m.text()}`); });
  return p;
}
// Cadastro pelo próprio navegador (a API grava o cookie HttpOnly no contexto)
let seq = 0;
async function cadastrar(page, pessoa) {
  if (!page.url().startsWith(BASE)) await page.goto(BASE + "/robots.txt");
  seq++;
  const p = pessoa || { nome: "Pessoa Teste", email: `pessoa${seq}.${Date.now()}@exemplo.com`, whatsapp: `11 97${String(1000000 + seq).slice(-7)}` };
  const st = await page.evaluate(async (p) => (await fetch("/api/v2/lead", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nome: p.nome, email: p.email, whatsapp: p.whatsapp, whatsapp_pais: "BR", consentimento: true, envio_id: crypto.randomUUID(), t: 5000, website: "" }) })).status, p);
  return { ...p, status: st };
}
const leadPorEmail = (email) => (d1(`SELECT id FROM leads WHERE email = ${q(email)}`)[0] || {}).id;
const estadoCom = (c, step = 6) => ({ ...JSON.parse(JSON.stringify(c)), step, maxStep: 6, generatedAt: GERADO_EM });

// Extração de conteúdo para comparação (roda na página). Remove só o que mudou por decisão aprovada:
// marca, numeração dos pilares e linhas de "Material recomendado" (ocultas até aprovação).
const EXTRAIR = () => {
  document.querySelectorAll(".bi, .gb").forEach((e) => { if (/Material recomendado/.test(e.textContent)) e.remove(); });
  const N = (t) => (t == null ? null : t.replace(/0[1-4] · (Aquisição|Atendimento|Conversão|Retenção)/g, "$1").replace(/Etapa 0\d/g, "Etapa").replace(/\s+/g, ""));
  const T = (el) => (el ? N(el.textContent) : null);
  const all = (sel) => [...document.querySelectorAll(sel)].map(T);
  // Por chave e em ordem alfabética: a ORDEM dos pilares mudou (ACAR), o conteúdo de cada um não.
  const porChave = (sel, attr) => Object.fromEntries([...document.querySelectorAll(sel)].map((e) => [e.getAttribute(attr), T(e)]).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  const tabela = {}; let grupo = "";
  for (const tr of document.querySelectorAll(".tbl tbody tr")) { if (tr.classList.contains("grp")) { grupo = N(tr.textContent); tabela[grupo] = []; } else tabela[grupo].push(T(tr)); }
  return {
    cabecalho: T(document.querySelector(".res-head")), kpis: all(".kpi"), funil: all(".f-seg").concat(all(".f-item")),
    graficos: all(".two .sec-card"), pilares: porChave(".pcard", "data-scroll"), planoCurto: all(".pl-item"), resumo: porChave(".sum-row", "data-scroll"),
    gargalo: T(document.querySelector(".bott")), taxas: all(".charts3 .card"), comparacao: T(document.querySelector(".wide-chart")),
    gargalos: porChave(".gap[id]", "id"), gargalosVazios: all(".gap:not([id])").sort(), plano: all(".pf"),
    tabela: Object.fromEntries(Object.entries(tabela).sort((a, b) => (a[0] < b[0] ? -1 : 1))), ordemTabela: Object.keys(tabela), qualidade: all(".dq-list .warn-box, .dq-list .note-box"), glossario: all(".glos div"),
    corrigir: [...document.querySelectorAll(".dq-list [data-go]")].map((b) => +b.dataset.go)
  };
};
const ESTRUTURA_FORM = () => {
  const N = (t) => t.replace(/Etapa 0\d/g, "Etapa").replace(/\s+/g, "");
  const f = document.querySelector(".form-card");
  return {
    titulo: N(document.querySelector(".step-head").textContent), texto: N(f.textContent),
    campos: [...f.querySelectorAll("[data-bind],[data-choice],[data-multi],[data-canal],[data-ch],[data-ev]")].map((e) =>
      [e.tagName, e.dataset.bind || e.dataset.choice || e.dataset.multi || e.dataset.canal || e.dataset.ch || e.dataset.ev || "", e.dataset.val || e.dataset.f || "", e.getAttribute("placeholder") || "",
       e.tagName === "SELECT" ? [...e.options].map((o) => o.value + "=" + o.text).join(";") : ""].join("|"))
  };
};

/* ============================== Execução ============================== */
rmSync(PERSIST, { recursive: true, force: true }); rmSync(CAPTURAS, { recursive: true, force: true }); mkdirSync(CAPTURAS, { recursive: true });
execFileSync(WRANGLER, ["d1", "migrations", "apply", "DB", "--local", "--persist-to", PERSIST], { cwd: ROOT, env: ENV, stdio: ["ignore", "pipe", "pipe"] });

try {
  /* ---------- A. Preservação do código ---------- */
  const A = "A. Código";
  record(A, "Arquivo original guardado sem alteração (referencia/)", sha(ORIGINAL_HTML) === HASH_ORIGINAL, sha(ORIGINAL_HTML).slice(0, 16));
  const L = ORIGINAL_HTML.split("\n"); const ln = (a, b) => L.slice(a - 1, b).join("\n");
  const motor = readFileSync(path.join(ROOT, "public", "ferramenta", "motor.js"), "utf8");
  const corpo = motor.slice(motor.indexOf("'use strict';\n") + "'use strict';\n".length);
  const esperado = [ln(521, 553), ln(564, 582), ln(628, 628), ln(630, 649), ln(657, 1044)].join("\n") + "\n";
  record(A, "motor.js = código original byte a byte (configuração, estado inicial, leitura, cálculos e diagnóstico: 461 linhas)", corpo === esperado,
    `${esperado.split("\n").length - 1} linhas · ${corpo === esperado ? "idênticas" : "DIFERENTES"}`);
  record(A, "Regras de cálculo presentes só no motor (nenhuma cópia paralela na página)", !/function calc\(|function diagnose\(|const CRIT =|const TRANS =/.test(readFileSync(path.join(ROOT, "public", "ferramenta", "index.html"), "utf8")), "ok");
  const gerado = readFileSync(path.join(ROOT, "src", "lib", "motor-acar.js"), "utf8");
  record(A, "Motor do servidor gerado a partir do mesmo motor.js e atualizado", gerado === gerarMotor() && gerado.includes(motor), "src/lib/motor-acar.js");
  const landing = readFileSync(path.join(ROOT, "public", "index.html"));
  const landingTxt = landing.toString("utf8");
  const blocoTipo = (landingTxt.match(/\n\/\* =+\n   AJUSTE DE TIPOGRAFIA E LEGIBILIDADE[\s\S]*?(?=<\/style>)/) || [""])[0];
  const blocoPixel = (landingTxt.match(/<!-- Meta Pixel Code -->[\s\S]*?<!-- End Meta Pixel Code -->\n/) || [""])[0];
  const landingSemLinhas = landingTxt.replace('<link rel="stylesheet" href="cadastro.css">\n', "").replace('<script src="cadastro.js" defer></script>\n', "").replace(blocoTipo, "").replace(blocoPixel, "");
  record(A, "Landing intacta (versão aprovada + 2 linhas do pop-up + bloco de tipografia + código do Meta Pixel)", sha(landingSemLinhas) === HASH_LANDING_APROVADA && Buffer.byteLength(landingTxt) - Buffer.byteLength(landingSemLinhas) === 86 + Buffer.byteLength(blocoTipo) + Buffer.byteLength(blocoPixel), sha(landingSemLinhas).slice(0, 16));
  const integ = readFileSync(path.join(ROOT, "public", "ferramenta", "integracao.js"), "utf8");
  record(A, "integracao.js sem endereços externos, sem ler cookies e sem dados pessoais", !/https?:\/\//.test(integ) && !/document\.cookie/.test(integ) && !/email|whatsapp/i.test(integ.replace(/\/\*[\s\S]*?\*\//g, "")), "ok");

  record("B. Equivalência", "Worker local inicia (captação ligada SÓ neste teste)", await iniciar());

  /* ---------- B e C. Equivalência e recálculo no servidor ---------- */
  const B = "B. Equivalência", C = "C. Servidor";
  const ctxEq = await contexto();
  const pOrig = await pagina(ctxEq, "original");
  const pInt = await pagina(ctxEq, "integrada");
  const pessoaEq = await cadastrar(pInt);
  await pOrig.goto(ORIGINAL_URL, { waitUntil: "load" });
  await pInt.goto(BASE + "/ferramenta/", { waitUntil: "load" });
  const leadEq = leadPorEmail(pessoaEq.email);
  const vistos = new Set(); let totalInc = 0;
  for (const [nome, cen] of Object.entries(CENARIOS)) {
    const st = estadoCom(cen);
    const motorDe = (p) => p.evaluate((s) => { DC.state = s; const m = DC.calc(); const F = DC.diagnose(DC.calc());
      return { m: JSON.stringify(m), F: JSON.stringify(F), st: ["aq", "at", "cv", "rt"].map((k) => pillarStatus(k, m, F).l), ids: F.map((f) => f.id + ":" + f.sev), inc: m.inc.length }; }, st);
    const o = await motorDe(pOrig), n = await motorDe(pInt);
    o.ids.forEach((x) => vistos.add(x.split(":")[0])); totalInc += o.inc;
    record(B, `${nome}: indicadores idênticos (calc)`, o.m === n.m, `${(o.m.match(/":/g) || []).length} valores`);
    record(B, `${nome}: diagnóstico idêntico (achados, gravidade, causas, recomendações, ordem)`, o.F === n.F, o.ids.join(" ") || "nenhum achado");
    record(B, `${nome}: situação dos pilares idêntica`, JSON.stringify(o.st) === JSON.stringify(n.st), o.st.join(" · "));
    await esperar(150);
    const eo = await pOrig.evaluate(EXTRAIR), en = await pInt.evaluate(EXTRAIR);
    const difs = Object.keys(eo).filter((k) => !["corrigir", "ordemTabela"].includes(k) && JSON.stringify(eo[k]) !== JSON.stringify(en[k]));
    if (difs.length && process.env.DEPURAR) writeFileSync(path.join(PERSIST, `dif-${nome}.json`), JSON.stringify(Object.fromEntries(difs.map((k) => [k, { original: eo[k], integrada: en[k] }])), null, 1));
    record(B, `${nome}: devolutiva idêntica em todas as seções (exceto marca, numeração ACAR e materiais ocultos)`, difs.length === 0,
      difs.length ? "diferenças em: " + difs.join(", ") : `${Object.keys(eo).length - 1} seções comparadas`);
    const passoChave = (orig) => ["intro", "perfil", "aq", "at", "cv", "rt", "res"][orig];
    const passoChaveNovo = (novo) => ["intro", "perfil", "aq", "cv", "at", "rt", "res"][novo];
    record(B, `${nome}: tabela de indicadores com os grupos na ordem ACAR`, JSON.stringify(en.ordemTabela) === JSON.stringify(["Aquisição", "Conversão", "Atendimento", "Retenção"]), en.ordemTabela.join(" → "));
    record(B, `${nome}: botões "Corrigir" levam à mesma etapa na nova ordem`, JSON.stringify(eo.corrigir.map(passoChave)) === JSON.stringify(en.corrigir.map(passoChaveNovo)),
      en.corrigir.map(passoChaveNovo).join(",") || "sem inconsistências");
    // painel lateral de cada etapa (cálculo ao vivo)
    const lados = [];
    for (const [k, so, sn] of [["aq", 2, 2], ["at", 3, 4], ["cv", 4, 3], ["rt", 5, 5]]) {
      const lo = await pOrig.evaluate(([s, n]) => { DC.state = { ...s, step: n }; return document.getElementById("side").textContent.replace(/\s+/g, " ").trim(); }, [st, so]);
      const lnn = await pInt.evaluate(([s, n]) => { DC.state = { ...s, step: n }; return document.getElementById("side").textContent.replace(/\s+/g, " ").trim(); }, [st, sn]);
      if (lo !== lnn) lados.push(k);
    }
    record(B, `${nome}: painéis de cálculo ao vivo idênticos nas 4 etapas`, lados.length === 0, lados.length ? "diferem: " + lados.join(",") : "Aquisição, Conversão, Atendimento, Retenção");
    // servidor: recalcula com as mesmas respostas
    await pInt.evaluate((s) => { DC.state = s; }, st);
    const ok = await aguardar(async () => d1(`SELECT count(*) AS n FROM resultados WHERE lead_id = ${q(leadEq)} AND json_extract(resumo, '$.negocio.nome') = ${q(cen.profile.nome)}`)[0].n === 1, 15000);
    const row = d1(`SELECT resumo, respostas FROM resultados WHERE lead_id = ${q(leadEq)} AND json_extract(resumo, '$.negocio.nome') = ${q(cen.profile.nome)}`)[0];
    if (!ok || !row) { record(C, `${nome}: resultado gravado no D1`, false, "não encontrado"); continue; }
    const rs = JSON.parse(row.resumo);
    const cli = await pInt.evaluate(() => { const m = DC.calc(); const F = DC.diagnose(DC.calc());
      return { L: m.L, vendas: m.vendas, inv: m.inv, cpl: m.cpl, cpv: m.cpv, taxaAtend: m.taxaAtend, naoAtend: m.naoAtend, tempoMin: m.tempoMin, taxaQual: m.taxaQual, taxaAgend: m.taxaAgend, taxaComp: m.taxaComp, taxaFech: m.taxaFech, taxaConv: m.taxaConv, recorrentes: m.recorrentes, recompra: m.recompra, inc: m.inc.length,
        F: F.map((f) => f.id + "|" + SEV_LABEL[f.sev] + "|" + f.titulo), st: ["aq", "cv", "at", "rt"].map((k) => pillarStatus(k, m, F).l), plano: F.filter((f) => f.sev !== "baixa").concat(F.filter((f) => f.sev === "baixa")).slice(0, 3).map((f) => f.acao) }; });
    const I = rs.indicadores;
    const numIg = [[I.leads, cli.L], [I.vendas, cli.vendas], [I.investimento, cli.inv], [I.custo_por_lead, cli.cpl], [I.custo_por_venda, cli.cpv], [I.taxa_atendimento, cli.taxaAtend], [I.leads_nao_atendidos, cli.naoAtend],
      [I.tempo_primeira_resposta_min, cli.tempoMin], [I.taxa_qualificacao, cli.taxaQual], [I.taxa_agendamento, cli.taxaAgend], [I.taxa_comparecimento, cli.taxaComp], [I.taxa_fechamento, cli.taxaFech], [I.taxa_conversao, cli.taxaConv],
      [I.clientes_recorrentes, cli.recorrentes], [I.taxa_recompra, cli.recompra]].every(([a, b]) => a === (b === undefined ? null : b));
    record(C, `${nome}: indicadores do servidor = navegador (15 indicadores)`, numIg && rs.inconsistencias === cli.inc, `leads ${I.leads} · conversão ${I.taxa_conversao}`);
    record(C, `${nome}: achados, gravidades, pilares e plano do servidor = navegador`,
      JSON.stringify(rs.achados.map((a) => a.id + "|" + a.gravidade + "|" + a.titulo)) === JSON.stringify(cli.F) && JSON.stringify(Object.values(rs.pilares)) === JSON.stringify(cli.st) && JSON.stringify(rs.plano_prioritario) === JSON.stringify(cli.plano),
      `${rs.achados.length} achados · ${Object.values(rs.pilares).join("/")}`);
  }
  record(B, "Cenários cobrem os 19 tipos de achado do motor", TODOS_ACHADOS.every((x) => vistos.has(x)), `${[...vistos].length}/19 · inconsistências testadas: ${totalInc}`);

  // telas de preenchimento: mesmas perguntas, campos e opções (nova ordem ACAR)
  const formOrig = [], formInt = [];
  for (const [chave, so, sn] of [["perfil", 1, 1], ["aq", 2, 2], ["cv", 4, 3], ["at", 3, 4], ["rt", 5, 5]]) {
    const st = estadoCom(CENARIOS.completo);
    formOrig.push([chave, await pOrig.evaluate(([s, n, f]) => { DC.state = { ...s, step: n }; return (0, eval)(f)(); }, [st, so, `(${ESTRUTURA_FORM})`])]);
    formInt.push([chave, await pInt.evaluate(([s, n, f]) => { DC.state = { ...s, step: n }; return (0, eval)(f)(); }, [st, sn, `(${ESTRUTURA_FORM})`])]);
  }
  for (let i = 0; i < formOrig.length; i++) {
    const [k, o] = formOrig[i], [, n] = formInt[i];
    if (process.env.DEPURAR) writeFileSync(path.join(PERSIST, `form-${k}.json`), JSON.stringify({ o, n }, null, 1));
    record(B, `Tela ${k}: mesmas perguntas, textos, campos, opções e exemplos`, o.texto === n.texto && JSON.stringify(o.campos) === JSON.stringify(n.campos) && o.titulo === n.titulo,
      `${n.campos.length} campos/opções`);
  }
  const ordem = await pInt.evaluate(() => [...document.querySelectorAll(".step-btn .t")].map((e) => e.textContent).join(" → "));
  record(B, "Barra de progresso na ordem oficial ACAR", ordem === "Seu negócio → Aquisição → Conversão → Atendimento → Retenção → Resultado", ordem);
  const intro = async (p) => p.evaluate(() => { DC.state = { step: 0, maxStep: 0 }; return { p: [...document.querySelectorAll(".pillar")].map((e) => e.textContent.replace(/\s+/g, " ").trim()), how: document.querySelector(".how").textContent.replace(/\s+/g, " ").trim(), h2: document.querySelector(".hero h2").textContent, lead: document.querySelector(".hero .lead").textContent }; });
  const io = await intro(pOrig), inn = await intro(pInt);
  const ordenaPil = (arr) => arr.map((t) => t.replace(/^0\d/, "")).sort();
  record(B, "Tela inicial: mesmo título, texto, pilares e passos (pilares na ordem ACAR 01–04)",
    io.h2 === inn.h2 && io.lead === inn.lead && io.how === inn.how && JSON.stringify(ordenaPil(io.p)) === JSON.stringify(ordenaPil(inn.p)) && /^01Aquisição/.test(inn.p[0]) && /^02Conversão/.test(inn.p[1]) && /^03Atendimento/.test(inn.p[2]) && /^04Retenção/.test(inn.p[3]),
    inn.p.map((t) => t.slice(0, 14)).join(" | "));
  await ctxEq.close();

  /* ---------- D. Jornada completa pelo navegador ---------- */
  const D = "D. Jornada";
  const ctxJ = await contexto();
  const pj = await pagina(ctxJ, "jornada");
  await pj.goto(BASE + "/", { waitUntil: "load" });
  await pj.click('.hero [data-cta="diagnostico"]');
  await pj.waitForSelector("#cadastro[open]");
  const emailJ = `jornada.${Date.now()}@exemplo.com`;
  await pj.fill("#cad-nome", "Joana Prado"); await pj.fill("#cad-whatsapp", "(21) 99876-1234"); await pj.fill("#cad-email", emailJ); await pj.check("#cad-consentimento");
  await Promise.all([pj.waitForURL(/\/ferramenta\/$/, { timeout: 20000 }), pj.click(".cad__enviar")]);
  const leadJ = leadPorEmail(emailJ);
  record(D, "Cadastro pelo pop-up leva à ferramenta, sem pedir os dados de novo", new URL(pj.url()).pathname === "/ferramenta/" && (await pj.locator("#cad-nome").count()) === 0 && !!leadJ, pj.url());
  const ref = await pj.getAttribute('meta[name="acar-ref"]', "content");
  record(D, "Servidor preenche a referência opaca do cadastro (não é o lead_id)", /^[a-f0-9]{24}$/.test(ref) && !leadJ.replace(/-/g, "").includes(ref), ref);
  record(D, "Tela inicial da ferramenta exibida", (await pj.textContent(".hero h2")).includes("perdendo oportunidades"), "ok");
  await pj.click('.hero-cta [data-go="1"]');
  await esperar(300);
  const inicio1 = await aguardar(() => d1(`SELECT count(*) AS n FROM eventos WHERE lead_id = ${q(leadJ)} AND tipo = 'inicio'`)[0].n === 1, 10000);
  record(D, "Início do diagnóstico registrado no D1, associado ao cadastro", inicio1, "1 evento \"inicio\"");
  // Preenchimento real, campo a campo
  const c = CENARIOS.completo;
  const digitar = async (bind, v) => { if (v) await pj.fill(`[data-bind="${bind}"]`, v); };
  const escolher = async (key, v) => { if (v) await pj.click(`[data-choice="${key}"][data-val="${v}"]`); };
  await digitar("profile.nome", c.profile.nome); await pj.selectOption('[data-bind="profile.segmento"]', c.profile.segmento); await pj.selectOption('[data-bind="profile.moeda"]', "BRL");
  await pj.selectOption('[data-bind="profile.periodo"]', c.profile.periodo); await digitar("profile.atendentes", c.profile.atendentes);
  await pj.click('[data-nav="next"]'); await esperar(300);
  const titulo = async () => (await pj.textContent(".step-head")).replace(/\s+/g, " ").trim();
  const t2 = await titulo();
  await digitar("aq.leads", c.aq.leads); await digitar("aq.investimento", c.aq.investimento); await digitar("cv.qualificados", c.cv.qualificados); await digitar("aq.leadsAnterior", c.aq.leadsAnterior);
  await pj.click('[data-canal="0"]'); await pj.click('[data-canal="1"]');
  await pj.fill('[data-ch="0"][data-f="leads"]', "300"); await pj.fill('[data-ch="0"][data-f="invest"]', "2500"); await pj.fill('[data-ch="1"][data-f="leads"]', "120"); await pj.fill('[data-ch="1"][data-f="invest"]', "700");
  for (const [k, v] of [["aq.qualidade", c.aq.qualidade], ["aq.rastreio", c.aq.rastreio], ["aq.clareza", c.aq.clareza], ["aq.destino", c.aq.destino]]) await escolher(k, v);
  await pj.click('[data-nav="next"]'); await esperar(300);
  const t3 = await titulo();
  for (const k of ["agendamentos", "comparecimentos", "vendas", "vendasAnterior"]) await digitar("cv." + k, c.cv[k]);
  for (const o of c.cv.objecoes) await pj.click(`[data-multi="cv.objecoes"][data-val="${o}"]`);
  await escolher("cv.followup", c.cv.followup); await escolher("cv.confirmacao", c.cv.confirmacao);
  for (let i = 0; i < 4; i++) { await pj.fill(`[data-ev="${i}"][data-f="leads"]`, c.cv.evolucao[i].leads); await pj.fill(`[data-ev="${i}"][data-f="vendas"]`, c.cv.evolucao[i].vendas); }
  await pj.click('[data-nav="next"]'); await esperar(300);
  const t4 = await titulo();
  await digitar("at.atendidos", c.at.atendidos); await digitar("at.tempo", c.at.tempo); await digitar("at.semRetorno", c.at.semRetorno); await digitar("at.tentativas", c.at.tentativas);
  for (const k of ["scripts", "acompanhamento", "distribuicao", "horario"]) await escolher("at." + k, c.at[k]);
  await pj.click('[data-nav="next"]'); await esperar(300);
  const t5 = await titulo();
  for (const k of ["clientes", "retornaram", "recompraram"]) await digitar("rt." + k, c.rt[k]);
  for (const k of ["posvenda", "relacionamento", "recompraAcoes", "indicacao"]) await escolher("rt." + k, c.rt[k]);
  record(D, "Etapas na ordem ACAR: Aquisição (01), Conversão (02), Atendimento (03), Retenção (04)",
    /Etapa 01 · Aquisição/.test(t2) && /Etapa 02 · Conversão/.test(t3) && /Etapa 03 · Atendimento/.test(t4) && /Etapa 04 · Retenção/.test(t5), [t2, t3, t4, t5].map((t) => t.slice(0, 24)).join(" | "));
  record(D, "Progresso salvo durante o preenchimento (recarregar não perde nada)", await (async () => { await pj.reload(); await esperar(400); return (await pj.inputValue('[data-bind="rt.clientes"]')) === "120" && (await titulo()).includes("Retenção"); })(), "Retenção com os dados");
  const t0 = Date.now();
  const respRes = pj.waitForResponse((r) => r.url().endsWith("/api/v2/resultado"), { timeout: 15000 });
  await pj.click('[data-nav="next"]');
  await pj.waitForSelector(".res-head", { timeout: 5000 });
  const tela = Date.now() - t0;
  const r1 = await respRes;
  record(D, "Devolutiva completa exibida imediatamente ao concluir", tela < 1500 && (await pj.locator(".gap").count()) > 0 && (await pj.locator(".pf").count()) > 0, `${tela} ms · ${await pj.locator(".gap").count()} cartões de gargalo`);
  record(D, "Conclusão enviada ao servidor em segundo plano (200, novo resultado)", r1.status() === 200 && (await r1.json()).novo === true, `HTTP ${r1.status()}`);
  const rowJ = d1(`SELECT * FROM resultados WHERE lead_id = ${q(leadJ)}`);
  const respJ = rowJ[0] ? JSON.parse(rowJ[0].respostas) : {};
  const S_J = await pj.evaluate(() => JSON.parse(JSON.stringify({ profile: DC.state.profile, aq: DC.state.aq, at: DC.state.at, cv: DC.state.cv, rt: DC.state.rt })));
  const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((y) => [y, x[y]])) : x));
  record(D, "D1: 1 resultado do cadastro certo, com as respostas completas", rowJ.length === 1 && canon(respJ) === canon(S_J) && rowJ[0].versao_ferramenta === "acar-1.0", `${rowJ.length} resultado · ${rowJ[0] && rowJ[0].respostas.length} caracteres de respostas`);
  const rsJ = rowJ[0] ? JSON.parse(rowJ[0].resumo) : {};
  const devolutiva = await pj.evaluate(() => ({ gargalo: document.querySelector(".bott h4") && document.querySelector(".bott h4").textContent, leads: document.querySelector(".kpi .kv").textContent }));
  record(D, "D1: resumo com pilares, gargalo principal, plano e indicadores iguais à devolutiva na tela",
    rsJ.gargalo_principal && rsJ.gargalo_principal.titulo === devolutiva.gargalo && String(rsJ.indicadores.leads) === devolutiva.leads.replace(/\./g, "") && Object.keys(rsJ.pilares).join(",") === "aquisicao,conversao,atendimento,retencao",
    `${rsJ.gargalo_principal && rsJ.gargalo_principal.titulo}`);
  record(D, "D1: evento \"conclusao\" registrado e ligado ao resultado", d1(`SELECT count(*) AS n FROM eventos WHERE lead_id = ${q(leadJ)} AND tipo = 'conclusao' AND detalhe = ${q("resultado:" + (rowJ[0] || {}).id)}`)[0].n === 1, "1 evento");
  const okSheet = await aguardar(() => linhasAba("Resultados").some((l) => l[0] === (rowJ[0] || {}).id), 20000);
  const linhaR = linhasAba("Resultados").find((l) => l[0] === (rowJ[0] || {}).id) || [];
  record(D, "Google Sheets (falso): resultado na aba Resultados, com lead, versão, resumo e respostas", okSheet && linhaR[3] === leadJ && linhaR[4] === "acar-1.0" && JSON.parse(linhaR[5]).gargalo_principal && JSON.parse(linhaR[6]).profile, `linhas: ${linhasAba("Resultados").length}`);
  record(D, "Google Sheets (falso): início e conclusão na aba Eventos", await aguardar(() => ["inicio", "conclusao"].every((t) => linhasAba("Eventos").some((l) => l[3] === leadJ && l[4] === t)), 15000), "inicio + conclusao");

  /* ---------- E. Duplicidades ---------- */
  const E = "E. Duplicidade";
  const contar = () => d1(`SELECT (SELECT count(*) FROM resultados WHERE lead_id = ${q(leadJ)}) AS r, (SELECT count(*) FROM eventos WHERE lead_id = ${q(leadJ)} AND tipo = 'conclusao') AS c, (SELECT count(*) FROM eventos WHERE lead_id = ${q(leadJ)} AND tipo = 'inicio') AS i`)[0];
  const envios = []; pj.on("request", (r) => { if (r.url().endsWith("/api/v2/resultado")) envios.push(1); });
  await pj.reload(); await esperar(1500);
  await pj.click('.step-btn[data-go="6"]'); await esperar(1000);
  let k = contar();
  record(E, "Recarregar a devolutiva e reabrir o resultado não criam registros", k.r === 1 && k.c === 1 && k.i === 1 && envios.length === 0, `resultados ${k.r} · conclusões ${k.c} · inícios ${k.i} · envios ${envios.length}`);
  const dup = await pj.evaluate(async () => { const S = DC.state; const corpo = JSON.stringify({ diagnostico_id: crypto.randomUUID(), respostas: { profile: S.profile, aq: S.aq, at: S.at, cv: S.cv, rt: S.rt } });
    const rs = await Promise.all([1, 2, 3].map(() => fetch("/api/v2/resultado", { method: "POST", headers: { "Content-Type": "application/json" }, body: corpo }).then((r) => r.json()))); return rs; });
  k = contar();
  record(E, "Mesmas respostas enviadas 3 vezes ao mesmo tempo (outro diagnostico_id): nada novo", k.r === 1 && k.c === 1 && dup.every((x) => x.ok && x.novo === false), `resultados ${k.r} · ${JSON.stringify(dup.map((x) => x.novo))}`);
  await pj.click('.edit-bar [data-go="2"]'); await esperar(300);
  await pj.fill('[data-bind="aq.leads"]', "500");
  await pj.click('.step-btn[data-go="6"]'); await esperar(1500);
  k = contar();
  record(E, "Respostas alteradas e diagnóstico concluído de novo: novo resultado", k.r === 2 && k.c === 2, `resultados ${k.r} · conclusões ${k.c}`);
  await pj.click("#btnRestart"); await pj.click("#mOk"); await esperar(400);
  await pj.click('.hero-cta [data-go="1"]'); await esperar(1200);
  k = contar();
  record(E, "Reiniciar e começar de novo: novo início registrado", k.i === 2, `inícios ${k.i}`);
  const respIgual = pj.waitForResponse((r) => r.url().endsWith("/api/v2/resultado"), { timeout: 15000 });
  await pj.evaluate((s) => { DC.state = s; }, estadoCom(CENARIOS.completo));
  const ri = await (await respIgual).json();
  await esperar(500); k = contar();
  record(E, "Reiniciar e responder igual ao primeiro: reconhecido como repetição (sem novo resultado)", ri.novo === false && k.r === 2 && k.c === 2, `resultados ${k.r} · novo: ${ri.novo}`);
  const inicioDup = await pj.evaluate(async () => { const id = crypto.randomUUID(); const f = () => fetch("/api/v2/evento", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tipo: "inicio", diagnostico_id: id }) }).then((r) => r.status);
    return Promise.all([f(), f(), f()]); });
  k = contar();
  record(E, "Mesmo início enviado 3 vezes: 1 evento", inicioDup.every((s) => s === 200) && k.i === 3, `inícios ${k.i}`);

  /* ---------- F. Segurança ---------- */
  const F = "F. Segurança";
  for (const caminho of ["/ferramenta/", "/ferramenta/motor.js", "/ferramenta/integracao.js"]) {
    const r = await fetch(BASE + caminho, { redirect: "manual" });
    record(F, `Sem sessão: ${caminho} bloqueado (volta ao cadastro)`, r.status === 303 && r.headers.get("location") === "/?cadastro=1", `${r.status} → ${r.headers.get("location")}`);
  }
  const semSessao = async (rota, corpo, cookie) => { const r = await fetch(BASE + rota, { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE, ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(corpo) }); return { s: r.status, j: await r.json(), c: r.headers.get("set-cookie") || "" }; };
  const corpoValido = { diagnostico_id: randomUUID(), respostas: { profile: CENARIOS.minimo.profile, aq: CENARIOS.minimo.aq, at: {}, cv: {}, rt: {} } };
  let r = await semSessao("/api/v2/resultado", corpoValido);
  record(F, "Resultado sem sessão: 401", r.s === 401 && r.j.error === "sessao_invalida", `${r.s}`);
  r = await semSessao("/api/v2/evento", { tipo: "inicio", diagnostico_id: randomUUID() });
  record(F, "Início sem sessão: 401", r.s === 401, `${r.s}`);
  r = await semSessao("/api/v2/resultado", corpoValido, "__Host-acar_acesso=" + "A".repeat(43));
  record(F, "Cookie falsificado: 401 e cookie apagado", r.s === 401 && /Max-Age=0/.test(r.c), `${r.s}`);
  const viaPagina = (rota, corpo, extra = {}) => pj.evaluate(async ([rota, corpo, extra]) => { const r = await fetch(rota, { method: "POST", headers: { "Content-Type": extra.tipo || "application/json" }, body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) }); let j = {}; try { j = await r.json(); } catch (e) { /* vazio */ } return { s: r.status, j }; }, [rota, corpo, extra]);
  const base = await pj.evaluate(() => { const S = DC.state; return { profile: S.profile, aq: S.aq, at: S.at, cv: S.cv, rt: S.rt }; });
  const mut = (f) => { const x = JSON.parse(JSON.stringify(base)); f(x); return { diagnostico_id: randomUUID(), respostas: x }; };
  const casos = [
    ["lead_id enviado pelo navegador", { ...mut(() => {}), lead_id: "00000000-0000-4000-8000-000000000000" }, 422],
    ["bloco desconhecido", mut((x) => { x.admin = {}; }), 422],
    ["campo desconhecido", mut((x) => { x.aq.pontuacao = "100"; }), 422],
    ["opção fora da lista", mut((x) => { x.aq.qualidade = "excelente"; }), 422],
    ["texto longo demais", mut((x) => { x.profile.nome = "x".repeat(81); }), 422],
    ["canal inexistente", mut((x) => { x.aq.canais = { "Canal falso": { leads: "1" } }; }), 422],
    ["mais de 8 subperíodos", mut((x) => { x.cv.evolucao = Array.from({ length: 9 }, () => ({ l: "s", leads: "1", vendas: "1" })); }), 422],
    ["objeção repetida", mut((x) => { x.cv.objecoes = ["preco", "preco"]; }), 422],
    ["número com caractere de controle", mut((x) => { x.aq.leads = "10\u0000"; }), 422],
    ["diagnostico_id inválido", { ...mut(() => {}), diagnostico_id: "123" }, 422],
    ["envio maior que 24 KB", mut((x) => { x.cv.evolucao = [{ l: "a", leads: "1", vendas: "1" }]; x.extra = "x".repeat(25000); }), 413]
  ];
  for (const [nome, corpo, esperado] of casos) { const rr = await viaPagina("/api/v2/resultado", corpo); record(F, `Resultado recusado: ${nome}`, rr.s === esperado, `${rr.s} ${rr.j.error || ""} ${rr.j.campo || ""}`); }
  let rr = await viaPagina("/api/v2/resultado", "nao e json", { tipo: "text/plain" });
  record(F, "Resultado recusado: formato que não é JSON", rr.s === 415, `${rr.s}`);
  rr = await viaPagina("/api/v2/evento", { tipo: "conclusao", diagnostico_id: randomUUID() });
  record(F, "Evento: só \"inicio\" é aceito pelo navegador (conclusão vem com o resultado)", rr.s === 422, `${rr.s}`);
  rr = await viaPagina("/api/v2/evento", { tipo: "inicio", diagnostico_id: randomUUID(), lead_id: "x" });
  record(F, "Evento: lead_id enviado pelo navegador é recusado", rr.s === 422, `${rr.s}`);
  const outraOrigem = await fetch(BASE + "/api/v2/resultado", { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://site-externo.example" }, body: "{}" });
  record(F, "Pedido vindo de outro site: 403", outraOrigem.status === 403, `${outraOrigem.status}`);
  for (const rota of ["/api/v2/resultado", "/api/v2/resultado?id=" + (rowJ[0] || {}).id, "/api/v2/evento"]) {
    const g = await fetch(BASE + rota, { redirect: "manual" });
    record(F, `Não existe leitura de resultados: GET ${rota.slice(0, 32)} → 405`, g.status === 405, `${g.status}`);
  }
  record(F, "Respostas da API sem lead_id, token ou dados pessoais", Object.keys(r1.headers()).length > 0 && JSON.stringify(await r1.json()) === '{"ok":true,"novo":true}', '{"ok":true,"novo":true}');
  const ls = await pj.evaluate(() => JSON.stringify(Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]))));
  const ck = (await ctxJ.cookies()).find((x) => x.name === "__Host-acar_acesso") || {};
  record(F, "Token de sessão fora do JavaScript e do armazenamento do navegador", !!ck.value && ck.httpOnly && !ls.includes(ck.value) && !(await pj.evaluate(() => document.cookie)).includes("acar") && !ls.includes(emailJ) && !ls.includes(leadJ), "HttpOnly · localStorage sem token, e-mail ou lead_id");
  record(F, "Nenhum dado pessoal no endereço da ferramenta", !/[?&](email|whatsapp|nome|lead|token)=/i.test(pj.url()), pj.url());

  // Outra pessoa no mesmo navegador: não vê o progresso da primeira
  await pj.evaluate((s) => { DC.state = { ...s, step: 3, maxStep: 3 }; }, estadoCom(CENARIOS.completo));
  const outra = await cadastrar(pj, { nome: "Outra Pessoa", email: `outra.${Date.now()}@exemplo.com`, whatsapp: "31 98888-1212" });
  await pj.goto(BASE + "/ferramenta/"); await esperar(500);
  const vazio = await pj.evaluate(() => ({ nome: DC.state.profile.nome, max: DC.state.maxStep, ref: document.querySelector('meta[name="acar-ref"]').content }));
  record(F, "Outra pessoa no mesmo navegador começa do zero (não vê respostas da anterior)", outra.status === 200 && vazio.nome === "" && vazio.max === 0 && vazio.ref !== ref, `ref ${vazio.ref}`);
  await cadastrar(pj, { nome: "Joana Prado", email: emailJ, whatsapp: "(21) 99876-1234" });
  await pj.goto(BASE + "/ferramenta/"); await esperar(500);
  const volta = await pj.evaluate(() => ({ nome: DC.state.profile.nome, ref: document.querySelector('meta[name="acar-ref"]').content }));
  record(F, "A primeira pessoa volta (mesmo e-mail e WhatsApp) e reencontra o próprio progresso", volta.ref === ref && volta.nome === CENARIOS.completo.profile.nome, volta.nome);
  const leadOutra = leadPorEmail(outra.email);
  await ctxJ.close();

  /* ---------- G. Falhas ---------- */
  const Gf = "G. Falhas";
  {
    const ctx = await contexto(); const p = await pagina(ctx, "falhas");
    const pes = await cadastrar(p); const lead = leadPorEmail(pes.email);
    await p.goto(BASE + "/ferramenta/"); await esperar(300);
    G.fora = true;
    await p.evaluate((s) => { DC.state = s; }, estadoCom(CENARIOS.saudavel));
    const ok1 = await aguardar(() => d1(`SELECT count(*) AS n FROM resultados WHERE lead_id = ${q(lead)}`)[0].n === 1, 10000);
    await esperar(3000);   // a cópia roda em segundo plano; dá tempo de ela falhar
    const pend = d1(`SELECT sheets_copiado_em, sheets_tentativas FROM resultados WHERE lead_id = ${q(lead)}`)[0] || {};
    record(Gf, "Google fora do ar: resultado salvo no D1, devolutiva exibida, cópia pendente para o reenvio automático", ok1 && (await p.locator(".res-head").count()) === 1 && pend.sheets_copiado_em === null,
      `pendente · tentativas registradas: ${pend.sheets_tentativas}`);
    G.fora = false;
    // Rede fora no envio: devolutiva aparece, envio fica pendente e é feito na próxima visita
    await p.route("**/api/v2/resultado", (r) => r.abort("connectionrefused"));
    await p.evaluate((s) => { DC.state = s; }, estadoCom(CENARIOS.um_atendente));
    await esperar(800);
    const pendente = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("acar_ferramenta_meta_v1_")).map((k) => JSON.parse(localStorage.getItem(k))).some((m) => m.pendente));
    record(Gf, "Sem conexão ao concluir: devolutiva exibida e envio guardado como pendente", (await p.locator(".res-head").count()) === 1 && pendente, "pendente no navegador");
    await p.unroute("**/api/v2/resultado");
    await p.reload(); await esperar(300);
    const ok2 = await aguardar(() => d1(`SELECT count(*) AS n FROM resultados WHERE lead_id = ${q(lead)}`)[0].n === 2, 12000);
    await esperar(800);
    const limpo = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("acar_ferramenta_meta_v1_")).map((k) => JSON.parse(localStorage.getItem(k))).every((m) => !m.pendente));
    record(Gf, "Conexão de volta: envio pendente concluído na visita seguinte, sem duplicar", ok2 && limpo, "2 resultados");
    // Sessão vencida no meio do preenchimento
    d1(`UPDATE acessos SET revogado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE lead_id = ${q(lead)}`);
    await p.evaluate((s) => { DC.state = s; }, estadoCom(CENARIOS.canais_e_retencao));
    await esperar(1200);
    const aviso = await p.textContent("#toast");
    record(Gf, "Sessão vencida ao concluir: devolutiva exibida, aviso para confirmar os dados, nada perdido", (await p.locator(".res-head").count()) === 1 && /confirme seus dados/.test(aviso) && d1(`SELECT count(*) AS n FROM resultados WHERE lead_id = ${q(lead)}`)[0].n === 2, aviso.slice(0, 70));
    await p.goto(BASE + "/ferramenta/");
    const popupAberto = await p.waitForSelector("#cadastro[open]", { timeout: 5000 }).then(() => true).catch(() => false);   // abre depois da consulta de sessão
    record(Gf, "Sessão vencida: a ferramenta volta para o cadastro", new URL(p.url()).pathname === "/" && popupAberto, p.url());
    await cadastrar(p, { nome: pes.nome, email: pes.email, whatsapp: pes.whatsapp });
    await p.goto(BASE + "/ferramenta/"); await esperar(300);
    const ok3 = await aguardar(() => d1(`SELECT count(*) AS n FROM resultados WHERE lead_id = ${q(lead)}`)[0].n === 3, 12000);
    record(Gf, "Após confirmar os dados, o diagnóstico pendente é salvo no cadastro certo", ok3, `resultados do cadastro: ${d1(`SELECT count(*) AS n FROM resultados WHERE lead_id = ${q(lead)}`)[0].n}`);
    await ctx.close();
  }
  record(Gf, "Resultados de cada pessoa ficam só no próprio cadastro", d1(`SELECT count(*) AS n FROM resultados WHERE lead_id = ${q(leadOutra)}`)[0].n === 0, "a outra pessoa não recebeu nenhum resultado");

  /* ---------- H. Identidade visual e marca ---------- */
  const H = "H. Identidade";
  {
    const ctx = await contexto(); const p = await pagina(ctx, "visual");
    await cadastrar(p); await p.goto(BASE + "/ferramenta/"); await esperar(400);
    const textos = [];
    const azuis = new Set(); const botoes = [];
    for (const passo of [0, 1, 2, 3, 4, 5, 6]) {
      await p.evaluate(([s, n]) => { DC.state = { ...s, step: n }; }, [estadoCom(CENARIOS.completo), passo]);
      await esperar(passo === 6 ? 600 : 150);
      textos.push(await p.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll("script, style").forEach((e) => e.remove()); return c.textContent.replace(/\s+/g, " ") + " " + document.title; }));
      (await p.evaluate(() => {
        const out = []; const az = (c) => [...String(c).matchAll(/rgba?\((\d+), (\d+), (\d+)/g)].some((m) => { const [r, g, b] = m.slice(1).map(Number); return b > r + 25 && b > g + 10; });
        for (const e of document.querySelectorAll("body *")) { const s = getComputedStyle(e);
          for (const pr of ["color", "background-color", "border-top-color", "fill", "stroke"]) if (az(s[pr])) out.push(e.tagName + "." + e.className + ":" + pr + "=" + s[pr]);
          if (az(s.backgroundImage)) out.push(e.tagName + ":bg-image"); }
        return out; })).forEach((x) => azuis.add(x));
      botoes.push(...await p.evaluate(() => [...document.querySelectorAll(".btn, .btn-ghost, .link-btn, .cad__enviar")].filter((b) => b.querySelector("svg, img") || /[→←↑↓►▶›»]/.test(b.textContent)).map((b) => b.textContent.trim())));
    }
    const tudo = textos.join(" ");
    const proib = ["Método Conversão", "Fabio Brito", "Diagnóstico de Conversão", "MÉTODO CONVERSÃO", "Nada é enviado", "não são enviados", "só no seu navegador"].filter((x) => tudo.includes(x));
    record(H, "Marca antiga e afirmações de privacidade antigas não aparecem em nenhuma tela", proib.length === 0, proib.join(", ") || "nenhuma");
    record(H, "Marca Diagnóstico ACAR™ · BRT Agência no topo, título, rodapé e relatório", tudo.includes("Diagnóstico ACAR™ | BRT Agência") && tudo.includes("DIAGNÓSTICO ACAR™ · BRT Agência") && tudo.includes("Diagnóstico ACAR™ · BRT Agência · Relatório gerado em") && (await p.textContent(".brand")).includes("BRT"), "ok");
    const PRIV = /Suas respostas ficam salvas neste navegador durante o preenchimento\. Ao concluir, as informações são registradas no sistema da BRT Agência para gerar e armazenar seu diagnóstico\./g;
    const nPriv = textos.slice(0, 2).map((t) => (t.match(PRIV) || []).length);
    record(H, "Texto de privacidade aprovado no rodapé, na tela inicial e no painel de Seu negócio", nPriv[0] === 2 && nPriv[1] === 2, `tela inicial: ${nPriv[0]} · Seu negócio: ${nPriv[1]}`);
    record(H, "Materiais do antigo método ocultos (aguardando aprovação dos novos nomes)", !tudo.includes("Biblioteca de Scripts") && !tudo.includes("Manual de Atendimento Comercial") && !tudo.includes("Material recomendado:"), "ok");
    record(H, "Nenhuma cor azul ou violeta em nenhuma tela (só a paleta da landing e as cores de status)", azuis.size === 0, azuis.size ? [...azuis].slice(0, 4).join(" ; ") : "0 elementos");
    record(H, "Botões só com texto (sem setas, símbolos ou ícones)", botoes.length === 0, botoes.length ? botoes.slice(0, 4).join(" | ") : "ok");
    const vis = await p.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, h: getComputedStyle(document.querySelector(".h-sec")).fontFamily, corpo: getComputedStyle(document.body).fontFamily,
      btn: getComputedStyle(document.querySelector(".btn-primary")).backgroundImage, raio: getComputedStyle(document.querySelector(".btn-primary")).borderRadius }));
    record(H, "Fundo tinta, títulos DM Serif Display, texto Manrope, botões pílula dourados (como a landing)",
      vis.bg === "rgb(11, 11, 12)" && /DM Serif Display/.test(vis.h) && /Manrope/.test(vis.corpo) && /244, 222, 182/.test(vis.btn) && parseFloat(vis.raio) >= 100, `${vis.bg} · ${vis.h.split(",")[0]} · ${vis.corpo.split(",")[0]}`);
    await p.emulateMedia({ media: "print" });
    const imp = await p.evaluate(() => getComputedStyle(document.querySelector(".rep-foot")).display !== "none" && document.querySelector(".rep-foot").textContent.includes("Diagnóstico ACAR™"));
    record(H, "Versão para impressão/PDF com a marca ACAR", imp, "rodapé do relatório");
    await p.emulateMedia({ media: "screen" });
    await ctx.close();
  }

  /* ---------- I. Responsividade ---------- */
  const Z = "I. Responsivo";
  for (const [w, h] of [[320, 640], [375, 667], [390, 844], [768, 1024], [820, 1180], [1440, 900]]) {
    const ctx = await contexto({ viewport: { width: w, height: h }, isMobile: w < 768, hasTouch: w < 768 }); const p = await pagina(ctx, `responsivo-${w}`);
    await cadastrar(p); await p.goto(BASE + "/ferramenta/"); await esperar(300);
    const problemas = [];
    for (const passo of [0, 1, 2, 3, 4, 5, 6]) {
      await p.evaluate(([s, n]) => { DC.state = { ...s, step: n }; }, [estadoCom(CENARIOS.completo), passo]);
      await esperar(passo === 6 ? 500 : 120);
      const o = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (o > 0) problemas.push(`tela ${passo}: +${o}px`);
      if ((w === 375 || w === 1440) && [0, 3, 6].includes(passo)) await p.screenshot({ path: path.join(CAPTURAS, `ferramenta-${w}-tela${passo}.png`), fullPage: passo === 6 });
    }
    const alvo = await p.evaluate(() => Math.min(...[...document.querySelectorAll(".btn")].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect().height)));
    record(Z, `${w}px: todas as 7 telas sem rolagem lateral`, problemas.length === 0, problemas.join(", ") || "ok");
    record(Z, `${w}px: botões com área de toque ≥ 44px`, alvo >= 44, `${Math.round(alvo)}px`);
    await ctx.close();
  }
} catch (err) {
  record("Execução", "Testes executados até o fim", false, (err && err.message ? err.message : String(err)).split("\n")[0]);
} finally {
  await parar(); await browser.close(); google.close();
}

record("F. Segurança", "Sem erros de JavaScript em nenhuma página", errosJS.length === 0, errosJS.slice(0, 3).join(" | ") || "nenhum");
const vazou = ["@exemplo.com", "Joana Prado", "99876-1234", "BEGIN PRIVATE KEY", "__Host-acar_acesso="].filter((s) => log.includes(s));
record("F. Segurança", "Logs do Worker sem dados pessoais, token ou chave", vazou.length === 0, vazou.join(", ") || "limpos");

const aprovados = results.filter((r) => r.ok).length, reprovados = results.length - aprovados;
console.log(`\nCapturas de tela: ${path.relative(ROOT, CAPTURAS)}/`);
console.log(`Resumo: ${aprovados} aprovados · ${reprovados} reprovados · ${results.length} testes`);
setTimeout(() => process.exit(reprovados ? 1 : 0), 500);
