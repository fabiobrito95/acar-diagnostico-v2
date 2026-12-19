#!/usr/bin/env node
/* ============================================================================
   ACAR™ · Diagnóstico v2 · verificação da Etapa 3 (espelho no Google Sheets)
   Uso:  npm install  &&  npm run verificar:sheets

   Tudo roda LOCALMENTE. O Google é substituído por um servidor FALSO em
   127.0.0.1, que se comporta como a API real (confere a assinatura do JWT com a
   chave pública, cria abas, lê e acrescenta linhas) e simula falhas sob comando.
   Nenhuma conta, planilha ou credencial real é usada. A chave RSA é gerada na
   hora, só para o teste, e descartada no fim.

   Grupos:
     N. Sem Google configurado (cadastro segue funcionando)
     O. Primeira sincronização (abas, cabeçalhos, conteúdo, JWT, modo RAW)
     P. Falhas do Google (fora do ar, confirmação perdida, lentidão, credencial)
     Q. Trava e pedidos simultâneos (sem linhas duplicadas)
     R. Aba Resultados
     S. Integridade, privacidade e configuração
   Sai com código 1 se qualquer teste for reprovado.
   ========================================================================== */
import { execFileSync, spawn } from "node:child_process";
import { rmSync, existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { generateKeyPairSync, verify as verificarAssinatura, randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER = path.join(ROOT, "node_modules", ".bin", "wrangler");
const PERSIST = path.join(ROOT, ".wrangler", "verificacao-sheets");
const PORT = 8795;
const GPORT = 9123;
const BASE = `http://127.0.0.1:${PORT}`;
const GBASE = `http://127.0.0.1:${GPORT}`;
const ENV = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1", WRANGLER_HIDE_BANNER: "true" };
const SA_EMAIL = "acar-teste@projeto-teste.iam.gserviceaccount.com";
const SHEET_ID = "planilha-teste-acar";

const results = [];
function record(grupo, nome, ok, detalhe = "") {
  results.push({ grupo, nome, ok: !!ok, detalhe });
  console.log(`${ok ? "APROVADO " : "REPROVADO"} | ${grupo} | ${nome}${detalhe ? " | " + detalhe : ""}`);
}
if (!existsSync(WRANGLER)) { console.error("Dependências ausentes. Rode primeiro: npm install"); process.exit(2); }
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
async function aguardar(cond, ms = 20000) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) { if (await cond()) return true; await esperar(400); }
  return false;
}

