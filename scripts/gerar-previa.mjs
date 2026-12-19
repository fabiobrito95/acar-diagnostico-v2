#!/usr/bin/env node
/* ============================================================================
   Gera a PRÉVIA DE DEMONSTRAÇÃO do Diagnóstico ACAR: um único arquivo HTML que
   abre com duplo clique, sem servidor, para navegar pela jornada completa
   (landing → pop-up → cadastro → ferramenta → devolutiva).

   Uso:  npm run gerar:previa   →   ../previa-diagnostico-acar.html (fora do projeto)

   - Usa os arquivos aprovados (public/index.html, cadastro.js, cadastro.css e
     public/ferramenta/*) SEM alterá-los: tudo é copiado para dentro da prévia.
   - Nas cópias, só três adaptações: (1) as rotas /api/v2/ são simuladas no
     navegador (dados ficam só neste navegador); (2) a ida para /ferramenta/ troca
     a página dentro da prévia; (3) os arquivos ficam embutidos num só.
   - NÃO testa o Worker nem o banco D1, e a validação do WhatsApp é simplificada.
     O teste real é o ambiente com Worker e D1.
   ========================================================================== */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ler = (p) => readFileSync(path.join(ROOT, p), "utf8");
function troca(t, a, b, nome) {
  const n = t.split(a).length - 1;
  if (n !== 1) throw new Error(`[${nome}] esperado 1, encontrado ${n}`);
  return t.replace(a, () => b);
}
const embutir = (codigo) => codigo.replace(/<\/script/gi, "<\\/script");

// Servidor simulado (só na prévia): responde /api/v2/* com dados guardados neste navegador.
const SIMULADOR = `<script>/* PRÉVIA: servidor simulado. Nada sai deste navegador. */
(function () {
  var K = "acar_previa_";
  function ler(k) { try { return JSON.parse(localStorage.getItem(K + k)); } catch (e) { return null; } }
  function gravar(k, v) { try { localStorage.setItem(K + k, JSON.stringify(v)); } catch (e) {} }
  function resp(s, j) { return Promise.resolve(new Response(JSON.stringify(j), { status: s, headers: { "Content-Type": "application/json" } })); }
  var original = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (url, opt) {
    var u = String(url);
    if (u.indexOf("/api/v2/") !== 0) return original ? original(url, opt) : Promise.reject(new Error("sem rede"));
    var b = {}; try { b = opt && opt.body ? JSON.parse(opt.body) : {}; } catch (e) {}
    if (u === "/api/v2/sessao") return resp(200, { ok: true, acesso: !!ler("sessao") });
    if (u === "/api/v2/lead") {
      var c = {}, nome = String(b.nome || "").trim(), email = String(b.email || "").trim(), dig = String(b.whatsapp || "").replace(/\\D/g, "");
      if (nome.split(/\\s+/).length < 2) c.nome = "Informe nome e sobrenome.";
      if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(email)) c.email = "Informe um e-mail válido.";
      if (dig.length < 8 || dig.length > 15) c.whatsapp = "Confira o número do WhatsApp, com DDD ou código de área.";
      if (b.consentimento !== true) c.consentimento = "É necessário aceitar para continuar.";
      if (Object.keys(c).length) return resp(422, { ok: false, error: "validacao", campos: c });
      var cad = ler("cadastros") || []; cad.push({ nome: nome, email: email.toLowerCase(), whatsapp: b.whatsapp, pais: b.whatsapp_pais, em: new Date().toISOString() }); gravar("cadastros", cad);
      gravar("sessao", { desde: new Date().toISOString() });
      return resp(200, { ok: true });
    }
    if (!ler("sessao")) return resp(401, { ok: false, error: "sessao_invalida" });
    if (u === "/api/v2/evento") { var ev = ler("eventos") || []; ev.push({ tipo: b.tipo, em: new Date().toISOString() }); gravar("eventos", ev); return resp(200, { ok: true }); }
    if (u === "/api/v2/resultado") {
      var rs = ler("resultados") || [], txt = JSON.stringify(b.respostas), novo = !rs.some(function (r) { return r === txt; });
      if (novo) { rs.push(txt); gravar("resultados", rs); }
      return resp(200, { ok: true, novo: novo });
    }
    return resp(404, { ok: false });
  };
})();
</script>`;

// ---- Landing (cópia): cadastro.css e cadastro.js embutidos; ida para a ferramenta dentro da prévia
let landing = ler("public/index.html");
let cadastroJs = ler("public/cadastro.js");
cadastroJs = troca(cadastroJs, "function irParaFerramenta() { window.location.assign(FERRAMENTA); }",
  "function irParaFerramenta() { window.parent.postMessage({ acarPrevia: \"ferramenta\" }, \"*\"); }  /* PRÉVIA */", "ir");
