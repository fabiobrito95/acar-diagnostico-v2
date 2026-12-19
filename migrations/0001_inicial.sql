-- ============================================================================
-- ACAR™ · Diagnóstico v2 · Migração 0001 · estrutura inicial do banco D1 "acar-db"
--
-- Regras de modelagem:
--   * Datas em texto ISO 8601, sempre em UTC (ex.: 2026-12-16T21:30:00.000Z).
--   * Nenhuma coluna de e-mail ou WhatsApp é única: duas pessoas diferentes
--     podem coincidir em um dos dois. Cadastros NUNCA são mesclados
--     automaticamente; coincidências parciais viram registros em lead_conflitos
--     para revisão humana.
--   * O token de acesso nunca é gravado: só o hash SHA-256 dele (tabela acessos).
--   * Colunas sheets_copiado_em controlam a cópia para o Google Sheets
--     (NULL = ainda não copiado; preenchida quando a planilha confirma).
--   * Prazo de guarda dos dados: PENDENTE de definição na política de privacidade.
-- ============================================================================

-- O D1 já aplica as chaves estrangeiras (REFERENCES) por padrão.

-- ----------------------------------------------------------------------------
-- leads: um registro por pessoa cadastrada no pop-up
-- ----------------------------------------------------------------------------
CREATE TABLE leads (
  id                    TEXT PRIMARY KEY                -- lead_id (UUID gerado no servidor)
                        CONSTRAINT lead_id_formato CHECK (length(id) = 36 AND id NOT GLOB '*[^0-9a-f-]*'),
  criado_em             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  envio_id              TEXT NOT NULL UNIQUE            -- ID do envio do formulário (evita duplicar em clique duplo / nova tentativa)
                        CONSTRAINT envio_id_formato CHECK (length(envio_id) = 36 AND envio_id NOT GLOB '*[^0-9a-f-]*'),
  nome                  TEXT NOT NULL
                        CONSTRAINT nome_formato CHECK (length(nome) BETWEEN 2 AND 120 AND nome = trim(nome)),
  -- E-mail normalizado: minúsculas, sem espaços, com "@" e domínio com ponto.
  -- (A validação completa do formato é feita no servidor.)
  email                 TEXT NOT NULL
                        CONSTRAINT email_tamanho     CHECK (length(email) BETWEEN 6 AND 160)
                        CONSTRAINT email_minusculas  CHECK (email = lower(email))
                        CONSTRAINT email_sem_espaco  CHECK (email NOT GLOB '*[ ]*')
                        CONSTRAINT email_arroba      CHECK (instr(email, '@') > 1)
                        CONSTRAINT email_dominio     CHECK (email GLOB '*@*.*'),
  -- WhatsApp no formato internacional E.164: "+" seguido de 7 a 15 dígitos,
  -- primeiro dígito de 1 a 9; nenhum espaço, traço, parêntese, letra ou outro "+".
  -- (A validação por país, com libphonenumber-js, é feita no servidor.)
  whatsapp_e164         TEXT NOT NULL
                        CONSTRAINT whatsapp_tamanho        CHECK (length(whatsapp_e164) BETWEEN 8 AND 16)
                        CONSTRAINT whatsapp_comeca_com_mais CHECK (substr(whatsapp_e164, 1, 1) = '+')
                        CONSTRAINT whatsapp_primeiro_digito CHECK (substr(whatsapp_e164, 2, 1) BETWEEN '1' AND '9')
                        CONSTRAINT whatsapp_somente_digitos CHECK (substr(whatsapp_e164, 2) NOT GLOB '*[^0-9]*'),
  -- País ISO 3166-1 alfa-2 em maiúsculas (BR, PT, ES...)
  whatsapp_pais         TEXT NOT NULL
                        CONSTRAINT pais_iso2 CHECK (length(whatsapp_pais) = 2 AND whatsapp_pais GLOB '[A-Z][A-Z]'),
  consentimento_em      TEXT NOT NULL,                  -- quando o consentimento foi dado
  consentimento_versao  TEXT NOT NULL,                  -- versão do texto de consentimento exibido
  cta_origem            TEXT,                           -- qual botão abriu o pop-up (ex.: hero, metodo)
  pagina_origem         TEXT,                           -- caminho da página (sem parâmetros)
  utm_source            TEXT,
  utm_medium            TEXT,
  utm_campaign          TEXT,
  utm_content           TEXT,
  utm_term              TEXT,
  sheets_copiado_em     TEXT
);
CREATE INDEX idx_leads_email          ON leads (email);
CREATE INDEX idx_leads_whatsapp       ON leads (whatsapp_e164);
CREATE INDEX idx_leads_email_whatsapp ON leads (email, whatsapp_e164);
CREATE INDEX idx_leads_sheets         ON leads (sheets_copiado_em);