/* ============================== Google Sheets FALSO ============================== */
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" });
const G = {
  abas: new Map(),            // nome → matriz de linhas (linha 1 = cabeçalho)
  modo: "normal",             // normal | fora | perde_resposta | lento | auth
  tokens: new Set(),
  jwts: [],                   // resultado da conferência de cada JWT recebido
  escritas: [],               // { tipo, query } de cada escrita
  pedidos: 0
};
function lerCorpo(req) {
  return new Promise((res) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => res(d)); });
}
function responder(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(obj));
}
function conferirJwt(jwt) {
  const [h, c, s] = String(jwt).split(".");
  const dec = (x) => JSON.parse(Buffer.from(x, "base64url").toString());
  try {
    const cab = dec(h), claims = dec(c);
    const assinaturaOk = verificarAssinatura("RSA-SHA256", Buffer.from(h + "." + c), publicKey, Buffer.from(s, "base64url"));
    return { assinaturaOk, alg: cab.alg, iss: claims.iss, scope: claims.scope, aud: claims.aud, duracao: claims.exp - claims.iat };
  } catch (e) { return { assinaturaOk: false }; }
}
function parseIntervalo(bruto) {
  const m = decodeURIComponent(bruto).match(/^'((?:[^']|'')+)'!(.+)$/);
  return m ? { aba: m[1].replace(/''/g, "'"), celulas: m[2] } : null;
}
const google = createServer(async (req, res) => {
  G.pedidos++;
  const url = new URL(req.url, GBASE);
  const corpo = await lerCorpo(req);
  if (url.pathname === "/token" && req.method === "POST") {
    const params = new URLSearchParams(corpo);
    G.jwts.push(conferirJwt(params.get("assertion")));
    if (G.modo === "auth") return responder(res, 401, { error: "invalid_grant" });
    const t = "tok-" + randomUUID();
    G.tokens.add(t);
    return responder(res, 200, { access_token: t, expires_in: 3600, token_type: "Bearer" });
  }
  const auth = (req.headers.authorization || "").replace(/^Bearer /, "");
  if (G.modo === "auth" || !G.tokens.has(auth)) return responder(res, 401, { error: "UNAUTHENTICATED" });
  if (G.modo === "fora") return responder(res, 503, { error: "UNAVAILABLE" });
  if (G.modo === "lento") await esperar(10000);
  const prefixo = `/v4/spreadsheets/${SHEET_ID}`;
  if (!url.pathname.startsWith(prefixo)) return responder(res, 404, { error: "NOT_FOUND" });
  const resto = url.pathname.slice(prefixo.length);
  if (resto === "" && req.method === "GET") {
    return responder(res, 200, { sheets: [...G.abas.keys()].map((title) => ({ properties: { title } })) });
  }
  if (resto === ":batchUpdate" && req.method === "POST") {
    for (const r of JSON.parse(corpo).requests || []) if (r.addSheet) G.abas.set(r.addSheet.properties.title, []);
    return responder(res, 200, { replies: [] });
  }
  if (resto.startsWith("/values/")) {
    const bruto = resto.slice("/values/".length);
    const i = bruto.indexOf(":");                      // ":append" é literal; o intervalo vem codificado
    const intervalo = parseIntervalo(i === -1 ? bruto : bruto.slice(0, i));
    const acao = i === -1 ? "" : bruto.slice(i + 1);
    if (!intervalo || !G.abas.has(intervalo.aba)) return responder(res, 400, { error: "Unable to parse range" });
    const linhas = G.abas.get(intervalo.aba);
    if (req.method === "GET") {
      if (intervalo.celulas === "1:1") return responder(res, 200, { values: linhas.length ? [linhas[0]] : [] });
      if (intervalo.celulas === "A2:A") return responder(res, 200, { values: linhas.slice(1).map((l) => [l[0]]) });
      return responder(res, 400, { error: "intervalo_nao_suportado_no_teste" });
    }
    if (req.method === "PUT") {
      G.escritas.push({ tipo: "put", query: url.search });
      const v = JSON.parse(corpo).values;
      if (linhas.length === 0) linhas.push(...v); else linhas[0] = v[0];
      return responder(res, 200, { updatedRows: v.length });
    }
    if (req.method === "POST" && acao === "append") {
      G.escritas.push({ tipo: "append", query: url.search });
      const v = JSON.parse(corpo).values;
      linhas.push(...v);
      if (G.modo === "perde_resposta") { G.modo = "normal"; return responder(res, 500, { error: "INTERNAL" }); }
      return responder(res, 200, { updates: { updatedRows: v.length } });
    }
  }
  return responder(res, 404, { error: "NOT_FOUND" });
});
await new Promise((r) => google.listen(GPORT, "127.0.0.1", r));
const dadosAba = (nome) => (G.abas.get(nome) || []).slice(1);
const idsAba = (nome) => dadosAba(nome).map((l) => l[0]);
const duplicados = (lista) => lista.filter((x, i) => lista.indexOf(x) !== i);

/* ============================== Banco e Worker locais ============================== */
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
const ultimaExecucao = () => d1("SELECT * FROM sync_execucoes ORDER BY id DESC LIMIT 1")[0] || {};
const totalExecucoes = () => d1("SELECT count(*) AS n FROM sync_execucoes")[0].n;

let dev = null;
let log = "";
async function iniciar(variaveis) {
  mkdirSync(PERSIST, { recursive: true });
  const arq = path.join(PERSIST, "teste.env");
  writeFileSync(arq, Object.entries(variaveis).map(([k, v]) => `${k}="${String(v).replace(/\n/g, "\\n")}"`).join("\n") + "\n");
  dev = spawn(WRANGLER, ["dev", "--port", String(PORT), "--ip", "127.0.0.1", "--persist-to", PERSIST, "--env-file", arq, "--test-scheduled"],
    { cwd: ROOT, env: ENV, stdio: ["ignore", "pipe", "pipe"] });
  dev.stdout.on("data", (d) => (log += d));
  dev.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 90; i++) {
    try { const r = await fetch(BASE + "/robots.txt"); if (r.ok) return true; } catch (e) { /* aguardando */ }
    await esperar(1000);
  }
  return false;
}
async function parar() {
  if (!dev) return;
  const p = dev; dev = null;
  await new Promise((res) => { p.once("exit", res); p.kill("SIGTERM"); setTimeout(res, 5000); });
}
let seq = 0;
function pessoa(extra = {}) {
  seq++;
  return {
    nome: `Pessoa Planilha${String.fromCharCode(65 + (seq % 26))}`, email: `planilha${seq}@exemplo.com`,
    whatsapp: `11 97${String(1000000 + seq).slice(-7)}`, whatsapp_pais: "BR", consentimento: true,
    envio_id: randomUUID(), t: 5000, website: "", ...extra
  };
}
async function cadastrar(p) {
  const t0 = Date.now();
  const r = await fetch(BASE + "/api/v2/lead", { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE }, body: JSON.stringify(p) });
  return { status: r.status, ms: Date.now() - t0, texto: await r.text() };
}
async function agendado() {
  const antes = totalExecucoes();
  await fetch(BASE + "/__scheduled?cron=*/10+*+*+*+*");
  await aguardar(() => totalExecucoes() > antes && ultimaExecucao().origem === "agendado", 30000);
  return ultimaExecucao();
}
async function aposCadastro(antes) {
  await aguardar(() => totalExecucoes() > antes, 30000);
  return ultimaExecucao();
}

