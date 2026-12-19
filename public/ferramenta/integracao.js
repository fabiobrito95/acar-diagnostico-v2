/* ============================================================================
   ACAR™ · Diagnóstico · integração da ferramenta com o servidor (Etapa 5)
   ----------------------------------------------------------------------------
   Liga a ferramenta ao backend sem mexer no cálculo:
     - início do diagnóstico  → POST /api/v2/evento    { tipo: "inicio", diagnostico_id }
     - conclusão (Resultado)  → POST /api/v2/resultado { diagnostico_id, respostas }
   O servidor identifica a pessoa pelo cookie de acesso (HttpOnly, invisível
   aqui), recalcula o diagnóstico com o mesmo motor e grava no D1.

   A devolutiva aparece na hora, calculada no navegador como na ferramenta
   original; o envio acontece em segundo plano. Se falhar (rede, servidor,
   sessão vencida), o envio fica pendente neste navegador e é repetido depois.

   O progresso fica salvo neste navegador, separado por cadastro: a referência
   opaca vem do servidor (meta acar-ref) e não identifica ninguém.
   Nenhum token, e-mail, WhatsApp ou nome de pessoa passa por este arquivo.
   ========================================================================== */
(function () {
  "use strict";

  var API_EVENTO = "/api/v2/evento";
  var API_RESULTADO = "/api/v2/resultado";
  var CADASTRO = "/?cadastro=1";

  var meta = document.querySelector('meta[name="acar-ref"]');
  var ref = meta && /^[a-f0-9]{24}$/.test(meta.getAttribute("content") || "") ? meta.getAttribute("content") : "local";
  var CHAVE = "acar_ferramenta_meta_v1_" + ref;

  function uuid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    var b = new Uint8Array(16);
    window.crypto.getRandomValues(b);
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }

  /* Estado da integração (separado do estado da ferramenta, que não muda):
       diagnostico_id  identifica esta tentativa (novo a cada "Reiniciar")
       inicio          o início já foi registrado no servidor
       confirmado      respostas do último resultado confirmado pelo servidor
       pendente        resultado aguardando envio */
  function novo(anterior) {
    return { diagnostico_id: uuid(), inicio: false, confirmado: anterior ? anterior.confirmado : "", pendente: anterior ? anterior.pendente : null };
  }
  function ler() {
    try {
      var r = JSON.parse(localStorage.getItem(CHAVE) || "null");
      if (r && typeof r.diagnostico_id === "string") return r;
    } catch (e) { /* armazenamento indisponível */ }
    return null;
  }
  var est = ler() || novo(null);
  function gravar() { try { localStorage.setItem(CHAVE, JSON.stringify(est)); } catch (e) { /* segue sem salvar */ } }
  gravar();

  /* Respostas: exatamente os blocos preenchidos na ferramenta, com as chaves em
     ordem fixa (mesmas respostas → mesmo texto → o servidor reconhece a repetição). */
  function ordenar(v) {
    if (Array.isArray(v)) return v.map(ordenar);
    if (v && typeof v === "object") {
      var o = {};
      Object.keys(v).sort().forEach(function (k) { o[k] = ordenar(v[k]); });
      return o;
    }
    return v;
  }
  function respostasDe(S) {
    return ordenar(JSON.parse(JSON.stringify({ profile: S.profile, aq: S.aq, at: S.at, cv: S.cv, rt: S.rt })));
  }

  function avisar(msg) { if (typeof window.toast === "function") window.toast(msg); }

  function postar(url, corpo) {
    return fetch(url, {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(corpo)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j || {} }; });
    }, function () { return { status: 0, j: {} }; });
  }

  /* ---------- Início ---------- */
  var enviandoInicio = false;
  function aoNavegar(n) {
    if (n < 1 || est.inicio || enviandoInicio) return;
    enviandoInicio = true;
    var id = est.diagnostico_id;
    postar(API_EVENTO, { tipo: "inicio", diagnostico_id: id }).then(function (r) {
      enviandoInicio = false;
      if (r.status === 200 && est.diagnostico_id === id) { est.inicio = true; gravar(); }
    });
  }

  /* ---------- Conclusão ---------- */
  var enviando = false, tentativas = 0, timer = null;
  function aoExibirResultado(S) {
    var resp = respostasDe(S);
    var texto = JSON.stringify(resp);
    if (texto === est.confirmado) return;                     // já registrado (recarregar a página não duplica)
    if (est.pendente && JSON.stringify(est.pendente.respostas) === texto) { enviar(); return; }
    est.pendente = { diagnostico_id: est.diagnostico_id, respostas: resp };
    gravar();
    tentativas = 0;
    enviar();
  }
  function enviar() {
    if (enviando || !est.pendente) return;
    enviando = true;
    var p = est.pendente;
    postar(API_RESULTADO, p).then(function (r) {
      enviando = false;
      if (r.status === 200 && r.j.ok === true) {
        est.confirmado = JSON.stringify(p.respostas);
        if (est.pendente === p) est.pendente = null;
        gravar();
        if (est.pendente) enviar();
        return;
      }
      if (r.status === 401) {                                  // sessão vencida: guarda e pede para confirmar os dados
        avisar("Para salvar este diagnóstico, confirme seus dados na página inicial. Suas respostas continuam salvas neste navegador.");
        return;
      }
      if (r.status === 400 || r.status === 413 || r.status === 415 || r.status === 422) {   // não adianta repetir
        if (est.pendente === p) est.pendente = null;
        gravar();
        return;
      }
      // rede, servidor ou limite: tenta de novo mais tarde (e na próxima visita)
      if (tentativas < 3) {
        tentativas++;
        clearTimeout(timer);
        timer = setTimeout(enviar, 4000 * tentativas);
      }
    });
  }

  /* ---------- Reiniciar ---------- */
  function aoReiniciar() {
    est = novo(est);   // nova tentativa; um resultado ainda pendente continua na fila
    gravar();
  }

  // Resultado que ficou pendente numa visita anterior: envia agora.
  if (est.pendente) setTimeout(enviar, 300);

  /* ---------- Rotas (endereço próprio para cada etapa) ----------
     /ferramenta/             início (tela de entrada, também a chegada após o cadastro)
     /ferramenta/negocio      01 · Seu negócio        /ferramenta/conversao    03 · Conversão
     /ferramenta/aquisicao    02 · Aquisição          /ferramenta/atendimento  04 · Atendimento
     /ferramenta/retencao     05 · Retenção           /ferramenta/devolutiva   Resultado
     O servidor entrega a mesma página em todos (com a mesma exigência de sessão).
     Voltar/avançar do navegador trocam de etapa; atualizar mantém a etapa e o resultado
     (o progresso continua salvo neste navegador). Nenhum dado pessoal vai para o endereço.
     Cada troca de etapa feita pelo visitante envia um PageView ao Meta Pixel; a abertura
     da página já envia o PageView do código-base, e corrigir o endereço não envia nada. */
  var BASE = "/ferramenta/";
  var CAMINHOS = ["", "negocio", "aquisicao", "conversao", "atendimento", "retencao", "devolutiva"];
  var ativo = /^\/ferramenta(\/|$)/.test(window.location.pathname) && !!(window.history && window.history.pushState);
  var atual = null;
  function caminhoDe(n) { return BASE + (CAMINHOS[n] || ""); }
  function passoDaUrl() {
    if (!ativo) return null;
    var m = /^\/ferramenta\/?([a-z]*)\/?$/.exec(window.location.pathname);
    if (!m) return null;
    var i = CAMINHOS.indexOf(m[1]);
    return i === -1 ? null : i;
  }
  function pageView() { try { if (typeof window.fbq === "function") window.fbq("track", "PageView"); } catch (e) { /* Pixel bloqueado: segue */ } }
  /* modo: "push" (nova entrada no histórico + PageView), "pop" (voltar/avançar: só PageView),
           "replace" (corrige o endereço sem criar entrada e sem PageView). */
  function registrar(n, modo) {
    if (!ativo) return;
    var destino = caminhoDe(n);
    var mudou = atual !== null && atual !== n;
    try {
      if (modo === "push" && window.location.pathname !== destino) window.history.pushState({ acarPasso: n }, "", destino + window.location.hash);
      else if (modo === "replace" && window.location.pathname !== destino) window.history.replaceState({ acarPasso: n }, "", destino + window.location.hash);
      else if (modo !== "pop") window.history.replaceState({ acarPasso: n }, "", window.location.href);
    } catch (e) { /* ambiente sem histórico (prévia): segue sem rota */ }
    if (mudou && (modo === "push" || modo === "pop")) pageView();
    atual = n;
  }
  function aoVoltar(fn) {
    if (!ativo) return;
    window.addEventListener("popstate", function () {
      var n = passoDaUrl();
      if (n === null) n = 0;
      if (n === atual) return;   // só o #âncora mudou: mesma etapa
      fn(n);
    });
  }

  window.ACAR = { ref: ref, aoNavegar: aoNavegar, aoExibirResultado: aoExibirResultado, aoReiniciar: aoReiniciar, cadastro: CADASTRO,
    rotas: { ativo: ativo, caminhoDe: caminhoDe, passoDaUrl: passoDaUrl, registrar: registrar, aoVoltar: aoVoltar } };
})();