-- ----------------------------------------------------------------------------
-- lead_conflitos: coincidência PARCIAL com um cadastro existente
-- (mesmo e-mail com outro WhatsApp, ou mesmo WhatsApp com outro e-mail).
-- O novo cadastro é criado normalmente; o conflito fica registrado para revisão.
-- ----------------------------------------------------------------------------
CREATE TABLE lead_conflitos (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  criado_em           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  lead_id             TEXT NOT NULL REFERENCES leads (id) ON DELETE CASCADE,  -- cadastro novo
  lead_existente_id   TEXT NOT NULL REFERENCES leads (id) ON DELETE CASCADE,  -- cadastro anterior
  motivo              TEXT NOT NULL CHECK (motivo IN ('mesmo_email', 'mesmo_whatsapp')),
  resolvido_em        TEXT,
  resolucao           TEXT CHECK (resolucao IS NULL OR resolucao IN ('pessoas_diferentes', 'mesma_pessoa')),
  sheets_copiado_em   TEXT,
  CHECK (lead_id <> lead_existente_id)
);
CREATE UNIQUE INDEX idx_conflitos_par ON lead_conflitos (lead_id, lead_existente_id, motivo);
CREATE INDEX idx_conflitos_sheets     ON lead_conflitos (sheets_copiado_em);

-- ----------------------------------------------------------------------------
-- acessos: sessões de acesso à ferramenta (cookie HttpOnly, Secure, SameSite).
-- O navegador guarda o token apenas no cookie; aqui fica só o hash dele.
-- Validade padrão: 30 dias. Pode ser revogado preenchendo revogado_em.
-- ----------------------------------------------------------------------------
CREATE TABLE acessos (
  token_hash      TEXT PRIMARY KEY                      -- SHA-256 do token: 64 caracteres hexadecimais
                  CONSTRAINT token_hash_formato CHECK (length(token_hash) = 64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
  lead_id         TEXT NOT NULL REFERENCES leads (id) ON DELETE CASCADE,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expira_em       TEXT NOT NULL,
  revogado_em     TEXT,
  ultimo_uso_em   TEXT,
  CONSTRAINT acesso_validade CHECK (expira_em > criado_em)
);
CREATE INDEX idx_acessos_lead   ON acessos (lead_id);
CREATE INDEX idx_acessos_expira ON acessos (expira_em);

-- ----------------------------------------------------------------------------
-- eventos: linha do tempo do lead
--   cadastro  = novo cadastro criado
--   retorno   = mesma pessoa (mesmo e-mail E mesmo WhatsApp) cadastrou de novo
--   inicio    = abriu a ferramenta com acesso válido
--   conclusao = concluiu o diagnóstico
-- ----------------------------------------------------------------------------
CREATE TABLE eventos (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  criado_em           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  lead_id             TEXT NOT NULL REFERENCES leads (id) ON DELETE CASCADE,
  tipo                TEXT NOT NULL CHECK (tipo IN ('cadastro', 'retorno', 'inicio', 'conclusao')),
  detalhe             TEXT CHECK (detalhe IS NULL OR length(detalhe) <= 200),     -- código técnico curto, nunca dados pessoais
  sheets_copiado_em   TEXT
);
CREATE INDEX idx_eventos_lead   ON eventos (lead_id, tipo);
CREATE INDEX idx_eventos_sheets ON eventos (sheets_copiado_em);

-- ----------------------------------------------------------------------------
-- resultados: resultado final do diagnóstico, associado ao lead.
-- O formato de "resumo" e "respostas" será definido na auditoria da ferramenta.
-- ----------------------------------------------------------------------------
CREATE TABLE resultados (
  id                  TEXT PRIMARY KEY,                 -- ID do envio do resultado (evita duplicar em nova tentativa)
  criado_em           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  lead_id             TEXT NOT NULL REFERENCES leads (id) ON DELETE CASCADE,
  versao_ferramenta   TEXT NOT NULL,
  resumo              TEXT NOT NULL CHECK (json_valid(resumo)),                      -- JSON
  respostas           TEXT CHECK (respostas IS NULL OR json_valid(respostas)),       -- JSON
  sheets_copiado_em   TEXT
);
CREATE INDEX idx_resultados_lead   ON resultados (lead_id);
CREATE INDEX idx_resultados_sheets ON resultados (sheets_copiado_em);
