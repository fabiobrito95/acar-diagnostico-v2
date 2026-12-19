/* ============================================================================
   ACAR™ · Diagnóstico v2 · utilitários HTTP compartilhados pelo Worker
   Respostas JSON sem cache e com os mesmos cabeçalhos de segurança aplicados
   aos arquivos estáticos (public/_headers).
   ========================================================================== */

export const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  // Fase de testes: nada é indexado. Revisar na publicação definitiva.
  "X-Robots-Tag": "noindex, nofollow"
};

/** Resposta JSON padrão da API: sem cache e com cabeçalhos de segurança. */
export function json(status, body, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...SECURITY_HEADERS,
      ...extraHeaders
    }
  });
}

/** Redirecionamento sem cache (usado no controle de acesso da ferramenta). */
export function redirect(location, status = 303) {
  return new Response(null, {
    status,
    headers: { Location: location, "Cache-Control": "no-store", ...SECURITY_HEADERS }
  });
}

/** Endpoint previsto, mas ainda não implementado nesta etapa. */
export function notImplemented(etapa) {
  return json(501, { ok: false, error: "nao_implementado", etapa });
}

/** Método HTTP não aceito na rota. */
export function methodNotAllowed(allowed) {
  return json(405, { ok: false, error: "metodo_nao_permitido" }, { Allow: allowed.join(", ") });
}

/**
 * Origem do pedido. Exige o cabeçalho Origin (os navegadores sempre o enviam em
 * POST feitos pela página) igual ao próprio site, ou listado em ALLOWED_ORIGINS
 * (separados por vírgula). Pedidos sem Origin são recusados.
 */
export function origemPermitida(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  if (origin === new URL(request.url).origin) return true;
  const extras = String((env && env.ALLOWED_ORIGINS) || "").split(",").map((s) => s.trim()).filter(Boolean);
  return extras.includes(origin);
}

/**
 * Lê o corpo JSON com limite de tamanho.
 * Retorna { body } ou { erro: Response } pronto para devolver ao navegador.
 */
export async function lerJson(request, maxBytes) {
  const tipo = (request.headers.get("Content-Type") || "").toLowerCase();
  if (!tipo.startsWith("application/json")) return { erro: json(415, { ok: false, error: "formato_invalido" }) };
  const declarado = Number(request.headers.get("Content-Length") || 0);
  if (declarado > maxBytes) return { erro: json(413, { ok: false, error: "envio_muito_grande" }) };
  let texto;
  try {
    texto = await request.text();
  } catch (e) {
    return { erro: json(400, { ok: false, error: "json_invalido" }) };
  }
  if (new TextEncoder().encode(texto).length > maxBytes) return { erro: json(413, { ok: false, error: "envio_muito_grande" }) };
  let body;
  try {
    body = JSON.parse(texto);
  } catch (e) {
    return { erro: json(400, { ok: false, error: "json_invalido" }) };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return { erro: json(400, { ok: false, error: "json_invalido" }) };
  return { body };
}
