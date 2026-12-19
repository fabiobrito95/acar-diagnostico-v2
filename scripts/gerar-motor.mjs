#!/usr/bin/env node
/* ============================================================================
   Gera src/lib/motor-acar.js a partir de public/ferramenta/motor.js.
   Uso:  npm run gerar:motor   (rodar sempre que motor.js mudar)

   O arquivo gerado é: CABEÇALHO + motor.js (idêntico, sem nenhuma mudança) + RODAPÉ.
   Assim o servidor recalcula o diagnóstico com exatamente o mesmo código do
   navegador. Os testes conferem que o arquivo gerado está atualizado.
   ========================================================================== */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CABECALHO = `/* ============================================================================
   ARQUIVO GERADO por scripts/gerar-motor.mjs a partir de public/ferramenta/motor.js.
   NÃO EDITAR. Para mudar o motor, edite motor.js e rode: npm run gerar:motor
   ========================================================================== */
/* eslint-disable */
// Estado lido pelo motor (no navegador é a variável global S da ferramenta).
let S = null;
`;
export const RODAPE = `
/* ---------- Interface do servidor (fora do código original) ---------- */
export const MOTOR = { CANAIS, SEGMENTOS, PERIODOS, MOEDAS, OBJ, SEV_LABEL, fresh, merge };

/**
 * Roda o motor com um estado (mesmo formato da ferramenta) e devolve
 * indicadores (m), achados (F) e situação dos pilares (st).
 * Síncrono do início ao fim: o estado não é compartilhado entre pedidos.
 */
export function executarMotor(estado) {
  S = estado;
  try {
    const m = calc();
    const F = diagnose(m);
    const st = {};
    for (const k of ["aq", "cv", "at", "rt"]) st[k] = pillarStatus(k, m, F);
    return { m, F, st, periodo: periodoLabel(), segmento: segmentoLabel() };
  } finally {
    S = null;
  }
}
`;
export function gerar() {
  const motor = readFileSync(path.join(ROOT, "public", "ferramenta", "motor.js"), "utf8");
  return CABECALHO + motor + RODAPE;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  writeFileSync(path.join(ROOT, "src", "lib", "motor-acar.js"), gerar());
  console.log("src/lib/motor-acar.js gerado.");
}
