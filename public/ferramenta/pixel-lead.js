/* ============================================================================
   ACAR™ · Diagnóstico v2 · evento Lead do Meta Pixel (Pixel 535225338892600)
   ----------------------------------------------------------------------------
   Regra: o Lead dispara SOMENTE na chegada à /ferramenta/ logo depois de um
   cadastro concluído, e uma única vez por cadastro.

   Por que isso depende de um cadastro real, e não só da URL:
     1. A /ferramenta/ só é entregue pelo Worker com sessão válida (cookie HttpOnly
        criado pelo POST /api/v2/lead depois de gravar o cadastro no D1). Sem
        sessão, o visitante volta para a landing e esta página nem carrega.
     2. A marca "acar_lead_pendente" só é gravada pelo cadastro.js quando o
        servidor responde 200 { ok: true } (cadastro validado e salvo).
   Quem já tem acesso e volta pela landing vai direto para cá, sem marca: sem Lead.

   Proteção contra repetição:
     - a marca é apagada ANTES do disparo: atualizar a página não repete o Lead;
     - os envio_id já disparados ficam numa lista nesta aba: o mesmo cadastro
       nunca gera dois Leads, mesmo se a marca reaparecer.
   Nenhum dado pessoal passa por aqui (o envio_id é um UUID aleatório).

   Este arquivo roda logo depois do código-base do Pixel, no <head>.
   ========================================================================== */
(function () {
  "use strict";
  var PENDENTE = "acar_lead_pendente";
  var DISPARADOS = "acar_lead_disparados";
  var armazenamento;
  try { armazenamento = window.sessionStorage; } catch (e) { return; }
  if (!armazenamento) return;

  var envioId = null;
  try { envioId = armazenamento.getItem(PENDENTE); armazenamento.removeItem(PENDENTE); } catch (e) { return; }
  if (!envioId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(envioId)) return;

  var disparados = [];
  try { disparados = JSON.parse(armazenamento.getItem(DISPARADOS) || "[]"); } catch (e) { disparados = []; }
  if (!Array.isArray(disparados)) disparados = [];
  if (disparados.indexOf(envioId) !== -1) return;

  if (typeof window.fbq !== "function") return;
  window.fbq("track", "Lead");

  disparados.push(envioId);
  try { armazenamento.setItem(DISPARADOS, JSON.stringify(disparados.slice(-20))); } catch (e) { /* ignora */ }
})();
