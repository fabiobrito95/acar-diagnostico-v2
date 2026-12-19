-- ============================================================================
-- ACAR™ · Diagnóstico v2 · Migração 0003 · status da cópia para o Google Sheets
--
-- O D1 continua sendo a fonte principal. A planilha é apenas um espelho.
--
-- Status por registro (leads, eventos, resultados):
--   sheets_copiado_em  (já existia) NULL = pendente; preenchido = confirmado pela planilha
--   sheets_tentativas  quantas tentativas falharam até agora
--   sheets_erro        código técnico da última falha (nunca dados pessoais)
--
-- sync_execucoes: histórico de cada rodada de sincronização (guardado por 30 dias).
-- sync_trava:     impede duas sincronizações ao mesmo tempo (evita linhas duplicadas).
-- ============================================================================

ALTER TABLE leads      ADD COLUMN sheets_tentativas INTEGER NOT NULL DEFAULT 0;
ALTER TABLE leads      ADD COLUMN sheets_erro       TEXT CHECK (sheets_erro IS NULL OR length(sheets_erro) <= 60);
ALTER TABLE eventos    ADD COLUMN sheets_tentativas INTEGER NOT NULL DEFAULT 0;
ALTER TABLE eventos    ADD COLUMN sheets_erro       TEXT CHECK (sheets_erro IS NULL OR length(sheets_erro) <= 60);
ALTER TABLE resultados ADD COLUMN sheets_tentativas INTEGER NOT NULL DEFAULT 0;
ALTER TABLE resultados ADD COLUMN sheets_erro       TEXT CHECK (sheets_erro IS NULL OR length(sheets_erro) <= 60);

CREATE TABLE sync_execucoes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  iniciado_em     TEXT NOT NULL,
  terminado_em    TEXT,
  origem          TEXT NOT NULL CHECK (origem IN ('cadastro', 'agendado')),
  status          TEXT NOT NULL CHECK (status IN ('ok', 'erro', 'nao_configurado', 'ignorado_trava')),
  erro            TEXT CHECK (erro IS NULL OR length(erro) <= 60),   -- código técnico
  cadastros       INTEGER NOT NULL DEFAULT 0,   -- linhas novas gravadas na aba Cadastros
  eventos         INTEGER NOT NULL DEFAULT 0,   -- linhas novas gravadas na aba Eventos
  resultados      INTEGER NOT NULL DEFAULT 0,   -- linhas novas gravadas na aba Resultados
  ja_existentes   INTEGER NOT NULL DEFAULT 0    -- registros que já estavam na planilha (só confirmados, sem regravar)
);
CREATE INDEX idx_sync_execucoes_inicio ON sync_execucoes (iniciado_em);

CREATE TABLE sync_trava (
  nome   TEXT PRIMARY KEY,
  dono   TEXT NOT NULL,
  ate    TEXT NOT NULL      -- a trava expira sozinha neste horário (proteção se uma rodada for interrompida)
);
