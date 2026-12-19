-- ============================================================================
-- ACAR™ · Diagnóstico v2 · Migração 0002 · uma pessoa = um cadastro
--
-- Regra aprovada: mesmo e-mail E mesmo WhatsApp = mesma pessoa (evento "retorno").
-- Até aqui essa regra era só do código; este índice único a garante também no
-- banco, inclusive quando dois envios da mesma pessoa chegam ao mesmo tempo
-- (o segundo é recusado pelo banco e tratado como "retorno").
--
-- Coincidência de APENAS o e-mail ou APENAS o WhatsApp continua permitida
-- (pessoas diferentes) e é registrada em lead_conflitos. Nada é mesclado.
-- ============================================================================

CREATE UNIQUE INDEX idx_leads_pessoa ON leads (email, whatsapp_e164);

-- O índice comum da 0001 com as mesmas colunas fica redundante.
DROP INDEX idx_leads_email_whatsapp;

-- Um mesmo envio (detalhe "envio:<envio_id>") gera no máximo UM evento de retorno,
-- mesmo com clique duplo ou envios simultâneos.
CREATE UNIQUE INDEX idx_eventos_retorno_envio ON eventos (lead_id, detalhe) WHERE tipo = 'retorno';
