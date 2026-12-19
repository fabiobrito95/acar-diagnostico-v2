/* ============================================================================
   ACAR™ · Diagnóstico v2 · sessões de acesso à ferramenta
   - Token: 32 bytes aleatórios (crypto.getRandomValues), em base64url.
   - O token só existe no cookie do visitante. O banco guarda apenas o hash
     SHA-256 dele (tabela acessos), nunca o token.
   - Cookie: __Host-acar_acesso; HttpOnly; Secure; SameSite=Lax; Path=/; 30 dias.
   - Exceção SOMENTE para testes locais: com AMBIENTE_LOCAL="true" (variável que
     existe apenas no comando local `npm run dev:local`, nunca no painel) E endereço
     http://, o cookie é acar_acesso_local; HttpOnly; SameSite=Lax; Path=/ (sem
     Secure). Motivo: o navegador descarta cookies Secure em http:// (acesso pelo IP
     da máquina, celular na mesma rede, Safari), e a sessão nunca era criada.
     Em HTTPS a regra é sempre a de produção, mesmo com a variável ligada.
   - A sessão identifica o lead para as próximas etapas (eventos e resultado),
     mas NUNCA dá acesso a dados já gravados (nome, e-mail, WhatsApp ou
     resultados anteriores). Regra obrigatória para qualquer rota futura.
   ========================================================================== */
import { COOKIE_NAME, COOKIE_NAME_LOCAL, SESSAO_SEGUNDOS } from "./config.js";

const TOKEN_FORMATO = /^[A-Za-z0-9_-]{43}$/; // 32 bytes em base64url, sem preenchimento

function base64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(texto) {
  const dig = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(dig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function agoraIso() {
  return new Date().toISOString();
}

/** Prepara uma sessão nova para o lead. Devolve o token (vai só para o cookie)
 *  e o comando SQL (executado junto com o cadastro, na mesma transação). */
export async function prepararSessao(db, leadId) {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const token = base64url(bytes);
  const hash = await sha256Hex(token);
  const criado = new Date();
  const expira = new Date(criado.getTime() + SESSAO_SEGUNDOS * 1000);
  const stmt = db
    .prepare("INSERT INTO acessos (token_hash, lead_id, criado_em, expira_em) VALUES (?1, ?2, ?3, ?4)")
    .bind(hash, leadId, criado.toISOString(), expira.toISOString());
  return { token, stmt };
}

/** Teste local por http:// (só com AMBIENTE_LOCAL="true"). Em HTTPS, sempre falso. */
export function cookieLocal(env, request) {
  if (!env || env.AMBIENTE_LOCAL !== "true" || !request) return false;
  try { return new URL(request.url).protocol === "http:"; } catch (e) { return false; }
}
const nomeCookie = (env, request) => (cookieLocal(env, request) ? COOKIE_NAME_LOCAL : COOKIE_NAME);
const atributos = (env, request) => (cookieLocal(env, request) ? "HttpOnly; SameSite=Lax" : "HttpOnly; Secure; SameSite=Lax");

/** Cabeçalho Set-Cookie do acesso. */
export function cookieDeAcesso(token, env, request) {
  return `${nomeCookie(env, request)}=${token}; Path=/; Max-Age=${SESSAO_SEGUNDOS}; ${atributos(env, request)}`;
}

/** Cabeçalho Set-Cookie que apaga o cookie (acesso inválido, vencido ou revogado). */
export function cookieApagado(env, request) {
  return `${nomeCookie(env, request)}=; Path=/; Max-Age=0; ${atributos(env, request)}`;
}

/** Lê o token do cookie da requisição. Devolve null se ausente ou fora do formato. */
export function lerToken(request, env) {
  const nome = nomeCookie(env, request);
  const header = request.headers.get("Cookie") || "";
  for (const parte of header.split(";")) {
    const i = parte.indexOf("=");
    if (i === -1) continue;
    if (parte.slice(0, i).trim() === nome) {
      const valor = parte.slice(i + 1).trim();
      return TOKEN_FORMATO.test(valor) ? valor : "";
    }
  }
  return null;
}

/**
 * Confere a sessão da requisição.
 * Retorna { estado: "ausente" } sem cookie, { estado: "invalida" } com cookie
 * inválido/vencido/revogado, ou { estado: "valida", leadId }.
 */
export async function validarSessao(db, request, env) {
  const token = lerToken(request, env);
  if (token === null) return { estado: "ausente" };
  if (!token) return { estado: "invalida" };
  const hash = await sha256Hex(token);
  const agora = agoraIso();
  const linha = await db
    .prepare("SELECT lead_id FROM acessos WHERE token_hash = ?1 AND revogado_em IS NULL AND expira_em > ?2")
    .bind(hash, agora)
    .first();
  if (!linha) return { estado: "invalida" };
  await db.prepare("UPDATE acessos SET ultimo_uso_em = ?1 WHERE token_hash = ?2").bind(agora, hash).run();
  return { estado: "valida", leadId: linha.lead_id };
}