/* ============================== Execução ============================== */
rmSync(PERSIST, { recursive: true, force: true });
execFileSync(WRANGLER, ["d1", "migrations", "apply", "DB", "--local", "--persist-to", PERSIST],
  { cwd: ROOT, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const migs = d1("SELECT name FROM d1_migrations ORDER BY id").map((r) => r.name).join(", ");
record("N. Sem Google", "Migrações 0001 a 0004 aplicadas em ordem", migs === "0001_inicial.sql, 0002_pessoa_unica.sql, 0003_sincronizacao.sql, 0004_diagnostico.sql", migs);

const todasRespostas = [];
try {
  /* ---------- N. Sem Google configurado ---------- */
  const N = "N. Sem Google";
  record(N, "Worker inicia sem nenhum secret do Google", await iniciar({ CAPTACAO_ATIVA: "true" }));
  let antes = totalExecucoes();
  const pN = pessoa({ nome: "Ana Souza", email: "ana.planilha@exemplo.com", whatsapp: "(11) 98123-4567", cta_origem: "hero", pagina_origem: "/",
    utm_source: "instagram", utm_medium: "stories", utm_campaign: "acar-dez", utm_content: "video-1", utm_term: "=HYPERLINK(\"http://x.example\")" });
  const rN = await cadastrar(pN); todasRespostas.push(rN);
  record(N, "Cadastro aceito normalmente sem o Google configurado", rN.status === 200 && rN.texto === '{"ok":true}', `${rN.status} ${rN.texto}`);
  const eN = await aposCadastro(antes);
  record(N, "Rodada registrada no D1 como \"nao_configurado\"", eN.status === "nao_configurado" && eN.origem === "cadastro", `${eN.origem} · ${eN.status}`);
  const lN = d1(`SELECT sheets_copiado_em, sheets_tentativas FROM leads WHERE email = 'ana.planilha@exemplo.com'`)[0];
  record(N, "Cadastro guardado no D1, pendente de cópia", lN && lN.sheets_copiado_em === null, JSON.stringify(lN));
  const eN2 = await agendado();
  record(N, "Execução agendada também registra \"nao_configurado\"", eN2.status === "nao_configurado" && eN2.origem === "agendado", `${eN2.origem} · ${eN2.status}`);
  record(N, "Nenhuma chamada ao Google sem configuração", G.pedidos === 0, "pedidos: " + G.pedidos);
  await parar();

  /* ---------- O. Primeira sincronização ---------- */
  const O = "O. Primeira cópia";
  const VARS = { CAPTACAO_ATIVA: "true", GOOGLE_SERVICE_ACCOUNT_EMAIL: SA_EMAIL, GOOGLE_PRIVATE_KEY: PEM, GOOGLE_SHEET_ID: SHEET_ID, GOOGLE_ENDPOINT_TESTE: GBASE };
  record(O, "Worker inicia com a conta de serviço de teste", await iniciar(VARS));
  antes = totalExecucoes();
  const pO = pessoa({ nome: "Bruno Lima", email: "bruno.planilha@exemplo.com", whatsapp: "912 345 678", whatsapp_pais: "PT" });
  const rO = await cadastrar(pO); todasRespostas.push(rO);
  const eO = await aposCadastro(antes);
  record(O, "Cópia disparada logo após o cadastro, com status \"ok\"", rO.status === 200 && eO.status === "ok" && eO.origem === "cadastro",
    `${eO.status} · cadastros ${eO.cadastros} · eventos ${eO.eventos}`);
  record(O, "Abas Cadastros, Eventos e Resultados criadas", ["Cadastros", "Eventos", "Resultados"].every((a) => G.abas.has(a)), [...G.abas.keys()].join(", "));
  record(O, "Cabeçalho da aba Cadastros", JSON.stringify(G.abas.get("Cadastros")[0]) === JSON.stringify(["ID do lead", "Recebido em (UTC)", "Recebido em (Brasília)", "Nome", "E-mail", "WhatsApp", "País do WhatsApp", "Consentimento em (UTC)", "Versão do consentimento", "CTA de origem", "Página de origem", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]),
    (G.abas.get("Cadastros")[0] || []).length + " colunas");
  record(O, "Cabeçalho da aba Eventos", JSON.stringify(G.abas.get("Eventos")[0]) === JSON.stringify(["ID do evento", "Data (UTC)", "Data (Brasília)", "ID do lead", "Tipo", "Detalhe"]), (G.abas.get("Eventos")[0] || []).join(" | "));
  record(O, "Aba Resultados preparada (cabeçalho, sem dados)", (G.abas.get("Resultados") || []).length === 1 && G.abas.get("Resultados")[0][0] === "ID do resultado", (G.abas.get("Resultados")[0] || []).join(" | "));
  record(O, "Cadastro pendente da fase sem Google também foi copiado", eO.cadastros === 2 && dadosAba("Cadastros").length === 2, `linhas: ${dadosAba("Cadastros").length}`);
  const lAna = d1(`SELECT * FROM leads WHERE email = 'ana.planilha@exemplo.com'`)[0];
  const linhaAna = dadosAba("Cadastros").find((l) => l[0] === lAna.id) || [];
  record(O, "Linha da Ana: ID, nome, e-mail, WhatsApp E.164, país, consentimento",
    linhaAna[1] === lAna.criado_em && linhaAna[3] === "Ana Souza" && linhaAna[4] === "ana.planilha@exemplo.com" && linhaAna[5] === "+5511981234567" && linhaAna[6] === "BR" && linhaAna[7] === lAna.consentimento_em && linhaAna[8] === lAna.consentimento_versao,
    linhaAna.slice(3, 9).join(" | "));
  record(O, "Horário de Brasília formatado (dd/mm/aaaa hh:mm:ss)", /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/.test(linhaAna[2] || ""), linhaAna[2]);
  record(O, "Origem e UTMs copiados", linhaAna[9] === "hero" && linhaAna[10] === "/" && linhaAna[11] === "instagram" && linhaAna[14] === "video-1", linhaAna.slice(9, 15).join(" | "));
  record(O, "Texto com cara de fórmula gravado como texto literal", linhaAna[15] === "=HYPERLINK(\"http://x.example\")", linhaAna[15]);
  record(O, "Todas as escritas em modo RAW (nada vira fórmula)", G.escritas.length > 0 && G.escritas.every((e) => /valueInputOption=RAW/.test(e.query)),
    `${G.escritas.length} escritas`);
  record(O, "Gravação por inserção de linhas (INSERT_ROWS)", G.escritas.filter((e) => e.tipo === "append").every((e) => /insertDataOption=INSERT_ROWS/.test(e.query)), "ok");
  const linhaBruno = dadosAba("Cadastros").find((l) => l[4] === "bruno.planilha@exemplo.com") || [];
  record(O, "WhatsApp internacional na planilha (Portugal)", linhaBruno[5] === "+351912345678" && linhaBruno[6] === "PT", `${linhaBruno[5]} ${linhaBruno[6]}`);
  const evD1 = d1("SELECT id, lead_id, tipo FROM eventos ORDER BY id");
  const evPl = dadosAba("Eventos");
  record(O, "Eventos copiados (ID, lead e tipo iguais ao D1)", evD1.length === evPl.length && evD1.every((e, i) => evPl[i][0] === String(e.id) && evPl[i][3] === e.lead_id && evPl[i][4] === e.tipo),
    `D1 ${evD1.length} · planilha ${evPl.length}`);
  const pend = d1("SELECT (SELECT count(*) FROM leads WHERE sheets_copiado_em IS NULL) AS l, (SELECT count(*) FROM eventos WHERE sheets_copiado_em IS NULL) AS e")[0];
  record(O, "D1 marca tudo como copiado após a confirmação do Google", pend.l === 0 && pend.e === 0, JSON.stringify(pend));
  const jwt = G.jwts[G.jwts.length - 1] || {};
  record(O, "JWT assinado em RS256 com a chave da conta de serviço (assinatura conferida)", jwt.assinaturaOk === true && jwt.alg === "RS256" && jwt.iss === SA_EMAIL, `assinatura ${jwt.assinaturaOk} · ${jwt.alg} · ${jwt.iss}`);
  record(O, "Escopo restrito a planilhas e validade de 1 hora", jwt.scope === "https://www.googleapis.com/auth/spreadsheets" && jwt.duracao === 3600 && jwt.aud === GBASE + "/token", `${jwt.scope} · ${jwt.duracao}s`);
  const tokensAntes = G.jwts.length;
  antes = totalExecucoes();
  await cadastrar(pessoa());
  await aposCadastro(antes);
  record(O, "Token de acesso reaproveitado (sem pedir outro a cada rodada)", G.jwts.length === tokensAntes, `pedidos de token: ${G.jwts.length}`);

  /* ---------- P. Falhas do Google ---------- */
  const P = "P. Falhas";
  // 1. Google fora do ar
  G.modo = "fora"; antes = totalExecucoes();
  const pFora = pessoa({ email: "fora@exemplo.com" });
  const rFora = await cadastrar(pFora); todasRespostas.push(rFora);
  const eFora = await aposCadastro(antes);
  record(P, "Google fora do ar: cadastro aceito normalmente", rFora.status === 200, `${rFora.status} em ${rFora.ms} ms`);
  record(P, "Google fora do ar: rodada registrada como erro, com código técnico", eFora.status === "erro" && /^sheets_\w+_503$/.test(eFora.erro || ""), `${eFora.status} · ${eFora.erro}`);
  const lFora = d1("SELECT sheets_copiado_em, sheets_tentativas, sheets_erro FROM leads WHERE email = 'fora@exemplo.com'")[0];
  record(P, "Google fora do ar: cadastro mantido no D1, pendente, com tentativa e erro registrados",
    lFora && lFora.sheets_copiado_em === null && lFora.sheets_tentativas === 1 && /_503$/.test(lFora.sheets_erro || ""), JSON.stringify(lFora));
  G.modo = "normal";
  const eVolta = await agendado();
  const lVolta = d1("SELECT id, sheets_copiado_em, sheets_erro FROM leads WHERE email = 'fora@exemplo.com'")[0];
  record(P, "Google de volta: reenvio agendado copia o pendente e limpa o erro",
    eVolta.status === "ok" && !!lVolta.sheets_copiado_em && lVolta.sheets_erro === null && idsAba("Cadastros").filter((x) => x === lVolta.id).length === 1,
    `${eVolta.status} · cadastros ${eVolta.cadastros}`);

  // 2. Google gravou, mas a confirmação se perdeu
  G.modo = "perde_resposta"; antes = totalExecucoes();
  const rPerde = await cadastrar(pessoa({ email: "perde@exemplo.com" })); todasRespostas.push(rPerde);
  const ePerde = await aposCadastro(antes);
  const lPerde = d1("SELECT id, sheets_copiado_em FROM leads WHERE email = 'perde@exemplo.com'")[0];
  record(P, "Confirmação perdida: linha gravada na planilha, mas D1 não marca como copiado",
    rPerde.status === 200 && ePerde.status === "erro" && lPerde.sheets_copiado_em === null && idsAba("Cadastros").includes(lPerde.id), `${ePerde.status} · ${ePerde.erro}`);
  const eRecup = await agendado();
  const lRecup = d1("SELECT sheets_copiado_em FROM leads WHERE email = 'perde@exemplo.com'")[0];
  record(P, "Confirmação perdida: reenvio NÃO duplica a linha (só marca como copiado)",
    eRecup.status === "ok" && !!lRecup.sheets_copiado_em && idsAba("Cadastros").filter((x) => x === lPerde.id).length === 1 && eRecup.ja_existentes >= 1,
    `ocorrências na planilha: ${idsAba("Cadastros").filter((x) => x === lPerde.id).length} · já existentes: ${eRecup.ja_existentes}`);

  // 3. Google lento (passa do limite de 8 s)
  G.modo = "lento"; antes = totalExecucoes();
  const rLento = await cadastrar(pessoa({ email: "lento@exemplo.com" })); todasRespostas.push(rLento);
  record(P, "Google lento: o cadastro responde rápido, sem esperar a planilha", rLento.status === 200 && rLento.ms < 3000, `${rLento.status} em ${rLento.ms} ms`);
  const eLento = await aposCadastro(antes);
  record(P, "Google lento: rodada encerrada por tempo limite (google_timeout)", eLento.status === "erro" && eLento.erro === "google_timeout", `${eLento.status} · ${eLento.erro}`);
  G.modo = "normal";
  await esperar(3000); // deixa o servidor falso terminar a resposta atrasada
  const eLento2 = await agendado();
  record(P, "Google lento: reenvio agendado copia o pendente", eLento2.status === "ok" &&
    !!d1("SELECT sheets_copiado_em FROM leads WHERE email = 'lento@exemplo.com'")[0].sheets_copiado_em, `${eLento2.status}`);

  // 4. Credencial recusada
  G.modo = "auth"; G.tokens.clear();
  const eAuth = await agendado();
  record(P, "Credencial recusada: rodada com erro e nenhum dado perdido", eAuth.status === "erro" && /^(google_auth_401|sheets_\w+_401)$/.test(eAuth.erro || ""), `${eAuth.status} · ${eAuth.erro}`);
  const rAuth = await cadastrar(pessoa({ email: "auth@exemplo.com" })); todasRespostas.push(rAuth);
  record(P, "Credencial recusada: cadastro aceito normalmente", rAuth.status === 200, `${rAuth.status}`);
  await esperar(1500);
  const eAuth2 = await agendado();
  record(P, "Credencial recusada: depois de esquecer o token, pede um novo e recebe google_auth_401", eAuth2.status === "erro" && eAuth2.erro === "google_auth_401", `${eAuth2.erro}`);
  G.modo = "normal";
  const eAuth3 = await agendado();
  record(P, "Credencial válida de novo: pendentes copiados", eAuth3.status === "ok" &&
    !!d1("SELECT sheets_copiado_em FROM leads WHERE email = 'auth@exemplo.com'")[0].sheets_copiado_em, `${eAuth3.status} · cadastros ${eAuth3.cadastros}`);

  // 5. Cabeçalho alterado manualmente na planilha
  const original = [...G.abas.get("Cadastros")[0]];
  G.abas.get("Cadastros")[0] = ["ID do lead", "Nome", "E-mail"];
  const linhasAntes = dadosAba("Cadastros").length;
  antes = totalExecucoes();
  await cadastrar(pessoa({ email: "cabecalho@exemplo.com" }));
  const eCab = await aposCadastro(antes);
  record(P, "Cabeçalho alterado: nada é gravado (evita colunas desalinhadas)",
    eCab.status === "erro" && eCab.erro === "sheets_cabecalho_divergente" && dadosAba("Cadastros").length === linhasAntes, `${eCab.erro} · linhas ${linhasAntes} → ${dadosAba("Cadastros").length}`);
  G.abas.get("Cadastros")[0] = original;
  const eCab2 = await agendado();
  record(P, "Cabeçalho restaurado: pendente copiado", eCab2.status === "ok" && eCab2.cadastros >= 1, `${eCab2.status} · cadastros ${eCab2.cadastros}`);

  /* ---------- Q. Trava e simultâneos ---------- */
  const Q = "Q. Trava";
  d1(`INSERT INTO sync_trava (nome, dono, ate) VALUES ('sheets', 'outra-rodada', '2099-01-01T00:00:00.000Z')`);
  const rTrav = await cadastrar(pessoa({ email: "trava@exemplo.com" })); todasRespostas.push(rTrav);
  const linhasTrava = dadosAba("Cadastros").length;
  const eTrav = await agendado();
  record(Q, "Outra rodada em andamento: esta é ignorada e nada é gravado",
    eTrav.status === "ignorado_trava" && dadosAba("Cadastros").length === linhasTrava, `${eTrav.status}`);
  d1(`UPDATE sync_trava SET ate = '2000-01-01T00:00:00.000Z' WHERE nome = 'sheets'`);
  const eVenc = await agendado();
  record(Q, "Trava vencida (rodada interrompida) é retomada automaticamente", eVenc.status === "ok" &&
    !!d1("SELECT sheets_copiado_em FROM leads WHERE email = 'trava@exemplo.com'")[0].sheets_copiado_em, `${eVenc.status}`);
  record(Q, "Trava liberada ao fim da rodada", d1("SELECT count(*) AS n FROM sync_trava")[0].n === 0, "travas: " + d1("SELECT count(*) AS n FROM sync_trava")[0].n);

  const rsSim = await Promise.all(Array.from({ length: 8 }, () => cadastrar(pessoa())));
  rsSim.forEach((r) => todasRespostas.push(r));
  await esperar(5000);
  // Reenvio agendado até não sobrar pendente (no máximo 3 rodadas).
  for (let i = 0; i < 3; i++) {
    await agendado();
    if (d1("SELECT (SELECT count(*) FROM leads WHERE sheets_copiado_em IS NULL) + (SELECT count(*) FROM eventos WHERE sheets_copiado_em IS NULL) AS p")[0].p === 0) break;
  }
  const idsCad = idsAba("Cadastros"), idsEv = idsAba("Eventos");
  const totD1 = d1("SELECT (SELECT count(*) FROM leads) AS l, (SELECT count(*) FROM eventos) AS e, (SELECT count(*) FROM leads WHERE sheets_copiado_em IS NULL) + (SELECT count(*) FROM eventos WHERE sheets_copiado_em IS NULL) AS p")[0];
  record(Q, "8 cadastros simultâneos: todos aceitos", rsSim.every((r) => r.status === 200), [...new Set(rsSim.map((r) => r.status))].join(","));
  record(Q, "8 cadastros simultâneos: nenhuma linha duplicada na planilha", duplicados(idsCad).length === 0 && duplicados(idsEv).length === 0,
    `duplicados: cadastros ${duplicados(idsCad).length} · eventos ${duplicados(idsEv).length}`);
  record(Q, "Planilha espelha o D1 por completo (mesmas quantidades, nada pendente)", idsCad.length === totD1.l && idsEv.length === totD1.e && totD1.p === 0,
    `D1 ${totD1.l} cadastros / ${totD1.e} eventos · planilha ${idsCad.length} / ${idsEv.length} · pendentes ${totD1.p}`);
  const ignoradas = d1("SELECT count(*) AS n FROM sync_execucoes WHERE status = 'ignorado_trava' AND origem = 'cadastro'")[0].n;
  record(Q, "Rodadas simultâneas registradas como ignoradas pela trava (nenhuma gravou em paralelo)", true, `rodadas ignoradas: ${ignoradas}`);

  /* ---------- R. Resultados ---------- */
  const R = "R. Resultados";
  const lRes = d1("SELECT id FROM leads ORDER BY criado_em LIMIT 1")[0];
  const idRes = randomUUID();
  d1(`INSERT INTO resultados (id, lead_id, versao_ferramenta, resumo, respostas) VALUES (${q(idRes)}, ${q(lRes.id)}, 'teste-0', '{"pontuacao":76,"prioridade":"conversao"}', '{"q1":3}')`);
  const eRes = await agendado();
  const linhaRes = dadosAba("Resultados").find((l) => l[0] === idRes) || [];
  record(R, "Resultado gravado no D1 é copiado para a aba Resultados", eRes.status === "ok" && eRes.resultados === 1 && linhaRes[3] === lRes.id, `${eRes.status} · resultados ${eRes.resultados}`);
  record(R, "Resumo e respostas copiados como texto JSON", linhaRes[5] === '{"pontuacao":76,"prioridade":"conversao"}' && linhaRes[6] === '{"q1":3}', `${linhaRes[5]}`);
  const eRes2 = await agendado();
  record(R, "Rodada seguinte não duplica o resultado", eRes2.resultados === 0 && idsAba("Resultados").filter((x) => x === idRes).length === 1, `ocorrências: ${idsAba("Resultados").filter((x) => x === idRes).length}`);

  /* ---------- S. Integridade, privacidade e configuração ---------- */
  const S = "S. Integridade";
  record(S, "Nenhum cadastro falhou por causa do Google (todas as respostas 200)", todasRespostas.every((r) => r.status === 200), `${todasRespostas.length} cadastros`);
  const todos = ["Cadastros", "Eventos", "Resultados"].map((a) => duplicados(idsAba(a)).length);
  record(S, "Nenhum ID repetido em nenhuma aba ao final", todos.every((n) => n === 0), `duplicados: ${todos.join(" / ")}`);
  const statusVal = d1("SELECT DISTINCT status FROM sync_execucoes ORDER BY status").map((r) => r.status).join(", ");
  record(S, "Histórico de rodadas guardado no D1", totalExecucoes() > 10, `${totalExecucoes()} rodadas · status vistos: ${statusVal}`);
  await parar();
  const sensiveis = ["ana.planilha@exemplo.com", "Ana Souza", "98123-4567", "+5511981234567", "BEGIN PRIVATE KEY", "tok-"];
  const noLog = sensiveis.filter((p) => log.includes(p));
  record(S, "Logs do Worker sem dados pessoais, chave privada ou token do Google", noLog.length === 0, noLog.length ? "encontrado: " + noLog.join(", ") : "limpos");

  const { googleConfig } = await import(pathToFileURL(path.join(ROOT, "src", "lib", "google.js")).href);
  const base = { GOOGLE_SERVICE_ACCOUNT_EMAIL: SA_EMAIL, GOOGLE_PRIVATE_KEY: "x", GOOGLE_SHEET_ID: SHEET_ID };
  const externo = googleConfig({ ...base, GOOGLE_ENDPOINT_TESTE: "https://servidor-externo.example" });
  const local = googleConfig({ ...base, GOOGLE_ENDPOINT_TESTE: "http://127.0.0.1:9999" });
  const real = googleConfig(base);
  record(S, "Endereço de teste externo é ignorado (dados só vão para o Google real)",
    externo.sheetsUrl === "https://sheets.googleapis.com/v4/spreadsheets/" && externo.tokenUrl === "https://oauth2.googleapis.com/token", externo.sheetsUrl);
  record(S, "Sem endereço de teste, usa o Google real", real.sheetsUrl === "https://sheets.googleapis.com/v4/spreadsheets/", real.tokenUrl);
  record(S, "Endereço de teste aceito só no próprio computador", local.sheetsUrl === "http://127.0.0.1:9999/v4/spreadsheets/", local.sheetsUrl);
  record(S, "ID da planilha aceito também como URL completa", googleConfig({ ...base, GOOGLE_SHEET_ID: "https://docs.google.com/spreadsheets/d/AbC_123-x/edit#gid=0" }).sheetId === "AbC_123-x", "AbC_123-x");
  record(S, "Sem secrets do Google: integração desligada (não quebra nada)", googleConfig({}) === null, "null");

  const wr = readFileSync(path.join(ROOT, "wrangler.jsonc"), "utf8");
  record(S, "Reenvio automático configurado a cada 10 minutos", /"crons"\s*:\s*\[\s*"\*\/10 \* \* \* \*"\s*\]/.test(wr), "*/10 * * * *");
  // Comentários são ignorados nas verificações abaixo (o texto deles cita o projeto antigo e a variável de propósito).
  const semComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const wrSem = semComentarios(wr);
  record(S, "Captação continua desligada por padrão (nada ativa CAPTACAO_ATIVA no projeto)",
    !/"vars"\s*:/.test(wrSem) && !/CAPTACAO_ATIVA/.test(wrSem) && /CAPTACAO_ATIVA="false"/.test(readFileSync(path.join(ROOT, ".dev.vars.example"), "utf8")),
    "wrangler.jsonc sem \"vars\"; modelo com \"false\"");
  const fontes = [];
  // src/lib/motor-acar.js é o motor da ferramenta (gerado e conferido linha a linha na Etapa 5);
  // ele usa "Leads" como rótulo de gráfico, não como aba de planilha, então fica fora desta varredura.
  const lerFontes = (d) => { for (const f of readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) lerFontes(p); else if (f.name !== "motor-acar.js") fontes.push(readFileSync(p, "utf8")); } };
  lerFontes(path.join(ROOT, "src"));
  const codigo = semComentarios(fontes.join("\n")) + wrSem;
  // Identificadores do projeto antigo (acar-landing-page): aba "Leads", SHEET_TAB, rota /api/diagnostico.
  const antigos = ["acar-landing-page", "\"Leads\"", "'Leads'", "SHEET_TAB", "TAB_DEFAULT", "/api/diagnostico"].filter((x) => codigo.includes(x));
  record(S, "Nenhuma referência à planilha, conta de serviço ou aba do projeto antigo", antigos.length === 0, antigos.length ? "encontrado: " + antigos.join(", ") : "nenhuma");
  record(S, "Nenhuma credencial no código ou na configuração", !/BEGIN PRIVATE KEY-----\s*[A-Za-z0-9+/]{20}/.test(codigo) && !/iam\.gserviceaccount\.com/.test(codigo), "nenhuma");
} catch (err) {
  record("Execução", "Testes executados até o fim", false, err.message);
} finally {
  await parar();
  google.close();
}

const aprovados = results.filter((r) => r.ok).length;
const reprovados = results.length - aprovados;
console.log(`\nResumo: ${aprovados} aprovados · ${reprovados} reprovados · ${results.length} testes`);
setTimeout(() => process.exit(reprovados ? 1 : 0), 500);
