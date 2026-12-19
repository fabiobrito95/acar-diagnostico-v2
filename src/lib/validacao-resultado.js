/* ============================================================================
   ACAR™ · Diagnóstico · validação das respostas da ferramenta (servidor)
   ----------------------------------------------------------------------------
   Confere o formato exato do estado da ferramenta (os mesmos campos e opções
   do arquivo original). Campos numéricos chegam como texto, do jeito que a
   pessoa digitou, e são interpretados pelo próprio motor (parseCount/parseDec).
   Qualquer campo desconhecido, opção fora da lista ou texto longo demais é
   recusado. Nada aqui altera regras de cálculo.
   ========================================================================== */
import { MOTOR } from "./motor-acar.js";

const CONTROLE = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const chaves = (lista) => lista.map((x) => x[0]);
const SIMNAO = ["", "sim", "parcial", "nao"];

// Tipos: ["txt", max] texto livre · ["num"] número digitado · ["op", [...]] opção
const ESQUEMA = {
  profile: {
    nome: ["txt", 80], segmento: ["op", ["", ...chaves(MOTOR.SEGMENTOS)]], segmentoOutro: ["txt", 80],
    periodo: ["op", ["", ...chaves(MOTOR.PERIODOS)]], periodoCustom: ["txt", 80], atendentes: ["num"],
    moeda: ["op", ["", ...chaves(MOTOR.MOEDAS)]]
  },
  aq: {
    investimento: ["num"], leads: ["num"], leadsAnterior: ["num"], canais: ["canais"], canalOutro: ["txt", 40],
    qualidade: ["op", ["", "bom", "misto", "fora", "nsa"]], rastreio: ["op", ["", "sim", "as_vezes", "nao"]],
    clareza: ["op", SIMNAO], destino: ["op", ["", "sim", "varios", "nao"]]
  },
  at: {
    atendidos: ["num"], tempo: ["num"], tempoUnid: ["op", ["min", "h"]], semRetorno: ["num"], tentativas: ["num"],
    scripts: ["op", SIMNAO], acompanhamento: ["op", ["", "crm", "planilha", "nao"]],
    distribuicao: ["op", ["", "unico", "regra", "sem_regra"]], horario: ["op", SIMNAO]
  },
  cv: {
    qualificados: ["num"], agendamentos: ["num"], comparecimentos: ["num"], propostasAplica: ["op", ["", "sim", "nao"]],
    propostas: ["num"], vendas: ["num"], vendasAnterior: ["num"], objecoes: ["objecoes"],
    followup: ["op", ["", "sim", "esporadico", "nao"]], confirmacao: ["op", ["", "sim", "as_vezes", "nao"]],
    evolucao: ["evolucao"]
  },
  rt: {
    clientes: ["num"], retornaram: ["num"], recompraram: ["num"],
    posvenda: ["op", SIMNAO], relacionamento: ["op", SIMNAO], recompraAcoes: ["op", SIMNAO], indicacao: ["op", SIMNAO]
  }
};

const ehObjeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const texto = (v, max) => typeof v === "string" && v.length <= max && !CONTROLE.test(v);

function campo(tipo, v) {
  switch (tipo[0]) {
    case "txt": return texto(v, tipo[1]);
    case "num": return texto(v, 32);
    case "op": return typeof v === "string" && tipo[1].includes(v);
    case "canais":
      return ehObjeto(v) && Object.keys(v).length <= MOTOR.CANAIS.length && Object.entries(v).every(([k, o]) =>
        MOTOR.CANAIS.includes(k) && ehObjeto(o) && Object.keys(o).every((c) => (c === "leads" || c === "invest") && texto(o[c], 32)));
    case "objecoes":
      return Array.isArray(v) && v.length <= MOTOR.OBJ.length && new Set(v).size === v.length && v.every((x) => chaves(MOTOR.OBJ).includes(x));
    case "evolucao":
      return Array.isArray(v) && v.length <= 8 && v.every((e) => ehObjeto(e) &&
        Object.keys(e).every((c) => ["l", "leads", "vendas"].includes(c)) && texto(e.l ?? "", 16) && texto(e.leads ?? "", 32) && texto(e.vendas ?? "", 32));
    default: return false;
  }
}

/** Valida o corpo de POST /api/v2/resultado. Devolve { erro: "campo" } ou { diagnosticoId, respostas }. */
export function validarResultado(body) {
  const id = typeof body.diagnostico_id === "string" ? body.diagnostico_id : "";
  if (!UUID_V4.test(id)) return { erro: "diagnostico_id" };
  const r = body.respostas;
  if (!ehObjeto(r)) return { erro: "respostas" };
  for (const bloco of Object.keys(r)) if (!ESQUEMA[bloco]) return { erro: bloco };
  for (const [bloco, campos] of Object.entries(ESQUEMA)) {
    const v = r[bloco];
    if (!ehObjeto(v)) return { erro: bloco };
    for (const k of Object.keys(v)) {
      if (!campos[k]) return { erro: `${bloco}.${k}` };
      if (!campo(campos[k], v[k])) return { erro: `${bloco}.${k}` };
    }
  }
  return { diagnosticoId: id, respostas: r };
}

/** JSON com as chaves em ordem alfabética (mesmas respostas → mesmo texto). */
export function canonico(v) {
  const ordenar = (x) => Array.isArray(x) ? x.map(ordenar)
    : ehObjeto(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, ordenar(x[k])])) : x;
  return JSON.stringify(ordenar(v));
}

export { UUID_V4 };
