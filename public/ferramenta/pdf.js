/* ============================================================================
   ACAR™ · Diagnóstico v2 · "Salvar em PDF" (arquivo PDF real, celular e computador)
   ----------------------------------------------------------------------------
   Antes: o botão só chamava window.print() depois de 600 ms, com um aviso na tela.
   No iPhone a impressão chamada fora do toque é ignorada (e, em navegadores dentro
   de apps, window.print não existe): ficava só o aviso, sem arquivo.

   Agora: o relatório é desenhado num arquivo PDF de verdade, no próprio navegador,
   com a MESMA aparência da versão impressa (as regras @media print da página são
   aplicadas a uma cópia invisível do relatório). Nada é enviado ao servidor: não há
   novo cadastro, novo diagnóstico, nem dados pessoais em endereços.

   Entrega do arquivo:
     - Computador: download automático (Downloads), com aviso de sucesso.
     - Celular/tablet: painel "Seu PDF está pronto" com botões tocados pelo próprio
       usuário (o iOS só libera compartilhar/baixar a partir de um toque):
         · Compartilhar ou salvar  → folha de compartilhamento do sistema
                                    (iPhone: "Salvar em Arquivos"), quando disponível
         · Baixar PDF              → download do arquivo
         · Abrir PDF               → abre o PDF em nova aba (visualizador do sistema)
     Ajuste de 22/12/2026 (entrega no celular, testada em aparelhos reais):
       - iPhone/iPad: o Safari não faz download direto de um arquivo gerado na página
         (o link "Baixar" só abria a tela de visualização). Lá o caminho confiável é a
         folha de compartilhamento → "Salvar em Arquivos". Por isso, no iOS, o botão
         principal é "Salvar ou compartilhar" e "Baixar PDF" não aparece. Sem
         compartilhamento de arquivos (iOS antigo), "Abrir PDF" vira o principal.
       - Android: "Baixar PDF" passa a ser o botão principal; o toque confirma no
         próprio painel que o download começou e onde o arquivo fica.
       - Os avisos agora aparecem dentro do painel (o aviso da página ficava atrás dele).
       - Navegador dentro de outro app (Instagram, Facebook, Messenger, TikTok etc.):
         esses navegadores costumam bloquear downloads; o painel orienta a abrir a
         página no Chrome ou no Safari.
   Bibliotecas (carregadas só no clique, da própria pasta /ferramenta/vendor/):
     html2canvas-pro 2.6.9 (MIT) e jsPDF 4.2.1 (MIT).
   ========================================================================== */
