-- ============================================================================
-- ACAR™ · Diagnóstico v2 · Migração 0004 · eventos únicos do diagnóstico (Etapa 5)
--
-- Impede eventos duplicados quando a página é recarregada ou o envio se repete:
--   "inicio":    um por tentativa de diagnóstico (detalhe = 'diagnostico:<id>')
--   "conclusao": um por resultado               (detalhe = 'resultado:<id>')
-- Mesmo padrão do índice de "retorno" (migração 0002). Nenhuma tabela muda.
-- ============================================================================
CREATE UNIQUE INDEX idx_eventos_inicio_diagnostico ON eventos (lead_id, detalhe) WHERE tipo = 'inicio';
CREATE UNIQUE INDEX idx_eventos_conclusao_resultado ON eventos (lead_id, detalhe) WHERE tipo = 'conclusao';
