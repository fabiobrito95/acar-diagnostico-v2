#!/usr/bin/env node
/* ============================================================================
   ACAR™ · Diagnóstico v2 · verificação da CONFIGURAÇÃO DE PUBLICAÇÃO
   Uso:  npm install  &&  npm run verificar:config

   Simula, sem enviar nada (--dry-run), os comandos que o Workers Builds do
   Cloudflare executa, com as mesmas variáveis que ele injeta (CI, WORKERS_CI e
   WRANGLER_CI_OVERRIDE_NAME com o nome do Worker conectado). Confere que o
   ambiente de teste publica só no Worker e no banco de teste, que a produção
   continua separada e que as migrações sobem num banco D1 vazio.
   Sai com código 1 se qualquer teste for reprovado.
   ========================================================================== */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER = path.join(ROOT, "node_modules", ".bin", "wrangler");
const ID_TESTE = "e558e7ba-6978-4147-94b9-bbd7e4910907";
const results = [];
function record(grupo, nome, ok, detalhe = "") {
  results.push({ ok: !!ok });
  console.log(`${ok ? "APROVADO " : "REPROVADO"} | ${grupo} | ${nome}${detalhe ? " | " + String(detalhe).slice(0, 200) : ""}`);
}
if (!existsSync(WRANGLER)) { console.error("Dependências ausentes. Rode primeiro: npm install"); process.exit(2); }