(function () {
  "use strict";

  var BIBLIOTECAS = ["/ferramenta/vendor/html2canvas-pro.min.js", "/ferramenta/vendor/jspdf.umd.min.js"];
  // A4 com margem de 10 mm (igual ao @page da impressão), em px CSS (96 por polegada)
  var MM = 96 / 25.4;
  var LARGURA = Math.round(190 * MM);      // 718 px de conteúdo
  var ALTURA_PAG = Math.floor(277 * MM);   // 1046 px de conteúdo por página
  var ESCALA = 2;                          // nitidez de impressão (~192 dpi)
  var AREA_MAX = 12000000;                 // px por desenho (abaixo do limite do Safari iOS)
  var ALTURA_MAX = 8000;                   // altura máxima de um desenho, em px
  var FUNDO = "#0B0B0C";                   // fundo da versão impressa (escura)
  var LIMITE_MS = 90000;

  var emAndamento = false;
  var urlAtual = null;

  function carregar(src) {
    return new Promise(function (ok, erro) {
      var existente = document.querySelector('script[data-pdf-lib="' + src + '"]');
      if (existente && existente.getAttribute("data-ok") === "1") return ok();
      var s = existente || document.createElement("script");
      s.addEventListener("load", function () { s.setAttribute("data-ok", "1"); ok(); });
      s.addEventListener("error", function () { if (s.parentNode) s.parentNode.removeChild(s); erro(new Error("pdf_biblioteca")); });
      if (!existente) { s.src = src; s.async = true; s.setAttribute("data-pdf-lib", src); document.head.appendChild(s); }
    });
  }
  function bibliotecas() {
    return BIBLIOTECAS.reduce(function (p, src) { return p.then(function () { return carregar(src); }); }, Promise.resolve())
      .then(function () {
        if (typeof window.html2canvas !== "function" || !window.jspdf || !window.jspdf.jsPDF) throw new Error("pdf_biblioteca");
      });
  }

  /* Regras de impressão da própria página (@media print), aplicadas à cópia do relatório. */
  function cssImpressao() {
    var partes = [];
    for (var i = 0; i < document.styleSheets.length; i++) {
      var regras;
      try { regras = document.styleSheets[i].cssRules; } catch (e) { continue; }   // folhas de outro domínio (fontes)
      if (!regras) continue;
      for (var j = 0; j < regras.length; j++) {
        var r = regras[j];
        if (r.type === 4 && r.media && /(^|,)\s*print\s*(,|$)/i.test(r.media.mediaText)) {
          for (var k = 0; k < r.cssRules.length; k++) partes.push(r.cssRules[k].cssText);
        }
      }
    }
    // A cópia é uma página nova: sem animações (começariam invisíveis) e sem transições.
    partes.push("*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}");
    partes.push("html,body{background:" + FUNDO + "!important;overflow:visible!important;height:auto!important}");
    // Safari/WebKit: o html2canvas recria os pseudo-elementos com o estilo da TELA; o brilho de fundo
    // do body (escondido na impressão) aparecia como um retângulo claro no topo do PDF.
    partes.push("body>html2canvaspseudoelement{display:none!important}");
    // Safari/WebKit: o gráfico (SVG) conta com a largura própria dele na hora de dividir as colunas,
    // e o cartão "Desempenho ao longo do período" saía cortado à direita. Os cartões com gráfico
    // passam a poder encolher (como o Chrome já faz); os demais mantêm a largura do conteúdo.
    partes.push(".two>:has(svg.chart),.res-side>:has(svg.chart),.charts3>*{min-width:0}svg.chart{max-width:100%}");
    return partes.join("\n");
  }

  function prepararCopia(doc, css) {
    var st = doc.createElement("style");
    st.setAttribute("data-acar-pdf", "1");
    st.textContent = css;
    doc.head.appendChild(st);
    doc.documentElement.classList.add("acar-pdf");
  }

  /* Pontos de quebra: nunca no meio de um bloco que a impressão também não quebra. */
  function medir(doc) {
    var corpo = doc.body;
    var total = Math.ceil(Math.max(corpo.scrollHeight, doc.documentElement.scrollHeight));
    var visivel = function (el) { var r = el.getBoundingClientRect(); return r.height > 0 && r.width > 0 ? r : null; };
    var faixas = [];
    var BLOCOS = ".card,.sec-card,.gap,.pf,.pcard,.kpi,.keep,tr,.f-item,.bott,.plan,.sum-row";
    Array.prototype.forEach.call(doc.querySelectorAll(BLOCOS), function (el) {
      // Blocos maiores que uma página não têm como ficar inteiros: valem as linhas e cartões de dentro.
      var r = visivel(el); if (r && r.bottom - r.top < ALTURA_PAG * 0.85) faixas.push([r.top, r.bottom]);
    });
    // Título de seção fica junto do começo do bloco seguinte
    Array.prototype.forEach.call(doc.querySelectorAll(".sec-h,.h-sec,h3,h4"), function (el) {
      var r = visivel(el); if (!r) return;
      var prox = el.nextElementSibling, rp = prox && visivel(prox);
      faixas.push([r.top, rp ? Math.min(rp.bottom, rp.top + 140) : r.bottom + 60]);
    });
    var forcadas = [];
    Array.prototype.forEach.call(doc.querySelectorAll(".page-break"), function (el) {
      var r = visivel(el) || el.getBoundingClientRect(); if (r && r.top > 0) forcadas.push(Math.floor(r.top));
    });
    var quebras = [0];
    var inicio = 0, guarda = 0;
    while (inicio + ALTURA_PAG < total && guarda++ < 400) {
      var limite = inicio + ALTURA_PAG;
      var forc = forcadas.filter(function (y) { return y > inicio + 40 && y <= limite; })[0];
      var y = forc || limite;
      if (!forc) {
        for (var n = 0; n < 60; n++) {
          var dentro = faixas.filter(function (f) { return f[0] < y - 1 && f[1] > y + 1 && f[0] > inicio + 40; });
          if (!dentro.length) break;
          y = Math.min.apply(null, dentro.map(function (f) { return f[0]; }));
        }
        if (y < inicio + ALTURA_PAG * 0.3) y = limite;   // bloco maior que a página: corta onde couber
        y = Math.floor(y - 6);                           // pequena folga acima do bloco seguinte
      }
      quebras.push(y);
      inicio = y;
    }
    quebras.push(total);
    return { total: total, quebras: quebras };
  }

  function opcoesBase(css, extra) {
    var o = {
      backgroundColor: FUNDO, scale: ESCALA, useCORS: true, logging: false, imageTimeout: 15000,
      windowWidth: LARGURA, windowHeight: ALTURA_PAG, width: LARGURA, x: 0, scrollX: 0, scrollY: 0,
      ignoreElements: function (el) { return el && el.id === "acarPdfPainel"; },
      onclone: function (doc) { prepararCopia(doc, css); }
    };
    for (var k in extra) o[k] = extra[k];
    return o;
  }

  function comLimite(p) {
    return Promise.race([p, new Promise(function (_, erro) { setTimeout(function () { erro(new Error("pdf_tempo")); }, LIMITE_MS); })]);
  }

  function gerarArquivo(nomeArquivo, titulo) {
    var css = cssImpressao();
    var medida = null;
    var fontes = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    return fontes.then(function () {
      // 1) mede a cópia já com o visual de impressão (desenho mínimo de 1 px)
      return window.html2canvas(document.body, opcoesBase(css, {
        scale: 1, width: 1, height: 1,
        onclone: function (doc) { prepararCopia(doc, css); medida = medir(doc); }
      }));
    }).then(function () {
      if (!medida || medida.total < 200) throw new Error("pdf_relatorio_vazio");
      var paginas = [];
      for (var i = 0; i < medida.quebras.length - 1; i++) paginas.push([medida.quebras[i], medida.quebras[i + 1]]);
      // 2) desenha em blocos de várias páginas (poucas cópias, pouca memória)
      var blocos = [], atual = [];
      paginas.forEach(function (p) {
        var ini = atual.length ? atual[0][0] : p[0];
        if (atual.length && ((p[1] - ini) * ESCALA * LARGURA * ESCALA > AREA_MAX || (p[1] - ini) * ESCALA > ALTURA_MAX)) { blocos.push(atual); atual = []; }
        atual.push(p);
      });
      if (atual.length) blocos.push(atual);

      var JsPDF = window.jspdf.jsPDF;
      var pdf = new JsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
      pdf.setProperties({ title: titulo, subject: "Diagnóstico ACAR™", author: "BRT Agência", creator: "Diagnóstico ACAR™ · BRT Agência" });
      var primeira = true;
      var seq = Promise.resolve();
      // Desenha um bloco; se o aparelho recusar um desenho grande (limite de memória do
      // navegador), refaz página por página.
      function desenhar(bloco) {
        var y0 = bloco[0][0], y1 = bloco[bloco.length - 1][1];
        return window.html2canvas(document.body, opcoesBase(css, { y: y0, height: y1 - y0 })).then(function (tela) {
          var ok = tela && tela.width > 0 && tela.height > 0;
          try { ok = ok && !!tela.getContext("2d").getImageData(0, 0, 1, 1); } catch (e) { ok = false; }
          if (!ok) throw new Error("pdf_memoria");
          return { tela: tela, y0: y0 };
        }).catch(function (e) {
          if (bloco.length < 2) throw e;
          var r = [], s2 = Promise.resolve();
          bloco.forEach(function (p) { s2 = s2.then(function () { return desenhar([p]).then(function (x) { r.push(x); }); }); });
          return s2.then(function () { return r; });
        });
      }
      function paginasDe(bloco, des) {
        if (Array.isArray(des)) return des.forEach(function (d, i) { paginasDe([bloco[i]], d); });
        var tela = des.tela, y0 = des.y0;
        (function () {
            bloco.forEach(function (p) {
              var h = p[1] - p[0];
              var pag = document.createElement("canvas");
              pag.width = LARGURA * ESCALA; pag.height = Math.max(1, Math.round(h * ESCALA));
              var c = pag.getContext("2d");
              c.fillStyle = FUNDO; c.fillRect(0, 0, pag.width, pag.height);
              c.drawImage(tela, 0, Math.round((p[0] - y0) * ESCALA), pag.width, pag.height, 0, 0, pag.width, pag.height);
              var img = pag.toDataURL("image/jpeg", 0.92);
              if (!primeira) pdf.addPage("a4", "portrait");
              primeira = false;
              pdf.setFillColor(11, 11, 12); pdf.rect(0, 0, 210, 297, "F");
              pdf.addImage(img, "JPEG", 10, 10, 190, (h / LARGURA) * 190, undefined, "FAST");
              pag.width = pag.height = 0;
            });
            tela.width = tela.height = 0;   // libera memória (importante no iPhone)
        })();
      }
      blocos.forEach(function (bloco) {
        seq = seq.then(function () { return desenhar(bloco).then(function (des) { paginasDe(bloco, des); }); });
      });
      return seq.then(function () {
        // Arquivo incompleto nunca é entregue: confere o número de páginas e o tamanho.
        if (pdf.getNumberOfPages() !== paginas.length) throw new Error("pdf_incompleto");
        var blob = pdf.output("blob");
        if (!blob || blob.size < 1000) throw new Error("pdf_vazio");
        return { blob: blob, nome: nomeArquivo, paginas: pdf.getNumberOfPages() };
      });
    });
  }

  /* ---------- Entrega ---------- */
  function ehMovel() {
    var ua = navigator.userAgent || "";
    return /iPhone|iPad|iPod|Android/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }
  function ehIOS() {
    var ua = navigator.userAgent || "";
    return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }
  function navegadorInterno() {
    return /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Messenger|musical_ly|TikTok|BytedanceWebview|Snapchat|Line\//i.test(navigator.userAgent || "");
  }
  function avisar(msg) { if (typeof window.toast === "function") window.toast(msg); }
  // Aviso dentro do painel do PDF (o aviso da página fica por trás do painel aberto).
  function status(p, msg) { var el = p && p.querySelector('[data-pdf="status"]'); if (el) { el.textContent = msg || ""; el.style.display = msg ? "" : "none"; } }
  function tamanho(b) { return b < 1048576 ? Math.max(1, Math.round(b / 1024)) + " KB" : (b / 1048576).toFixed(1).replace(".", ",") + " MB"; }

  function baixar(url, nome) {
    var a = document.createElement("a");
    a.href = url; a.download = nome; a.rel = "noopener"; a.style.display = "none";
    document.body.appendChild(a); a.click();
    setTimeout(function () { if (a.parentNode) a.parentNode.removeChild(a); }, 1000);
  }

  function fecharPainel() {
    var p = document.getElementById("acarPdfPainel");
    if (p) p.classList.remove("show");
  }

  function painel(res, url) {
    var p = document.getElementById("acarPdfPainel");
    if (!p) {
      p = document.createElement("div");
      p.className = "modal"; p.id = "acarPdfPainel";
      p.setAttribute("role", "dialog"); p.setAttribute("aria-modal", "true"); p.setAttribute("aria-labelledby", "acarPdfTitulo");
      p.innerHTML = '<div class="card"><h3 id="acarPdfTitulo">Seu PDF está pronto</h3><p data-pdf="info"></p>' +
        '<p data-pdf="dica" style="margin-top:8px"></p>' +
        '<p data-pdf="status" role="status" aria-live="polite" style="display:none;margin-top:10px;color:#F4DEB6;font-weight:600"></p>' +
        '<div class="nav" style="flex-wrap:wrap;gap:10px;margin-top:16px">' +
        '<button class="btn btn-primary" type="button" data-pdf="compartilhar">Compartilhar ou salvar</button>' +
        '<a class="btn btn-primary" data-pdf="baixar">Baixar PDF</a>' +
        '<a class="btn btn-secondary" data-pdf="abrir" target="_blank" rel="noopener">Abrir PDF</a>' +
        '<button class="btn btn-secondary" type="button" data-pdf="fechar">Fechar</button></div></div>';
      document.body.appendChild(p);
      p.addEventListener("click", function (e) { if (e.target === p) fecharPainel(); });
      p.querySelector('[data-pdf="fechar"]').addEventListener("click", fecharPainel);
      p.querySelector('[data-pdf="compartilhar"]').addEventListener("click", function () {
        var arq = p._arquivo;
        if (!arq) return;
        status(p, "");
        navigator.share({ files: [arq], title: arq.name }).then(function () {
          avisar("PDF compartilhado.");
          fecharPainel();
        }).catch(function (e) {
          if (e && e.name === "AbortError") return;   // o usuário fechou a folha de compartilhamento
          var msg = ehIOS()
            ? 'Não foi possível compartilhar. O PDF continua pronto: use "Abrir PDF" e o botão de compartilhar do Safari.'
            : 'Não foi possível compartilhar. O PDF continua pronto: use "Baixar PDF" ou "Abrir PDF".';
          avisar(msg); status(p, msg);
        });
      });
      // Android e demais: o toque no link (href = arquivo, atributo download) inicia o download
      // pelo próprio navegador; aqui só confirmamos no painel.
      p.querySelector('[data-pdf="baixar"]').addEventListener("click", function () {
        status(p, navegadorInterno()
          ? 'Se o download não começar, abra esta página no Chrome (menu ⋮ → "Abrir no navegador") e gere o PDF novamente.'
          : 'Download iniciado. O arquivo fica na pasta Downloads (ou nas notificações do celular).');
      });
      document.addEventListener("keydown", function (e) { if (e.key === "Escape") fecharPainel(); });
    }
    var arquivo = null;
    try { arquivo = new File([res.blob], res.nome, { type: "application/pdf" }); } catch (e) { arquivo = null; }
    var podeCompartilhar = !!(arquivo && navigator.canShare && navigator.share && navigator.canShare({ files: [arquivo] }));
    p._arquivo = podeCompartilhar ? arquivo : null;
    var ios = ehIOS(), interno = navegadorInterno();
    p.querySelector('[data-pdf="info"]').textContent = res.nome + " · " + res.paginas + (res.paginas === 1 ? " página · " : " páginas · ") + tamanho(res.blob.size);
    p.querySelector('[data-pdf="dica"]').textContent = interno
      ? 'Este navegador, aberto dentro de outro aplicativo, pode bloquear downloads. Se o PDF não for salvo, toque no menu (⋮ ou •••), escolha "Abrir no navegador" e gere o PDF novamente.'
      : ios
        ? (podeCompartilhar ? 'No iPhone, o PDF é salvo pelo menu de compartilhar: toque em "Salvar ou compartilhar" e escolha "Salvar em Arquivos".' : 'Toque em "Abrir PDF" e use o botão de compartilhar para salvar em Arquivos.')
        : 'Toque em "Baixar PDF" para salvar o arquivo no celular.' + (podeCompartilhar ? ' Para enviar por WhatsApp ou e-mail, use "Compartilhar".' : '');
    status(p, "");
    var compEl = p.querySelector('[data-pdf="compartilhar"]');
    compEl.style.display = podeCompartilhar ? "" : "none";
    compEl.textContent = ios ? "Salvar ou compartilhar" : "Compartilhar";
    compEl.className = ios ? "btn btn-primary" : "btn btn-secondary";
    var baixarEl = p.querySelector('[data-pdf="baixar"]');
    baixarEl.href = url; baixarEl.setAttribute("download", res.nome);
    baixarEl.className = "btn btn-primary";
    baixarEl.style.display = ios ? "none" : "";   // iOS: o Safari não baixa direto (ver o cabeçalho)
    var abrirEl = p.querySelector('[data-pdf="abrir"]');
    abrirEl.href = url;
    abrirEl.className = ios && !podeCompartilhar ? "btn btn-primary" : "btn btn-secondary";
    p.classList.add("show");
    var foco = p.querySelector(ios ? (podeCompartilhar ? '[data-pdf="compartilhar"]' : '[data-pdf="abrir"]') : '[data-pdf="baixar"]');
    try { foco.focus({ preventScroll: true }); } catch (e) { /* ignora */ }
  }

  function gerar(opcoes) {
    opcoes = opcoes || {};
    if (emAndamento) return Promise.resolve(false);
    emAndamento = true;
    var botao = opcoes.botao || null;
    var textoOriginal = botao ? botao.textContent : "";
    if (botao) { botao.disabled = true; botao.setAttribute("aria-busy", "true"); botao.textContent = "Gerando PDF…"; }
    var nomeArquivo = "Diagnostico-ACAR-" + (opcoes.nome || "negocio") + ".pdf";
    var titulo = "Diagnóstico ACAR™ · " + (opcoes.titulo || "Relatório");
    fecharPainel();

    return comLimite(bibliotecas().then(function () { return gerarArquivo(nomeArquivo, titulo); }))
      .then(function (res) {
        if (urlAtual) { try { URL.revokeObjectURL(urlAtual); } catch (e) { /* ignora */ } }
        // A URL fica válida enquanto a página estiver aberta (o iPhone pode abrir o PDF em outra aba).
        urlAtual = URL.createObjectURL(res.blob);
        if (ehMovel()) {
          painel(res, urlAtual);
        } else {
          baixar(urlAtual, res.nome);
          avisar("PDF gerado: " + res.nome + ". Confira a pasta de downloads.");
        }
        if (typeof opcoes.aoConcluir === "function") { try { opcoes.aoConcluir(res); } catch (e) { /* ignora */ } }
        return true;
      })
      .catch(function (err) {
        var codigo = err && err.message ? err.message : "pdf_erro";
        if (window.console && console.warn) console.warn("[pdf] " + codigo);   // só o código técnico, sem dados
        avisar(codigo === "pdf_biblioteca"
          ? 'Não foi possível preparar o PDF. Verifique a conexão e toque em "Salvar em PDF" novamente.'
          : 'Não foi possível gerar o PDF. Toque em "Salvar em PDF" para tentar de novo.');
        return false;
      })
      .then(function (ok) {
        emAndamento = false;
        if (botao) { botao.disabled = false; botao.removeAttribute("aria-busy"); botao.textContent = textoOriginal; }
        return ok;
      });
  }

  window.ACAR_PDF = { gerar: gerar, _medidas: { LARGURA: LARGURA, ALTURA_PAG: ALTURA_PAG } };
})();
