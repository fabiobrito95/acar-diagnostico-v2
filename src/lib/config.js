/* ============================================================================
   ACAR™ · Diagnóstico v2 · parâmetros centrais do cadastro e do acesso
   ========================================================================== */

/** Nome do cookie de acesso. O prefixo __Host- exige Secure, Path=/ e proíbe Domain:
 *  o cookie fica preso a este domínio exato. */
export const COOKIE_NAME = "__Host-acar_acesso";
// Somente para testes locais por http:// (ver cookieLocal em sessao.js). Nunca usado em HTTPS.
export const COOKIE_NAME_LOCAL = "acar_acesso_local";

/** Validade do acesso à ferramenta (aprovada: 30 dias). */
export const SESSAO_DIAS = 30;
export const SESSAO_SEGUNDOS = SESSAO_DIAS * 24 * 60 * 60;

/** Tamanho máximo aceito no corpo do cadastro. */
export const MAX_BODY_BYTES = 4 * 1024;

/** Tempo mínimo entre abrir o formulário e enviar (proteção contra robôs). */
export const MIN_PREENCHIMENTO_MS = 3000;

/** Versão do texto de consentimento exibido no pop-up.
 *  PENDENTE: o texto definitivo depende da política de privacidade (Etapa 6).
 *  Deve ser atualizada sempre que o texto exibido mudar. */
export const CONSENTIMENTO_VERSAO = "pendente-rascunho-1";

/** Destino de quem tenta abrir a ferramenta sem acesso válido.
 *  A landing (Etapa 4) reconhece "?cadastro=1" e abre o pop-up. */
export const LANDING_CADASTRO = "/?cadastro=1";

/** Limite de conflitos registrados por cadastro (proteção contra abuso). */
export const MAX_CONFLITOS = 20;

/** A captação só é aceita quando a variável CAPTACAO_ATIVA for exatamente "true". */
export function captacaoAtiva(env) {
  return String((env && env.CAPTACAO_ATIVA) || "").trim().toLowerCase() === "true";
}
