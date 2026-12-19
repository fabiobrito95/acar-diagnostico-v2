#!/usr/bin/env node
/* ============================================================================
   ACAR™ · Diagnóstico v2 · verificação da base técnica (Etapa 1)
   Uso:  npm install  &&  npm run verificar

   Tudo roda LOCALMENTE, num banco D1 descartável em .wrangler/verificacao/.
   Não usa conta do Cloudflare, não publica nada e não toca em bancos reais.

   Verifica:
     A. Migração do banco (tabelas criadas)
     B. Regras do banco (o que deve ser aceito e o que deve ser recusado)
     C. Roteador (rotas, métodos, controle de acesso da ferramenta)
     D. Exposição pública (arquivos internos e credenciais inacessíveis)
     E. Cabeçalhos de segurança e integridade da landing
   Sai com código 1 se qualquer teste for reprovado.
   ========================================================================== */
import { execFileSync, spawn } from "node:child_process";
import { readFileSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER = path.join(ROOT, "node_modules", ".bin", "wrangler");
const PERSIST = path.join(ROOT, ".wrangler", "verificacao");
const PORT = 8797;
const BASE = `http://127.0.0.1:${PORT}`;
const ENV = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1", WRANGLER_HIDE_BANNER: "true" };

const results = [];
function record(grupo, nome, ok, detalhe = "") {
  results.push({ grupo, nome, ok, detalhe });
  console.log(`${ok ? "APROVADO " : "REPROVADO"} | ${grupo} | ${nome}${detalhe ? " | " + detalhe : ""}`);
}

if (!existsSync(WRANGLER)) {
  console.error("Dependências ausentes. Rode primeiro: npm install");
  process.exit(2);
}

/* ---------- utilitários do banco local ---------- */
function d1(sql) {
  try {
    const out = execFileSync(WRANGLER, ["d1", "execute", "DB", "--local", "--persist-to", PERSIST, "--json", "--command", sql],
      { cwd: ROOT, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const json = JSON.parse(out.slice(out.indexOf("[")));
    return { ok: true, rows: (json[0] && json[0].results) || [] };
  } catch (err) {
    const text = String(err.stdout || "") + String(err.stderr || "");
    const m = text.match(/(UNIQUE constraint failed: [\w.]+(?:, [\w.]+)*|CHECK constraint failed: [^:\n]+|FOREIGN KEY constraint failed|NOT NULL constraint failed: [\w.]+)/);
    return { ok: false, erro: m ? m[1].trim().slice(0, 90) : "erro: " + text.split("\n").find((l) => /error/i.test(l)) };
  }
}
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;      // UUIDs de teste
const H = (s) => createHash("sha256").update(s).digest("hex");                   // hash de token de teste
function lead({ id, envio, nome = "Ana Souza", email = "ana@exemplo.com", wa = "+5511999998888", pais = "BR", consent = true }) {
  const cols = "id, envio_id, nome, email, whatsapp_e164, whatsapp_pais, consentimento_versao" + (consent ? ", consentimento_em" : "");
  const q = (v) => "'" + String(v).replace(/'/g, "''") + "'";
  const vals = [id, envio, nome, email, wa, pais, "v1"].map(q).join(", ") + (consent ? ", '2026-12-16T00:00:00.000Z'" : "");
  return `INSERT INTO leads (${cols}) VALUES (${vals})`;
}
/* espera = "aceito" ou o NOME da regra (constraint) que deve recusar o registro.
   Um registro recusado por outra regra conta como REPROVADO: assim cada teste prova
   exatamente a regra que diz testar. */
function esperar(grupo, nome, sql, espera) {
  const r = d1(sql);
  let ok;
  if (espera === "aceito") ok = r.ok;
  else ok = !r.ok && r.erro.indexOf(espera) !== -1;
  record(grupo, nome, ok, r.ok ? "aceito" : "recusado por: " + r.erro + (ok || espera === "aceito" ? "" : " (esperado: " + espera + ")"));
}

/* ============================== A. Migração ============================== */
rmSync(PERSIST, { recursive: true, force: true });
try {
  execFileSync(WRANGLER, ["d1", "migrations", "apply", "DB", "--local", "--persist-to", PERSIST],
    { cwd: ROOT, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  record("A. Migração", "Migrações aplicadas (0001 a 0004)", true);
} catch (err) {
  record("A. Migração", "Migrações aplicadas (0001 a 0004)", false, String(err.stderr || err.message).slice(0, 200));
  process.exit(1);
}
const tabelas = d1("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations' ORDER BY name");
const esperadas = ["acessos", "eventos", "lead_conflitos", "leads", "resultados", "sync_execucoes", "sync_trava"];
const nomes = (tabelas.rows || []).map((r) => r.name);
record("A. Migração", "Tabelas criadas", JSON.stringify(nomes) === JSON.stringify(esperadas), nomes.join(", "));

/* ============================== B. Regras do banco ============================== */
const G = "B. Banco";
esperar(G, "Cadastro válido (Brasil)", lead({ id: U(1), envio: U(101) }), "aceito");
esperar(G, "Cadastro válido (Portugal)", lead({ id: U(2), envio: U(102), nome: "João Lima", email: "joao@exemplo.pt", wa: "+351912345678", pais: "PT" }), "aceito");
// Outra pessoa (outro e-mail e WhatsApp), para que SÓ a regra do envio_id possa recusar.
esperar(G, "Mesmo envio_id repetido (clique duplo)", lead({ id: U(3), envio: U(101), nome: "Outra Pessoa", email: "outra@exemplo.com", wa: "+5511977776666" }), "UNIQUE constraint failed: leads.envio_id");
esperar(G, "Mesmo e-mail com outro WhatsApp (pessoa diferente, sem mesclar)", lead({ id: U(4), envio: U(104), nome: "Ana Lúcia", wa: "+5521988887777" }), "aceito");
esperar(G, "Mesmo WhatsApp com outro e-mail (pessoa diferente, sem mesclar)", lead({ id: U(5), envio: U(105), nome: "Carla Dias", email: "carla@exemplo.com" }), "aceito");
esperar(G, "Mesma pessoa (mesmo e-mail E mesmo WhatsApp) não gera segundo cadastro", lead({ id: U(6), envio: U(106), nome: "Ana Souza" }), "UNIQUE constraint failed: leads.email, leads.whatsapp_e164");
esperar(G, "Conflito registrado (mesmo_email)", `INSERT INTO lead_conflitos (lead_id, lead_existente_id, motivo) VALUES ('${U(4)}', '${U(1)}', 'mesmo_email')`, "aceito");
esperar(G, "Conflito registrado (mesmo_whatsapp)", `INSERT INTO lead_conflitos (lead_id, lead_existente_id, motivo) VALUES ('${U(5)}', '${U(1)}', 'mesmo_whatsapp')`, "aceito");
esperar(G, "Conflito repetido do mesmo par", `INSERT INTO lead_conflitos (lead_id, lead_existente_id, motivo) VALUES ('${U(4)}', '${U(1)}', 'mesmo_email')`, "UNIQUE constraint failed: lead_conflitos");
esperar(G, "Conflito de um lead com ele mesmo", `INSERT INTO lead_conflitos (lead_id, lead_existente_id, motivo) VALUES ('${U(1)}', '${U(1)}', 'mesmo_email')`, "lead_id <> lead_existente_id");
esperar(G, "Conflito com motivo desconhecido", `INSERT INTO lead_conflitos (lead_id, lead_existente_id, motivo) VALUES ('${U(2)}', '${U(1)}', 'mesmo_nome')`, "motivo IN");

// WhatsApp (formato E.164 estrito)
let n = 200;
const wa = (nome, numero, espera) => esperar(G, `WhatsApp ${nome}: ${JSON.stringify(numero)}`, lead({ id: U(++n), envio: U(n + 1000), email: `t${n}@exemplo.com`, wa: numero }), espera);
wa("mínimo válido (7 dígitos)", "+6834002", "aceito");
wa("máximo válido (15 dígitos)", "+123456789012345", "aceito");
// Todos os números abaixo têm tamanho VÁLIDO (8 a 16 caracteres), exceto os dois
// testes de tamanho: assim cada um só pode ser recusado pela regra que testa.
wa("sem o +", "5511999998888", "whatsapp_comeca_com_mais");
wa("com espaço", "+55 1199998888", "whatsapp_somente_digitos");
wa("com traço", "+5511-9999-8888", "whatsapp_somente_digitos");
wa("com parênteses", "+55(11)99998888", "whatsapp_somente_digitos");
wa("com letras", "+5511abc998888", "whatsapp_somente_digitos");
wa("com ponto", "+5511.9999888", "whatsapp_somente_digitos");
wa("com barra", "+5511/9999888", "whatsapp_somente_digitos");
wa("com dois +", "++551199998888", "whatsapp_primeiro_digito");
wa("com + no meio", "+55+1199998888", "whatsapp_somente_digitos");
wa("começando por 0", "+0551199998888", "whatsapp_primeiro_digito");
wa("com dígitos de largura total no meio", "+5511９９９９8888", "whatsapp_somente_digitos");
wa("com dígito de largura total logo após o +", "+５５1199998888", "whatsapp_primeiro_digito");
wa("com espaço no fim", "+551199998888 ", "whatsapp_somente_digitos");
wa("com quebra de linha", "+551199998888\n", "whatsapp_somente_digitos");
wa("curto demais (6 dígitos)", "+123456", "whatsapp_tamanho");
wa("longo demais (16 dígitos)", "+1234567890123456", "whatsapp_tamanho");

// País, e-mail, nome, identificadores e consentimento
esperar(G, "País em minúsculas (br)", lead({ id: U(301), envio: U(1301), email: "p1@exemplo.com", pais: "br" }), "pais_iso2");
esperar(G, "País com 3 letras (BRA)", lead({ id: U(302), envio: U(1302), email: "p2@exemplo.com", pais: "BRA" }), "pais_iso2");
esperar(G, "País com número (B1)", lead({ id: U(303), envio: U(1303), email: "p3@exemplo.com", pais: "B1" }), "pais_iso2");
esperar(G, "E-mail com maiúsculas", lead({ id: U(304), envio: U(1304), email: "Ana@Exemplo.com" }), "email_minusculas");
esperar(G, "E-mail com espaço", lead({ id: U(305), envio: U(1305), email: "ana @exemplo.com" }), "email_sem_espaco");
esperar(G, "E-mail sem @", lead({ id: U(306), envio: U(1306), email: "anaexemplo.com" }), "email_arroba");
esperar(G, "E-mail começando com @", lead({ id: U(307), envio: U(1307), email: "@exemplo.com" }), "email_arroba");
esperar(G, "E-mail sem ponto no domínio", lead({ id: U(308), envio: U(1308), email: "ana@exemplo" }), "email_dominio");
esperar(G, "Nome com espaço nas pontas", lead({ id: U(309), envio: U(1309), email: "n1@exemplo.com", nome: " Ana Souza" }), "nome_formato");
esperar(G, "lead_id fora do formato UUID", lead({ id: "L1", envio: U(1310), email: "n2@exemplo.com" }), "lead_id_formato");
esperar(G, "envio_id fora do formato UUID", lead({ id: U(311), envio: "envio-1", email: "n3@exemplo.com" }), "envio_id_formato");
esperar(G, "Cadastro sem consentimento", lead({ id: U(312), envio: U(1312), email: "n4@exemplo.com", consent: false }), "NOT NULL constraint failed: leads.consentimento_em");

// Eventos
esperar(G, "Evento válido (inicio)", `INSERT INTO eventos (lead_id, tipo) VALUES ('${U(1)}', 'inicio')`, "aceito");
esperar(G, "Evento de tipo desconhecido", `INSERT INTO eventos (lead_id, tipo) VALUES ('${U(1)}', 'clique')`, "tipo IN");
esperar(G, "Evento de lead inexistente", `INSERT INTO eventos (lead_id, tipo) VALUES ('${U(999)}', 'inicio')`, "FOREIGN KEY constraint failed");

// Acessos (hash do token)
esperar(G, "Acesso válido (hash SHA-256)", `INSERT INTO acessos (token_hash, lead_id, expira_em) VALUES ('${H("a")}', '${U(1)}', '2099-01-01T00:00:00.000Z')`, "aceito");
esperar(G, "Acesso com hash curto", `INSERT INTO acessos (token_hash, lead_id, expira_em) VALUES ('abc123', '${U(1)}', '2099-01-01T00:00:00.000Z')`, "token_hash_formato");
esperar(G, "Acesso com hash em maiúsculas", `INSERT INTO acessos (token_hash, lead_id, expira_em) VALUES ('${H("b").toUpperCase()}', '${U(1)}', '2099-01-01T00:00:00.000Z')`, "token_hash_formato");
esperar(G, "Acesso que expira antes de ser criado", `INSERT INTO acessos (token_hash, lead_id, expira_em) VALUES ('${H("c")}', '${U(1)}', '2000-01-01T00:00:00.000Z')`, "acesso_validade");

// Resultados
esperar(G, "Resultado com JSON válido", `INSERT INTO resultados (id, lead_id, versao_ferramenta, resumo) VALUES ('${U(501)}', '${U(1)}', '0.1', '{"pontuacao":76}')`, "aceito");
esperar(G, "Resultado com JSON inválido", `INSERT INTO resultados (id, lead_id, versao_ferramenta, resumo) VALUES ('${U(502)}', '${U(1)}', '0.1', 'nao e json')`, "json_valid(resumo)");
esperar(G, "Resultado repetido (mesmo id)", `INSERT INTO resultados (id, lead_id, versao_ferramenta, resumo) VALUES ('${U(501)}', '${U(1)}', '0.1', '{}')`, "UNIQUE constraint failed: resultados.id");

// Exclusão em cascata
const del = d1(`DELETE FROM leads WHERE id = '${U(1)}'`);
const sobra = d1(`SELECT (SELECT count(*) FROM eventos WHERE lead_id='${U(1)}') AS ev, (SELECT count(*) FROM acessos WHERE lead_id='${U(1)}') AS ac,
  (SELECT count(*) FROM resultados WHERE lead_id='${U(1)}') AS rs, (SELECT count(*) FROM lead_conflitos WHERE lead_existente_id='${U(1)}') AS cf`);
const s0 = sobra.rows && sobra.rows[0];
record(G, "Excluir um lead remove eventos, acessos, resultados e conflitos ligados a ele",
  del.ok && s0 && s0.ev === 0 && s0.ac === 0 && s0.rs === 0 && s0.cf === 0, s0 ? JSON.stringify(s0) : del.erro);

/* ============================== C/D/E. Worker local ============================== */
// Credencial FALSA só para provar que arquivos de credenciais não ficam públicos.
const devVars = path.join(ROOT, ".dev.vars");
const criouDevVars = !existsSync(devVars);
if (criouDevVars) writeFileSync(devVars, 'CAPTACAO_ATIVA="false"\nGOOGLE_PRIVATE_KEY="SEGREDO-FALSO-DE-TESTE"\n');

const dev = spawn(WRANGLER, ["dev", "--port", String(PORT), "--ip", "127.0.0.1", "--persist-to", PERSIST],
  { cwd: ROOT, env: ENV, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
dev.stdout.on("data", (d) => (log += d));
dev.stderr.on("data", (d) => (log += d));

async function pronto() {
  for (let i = 0; i < 90; i++) {
    try { const r = await fetch(BASE + "/robots.txt"); if (r.ok) return true; } catch (e) { /* aguardando */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

try {
  const ok = await pronto();
  record("C. Worker", "Compila e inicia localmente (wrangler dev)", ok, ok ? "Ready em " + BASE : log.slice(-300));
  if (!ok) throw new Error("worker_nao_iniciou");

  async function req(metodo, caminho, corpo) {
    const r = await fetch(BASE + caminho, {
      method: metodo, redirect: "manual",
      headers: corpo ? { "Content-Type": "application/json" } : {},
      body: corpo ? JSON.stringify(corpo) : undefined
    });
    const texto = await r.text();
    let json = null; try { json = JSON.parse(texto); } catch (e) { /* não é JSON */ }
    return { status: r.status, headers: r.headers, texto, json };
  }
  const R = "C. Roteador";
  const rota = async (nome, metodo, caminho, status, erro, corpo) => {
    const r = await req(metodo, caminho, corpo);
    const ok = r.status === status && (!erro || (r.json && r.json.error === erro));
    record(R, `${nome} (${metodo} ${caminho})`, ok, `${r.status}${r.json ? " " + JSON.stringify(r.json) : ""}`);
    return r;
  };
  await rota("Landing", "GET", "/", 200);
  await rota("robots.txt", "GET", "/robots.txt", 200);
  // Etapa 2: o cadastro existe, mas a captação está desligada neste teste (CAPTACAO_ATIVA="false").
  await rota("Cadastro com a captação desligada", "POST", "/api/v2/lead", 503, "captacao_desativada", {});
  const m = await rota("Cadastro com método errado", "GET", "/api/v2/lead", 405, "metodo_nao_permitido");
  record(R, "Cabeçalho Allow no 405", m.headers.get("allow") === "POST", "Allow: " + m.headers.get("allow"));
  {
    const r = await req("GET", "/api/v2/sessao");
    record(R, "Sessão sem cookie (GET /api/v2/sessao)", r.status === 200 && r.texto === '{"ok":true,"acesso":false}', `${r.status} ${r.texto}`);
  }
  await rota("Evento: recusado sem a origem do próprio site", "POST", "/api/v2/evento", 403, "origem_nao_permitida", {});
  await rota("Resultado: recusado sem a origem do próprio site", "POST", "/api/v2/resultado", 403, "origem_nao_permitida", {});
  await rota("Rota com barra no fim", "POST", "/api/v2/lead/", 503, "captacao_desativada", {});
  await rota("Rota de API inexistente", "GET", "/api/v2/qualquer", 404, "rota_inexistente");
  await rota("Rota do projeto antigo não existe aqui", "POST", "/api/diagnostico", 404, "rota_inexistente", {});
  for (const c of ["/ferramenta", "/ferramenta/", "/ferramenta/arquivo.js"]) {
    const r = await req("GET", c);
    record(R, `Ferramenta sem acesso redireciona (${c})`, r.status === 303 && r.headers.get("location") === "/?cadastro=1",
      `${r.status} → ${r.headers.get("location")}`);
  }

  // D. Exposição pública
  const D = "D. Exposição";
  const sensiveis = /SEGREDO-FALSO-DE-TESTE|compatibility_date|CREATE TABLE|export default|export async function|"devDependencies"|X-Content-Type-Options: nosniff|node_modules/;
  const caminhos = ["/_headers", "/src/worker.js", "/src/lib/http.js", "/src/api/lead.js", "/migrations/0001_inicial.sql",
    "/wrangler.jsonc", "/package.json", "/package-lock.json", "/README.md", "/.dev.vars", "/.dev.vars.example", "/.gitignore",
    "/.node-version", "/scripts/verificar-base.mjs", "/node_modules/wrangler/package.json", "/.wrangler/", "/public/index.html",
    "/../wrangler.jsonc", "/%2e%2e/wrangler.jsonc", "/..%2fwrangler.jsonc", "/ferramenta/../.dev.vars", "/api/../wrangler.jsonc"];
  for (const c of caminhos) {
    const r = await req("GET", c);
    const vazou = sensiveis.test(r.texto);
    record(D, `Inacessível: ${c}`, r.status === 404 && !vazou, `${r.status}${vazou ? " CONTEÚDO INTERNO EXPOSTO" : ""}`);
  }

  // E. Cabeçalhos e integridade da landing
  const E = "E. Segurança";
  const land = await fetch(BASE + "/");
  const api = await req("POST", "/api/v2/lead", {});
  const fer = await req("GET", "/ferramenta/");
  const precisa = { "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "strict-origin-when-cross-origin", "x-robots-tag": "noindex, nofollow" };
  for (const [nome, h] of [["landing", land.headers], ["API", api.headers], ["ferramenta", fer.headers]]) {
    const faltam = Object.entries(precisa).filter(([k, v]) => h.get(k) !== v).map(([k]) => k);
    record(E, `Cabeçalhos de segurança: ${nome}`, faltam.length === 0, faltam.length ? "faltam: " + faltam.join(", ") : "ok");
  }
  record(E, "API e ferramenta sem cache", api.headers.get("cache-control") === "no-store" && fer.headers.get("cache-control") === "no-store",
    `API: ${api.headers.get("cache-control")} · ferramenta: ${fer.headers.get("cache-control")}`);
  const servida = Buffer.from(await land.arrayBuffer());
  const arquivo = readFileSync(path.join(ROOT, "public", "index.html"));
  record(E, "Landing servida idêntica ao arquivo public/index.html", servida.equals(arquivo),
    createHash("sha256").update(servida).digest("hex").slice(0, 16));
} catch (err) {
  if (err.message !== "worker_nao_iniciou") record("C. Worker", "Execução dos testes HTTP", false, err.message);
} finally {
  dev.kill("SIGTERM");
  if (criouDevVars) rmSync(devVars, { force: true });
}

/* ============================== Resumo ============================== */
const aprovados = results.filter((r) => r.ok).length;
const reprovados = results.length - aprovados;
console.log(`\nResumo: ${aprovados} aprovados · ${reprovados} reprovados · ${results.length} testes`);
setTimeout(() => process.exit(reprovados ? 1 : 0), 500);