function wrangler(args, envExtra = {}) {
  const env = { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true", ...envExtra };
  for (const k of ["CLOUDFLARE_ENV", "WRANGLER_CI_OVERRIDE_NAME"]) if (!(k in envExtra)) delete env[k];
  try { return { ok: true, out: execFileSync(WRANGLER, args, { cwd: ROOT, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) }; }
  catch (e) { return { ok: false, out: String(e.stdout || "") + String(e.stderr || "") }; }
}
const CI = { CI: "true", WORKERS_CI: "1", WRANGLER_CI_OVERRIDE_NAME: "acar-diagnostico-v2-teste" };
const limpa = (t) => t.replace(/\x1b\[[0-9;]*m/g, "");
const bancos = (t) => [...limpa(t).matchAll(/env\.DB \(([^)]+)\)/g)].map((m) => m[1]);

/* ---------- Arquivo de configuração ---------- */
const G = "Config";
const cfgTexto = readFileSync(path.join(ROOT, "wrangler.jsonc"), "utf8");
// JSONC → JSON: remove comentários fora de textos entre aspas e vírgulas finais.
function semComentarios(t) {
  let out = "", i = 0, str = false;
  while (i < t.length) {
    const c = t[i], d = t[i + 1];
    if (str) { out += c; if (c === "\\") { out += d; i += 2; continue; } if (c === '"') str = false; i++; continue; }
    if (c === '"') { str = true; out += c; i++; continue; }
    if (c === "/" && d === "/") { while (i < t.length && t[i] !== "\n") i++; continue; }
    if (c === "/" && d === "*") { i += 2; while (i < t.length && !(t[i] === "*" && t[i + 1] === "/")) i++; i += 2; continue; }
    out += c; i++;
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}
const cfg = JSON.parse(semComentarios(cfgTexto));
const t = cfg.env && cfg.env.teste;
const pr = cfg.env && cfg.env.producao;
// Correção do erro 10021 (18/12/2026): a configuração principal (sem --env) é a de TESTE.
record(G, "Configuração principal (sem --env) = teste: Worker acar-diagnostico-v2-teste, só o banco acar-db-teste, sem agendamento",
  cfg.name === "acar-diagnostico-v2-teste" && cfg.d1_databases.length === 1 && cfg.d1_databases[0].binding === "DB" && cfg.d1_databases[0].database_name === "acar-db-teste" && cfg.d1_databases[0].database_id === ID_TESTE && JSON.stringify(cfg.triggers.crons) === "[]" && !/acar-db"/.test(JSON.stringify(cfg.d1_databases)),
  `${cfg.name} · ${cfg.d1_databases.map((d) => d.database_name).join(", ")}`);
record(G, "Produção só em --env producao: Worker acar-diagnostico-v2, banco acar-db (ID ainda não preenchido, sem alteração) e agendamento de 10 min",
  !!pr && pr.name === "acar-diagnostico-v2" && pr.d1_databases.length === 1 && pr.d1_databases[0].binding === "DB" && pr.d1_databases[0].database_name === "acar-db" && pr.d1_databases[0].database_id === "PREENCHER-DEPOIS-DE-CRIAR-O-BANCO-acar-db" && JSON.stringify(pr.triggers.crons) === '["*/10 * * * *"]',
  pr ? `${pr.name} · ${pr.d1_databases[0].database_name}` : "sem env.producao");
record(G, "Teste: Worker acar-diagnostico-v2-teste, banco acar-db-teste com o ID real, sem agendamento e sem variáveis", !!t && t.name === "acar-diagnostico-v2-teste" && t.d1_databases.length === 1 && t.d1_databases[0].binding === "DB" &&
  t.d1_databases[0].database_name === "acar-db-teste" && t.d1_databases[0].database_id === ID_TESTE && JSON.stringify(t.triggers.crons) === "[]" && !t.vars, t ? `${t.name} · ${t.d1_databases[0].database_id}` : "sem env.teste");
record(G, "Arquivos estáticos: pasta public; API, ferramenta e área administrativa passam pelo Worker", cfg.assets.directory === "./public" && JSON.stringify(cfg.assets.run_worker_first) === '["/api/*","/ferramenta","/ferramenta/*","/admin","/admin/*"]', cfg.assets.run_worker_first.join(", "));
record(G, "Nenhuma variável, secret ou captação ligada no arquivo", !cfg.vars && !/CAPTACAO_ATIVA"\s*:|GOOGLE_PRIVATE_KEY"\s*:/.test(cfgTexto), "ok");
record(G, "Node do build: .node-version 22 (Cloudflare usa 22.23.x, acima do mínimo 22.19 do Wrangler)", readFileSync(path.join(ROOT, ".node-version"), "utf8").trim() === "22", readFileSync(path.join(ROOT, ".node-version"), "utf8").trim());

/* ---------- Simulação do Workers Builds ---------- */
const S = "Publicação simulada";
const a = wrangler(["deploy", "--dry-run", "--env", "teste", "--outdir", path.join(ROOT, ".wrangler", "dry-teste")], CI);
record(S, "Comando do painel (npx wrangler deploy --env teste): conclui e usa SÓ o banco acar-db-teste", a.ok && /--dry-run: exiting now/.test(a.out) && JSON.stringify(bancos(a.out)) === '["acar-db-teste"]', bancos(a.out).join(", ") || limpa(a.out).slice(-160));
record(S, "Comando do painel: nome do Worker confere (sem aviso de nome diferente nem pull request automático)", a.ok && !/Failed to match Worker name/.test(a.out), "acar-diagnostico-v2-teste");
const b = wrangler(["versions", "upload", "--dry-run", "--outdir", path.join(ROOT, ".wrangler", "dry-versoes")], { ...CI, CLOUDFLARE_ENV: "teste" });
record(S, "Com CLOUDFLARE_ENV=teste no build, até o comando padrão de outros ramos usa o banco de teste", b.ok && JSON.stringify(bancos(b.out)) === '["acar-db-teste"]' && !/Failed to match Worker name/.test(b.out), bancos(b.out).join(", "));
const c = wrangler(["versions", "upload", "--dry-run", "--outdir", path.join(ROOT, ".wrangler", "dry-versoes2")], CI);
record(S, "Mesmo sem CLOUDFLARE_ENV, \"npx wrangler versions upload\" (padrão de outros ramos) usa só o banco de teste", c.ok && JSON.stringify(bancos(c.out)) === '["acar-db-teste"]', bancos(c.out).join(", "));
const sem = wrangler(["deploy", "--dry-run", "--outdir", path.join(ROOT, ".wrangler", "dry-sem-env")], CI);
record(S, "Erro 10021 corrigido: deploy SEM --env (como no build que falhou) usa só o banco acar-db-teste", sem.ok && JSON.stringify(bancos(sem.out)) === '["acar-db-teste"]', bancos(sem.out).join(", ") || limpa(sem.out).slice(-160));
const p = wrangler(["deploy", "--dry-run", "--env", "producao", "--outdir", path.join(ROOT, ".wrangler", "dry-producao")]);
record(S, "Produção continua separada: só com --env producao a configuração usa acar-db", p.ok && JSON.stringify(bancos(p.out)) === '["acar-db"]', bancos(p.out).join(", "));
// Lista exata do que o Wrangler lê de public/ (o log detalhado inclui também a pasta "ferramenta").
const dbg = wrangler(["deploy", "--dry-run", "--env", "teste", "--outdir", path.join(ROOT, ".wrangler", "dry-teste")], { ...CI, WRANGLER_LOG: "debug" });
const lidos = (limpa(dbg.out).split(/files from the assets directory[^\n]*\n/)[1] || "").split("\n").filter((l) => /^\/\S/.test(l)).map((l) => l.slice(1));
const publicos = readdirSync(path.join(ROOT, "public"), { recursive: true }).map((f) => String(f).split(path.sep).join("/")).filter((f) => !readdirSync(path.join(ROOT, "public"), { withFileTypes: true }).some((d) => d.isDirectory() && d.name === f)).sort();
const faltando = publicos.filter((f) => !lidos.includes(f));
record(S, "Todos os arquivos de public/ entram no pacote (landing, pop-up e ferramenta)", dbg.ok && faltando.length === 0 && ["index.html", "cadastro.js", "cadastro.css", "ferramenta/index.html", "ferramenta/motor.js", "ferramenta/integracao.js"].every((f) => lidos.includes(f)),
  faltando.length ? "faltando: " + faltando.join(", ") : `${publicos.length} arquivos: ${publicos.join(", ")}`);
// Proteção (18/12/2026): a prévia sem servidor (previa-diagnostico-acar.html) já foi publicada por
// engano no lugar do projeto. Ela simula a API no navegador e mostra a barra "PRÉVIA SEM SERVIDOR".
const comPrevia = publicos.filter((f) => /previa/i.test(f) || (/\.(html|js)$/.test(f) && /PRÉVIA SEM SERVIDOR|acarPrevia|acar_previa_/.test(readFileSync(path.join(ROOT, "public", f), "utf8"))));
record(S, "Nenhum arquivo da prévia sem servidor dentro de public/ (só a versão real, que usa o Worker e o D1)", comPrevia.length === 0, comPrevia.join(", ") || "nenhum");
record(S, "Estrutura do repositório pronta para o Worker: wrangler.jsonc, src/worker.js e public/index.html na raiz",
  ["wrangler.jsonc", "src/worker.js", "public/index.html", "package.json", "migrations/0001_inicial.sql"].every((f) => existsSync(path.join(ROOT, f))) && !existsSync(path.join(ROOT, "index.html")), "sem index.html solto na raiz");

/* ---------- Migrações num banco D1 vazio (ambiente de teste) ---------- */
const M = "Migrações";
const PERSIST = path.join(ROOT, ".wrangler", "verificacao-config");
rmSync(PERSIST, { recursive: true, force: true });
const mig = wrangler(["d1", "migrations", "apply", "acar-db-teste", "--local", "--env", "teste", "--persist-to", PERSIST], { CI: "true" });
const aplicadas = [...limpa(mig.out).matchAll(/(000\d_[a-z_]+\.sql)\s*│\s*✅/g)].map((m) => m[1]);
record(M, "As 4 migrações sobem em ordem num banco vazio (acar-db-teste local)", mig.ok && JSON.stringify([...new Set(aplicadas)]) === '["0001_inicial.sql","0002_pessoa_unica.sql","0003_sincronizacao.sql","0004_diagnostico.sql"]', [...new Set(aplicadas)].join(" → "));
const q = wrangler(["d1", "execute", "acar-db-teste", "--local", "--env", "teste", "--persist-to", PERSIST, "--json", "--command", "SELECT name FROM sqlite_master WHERE type IN ('table','index') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name"], { CI: "true" });
const nomes = q.ok ? JSON.parse(q.out.slice(q.out.indexOf("[")))[0].results.map((r) => r.name) : [];
const esperadas = ["acessos", "eventos", "lead_conflitos", "leads", "resultados", "sync_execucoes", "sync_trava", "idx_leads_pessoa", "idx_eventos_retorno_envio", "idx_eventos_inicio_diagnostico", "idx_eventos_conclusao_resultado"];
record(M, "Tabelas e índices usados pelo backend existem", esperadas.every((n) => nomes.includes(n)), `${esperadas.filter((n) => nomes.includes(n)).length}/${esperadas.length}`);
rmSync(PERSIST, { recursive: true, force: true });

const ok = results.filter((r) => r.ok).length;
console.log(`\nResumo: ${ok} aprovados · ${results.length - ok} reprovados · ${results.length} testes`);
process.exit(results.length - ok ? 1 : 0);