landing = troca(landing, '<link rel="stylesheet" href="cadastro.css">', "<style>\n" + ler("public/cadastro.css") + "\n</style>", "css");
landing = troca(landing, '<script src="cadastro.js" defer></script>', SIMULADOR + "\n<script>\n" + embutir(cadastroJs) + "\n</script>", "js");

// ---- Meta Pixel fora da prévia: ela é aberta como arquivo local, sem servidor, e não deve
// enviar eventos (PageView/Lead) de teste ao Pixel real. O Pixel é testado em verificar:pixel.
const PIXEL = /<!-- Meta Pixel Code -->[\s\S]*?<!-- End Meta Pixel Code -->\n/;
landing = landing.replace(PIXEL, "<!-- Meta Pixel removido nesta prévia -->\n");

// ---- Ferramenta (cópia): motor e integração embutidos; referência fixa da prévia
let ferr = ler("public/ferramenta/index.html").replace(PIXEL, "<!-- Meta Pixel removido nesta prévia -->\n");
ferr = troca(ferr, '<script src="/ferramenta/pixel-lead.js"></script>', "", "pixel-lead");
ferr = troca(ferr, '<meta name="acar-ref" content="">', '<meta name="acar-ref" content="0a0c0a0e0f0d0b0a0c0a0e0f">', "ref");
ferr = troca(ferr, '<script src="/ferramenta/motor.js"></script>', SIMULADOR + "\n<script>\n" + embutir(ler("public/ferramenta/motor.js")) + "\n</script>", "motor");
ferr = troca(ferr, '<script src="/ferramenta/integracao.js"></script>', "<script>\n" + embutir(ler("public/ferramenta/integracao.js")) + "\n</script>", "integ");

const json = (t) => JSON.stringify(t).replace(/<\//g, "<\\/").replace(/<!--/g, "<\\!--");
const previa = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title>Prévia · Diagnóstico ACAR™ · BRT Agência</title>
<style>
html,body{margin:0;height:100%;background:#0B0B0C;font-family:Manrope,system-ui,sans-serif}
#tela{position:fixed;inset:0;width:100%;height:100%;border:0;background:#0B0B0C}
.previa{position:fixed;left:10px;bottom:10px;z-index:10;display:flex;align-items:center;gap:6px;padding:6px 8px 6px 12px;border-radius:999px;
  background:rgba(20,20,22,.92);border:1px solid rgba(233,201,149,.4);color:#E9C995;font-size:11px;font-weight:700;letter-spacing:.06em;box-shadow:0 8px 24px rgba(0,0,0,.5)}
.previa button{font:inherit;font-weight:700;color:#1A130A;background:#E2BE86;border:0;border-radius:999px;padding:5px 10px;cursor:pointer}
.previa button.sec{background:transparent;color:#E9C995;border:1px solid rgba(233,201,149,.4)}
</style>
</head>
<body>
<iframe id="tela" title="Diagnóstico ACAR"></iframe>
<div class="previa" role="note">PRÉVIA SEM SERVIDOR
  <button type="button" id="irLanding" class="sec">Landing</button>
  <button type="button" id="recomecar">Recomeçar</button>
</div>
<script>
var PAGINAS = { landing: ${json(landing)}, ferramenta: ${json(ferr)} };
var tela = document.getElementById("tela");
function abrir(qual) {
  if (qual === "ferramenta") { try { if (!localStorage.getItem("acar_previa_sessao")) qual = "landing"; } catch (e) {} }  // sem cadastro, a ferramenta fica bloqueada
  tela.srcdoc = PAGINAS[qual];
  try { sessionStorage.setItem("acar_previa_tela", qual); } catch (e) {}
}
window.addEventListener("message", function (e) { if (e.data && e.data.acarPrevia === "ferramenta") abrir("ferramenta"); });
document.getElementById("irLanding").onclick = function () { abrir("landing"); };
document.getElementById("recomecar").onclick = function () {
  try { Object.keys(localStorage).filter(function (k) { return k.indexOf("acar_") === 0; }).forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {}
  abrir("landing");
};
var inicial = "landing"; try { inicial = sessionStorage.getItem("acar_previa_tela") || "landing"; } catch (e) {}
abrir(inicial);
</script>
</body>
</html>
`;
const destino = path.resolve(ROOT, "..", "previa-diagnostico-acar.html");
writeFileSync(destino, previa);
console.log("Prévia gerada:", destino, `(${Math.round(previa.length / 1024)} KB)`);
