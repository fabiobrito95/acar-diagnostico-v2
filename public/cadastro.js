/* ============================================================================
   ACAR™ · Diagnóstico v2 · pop-up de cadastro (Etapa 4)
   ----------------------------------------------------------------------------
   Arquivo SEPARADO da landing: o index.html aprovado só ganhou duas linhas que
   carregam este script e o cadastro.css. Copy, seções e componentes da landing
   não foram tocados.

   Fluxo:
     1. Ao carregar a página, pergunta ao servidor se este navegador já tem acesso
        (GET /api/v2/sessao). Nenhum dado pessoal volta nessa resposta.
     2. Clique em qualquer botão de diagnóstico (data-cta="diagnostico"):
          - com acesso válido → vai direto para /ferramenta/ (sem preencher de novo);
          - sem acesso → abre o pop-up.
     3. Envio do pop-up → POST /api/v2/lead. Sucesso → o servidor grava o cookie de
        acesso (HttpOnly, invisível para este script) → redireciona para /ferramenta/.
     4. /ferramenta/ sem acesso devolve o visitante para /?cadastro=1, que abre o
        pop-up automaticamente.

   Meta Pixel: este arquivo NÃO dispara nenhum evento. Abrir o pop-up, preencher,
   clicar em enviar ou receber erro não gera Lead. Só depois da resposta 200 do
   servidor (cadastro gravado) ele deixa a marca "acar_lead_pendente" na aba,
   consumida pela /ferramenta/ (pixel-lead.js).

   O simulador financeiro não depende deste arquivo: nada aqui lê, envia ou altera
   os campos da simulação.

   Segurança: nenhum segredo aqui. A validação final é sempre do servidor; o
   navegador só antecipa os erros mais comuns. O token de acesso nunca passa por
   JavaScript nem pela URL.
   ========================================================================== */
