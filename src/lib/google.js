/* ============================================================================
   ACAR™ · Diagnóstico v2 · cliente do Google Sheets (conta de serviço)
   - Conta de serviço NOVA e exclusiva do ACAR (nunca a do projeto antigo).
   - Credenciais lidas só dos secrets do Worker; nada no navegador ou no repositório.
   - Autenticação: JWT assinado com RS256 (Web Crypto), trocado por um token de acesso
     do Google com escopo restrito a planilhas. O token fica em memória do Worker
     por até 50 minutos.
   - Toda chamada tem limite de tempo; erros viram códigos técnicos curtos
     (ex.: google_timeout, sheets_append_403), nunca dados pessoais.
   ========================================================================== */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SHEETS_URL = "https://sheets.googleapis.com/v4/spreadsheets/";
const SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const TIMEOUT_MS = 8000;

/* ---------- Leitura tolerante dos secrets ----------
   Corrige erros comuns de colagem: espaços nas pontas, aspas copiadas do JSON,
   "\n" literal na chave privada e a URL inteira da planilha no lugar do ID. */
const limpar = (v) => (typeof v === "string" ? v : "").trim().replace(/^"(.*)"$/s, "$1").trim();

/**
 * Configuração do Google a partir do ambiente. Devolve null se faltar algum secret.
 * GOOGLE_ENDPOINT_TESTE (opcional) desvia as chamadas para um servidor de testes,
 * mas SOMENTE se ele estiver no próprio computador (http://127.0.0.1 ou localhost).
 * Qualquer outro endereço é ignorado: não é possível desviar os dados por configuração.
 */
export function googleConfig(env) {
  const email = limpar(env.GOOGLE_SERVICE_ACCOUNT_EMAIL);
  const chave = limpar(env.GOOGLE_PRIVATE_KEY).replace(/\\n/g, "\n");
  let sheetId = limpar(env.GOOGLE_SHEET_ID);
  const m = sheetId.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]+)/);
  if (m) sheetId = m[1];
  if (!email || !chave || !sheetId || !/^[A-Za-z0-9_-]+$/.test(sheetId)) return null;

  let tokenUrl = TOKEN_URL;
  let sheetsUrl = SHEETS_URL;
  const teste = limpar(env.GOOGLE_ENDPOINT_TESTE);
  if (teste) {
    try {
      const u = new URL(teste);
      if (u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost")) {
        tokenUrl = u.origin + "/token";
        sheetsUrl = u.origin + "/v4/spreadsheets/";
      }
    } catch (e) { /* endereço inválido: ignorado, segue o Google real */ }
  }
  return { email, chave, sheetId, tokenUrl, sheetsUrl };
}

/* ---------- Utilitários ---------- */
function b64url(dados) {
  const bytes = typeof dados === "string" ? new TextEncoder().encode(dados) : new Uint8Array(dados);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function importarChave(pem) {
  const corpo = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s+/g, "");
  let der;
  try {
    der = Uint8Array.from(atob(corpo), (c) => c.charCodeAt(0));
  } catch (e) {
    throw new Error("google_chave_invalida");
  }
  try {
    return await crypto.subtle.importKey("pkcs8", der.buffer, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  } catch (e) {
    throw new Error("google_chave_invalida");
  }
}

async function chamar(url, init, prefixo) {
  let resp;
  try {
    resp = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    throw new Error(e && (e.name === "TimeoutError" || e.name === "AbortError") ? "google_timeout" : "google_rede");
  }
  if (!resp.ok) {
    // O corpo de erro do Google não é registrado (pode ecoar dados enviados).
    throw new Error(`${prefixo}_${resp.status}`);
  }
  try {
    return await resp.json();
  } catch (e) {
    throw new Error(`${prefixo}_resposta_invalida`);
  }
}

/* ---------- Token de acesso (em memória, por instância do Worker) ---------- */
let cacheToken = { chave: "", token: "", ate: 0 };

/** Esquece o token em memória (usado após erro de autenticação e nos testes). */
export function esquecerToken() {
  cacheToken = { chave: "", token: "", ate: 0 };
}

async function tokenDeAcesso(cfg) {
  const id = cfg.email + "|" + cfg.tokenUrl;
  if (cacheToken.chave === id && cacheToken.ate > Date.now() + 60000) return cacheToken.token;
  const agora = Math.floor(Date.now() / 1000);
  const cab = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const corpo = b64url(JSON.stringify({ iss: cfg.email, scope: SCOPE, aud: cfg.tokenUrl, iat: agora, exp: agora + 3600 }));
  const chave = await importarChave(cfg.chave);
  const assinatura = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", chave, new TextEncoder().encode(cab + "." + corpo));
  const jwt = cab + "." + corpo + "." + b64url(assinatura);
  const r = await chamar(cfg.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + jwt
  }, "google_auth");
  if (!r.access_token) throw new Error("google_auth_sem_token");
  const validade = Math.min(Number(r.expires_in) || 3600, 3000) * 1000; // no máximo 50 min
  cacheToken = { chave: id, token: r.access_token, ate: Date.now() + validade };
  return r.access_token;
}

async function api(cfg, metodo, caminho, corpo, prefixo) {
  const token = await tokenDeAcesso(cfg);
  const init = { method: metodo, headers: { Authorization: "Bearer " + token } };
  if (corpo !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(corpo);
  }
  try {
    return await chamar(cfg.sheetsUrl + cfg.sheetId + caminho, init, prefixo);
  } catch (err) {
    if (/_(401|403)$/.test(err.message)) esquecerToken();
    throw err;
  }
}

/** Intervalo no formato A1 com o nome da aba entre aspas simples (seguro para espaços). */
export function intervalo(aba, celulas) {
  return encodeURIComponent("'" + aba.replace(/'/g, "''") + "'!" + celulas);
}

/* ---------- Operações usadas pela sincronização ---------- */

/** Nomes das abas existentes na planilha. */
export async function listarAbas(cfg) {
  const r = await api(cfg, "GET", "?fields=sheets.properties.title", undefined, "sheets_planilha");
  return (r.sheets || []).map((s) => s.properties && s.properties.title).filter(Boolean);
}

/** Cria abas que ainda não existem. */
export async function criarAbas(cfg, nomes) {
  if (!nomes.length) return;
  await api(cfg, "POST", ":batchUpdate", { requests: nomes.map((title) => ({ addSheet: { properties: { title } } })) }, "sheets_criar_aba");
}

/** Lê um intervalo; devolve a matriz de valores (vazia se não houver nada). */
export async function lerValores(cfg, aba, celulas) {
  const r = await api(cfg, "GET", "/values/" + intervalo(aba, celulas) + "?majorDimension=ROWS", undefined, "sheets_ler");
  return r.values || [];
}

/** Escreve valores num intervalo fixo, em modo RAW (texto nunca vira fórmula). */
export async function escreverValores(cfg, aba, celulas, linhas) {
  await api(cfg, "PUT", "/values/" + intervalo(aba, celulas) + "?valueInputOption=RAW", { majorDimension: "ROWS", values: linhas }, "sheets_escrever");
}

/** Acrescenta linhas no fim da aba, em modo RAW. Devolve quantas linhas o Google confirmou. */
export async function anexarLinhas(cfg, aba, linhas) {
  const r = await api(cfg, "POST", "/values/" + intervalo(aba, "A1") + ":append?valueInputOption=RAW&insertDataOption=INSERT_ROWS",
    { majorDimension: "ROWS", values: linhas }, "sheets_append");
  return (r.updates && r.updates.updatedRows) || 0;
}
