/* ============================================================================
   Cenários de teste do Diagnóstico ACAR (mesmo formato de estado da ferramenta).
   Juntos, acionam os 19 tipos de achado do motor, as 10 verificações de
   inconsistência, os 4 estados dos pilares, moedas, período e segmento "outro",
   etapa de proposta, canais e evolução por subperíodo.
   Números fictícios, criados só para teste.
   ========================================================================== */
const perfil = (extra = {}) => ({ nome: "Clínica Teste", segmento: "estetica", segmentoOutro: "", periodo: "30", periodoCustom: "", atendentes: "2", moeda: "BRL", ...extra });

export const CENARIOS = {
  completo: {
    profile: perfil({ nome: "Clínica Bella Pele" }),
    aq: { leads: "480", investimento: "3.200,00", leadsAnterior: "430", canais: { "Meta Ads (Instagram/Facebook)": { leads: "300", invest: "2500" }, "Google Ads": { leads: "120", invest: "700" } }, canalOutro: "", qualidade: "misto", rastreio: "as_vezes", clareza: "parcial", destino: "sim" },
    at: { atendidos: "420", tempo: "40", tempoUnid: "min", semRetorno: "140", tentativas: "1", scripts: "nao", acompanhamento: "planilha", distribuicao: "sem_regra", horario: "parcial" },
    cv: { qualificados: "210", agendamentos: "90", comparecimentos: "60", propostasAplica: "nao", propostas: "", vendas: "30", vendasAnterior: "26", objecoes: ["preco", "pensar"], followup: "esporadico", confirmacao: "as_vezes",
      evolucao: [{ l: "Sem. 1", leads: "110", vendas: "6" }, { l: "Sem. 2", leads: "130", vendas: "8" }, { l: "Sem. 3", leads: "120", vendas: "7" }, { l: "Sem. 4", leads: "120", vendas: "9" }] },
    rt: { clientes: "120", retornaram: "18", recompraram: "12", posvenda: "parcial", relacionamento: "nao", recompraAcoes: "nao", indicacao: "parcial" }
  },
  minimo: {
    profile: perfil({ nome: "Negócio Mínimo", segmento: "beleza", periodo: "7", atendentes: "1" }),
    aq: { leads: "200" }
  },
  proposta_e_faltas: {
    profile: perfil({ nome: "Odonto Sorriso", segmento: "saude", periodo: "mes", atendentes: "3" }),
    aq: { leads: "300", investimento: "4.500,00", rastreio: "nao" },
    at: { atendidos: "300", tempo: "2", tempoUnid: "h", semRetorno: "30", tentativas: "1", scripts: "parcial", acompanhamento: "nao", distribuicao: "sem_regra", horario: "sim" },
    cv: { qualificados: "200", agendamentos: "150", comparecimentos: "90", propostasAplica: "sim", propostas: "80", vendas: "40", objecoes: ["preco", "comparar", "confianca"], followup: "nao", confirmacao: "nao" },
    rt: { clientes: "60", retornaram: "10", posvenda: "sim", relacionamento: "sim", recompraAcoes: "parcial", indicacao: "sim" }
  },
  inconsistencias: {
    profile: perfil({ nome: "Dados Trocados", periodo: "90" }),
    aq: { leads: "100", investimento: "1000", canais: { "Meta Ads (Instagram/Facebook)": { leads: "80", invest: "900" }, "Google Ads": { leads: "40", invest: "300" } } },
    at: { atendidos: "120", semRetorno: "130" },
    cv: { qualificados: "50", agendamentos: "60", comparecimentos: "30", vendas: "10", vendasAnterior: "8", evolucao: [{ l: "S1", leads: "40", vendas: "3" }, { l: "S2", leads: "50", vendas: "4" }] },
    rt: { clientes: "20", retornaram: "25", recompraram: "30" }
  },
  sem_leads: {
    profile: perfil({ nome: "Anúncio Parado", segmento: "pet" }),
    aq: { leads: "0", investimento: "1500", rastreio: "nao", qualidade: "fora", clareza: "nao", destino: "varios" },
    at: { scripts: "nao" }
  },
  canais_e_retencao: {
    profile: perfil({ nome: "Escola Lingua", segmento: "outro", segmentoOutro: "Escola de idiomas", periodo: "outro", periodoCustom: "01/10 a 15/11", moeda: "EUR", atendentes: "1" }),
    aq: { leads: "250", investimento: "2000", canais: { "Meta Ads (Instagram/Facebook)": { leads: "200", invest: "1500" }, "Google Ads": { leads: "30", invest: "500" } } },
    at: { atendidos: "240" },
    cv: { followup: "nao" },
    rt: { clientes: "90", posvenda: "nao", relacionamento: "nao", recompraAcoes: "nao", indicacao: "parcial" }
  },
  um_atendente: {
    profile: perfil({ nome: "Studio Uno", segmento: "bemestar", periodo: "15", atendentes: "1", moeda: "GBP" }),
    aq: { leads: "150", qualidade: "bom", clareza: "nao", rastreio: "sim" },
    at: { atendidos: "150", tempo: "10", scripts: "sim", acompanhamento: "crm", distribuicao: "unico", horario: "sim" },
    cv: { qualificados: "120", agendamentos: "100", comparecimentos: "90", vendas: "20", followup: "sim", confirmacao: "sim" }
  },
  saudavel: {
    profile: perfil({ nome: "Clínica Modelo", moeda: "USD" }),
    aq: { leads: "200", leadsAnterior: "180", rastreio: "sim", qualidade: "bom", clareza: "sim", destino: "sim" },
    at: { atendidos: "200", tempo: "5", semRetorno: "20", tentativas: "3", scripts: "sim", acompanhamento: "crm", distribuicao: "regra", horario: "sim" },
    cv: { qualificados: "150", agendamentos: "120", comparecimentos: "110", vendas: "80", vendasAnterior: "70", objecoes: [], followup: "sim", confirmacao: "sim",
      evolucao: [{ l: "Sem. 1", leads: "50", vendas: "20" }, { l: "Sem. 2", leads: "50", vendas: "20" }, { l: "Sem. 3", leads: "50", vendas: "20" }, { l: "Sem. 4", leads: "50", vendas: "20" }] },
    rt: { clientes: "100", retornaram: "40", recompraram: "30", posvenda: "sim", relacionamento: "sim", recompraAcoes: "sim", indicacao: "sim" }
  }
};

export const TODOS_ACHADOS = ["naoAtend", "tempo", "semRet", "tentativas", "scripts", "controle", "distrib", "worst", "confirm", "follow", "obj",
  "semLeads", "rastreio", "qualidade", "clareza", "concentr", "cplCanal", "retencao", "rtMedir"];
