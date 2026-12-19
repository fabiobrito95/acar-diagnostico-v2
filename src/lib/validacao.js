/* ============================================================================
   ACAR™ · Diagnóstico v2 · validação do cadastro (sempre no servidor)
   O navegador também validará (Etapa 4), mas a decisão final é sempre daqui.
   Mensagens de erro em português, prontas para exibir no pop-up.
   ========================================================================== */
import { parsePhoneNumberFromString, getCountries } from "libphonenumber-js/max";
import { MIN_PREENCHIMENTO_MS } from "./config.js";

const PAISES = new Set(getCountries());

/* Tipos de número aceitos para WhatsApp. Ficam de fora números gratuitos,
   de tarifa especial, pagers, caixas postais e números de serviço. */
const TIPOS_ACEITOS = new Set(["MOBILE", "FIXED_LINE", "FIXED_LINE_OR_MOBILE", "PERSONAL_NUMBER", "VOIP"]);

const CONTROLE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/u;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function texto(v) {
  return typeof v === "string" ? v.normalize("NFC") : "";
}

/* ---------- Nome ---------- */
function validarNome(valor) {
  const bruto = texto(valor);
  if (CONTROLE.test(bruto)) return { erro: "O nome contém caracteres inválidos." };
  const nome = bruto.trim().replace(/\s+/gu, " ");
  if (!nome) return { erro: "Informe seu nome." };
  if (nome.length > 120) return { erro: "O nome pode ter no máximo 120 caracteres." };
  // Letras de qualquer idioma (com acentos), espaço, apóstrofo, hífen e ponto.
  if (!/^[\p{L}\p{M}' ’.-]+$/u.test(nome)) return { erro: "O nome deve conter apenas letras." };
  const partes = nome.split(" ").filter((p) => /\p{L}/u.test(p));
  if (partes.length < 2) return { erro: "Informe nome e sobrenome." };
  return { valor: nome };
}

/* ---------- E-mail ---------- */
const EMAIL = /^(?!\.)(?!.*\.\.)[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}(?<!\.)@(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
function validarEmail(valor) {
  const bruto = texto(valor);
  if (CONTROLE.test(bruto)) return { erro: "Informe um e-mail válido." };
  const email = bruto.trim().toLowerCase();
  if (!email) return { erro: "Informe seu e-mail." };
  if (email.length > 160 || !EMAIL.test(email)) return { erro: "Informe um e-mail válido." };
  return { valor: email };
}

/* ---------- WhatsApp internacional ---------- */
function validarWhatsapp(numeroBruto, paisBruto) {
  const numero = texto(numeroBruto).trim();
  const pais = texto(paisBruto).trim().toUpperCase();
  if (!numero) return { erro: "Informe seu WhatsApp.", campo: "whatsapp" };
  // Somente dígitos, espaços, parênteses, traço, ponto e um "+" no início.
  if (numero.length > 32 || CONTROLE.test(numero) || !/^\+?[0-9 ().-]+$/.test(numero.replace(/\u00A0/g, " "))) {
    return { erro: "Use apenas números no WhatsApp.", campo: "whatsapp" };
  }
  const internacional = numero.startsWith("+");
  if (!internacional && !PAISES.has(pais)) {
    return { erro: "Selecione o país do seu WhatsApp.", campo: "whatsapp_pais" };
  }
  const tel = parsePhoneNumberFromString(numero, internacional ? undefined : pais);
  if (!tel || !tel.isValid()) {
    return { erro: "Confira o número do WhatsApp, com DDD ou código de área.", campo: "whatsapp" };
  }
  if (!tel.country) return { erro: "Informe um número de WhatsApp de um país.", campo: "whatsapp" };
  const tipo = tel.getType();
  if (tipo && !TIPOS_ACEITOS.has(tipo)) {
    return { erro: "Este número não pode ser usado como WhatsApp.", campo: "whatsapp" };
  }
  // O país gravado é o do número (ex.: +55 com Portugal selecionado → BR).
  return { valor: { e164: tel.number, pais: tel.country } };
}

/* ---------- Campos opcionais de origem ---------- */
function utm(v) {
  const s = texto(v).replace(new RegExp(CONTROLE.source, "gu"), "").trim().slice(0, 150);
  return s || null;
}

/**
 * Valida o corpo do cadastro.
 * Retorna { robo: true } para envios automatizados (resposta genérica, sem detalhes),
 * ou { dados, erros } — "erros" vazio significa cadastro válido.
 */
export function validarCadastro(body) {
  // Proteções contra robôs: campo invisível preenchido ou envio rápido demais.
  if (body.website !== undefined && body.website !== "") return { robo: true };
  const t = Number(body.t);
  if (!Number.isFinite(t) || t < MIN_PREENCHIMENTO_MS) return { robo: true };

  const erros = {};
  const dados = {};

  const nome = validarNome(body.nome);
  if (nome.erro) erros.nome = nome.erro; else dados.nome = nome.valor;

  const email = validarEmail(body.email);
  if (email.erro) erros.email = email.erro; else dados.email = email.valor;

  const wa = validarWhatsapp(body.whatsapp, body.whatsapp_pais);
  if (wa.erro) erros[wa.campo] = wa.erro;
  else { dados.whatsapp_e164 = wa.valor.e164; dados.whatsapp_pais = wa.valor.pais; }

  if (body.consentimento !== true) erros.consentimento = "É necessário aceitar para continuar.";

  const envio = texto(body.envio_id).trim();
  if (!UUID_V4.test(envio)) erros.envio_id = "Não foi possível enviar. Recarregue a página e tente novamente.";
  else dados.envio_id = envio;

  // Origem do clique e da campanha: opcionais; valores fora do padrão são descartados.
  const cta = texto(body.cta_origem).trim();
  dados.cta_origem = /^[a-z0-9-]{1,40}$/.test(cta) ? cta : null;
  const pagina = texto(body.pagina_origem).trim();
  dados.pagina_origem = /^\/[A-Za-z0-9/_-]{0,99}$/.test(pagina) ? pagina : null;
  for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) dados[k] = utm(body[k]);

  return { dados, erros };
}