(function () {
  "use strict";

  var API_LEAD = "/api/v2/lead";
  var API_SESSAO = "/api/v2/sessao";
  var FERRAMENTA = "/ferramenta/";
  var MIN_MS = 3200;            // o servidor recusa envios com menos de 3 s de preenchimento
  var ESPERA_SESSAO_MS = 1500;  // tempo máximo esperando a verificação de acesso no clique

  /* Países e códigos de discagem: gerados da mesma biblioteca usada pelo servidor
     (libphonenumber-js 1.13.18). O servidor é quem valida o número. */
  var PAISES = "AC247 AD376 AE971 AF93 AG1 AI1 AL355 AM374 AO244 AR54 AS1 AT43 AU61 AW297 AX358 AZ994 BA387 BB1 BD880 BE32 BF226 BG359 BH973 BI257 BJ229 BL590 BM1 BN673 BO591 BQ599 BR55 BS1 BT975 BW267 BY375 BZ501 CA1 CC61 CD243 CF236 CG242 CH41 CI225 CK682 CL56 CM237 CN86 CO57 CR506 CU53 CV238 CW599 CX61 CY357 CZ420 DE49 DJ253 DK45 DM1 DO1 DZ213 EC593 EE372 EG20 EH212 ER291 ES34 ET251 FI358 FJ679 FK500 FM691 FO298 FR33 GA241 GB44 GD1 GE995 GF594 GG44 GH233 GI350 GL299 GM220 GN224 GP590 GQ240 GR30 GT502 GU1 GW245 GY592 HK852 HN504 HR385 HT509 HU36 ID62 IE353 IL972 IM44 IN91 IO246 IQ964 IR98 IS354 IT39 JE44 JM1 JO962 JP81 KE254 KG996 KH855 KI686 KM269 KN1 KP850 KR82 KW965 KY1 KZ7 LA856 LB961 LC1 LI423 LK94 LR231 LS266 LT370 LU352 LV371 LY218 MA212 MC377 MD373 ME382 MF590 MG261 MH692 MK389 ML223 MM95 MN976 MO853 MP1 MQ596 MR222 MS1 MT356 MU230 MV960 MW265 MX52 MY60 MZ258 NA264 NC687 NE227 NF672 NG234 NI505 NL31 NO47 NP977 NR674 NU683 NZ64 OM968 PA507 PE51 PF689 PG675 PH63 PK92 PL48 PM508 PR1 PS970 PT351 PW680 PY595 QA974 RE262 RO40 RS381 RU7 RW250 SA966 SB677 SC248 SD249 SE46 SG65 SH290 SI386 SJ47 SK421 SL232 SM378 SN221 SO252 SR597 SS211 ST239 SV503 SX1 SY963 SZ268 TA290 TC1 TD235 TG228 TH66 TJ992 TK690 TL670 TM993 TN216 TO676 TR90 TT1 TV688 TW886 TZ255 UA380 UG256 US1 UY598 UZ998 VA39 VC1 VE58 VG1 VI1 VN84 VU678 WF681 WS685 XK383 YE967 YT262 ZA27 ZM260 ZW263".split(" ").map(function (s) {
    return { iso: s.slice(0, 2), ddi: s.slice(2) };
  });
  var PRIORITARIOS = ["BR", "PT", "ES", "IT", "FR", "BE", "NL", "GB", "IE", "DE", "CH", "US"];

  var MSG = {
    nome: "Informe nome e sobrenome.",
    email: "Informe um e-mail válido.",
    whatsapp: "Confira o número do WhatsApp, com DDD ou código de área.",
    consentimento: "É necessário aceitar para continuar.",
    desativada: "O cadastro ainda não está disponível. Tente novamente mais tarde.",
    recusado: "Não foi possível enviar. Recarregue a página e tente novamente.",
    falha: "Não foi possível concluir agora. Verifique sua conexão e tente novamente.",
    revisar: "Confira os campos destacados."
  };

  /* ---------- Acesso já existente ---------- */
  var sessao = { estado: "verificando", promessa: null };
  function verificarSessao() {
    sessao.estado = "verificando";
    sessao.promessa = fetch(API_SESSAO, { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { sessao.estado = j && j.acesso === true ? "valida" : "ausente"; })
      .catch(function () { sessao.estado = "ausente"; });
    return sessao.promessa;
  }
  function aguardarSessao() {
    if (sessao.estado !== "verificando") return Promise.resolve();
    return Promise.race([sessao.promessa, new Promise(function (res) { setTimeout(res, ESPERA_SESSAO_MS); })]);
  }
  function irParaFerramenta() { window.location.assign(FERRAMENTA); }

  /* ---------- Utilidades ---------- */
  function uuid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    var b = new Uint8Array(16);
    window.crypto.getRandomValues(b);
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }
  function el(tag, attrs, texto) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (texto) e.textContent = texto;
    return e;
  }
  function nomesPaises() {
    var dn = null;
    try { dn = new Intl.DisplayNames(["pt-BR"], { type: "region" }); } catch (e) { /* navegador antigo: usa a sigla */ }
    return PAISES.map(function (p) {
      var nome = p.iso;
      try { if (dn) nome = dn.of(p.iso) || p.iso; } catch (e) { /* sigla */ }
      return { iso: p.iso, ddi: p.ddi, nome: nome };
    });
  }

  /* Origem do clique: menu, botão flutuante ou id da seção do botão. */
  function origemDoCta(a) {
    if (!a) return "direto";
    if (a.closest(".nav")) return "menu";
    if (a.closest(".float-cta")) return "flutuante";
    var s = a.closest("section[id]");
    var id = s ? s.id.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40) : "";
    return id === "topo" ? "hero" : (id || "pagina");
  }
  function utms() {
    var p = new URLSearchParams(window.location.search), r = {};
    ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"].forEach(function (k) {
      var v = p.get(k); if (v) r[k] = v.slice(0, 150);
    });
    return r;
  }

  /* ---------- Pop-up ---------- */
  var dlg, form, campos = {}, erros = {}, statusGeral, botao, rotuloBotao;
  var abertoEm = 0, ctaAtual = "direto", origemFoco = null, enviando = false;
  var ultimoEnvio = { id: "", assinatura: "" };

  function montar() {
    if (dlg) return;
    dlg = el("dialog", { "class": "cad", id: "cadastro", "aria-labelledby": "cad-titulo", "aria-describedby": "cad-texto" });
    var painel = el("div", { "class": "cad__painel" });
    var fechar = el("button", { type: "button", "class": "cad__fechar" }, "Fechar");
    fechar.addEventListener("click", fecharPopup);

    var cab = el("div", { "class": "cad__cab" });
    cab.appendChild(el("p", { "class": "cad__eyebrow" }, "Diagnóstico ACAR™"));
    cab.appendChild(el("h2", { id: "cad-titulo", "class": "cad__titulo" }, "Falta pouco para começar."));
    cab.appendChild(el("p", { id: "cad-texto", "class": "cad__texto" }, "Preencha seus dados para acessar a ferramenta. Você só precisa fazer isso uma vez."));

    form = el("form", { "class": "cad__form", novalidate: "", autocomplete: "on" });

    function grupo(id, rotulo, input, extra) {
      var g = el("div", { "class": "cad__campo", "data-campo": id });
      g.appendChild(el("label", { "for": "cad-" + id, "class": "cad__rotulo" }, rotulo));
      if (extra) g.appendChild(extra); else g.appendChild(input);
      var e = el("p", { "class": "cad__erro", id: "cad-" + id + "-erro", "aria-live": "polite" });
      g.appendChild(e);
      erros[id] = e;
      input.setAttribute("aria-describedby", "cad-" + id + "-erro");
      return g;
    }

    campos.nome = el("input", { id: "cad-nome", name: "nome", type: "text", autofocus: "", autocomplete: "name", maxlength: "120", required: "", autocapitalize: "words", spellcheck: "false" });
    form.appendChild(grupo("nome", "Nome e sobrenome", campos.nome));

    // WhatsApp: país + número
    campos.pais = el("select", { id: "cad-pais", name: "whatsapp_pais", "aria-label": "País do WhatsApp", "class": "cad__pais" });
    var lista = nomesPaises();
    var porIso = {}; lista.forEach(function (p) { porIso[p.iso] = p; });
    var g1 = el("optgroup", { label: "Mais usados" }), g2 = el("optgroup", { label: "Todos os países" });
    PRIORITARIOS.forEach(function (iso) { if (porIso[iso]) g1.appendChild(el("option", { value: iso }, porIso[iso].nome + " (+" + porIso[iso].ddi + ")")); });
    lista.slice().sort(function (a, b) { return a.nome.localeCompare(b.nome, "pt-BR"); }).forEach(function (p) {
      if (PRIORITARIOS.indexOf(p.iso) === -1) g2.appendChild(el("option", { value: p.iso }, p.nome + " (+" + p.ddi + ")"));
    });
    campos.pais.appendChild(g1); campos.pais.appendChild(g2);
    campos.pais.value = "BR";
    campos.whatsapp = el("input", { id: "cad-whatsapp", name: "whatsapp", type: "tel", inputmode: "tel", autocomplete: "tel", maxlength: "32", required: "" });
    function dica() { campos.whatsapp.setAttribute("placeholder", campos.pais.value === "BR" ? "DDD + número" : "Número com código de área"); }
    campos.pais.addEventListener("change", function () { dica(); limparErro("whatsapp"); });
    dica();
    var linha = el("div", { "class": "cad__tel" });
    linha.appendChild(campos.pais); linha.appendChild(campos.whatsapp);
    form.appendChild(grupo("whatsapp", "WhatsApp", campos.whatsapp, linha));

    campos.email = el("input", { id: "cad-email", name: "email", type: "email", inputmode: "email", autocomplete: "email", maxlength: "160", required: "", autocapitalize: "off", spellcheck: "false" });
    form.appendChild(grupo("email", "E-mail", campos.email));

    // Campo invisível contra robôs (pessoas não veem nem alcançam pelo teclado)
    var armadilha = el("div", { "class": "cad__armadilha", "aria-hidden": "true" });
    campos.website = el("input", { type: "text", name: "website", tabindex: "-1", autocomplete: "off" });
    armadilha.appendChild(el("label", null, "Não preencha este campo"));
    armadilha.appendChild(campos.website);
    form.appendChild(armadilha);

    // Consentimento (texto provisório: depende da definição jurídica, ver README)
    var cons = el("div", { "class": "cad__campo cad__campo--aceite", "data-campo": "consentimento" });
    var rot = el("label", { "class": "cad__aceite", "for": "cad-consentimento" });
    campos.consentimento = el("input", { id: "cad-consentimento", name: "consentimento", type: "checkbox", required: "", "aria-describedby": "cad-consentimento-erro" });
    rot.appendChild(campos.consentimento);
    rot.appendChild(el("span", null, "Autorizo a BRT Agência a usar meus dados para liberar o acesso ao Diagnóstico ACAR e entrar em contato comigo sobre o resultado."));
    cons.appendChild(rot);
    erros.consentimento = el("p", { "class": "cad__erro", id: "cad-consentimento-erro", "aria-live": "polite" });
    cons.appendChild(erros.consentimento);
    form.appendChild(cons);

    statusGeral = el("p", { "class": "cad__status", role: "alert" });
    form.appendChild(statusGeral);

    botao = el("button", { type: "submit", "class": "btn btn--gold btn--lg cad__enviar" });
    rotuloBotao = el("span", null, "Acessar o diagnóstico");
    botao.appendChild(rotuloBotao);
    form.appendChild(botao);

    painel.appendChild(fechar); painel.appendChild(cab); painel.appendChild(form);
    dlg.appendChild(painel);
    document.body.appendChild(dlg);

    // Fecha ao clicar fora do painel
    dlg.addEventListener("click", function (e) { if (e.target === dlg) fecharPopup(); });
    dlg.addEventListener("close", function () {
      document.documentElement.classList.remove("cad-aberto");
      if (origemFoco && typeof origemFoco.focus === "function") { try { origemFoco.focus({ preventScroll: true }); } catch (e) { /* ignora */ } }
    });
    ["nome", "email", "whatsapp"].forEach(function (k) { campos[k].addEventListener("input", function () { limparErro(k); }); });
    campos.consentimento.addEventListener("change", function () { limparErro("consentimento"); });
    form.addEventListener("submit", enviar);
  }

  function fecharPopup() {
    document.documentElement.classList.remove("cad-aberto");
    dlg.close();
  }

  function abrir(cta, origem) {
    montar();
    ctaAtual = cta || "direto";
    origemFoco = origem || null;
    if (!dlg.open) {
      abertoEm = Date.now();
      statusGeral.textContent = "";
      if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", "");
      document.documentElement.classList.add("cad-aberto");
    }
    try { campos.nome.focus({ preventScroll: true }); } catch (e) { campos.nome.focus(); }
  }

  /* ---------- Validação no navegador (o servidor decide no final) ---------- */
  function mostrarErro(k, msg) {
    var alvo = k === "whatsapp_pais" ? "whatsapp" : k;
    if (!erros[alvo]) return;
    erros[alvo].textContent = msg;
    var input = alvo === "whatsapp" ? campos.whatsapp : campos[alvo];
    if (input) input.setAttribute("aria-invalid", "true");
    if (k === "whatsapp_pais") campos.pais.setAttribute("aria-invalid", "true");
    erros[alvo].parentNode.classList.add("is-erro");
  }
  function limparErro(k) {
    if (!erros[k]) return;
    erros[k].textContent = "";
    erros[k].parentNode.classList.remove("is-erro");
    var input = k === "whatsapp" ? campos.whatsapp : campos[k];
    if (input) input.removeAttribute("aria-invalid");
    if (k === "whatsapp") campos.pais.removeAttribute("aria-invalid");
  }
  function validarLocal(d) {
    var e = {};
    var nome = d.nome.trim().replace(/\s+/g, " ");
    if (!nome) e.nome = "Informe seu nome.";
    else if (nome.split(" ").filter(function (p) { return /\p{L}/u.test(p); }).length < 2) e.nome = MSG.nome;
    else if (!/^[\p{L}\p{M}' ’.-]+$/u.test(nome)) e.nome = "O nome deve conter apenas letras.";
    var email = d.email.trim();
    if (!email) e.email = "Informe seu e-mail.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) e.email = MSG.email;
    var tel = d.whatsapp.trim();
    var digitos = tel.replace(/\D/g, "");
    if (!tel) e.whatsapp = "Informe seu WhatsApp.";
    else if (!/^\+?[0-9 ().\u00A0-]+$/.test(tel)) e.whatsapp = "Use apenas números no WhatsApp.";
    else if (digitos.length < 6 || digitos.length > 15) e.whatsapp = MSG.whatsapp;
    if (!d.consentimento) e.consentimento = MSG.consentimento;
    return e;
  }

  /* ---------- Envio ---------- */
  function ocupado(sim) {
    enviando = sim;
    botao.disabled = sim;
    botao.classList.toggle("is-enviando", sim);
    rotuloBotao.textContent = sim ? "Enviando..." : "Acessar o diagnóstico";
    form.setAttribute("aria-busy", sim ? "true" : "false");
  }

  function enviar(ev) {
    ev.preventDefault();
    if (enviando) return;
    statusGeral.textContent = "";
    ["nome", "email", "whatsapp", "consentimento"].forEach(limparErro);

    var d = {
      nome: campos.nome.value, email: campos.email.value, whatsapp: campos.whatsapp.value,
      whatsapp_pais: campos.pais.value, consentimento: campos.consentimento.checked
    };
    var locais = validarLocal(d);
    var chaves = Object.keys(locais);
    if (chaves.length) {
      chaves.forEach(function (k) { mostrarErro(k, locais[k]); });
      statusGeral.textContent = MSG.revisar;
      focarPrimeiroErro();
      return;
    }

    // Mesmo conteúdo (clique duplo, nova tentativa após falha de rede) → mesmo envio_id.
    var assinatura = JSON.stringify([d.nome.trim(), d.email.trim().toLowerCase(), d.whatsapp.trim(), d.whatsapp_pais]);
    if (assinatura !== ultimoEnvio.assinatura) ultimoEnvio = { id: uuid(), assinatura: assinatura };

    ocupado(true);
    var espera = Math.max(0, MIN_MS - (Date.now() - abertoEm));
    setTimeout(function () { postar(d, 0); }, espera);
  }

  function postar(d, tentativa) {
    var corpo = {
      nome: d.nome, email: d.email, whatsapp: d.whatsapp, whatsapp_pais: d.whatsapp_pais,
      consentimento: d.consentimento === true, envio_id: ultimoEnvio.id,
      t: Date.now() - abertoEm, website: campos.website.value,
      cta_origem: ctaAtual, pagina_origem: window.location.pathname
    };
    var u = utms(); Object.keys(u).forEach(function (k) { corpo[k] = u[k]; });

    fetch(API_LEAD, {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(corpo)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j || {} }; });
    }).then(function (res) {
      if (res.status === 200 && res.j.ok === true) {
        sessao.estado = "valida";
        // Meta Pixel: marca, só nesta aba, que um cadastro acabou de ser gravado com sucesso.
        // A página /ferramenta/ dispara o evento Lead uma única vez e apaga esta marca
        // (ver public/ferramenta/pixel-lead.js). Nenhum dado pessoal é guardado: só o envio_id.
        try { window.sessionStorage.setItem("acar_lead_pendente", ultimoEnvio.id); } catch (e) { /* sem armazenamento: sem evento Lead */ }
        irParaFerramenta(); return;
      }
      if (res.status === 409 && tentativa === 0) {   // envio_id já usado com outros dados: gera outro e tenta uma vez
        ultimoEnvio = { id: uuid(), assinatura: ultimoEnvio.assinatura };
        postar(d, 1); return;
      }
      ocupado(false);
      if (res.status === 422 && res.j.campos) {
        Object.keys(res.j.campos).forEach(function (k) {
          if (k === "envio_id") statusGeral.textContent = res.j.campos[k];
          else mostrarErro(k, res.j.campos[k]);
        });
        if (!statusGeral.textContent) statusGeral.textContent = MSG.revisar;
        focarPrimeiroErro();
        return;
      }
      if (res.status === 503) { statusGeral.textContent = MSG.desativada; return; }
      if (res.status === 400 || res.status === 403 || res.status === 409 || res.status === 413 || res.status === 415) {
        statusGeral.textContent = MSG.recusado; return;
      }
      statusGeral.textContent = MSG.falha;
    }).catch(function () {
      ocupado(false);
      statusGeral.textContent = MSG.falha;
    });
  }

  function focarPrimeiroErro() {
    var ordem = [["nome", campos.nome], ["whatsapp", campos.whatsapp], ["email", campos.email], ["consentimento", campos.consentimento]];
    for (var i = 0; i < ordem.length; i++) {
      if (erros[ordem[i][0]] && erros[ordem[i][0]].textContent) { ordem[i][1].focus(); return; }
    }
  }

  /* ---------- Botões de diagnóstico ----------
     Ouvinte na fase de captura: decide antes do comportamento antigo dos botões
     (o aviso "ainda será conectado"), que deixa de aparecer. Nenhuma linha do
     script original da landing foi alterada. */
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest('[data-cta="diagnostico"]') : null;
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    var cta = origemDoCta(a);
    if (sessao.estado === "valida") { irParaFerramenta(); return; }
    if (sessao.estado === "ausente") { abrir(cta, a); return; }
    aguardarSessao().then(function () {
      if (sessao.estado === "valida") irParaFerramenta(); else abrir(cta, a);
    });
  }, true);

  /* ---------- Início ---------- */
  verificarSessao();
  var params = new URLSearchParams(window.location.search);
  if (params.get("cadastro") === "1") {
    params.delete("cadastro");
    var resto = params.toString();
    try { window.history.replaceState(null, "", window.location.pathname + (resto ? "?" + resto : "") + window.location.hash); } catch (e) { /* ignora */ }
    aguardarSessao().then(function () {
      if (sessao.estado === "valida") irParaFerramenta(); else abrir("acesso-ferramenta", null);
    });
  }
  // Voltar do navegador (página restaurada do cache): confere o acesso de novo.
  window.addEventListener("pageshow", function (e) { if (e.persisted) verificarSessao(); });
})();
