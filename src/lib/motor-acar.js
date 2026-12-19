/* ============================================================================
   ARQUIVO GERADO por scripts/gerar-motor.mjs a partir de public/ferramenta/motor.js.
   NÃO EDITAR. Para mudar o motor, edite motor.js e rode: npm run gerar:motor
   ========================================================================== */
/* eslint-disable */
// Estado lido pelo motor (no navegador é a variável global S da ferramenta).
let S = null;
/* ============================================================================
   ACAR™ · Diagnóstico · MOTOR DE CÁLCULO E DIAGNÓSTICO
   ----------------------------------------------------------------------------
   Código ORIGINAL da ferramenta (Diagnóstico de Conversão), copiado sem nenhuma
   alteração: configuração (seção 1, sem a lista de telas), estado inicial
   (fresh/merge), leitura e formatação (seção 4), cálculos (seção 5) e motor de
   diagnóstico (seção 6). Os testes conferem, linha a linha, que cada bloco é
   idêntico ao arquivo referencia/diagnostico-original.html.

   O mesmo arquivo roda:
     - no navegador (public/ferramenta/index.html), lendo o estado global S;
     - no servidor (src/lib/motor-acar.js, gerado por scripts/gerar-motor.mjs),
       para recalcular o resultado a partir das respostas recebidas.
   NÃO EDITAR À MÃO: qualquer mudança aqui muda o diagnóstico.
   ========================================================================== */
'use strict';
/* ---------- 1. CONFIGURAÇÃO EDITÁVEL ---------- */

// Materiais do Método Conversão™ citados nas recomendações (edite os nomes livremente).
const MAT = {
  manual:      'Manual de Atendimento Comercial',
  scripts:     'Biblioteca de Scripts',
  scPrimeiro:  'Biblioteca de Scripts — Primeiro contato',
  scInteresse: 'Biblioteca de Scripts — Entendimento do interesse',
  scPrecos:    'Biblioteca de Scripts — Preços e condições comerciais',
  scObjecoes:  'Biblioteca de Scripts — Objeções e dúvidas comerciais',
  scAgenda:    'Biblioteca de Scripts — Agendamento e confirmação',
  scFollow:    'Biblioteca de Scripts — Follow-up',
  pilarAq:     'Método Conversão™ — Pilar 01: Aquisição',
  pilarRt:     'Método Conversão™ — Pilar 04: Retenção'
};

// Critérios internos de alerta do Método Conversão™.
// NÃO são médias de mercado: são limites de atenção usados pelo diagnóstico e podem ser ajustados aqui.
const CRIT = {
  naoAtendAlta: 0.10,   // ≥ 10% dos leads sem atendimento → "Precisa melhorar" (qualquer valor > 0 já gera "Atenção")
  tempoMedia: 15,       // primeira resposta acima de 15 min → Atenção
  tempoAlta: 60,        // acima de 60 min → Precisa melhorar
  semRetorno: 0.30,     // ≥ 30% dos leads atendidos param de responder → Atenção
  concentracao: 0.70,   // um único canal com ≥ 70% dos leads → observação de dependência
  cplDisparidade: 2,    // CPL de um canal ≥ 2x o de outro → observação
  noShowAlta: 0.30      // ≥ 30% de faltas sem processo de confirmação → Precisa melhorar
};

const CANAIS = ['Meta Ads (Instagram/Facebook)','Google Ads','Google Perfil da Empresa','Instagram orgânico','Indicação de clientes','WhatsApp direto','Site / SEO','TikTok','Parcerias','Outro'];
const SEGMENTOS = [['estetica','Clínica de estética'],['saude','Clínica médica ou odontológica'],['bemestar','Saúde e bem-estar (fisioterapia, nutrição, psicologia)'],['beleza','Beleza (salão, barbearia, unhas)'],['servicos','Serviços profissionais (advocacia, contabilidade, consultoria)'],['educacao','Educação e cursos'],['imobiliario','Imobiliário'],['casa','Serviços para casa e manutenção'],['pet','Pet'],['outro','Outro']];
const PERIODOS = [['7','Últimos 7 dias'],['15','Últimos 15 dias'],['30','Últimos 30 dias'],['90','Últimos 90 dias'],['mes','Mês fechado'],['outro','Outro período']];
const MOEDAS = [['BRL','Real (R$)'],['EUR','Euro (€)'],['GBP','Libra (£)'],['USD','Dólar (US$)']];

const GLOSS = {
  cpl:'Custo por lead: investimento em anúncios ÷ leads recebidos. Mostra quanto custou, em média, cada contato que chegou.',
  share:'Participação do canal: leads do canal ÷ total de leads recebidos.',
  cplCanal:'Custo por lead do canal: investimento no canal ÷ leads do canal.',
  cpv:'Custo por venda: investimento em anúncios ÷ vendas realizadas. Não inclui outros custos do negócio.',
  taxaAtend:'Taxa de atendimento: leads atendidos ÷ leads recebidos. Mostra quantos contatos receberam pelo menos uma resposta.',
  naoAtend:'Leads não atendidos: leads recebidos − leads atendidos. São oportunidades que nem chegaram a ser trabalhadas.',
  tempo:'Tempo de primeira resposta: tempo médio entre a chegada do lead e a primeira resposta da equipe.',
  semRet:'Leads que pararam de responder: leads atendidos que pararam de responder ÷ leads atendidos.',
  taxaQual:'Taxa de qualificação: leads qualificados ÷ leads atendidos. Mostra quantos contatos têm perfil e interesse reais.',
  taxaAgend:'Taxa de agendamento: agendamentos ÷ leads qualificados.',
  taxaComp:'Taxa de comparecimento: comparecimentos ÷ agendamentos.',
  taxaProp:'Taxa de proposta: propostas apresentadas ÷ comparecimentos.',
  taxaFech:'Taxa de fechamento: vendas ÷ comparecimentos (ou ÷ propostas, quando houver essa etapa).',
  taxaConv:'Taxa de conversão: vendas ÷ leads recebidos. Mostra quantos de cada 100 contatos viraram venda.',
  faltas:'Faltas: agendamentos − comparecimentos.',
  recorrentes:'Clientes recorrentes: clientes que voltaram a ser atendidos ÷ clientes atendidos no período.',
  recompra:'Taxa de recompra: clientes que fizeram uma nova compra ÷ clientes atendidos no período.'
};
/* ---------- 3. ESTADO ---------- */
function fresh(){
  return {
    step:0, maxStep:0, generatedAt:null,
    profile:{nome:'', segmento:'', segmentoOutro:'', periodo:'30', periodoCustom:'', atendentes:'', moeda:'BRL'},
    aq:{investimento:'', leads:'', leadsAnterior:'', canais:{}, canalOutro:'', qualidade:'', rastreio:'', clareza:'', destino:''},
    at:{atendidos:'', tempo:'', tempoUnid:'min', semRetorno:'', tentativas:'', scripts:'', acompanhamento:'', distribuicao:'', horario:''},
    cv:{qualificados:'', agendamentos:'', comparecimentos:'', propostasAplica:'nao', propostas:'', vendas:'', vendasAnterior:'', objecoes:[], followup:'', confirmacao:'',
        evolucao:[{l:'Sem. 1',leads:'',vendas:''},{l:'Sem. 2',leads:'',vendas:''},{l:'Sem. 3',leads:'',vendas:''},{l:'Sem. 4',leads:'',vendas:''}]},
    rt:{clientes:'', retornaram:'', recompraram:'', posvenda:'', relacionamento:'', recompraAcoes:'', indicacao:''}
  };
}
function merge(base, saved){
  if (!saved || typeof saved !== 'object') return base;
  for (const k in base){
    if (!(k in saved)) continue;
    if (base[k] && typeof base[k]==='object' && !Array.isArray(base[k]) && saved[k] && typeof saved[k]==='object' && !Array.isArray(saved[k]) && Object.keys(base[k]).length) base[k] = merge(base[k], saved[k]);
    else base[k] = saved[k];
  }
  return base;
}
/* ---------- 4. PARSE E FORMATAÇÃO ---------- */
function parseCount(v){
  if (v==null) return null; v = String(v).trim(); if (!v) return null;
  v = v.replace(/\s/g,'');
  if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g,'');
  if (!/^\d+$/.test(v)) return NaN;
  return parseInt(v,10);
}
function parseDec(v){
  if (v==null) return null; v = String(v).trim(); if (!v) return null;
  v = v.replace(/[\sR$€£US]/g,'');
  if (v.includes(',')) v = v.replace(/\./g,'').replace(',','.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g,'');
  if (!/^\d+(\.\d+)?$/.test(v)) return NaN;
  return parseFloat(v);
}
const ok = x => typeof x==='number' && isFinite(x);
const nC = v => { const r = parseCount(v); return ok(r) ? r : null; };
const nD = v => { const r = parseDec(v); return ok(r) ? r : null; };
const div = (a,b) => (ok(a) && ok(b) && b>0) ? a/b : null;
const esc = s => String(s==null?'':s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fInt = n => ok(n) ? Math.round(n).toLocaleString('pt-BR') : '—';
const fPct = (x,d=1) => ok(x) ? (x*100).toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d})+'%' : '—';
const fNum = (x,d=1) => ok(x) ? x.toLocaleString('pt-BR',{minimumFractionDigits:0,maximumFractionDigits:d}) : '—';
function fMoney(n){ if (!ok(n)) return '—'; try { return new Intl.NumberFormat('pt-BR',{style:'currency',currency:S.profile.moeda||'BRL'}).format(n); } catch(e){ return 'R$ '+n.toFixed(2); } }
function fMoney0(n){ if (!ok(n)) return '—'; if (n<1000) return fMoney(n); try { return new Intl.NumberFormat('pt-BR',{style:'currency',currency:S.profile.moeda||'BRL',maximumFractionDigits:0,minimumFractionDigits:0}).format(n); } catch(e){ return fMoney(n); } }
function curSym(){ return ({BRL:'R$',EUR:'€',GBP:'£',USD:'US$'})[S.profile.moeda] || 'R$'; }
function fTime(min){ if (!ok(min)) return '—'; if (min < 60) return fNum(min,0)+' min'; const h = min/60; if (h < 48) return fNum(h,1)+' h'; return fNum(h/24,1)+' dias'; }
function labelOf(list, v){ const f = list.find(x=>x[0]===v); return f ? f[1] : ''; }
function periodoLabel(){ const p = S.profile; if (p.periodo==='outro') return p.periodoCustom || 'Período personalizado'; return labelOf(PERIODOS, p.periodo) || '—'; }
function segmentoLabel(){ const p = S.profile; if (p.segmento==='outro') return p.segmentoOutro || 'Outro'; return labelOf(SEGMENTOS, p.segmento); }

/* ---------- 5. CÁLCULOS ---------- */
const STAGE_NAMES = {L:'Leads recebidos', atend:'Leads atendidos', qual:'Leads qualificados', agend:'Agendamentos', comp:'Comparecimentos', prop:'Propostas', vendas:'Vendas'};
const CHART_LBL = {L:'Leads', atend:'Atendidos', qual:'Qualificados', agend:'Agendados', comp:'Compareceram', prop:'Propostas', vendas:'Vendas'};
const STAGE_SHORT = {L:'Leads', atend:'Atendimento', qual:'Qualificação', agend:'Agendamento', comp:'Comparecimento', prop:'Proposta', vendas:'Venda'};

function calc(){
  const p=S.profile, a=S.aq, t=S.at, c=S.cv, r=S.rt, m={};
  m.atendentes = nC(p.atendentes);
  m.inv = nD(a.investimento); m.L = nC(a.leads); m.Lant = nC(a.leadsAnterior);
  m.cpl = (m.inv!=null && m.L>0) ? m.inv/m.L : null;
  m.varLeads = div(m.L!=null&&m.Lant!=null ? m.L-m.Lant : null, m.Lant);

  // canais
  m.canais = Object.keys(a.canais||{}).filter(k=>CANAIS.includes(k)).map(k=>{
    const o = a.canais[k]||{}; const nome = (k==='Outro' && a.canalOutro) ? a.canalOutro : k;
    const leads = nC(o.leads), inv = nD(o.invest);
    return {k, nome, leads, inv, cpl: div(inv, leads)};
  });
  const comLeads = m.canais.filter(x=>x.leads!=null);
  m.canaisSoma = comLeads.length ? comLeads.reduce((s,x)=>s+x.leads,0) : null;
  m.canaisInv = m.canais.filter(x=>x.inv!=null).reduce((s,x)=>s+x.inv,0);
  const base = m.L>0 ? m.L : m.canaisSoma;
  m.canais.forEach(x=> x.share = div(x.leads, base));

  // atendimento
  m.atend = nC(t.atendidos);
  m.naoAtend = (m.L!=null && m.atend!=null && m.atend<=m.L) ? m.L-m.atend : null;
  m.taxaAtend = (m.atend!=null && m.atend<=m.L) ? div(m.atend, m.L) : null;
  const tp = nD(t.tempo); m.tempoMin = tp!=null ? tp*(t.tempoUnid==='h'?60:1) : null;
  m.semRet = nC(t.semRetorno); m.taxaSemRet = (m.semRet!=null && m.atend!=null && m.semRet<=m.atend) ? div(m.semRet, m.atend) : null;
  m.tentativas = nD(t.tentativas);

  // conversão
  m.qual = nC(c.qualificados); m.agend = nC(c.agendamentos); m.comp = nC(c.comparecimentos);
  m.propAplica = c.propostasAplica==='sim'; m.prop = m.propAplica ? nC(c.propostas) : null;
  m.vendas = nC(c.vendas); m.vendasAnt = nC(c.vendasAnterior);
  m.taxaQual = div(m.qual, m.atend!=null ? m.atend : m.L);
  m.taxaAgend = div(m.agend, m.qual);
  m.taxaComp = div(m.comp, m.agend);
  m.taxaProp = m.propAplica ? div(m.prop, m.comp) : null;
  m.taxaFech = div(m.vendas, (m.propAplica && m.prop!=null) ? m.prop : m.comp);
  m.taxaConv = div(m.vendas, m.L);
  m.taxaConvAnt = div(m.vendasAnt, m.Lant);
  m.varVendas = div(m.vendas!=null&&m.vendasAnt!=null ? m.vendas-m.vendasAnt : null, m.vendasAnt);
  m.varConvPP = (m.taxaConv!=null && m.taxaConvAnt!=null) ? (m.taxaConv - m.taxaConvAnt)*100 : null;
  m.faltas = (m.agend!=null && m.comp!=null && m.comp<=m.agend) ? m.agend-m.comp : null;
  m.taxaFaltas = m.faltas!=null ? div(m.faltas, m.agend) : null;
  m.cpv = (m.inv!=null && m.vendas>0) ? m.inv/m.vendas : null;
  m.vendaPorAtend = div(m.vendas, m.atend);

  // retenção
  m.clientes = nC(r.clientes); m.retornaram = nC(r.retornaram); m.recompraram = nC(r.recompraram);
  m.recorrentes = (m.retornaram!=null && m.retornaram<=m.clientes) ? div(m.retornaram, m.clientes) : null;
  m.recompra = (m.recompraram!=null && m.recompraram<=m.clientes) ? div(m.recompraram, m.clientes) : null;

  // funil
  m.stages = [
    {k:'L',v:m.L},{k:'atend',v:m.atend},{k:'qual',v:m.qual},{k:'agend',v:m.agend},{k:'comp',v:m.comp},
    ...(m.propAplica ? [{k:'prop',v:m.prop}] : []), {k:'vendas',v:m.vendas}
  ].map(s=>({...s, label:STAGE_NAMES[s.k], pctTotal: div(s.v, m.L)}));
  m.trans = []; let prev = null;
  for (const s of m.stages){
    if (s.v==null) continue;
    if (prev){ m.trans.push({from:prev, to:s, rate:div(s.v, prev.v), perdas: prev.v - s.v, valid: s.v <= prev.v, direct: m.stages.indexOf(s)-m.stages.indexOf(prev)===1}); }
    prev = s;
  }

  // evolução
  m.evol = (c.evolucao||[]).map(e=>({l:e.l||'', leads:nC(e.leads), vendas:nC(e.vendas)})).filter(e=>e.leads!=null || e.vendas!=null);

  // inconsistências
  const inc = [];
  for (const tr of m.trans) if (!tr.valid) inc.push({step: stepOfStage(tr.to.k), msg:`${tr.to.label} (${fInt(tr.to.v)}) é maior que ${tr.from.label.toLowerCase()} (${fInt(tr.from.v)}). Normalmente cada etapa do funil tem quantidade igual ou menor que a anterior. Verifique se os números são do mesmo período e se usam a mesma definição.`});
  if (m.semRet!=null && m.atend!=null && m.semRet>m.atend) inc.push({step:3, msg:`Leads que pararam de responder (${fInt(m.semRet)}) é maior que leads atendidos (${fInt(m.atend)}).`});
  if (m.canaisSoma!=null && m.L!=null && m.canaisSoma > m.L) inc.push({step:2, msg:`A soma dos leads por canal (${fInt(m.canaisSoma)}) é maior que o total de leads recebidos (${fInt(m.L)}).`});
  const todosCanais = m.canais.length && m.canais.every(x=>x.leads!=null);
  if (todosCanais && m.L!=null && m.canaisSoma < m.L) inc.push({step:2, soft:true, msg:`A soma dos leads por canal (${fInt(m.canaisSoma)}) é menor que o total (${fInt(m.L)}). ${fInt(m.L-m.canaisSoma)} leads estão sem origem identificada.`});
  if (m.inv!=null && m.canaisInv > m.inv + 0.009) inc.push({step:2, msg:`A soma do investimento por canal (${fMoney(m.canaisInv)}) é maior que o investimento total (${fMoney(m.inv)}).`});
  if (m.retornaram!=null && m.clientes!=null && m.retornaram>m.clientes) inc.push({step:5, msg:`Clientes que retornaram (${fInt(m.retornaram)}) é maior que clientes atendidos (${fInt(m.clientes)}).`});
  if (m.recompraram!=null && m.clientes!=null && m.recompraram>m.clientes) inc.push({step:5, msg:`Clientes com nova compra (${fInt(m.recompraram)}) é maior que clientes atendidos (${fInt(m.clientes)}).`});
  const evL = m.evol.filter(e=>e.leads!=null), evV = m.evol.filter(e=>e.vendas!=null);
  if (evL.length && m.L!=null){ const s = evL.reduce((a,e)=>a+e.leads,0); if (s!==m.L) inc.push({step:4, soft:true, msg:`A soma dos leads na evolução por subperíodo (${fInt(s)}) é diferente do total informado (${fInt(m.L)}).`}); }
  if (evV.length && m.vendas!=null){ const s = evV.reduce((a,e)=>a+e.vendas,0); if (s!==m.vendas) inc.push({step:4, soft:true, msg:`A soma das vendas na evolução por subperíodo (${fInt(s)}) é diferente do total informado (${fInt(m.vendas)}).`}); }
  if (m.vendasAnt!=null && m.Lant==null) inc.push({step:4, soft:true, msg:'Para comparar a taxa de conversão com o período anterior, informe também os leads do período anterior (etapa Aquisição).'});
  m.inc = inc;
  return m;
}
function stepOfStage(k){ return k==='L' ? 2 : k==='atend' ? 3 : 4; }

/* ---------- 6. MOTOR DE DIAGNÓSTICO ---------- */
const SEV = {alta:3, media:2, baixa:1};
const SEV_LABEL = {alta:'Precisa melhorar', media:'Atenção', baixa:'Observação'};
const truthy = a => a.filter(Boolean);

const TRANS = {
  qual:{
    titulo:'Poucos leads atendidos se mostram qualificados',
    causas:['Anúncios ou divulgação atraindo um público amplo demais.','Critérios de qualificação pouco claros para a equipe.','Primeiras mensagens que não exploram o interesse real do contato.'],
    fatores:(m)=>truthy([S.aq.qualidade==='fora' && 'Você indicou que a maioria dos contatos chega fora do perfil.', S.aq.qualidade==='misto' && 'Você indicou que a qualidade dos contatos é misturada.', S.aq.clareza==='nao' && 'Você indicou que a comunicação não deixa claro o que é oferecido e para quem.', S.at.scripts==='nao' && 'Não há roteiro para entender o interesse nas primeiras mensagens.']),
    investigar:['Quais canais e anúncios geram mais leads fora do perfil.','Como a equipe decide se um lead é qualificado.','As primeiras perguntas feitas ao lead.'],
    corrigir:['Definir por escrito o que é um lead qualificado.','Ajustar segmentação e mensagem dos anúncios para o público certo.','Usar perguntas padronizadas para entender o interesse logo no início.'],
    material:[MAT.pilarAq, MAT.scInteresse]
  },
  agend:{
    titulo:'Leads qualificados não avançam para o agendamento',
    causas:['Convite para agendar feito tarde demais ou sem clareza.','Preço apresentado antes de o lead entender o valor do serviço.','Falta de retomada com quem demonstrou interesse e não respondeu.'],
    fatores:(m)=>truthy([(S.cv.followup==='nao'||S.cv.followup==='esporadico') && 'O follow-up não é estruturado.', S.at.scripts==='nao' && 'Não há scripts padronizados de condução.', S.cv.objecoes.includes('preco') && 'Preço aparece entre as principais objeções.', S.cv.objecoes.includes('pensar') && '"Vou pensar" aparece entre as principais objeções.']),
    investigar:['Em que momento da conversa o lead para de responder.','Quando e como o preço é apresentado.','Quantas retomadas são feitas com leads qualificados sem agendamento.'],
    corrigir:['Conduzir a conversa para um convite claro de agendamento, com opções de data.','Apresentar valor (resultado, processo, diferenciais) antes do preço.','Criar uma cadência de follow-up para qualificados que não agendaram.'],
    material:[MAT.scAgenda, MAT.scPrecos, MAT.scFollow]
  },
  comp:{
    titulo:'Agendamentos não se transformam em comparecimentos',
    causas:['Ausência de confirmação antes da data marcada.','Intervalo longo entre o agendamento e o atendimento.','Baixo compromisso do lead no momento de agendar.'],
    fatores:(m)=>truthy([S.cv.confirmacao==='nao' && 'Não existe processo de confirmação de agendamentos.', S.cv.confirmacao==='as_vezes' && 'A confirmação de agendamentos acontece só às vezes.', S.cv.followup==='nao' && 'Não existe follow-up estruturado.']),
    investigar:['Se todos os agendamentos recebem confirmação e lembrete.','O tempo médio entre o agendamento e a data marcada.','O que os faltosos responderam quando foram contatados.'],
    corrigir:['Confirmar todo agendamento 24h antes e lembrar no dia.','Oferecer datas mais próximas sempre que possível.','Ter uma rotina de reagendamento para quem faltou.'],
    material:[MAT.scAgenda, MAT.manual]
  },
  prop:{
    titulo:'Quem comparece nem sempre recebe uma proposta',
    causas:['Atendimento sem fechamento com uma proposta objetiva.','Falta de um roteiro para a apresentação comercial.'],
    fatores:(m)=>truthy([S.at.scripts==='nao' && 'Não há scripts padronizados.']),
    investigar:['Como termina o atendimento presencial ou a reunião.','Se existe um modelo padrão de proposta.'],
    corrigir:['Encerrar todo atendimento com uma proposta clara (o que, quanto, como pagar).','Padronizar a apresentação comercial.'],
    material:[MAT.manual, MAT.scPrecos]
  },
  vendas:{
    titulo:'Quem chega à etapa final não fecha a compra',
    causas:['Objeções não tratadas durante a conversa.','Valor pouco percebido em relação ao preço.','Ausência de retomada com quem saiu sem decidir.'],
    fatores:(m)=>truthy([S.cv.objecoes.length>=2 && `Foram indicadas ${S.cv.objecoes.length} objeções frequentes.`, S.cv.followup==='nao' && 'Não existe follow-up estruturado após o atendimento.', S.cv.followup==='esporadico' && 'O follow-up após o atendimento é esporádico.']),
    investigar:['As objeções mais ouvidas e como estão sendo respondidas.','As condições de pagamento oferecidas.','O que acontece com quem sai sem decidir.'],
    corrigir:['Preparar respostas para as objeções mais frequentes.','Rever a forma de apresentar valor e condições de pagamento.','Fazer follow-up com quem saiu sem decidir em até 48h.'],
    material:[MAT.scObjecoes, MAT.scPrecos, MAT.scFollow]
  }
};

const OBJ = [
  ['preco','Preço / "está caro"'],['pensar','"Vou pensar"'],['comparar','Comparação com concorrentes'],['confianca','Dúvida sobre resultado ou confiança'],
  ['agenda','Horário ou distância'],['decisor','Precisa consultar outra pessoa'],['pagamento','Forma de pagamento'],['outro','Outras']
];
const OBJ_FIX = {
  preco:'Preço: mostrar valor e resultado antes do preço; oferecer condições de pagamento.',
  pensar:'"Vou pensar": descobrir a dúvida real por trás e combinar um próximo passo com data.',
  comparar:'Comparação: deixar claros os diferenciais e o que está incluso.',
  confianca:'Confiança: usar provas (casos, depoimentos reais, antes e depois quando permitido) e explicar o processo.',
  agenda:'Horário/distância: oferecer opções de agenda e informações de acesso.',
  decisor:'Outra pessoa decide: convidar o decisor para a conversa ou enviar material de apoio.',
  pagamento:'Pagamento: apresentar formas e parcelamento com clareza.',
  outro:'Outras: registrar as objeções por escrito para encontrar padrões.'
};

function diagnose(m){
  const F = [];
  const pAt = m.atendentes;
  // ---------- ATENDIMENTO ----------
  if (m.naoAtend!=null && m.naoAtend>0 && m.L>0){
    const share = m.naoAtend/m.L;
    const causas = [];
    if (m.tempoMin!=null && m.tempoMin>CRIT.tempoMedia) causas.push(`Demora no primeiro contato (tempo médio informado: ${fTime(m.tempoMin)}).`);
    else if (m.tempoMin==null) causas.push('Possível demora no primeiro contato (o tempo de resposta não foi informado).');
    if (S.at.distribuicao==='sem_regra' && pAt>1) causas.push(`Falta de regra para distribuir os contatos entre as ${pAt} pessoas da equipe.`);
    if (pAt===1) causas.push('Uma única pessoa responsável pode ficar sobrecarregada nos picos de entrada.');
    if (S.at.acompanhamento==='nao') causas.push('Ausência de controle dos leads (sem CRM ou planilha), o que facilita esquecimentos.');
    if (S.at.horario==='nao'||S.at.horario==='parcial') causas.push('Leads chegando fora do horário de atendimento.');
    if (causas.length<2) causas.push('Falta de rotina para verificar todas as mensagens recebidas ao longo do dia.');
    let est = null;
    if (m.vendaPorAtend!=null && m.vendaPorAtend>0){ const e = m.naoAtend*m.vendaPorAtend; est = `Mantendo a proporção atual de vendas sobre leads atendidos (${fPct(m.vendaPorAtend)}), atender esses ${fInt(m.naoAtend)} leads poderia representar cerca de ${fNum(e,1)} venda${e>=1.5?'s':''} a mais no período.`; }
    F.push({id:'naoAtend', pilar:'at', sev: share>=CRIT.naoAtendAlta ? 'alta' : 'media',
      titulo:'Perda de oportunidades no atendimento', acao:'Corrigir falhas no primeiro atendimento',
      dado:`${fInt(m.naoAtend)} lead${m.naoAtend>1?'s':''} não ${m.naoAtend>1?'receberam':'recebeu'} atendimento no período (${fPct(share)} do total). Essas oportunidades nem chegaram a ser trabalhadas.`,
      causas, investigar:['Tempo entre a entrada do lead e a primeira resposta.','Como os contatos são distribuídos na equipe.','Quantos contatos ficam sem retorno e em quais horários chegam.'],
      corrigir:['Definir um processo de resposta com prazo máximo.','Padronizar o primeiro contato.','Criar uma rotina diária de revisão dos leads sem resposta.','Utilizar scripts de abordagem.'],
      material:[MAT.manual, MAT.scPrimeiro], perdas:m.naoAtend, est,
      porque:`É a perda mais direta do funil: ${fInt(m.naoAtend)} contatos que já chegaram até você não foram trabalhados. Corrigir isso aproveita melhor o investimento que já foi feito.`});
  }
  if (m.tempoMin!=null && m.tempoMin>CRIT.tempoMedia){
    F.push({id:'tempo', pilar:'at', sev: m.tempoMin>CRIT.tempoAlta ? 'alta':'media',
      titulo:'Primeira resposta demorada', acao:'Reduzir o tempo da primeira resposta',
      dado:`O tempo médio informado até a primeira resposta é de ${fTime(m.tempoMin)}. Quanto mais o lead espera, maior a chance de ele procurar outra opção ou perder o interesse.`,
      causas:truthy([pAt===1 && 'Uma única pessoa acumula o atendimento com outras tarefas.', S.at.distribuicao==='sem_regra' && 'Não há regra clara de quem responde cada contato.', (S.at.horario==='nao'||S.at.horario==='parcial') && 'Parte dos leads chega fora do horário de atendimento.', 'Ausência de mensagem inicial padronizada que agilize a resposta.']),
      investigar:['Horários de pico de entrada de leads.','Quem é responsável por responder e quando.','Se há notificações e mensagens rápidas configuradas.'],
      corrigir:['Definir um prazo máximo de primeira resposta e acompanhar.','Usar mensagens iniciais padronizadas (respostas rápidas).','Organizar escala de atendimento para os horários de pico.'],
      material:[MAT.manual, MAT.scPrimeiro], perdas:null, est:null,
      porque:'A velocidade da primeira resposta afeta todas as etapas seguintes do funil.'});
  }
  if (m.taxaSemRet!=null && m.taxaSemRet>=CRIT.semRetorno){
    F.push({id:'semRet', pilar:'at', sev:'media', titulo:'Muitos leads param de responder durante a conversa', acao:'Recuperar leads que param de responder',
      dado:`${fInt(m.semRet)} dos ${fInt(m.atend)} leads atendidos (${fPct(m.taxaSemRet)}) pararam de responder.`,
      causas:truthy([m.tentativas!=null && m.tentativas<=1 && `Poucas tentativas de contato (média informada: ${fNum(m.tentativas,1)}).`, S.at.scripts==='nao' && 'Abordagem sem roteiro, que pode não despertar interesse.', m.tempoMin!=null && m.tempoMin>CRIT.tempoMedia && 'Demora na resposta, que esfria o interesse.', 'Perguntas ou mensagens longas demais no início da conversa.']),
      investigar:['Em qual mensagem os leads costumam parar de responder.','Quantas tentativas são feitas e em que intervalo.','O tom e o tamanho das primeiras mensagens.'],
      corrigir:['Criar uma sequência de retomadas com intervalos definidos.','Revisar as mensagens iniciais para serem curtas e com uma pergunta clara.','Registrar o status de cada lead para não perder ninguém.'],
      material:[MAT.scFollow, MAT.scPrimeiro], perdas:m.semRet, est:null,
      porque:`São ${fInt(m.semRet)} contatos que demonstraram interesse inicial e podem ser recuperados com uma rotina de retomada.`});
  } else if (m.tentativas!=null && m.tentativas<=1){
    F.push({id:'tentativas', pilar:'at', sev:'baixa', titulo:'Poucas tentativas de contato', acao:'Aumentar as tentativas de contato',
      dado:`A média informada é de ${fNum(m.tentativas,1)} tentativa(s) antes de desistir de um lead.`,
      causas:['Falta de uma cadência definida de retomada.','Volume alto de contatos para a equipe disponível.'],
      investigar:['Quantos leads respondem só na segunda ou terceira tentativa.'],
      corrigir:['Definir uma cadência mínima de tentativas (por exemplo, em dias diferentes e horários variados).'],
      material:[MAT.scFollow], perdas:null, est:null, porque:'Parte dos leads só responde depois de novas tentativas.'});
  }
  if (S.at.scripts==='nao' || S.at.scripts==='parcial'){
    F.push({id:'scripts', pilar:'at', sev: S.at.scripts==='nao' ? 'media':'baixa', titulo: S.at.scripts==='nao' ? 'Atendimento sem scripts ou processo padronizado' : 'Padronização parcial do atendimento', acao:'Padronizar a abordagem com scripts',
      dado: S.at.scripts==='nao' ? 'Você indicou que não há scripts nem processo padronizado de atendimento. Cada pessoa conduz a conversa de um jeito, o que dificulta medir e melhorar.' : 'Você indicou que existem scripts, mas não são usados por todos ou em todas as etapas.',
      causas:['Conhecimento concentrado na experiência individual de quem atende.','Falta de um material de referência para a equipe.'],
      investigar:['Como cada pessoa conduz as primeiras mensagens.','Quais conversas geram mais agendamentos.'],
      corrigir:['Documentar o fluxo de atendimento do primeiro contato ao fechamento.','Adotar scripts para as situações mais frequentes e adaptá-los à sua realidade.'],
      material:[MAT.scripts, MAT.manual], perdas:null, est:null, porque:'Um processo padronizado torna o atendimento previsível e permite melhorar cada etapa com base em dados.'});
  }
  if (S.at.acompanhamento==='nao'){
    F.push({id:'controle', pilar:'at', sev:'media', titulo:'Leads sem controle ou acompanhamento', acao:'Implantar controle dos leads',
      dado:'Você indicou que os leads não são registrados em CRM, planilha ou outra ferramenta. Sem registro, não há como saber quem foi atendido, em que etapa está e quem precisa de retorno.',
      causas:['Atendimento feito apenas pelo histórico do WhatsApp ou outras conversas.','Falta de uma rotina de registro.'],
      investigar:['Como a equipe sabe quais leads ainda precisam de retorno.','Quantos leads se perdem no histórico de mensagens.'],
      corrigir:['Registrar cada lead com origem, data, etapa e próximo passo (uma planilha simples já resolve).','Usar etiquetas no WhatsApp Business para marcar etapas.'],
      material:[MAT.manual], perdas:null, est:null, porque:'Sem controle, os próprios indicadores deste diagnóstico ficam difíceis de medir no próximo período.'});
  }
  if (S.at.distribuicao==='sem_regra' && pAt>1 && !F.some(f=>f.id==='naoAtend')){
    F.push({id:'distrib', pilar:'at', sev:'baixa', titulo:'Distribuição dos contatos sem regra definida', acao:'Definir regra de distribuição dos leads',
      dado:`Há ${pAt} pessoas no atendimento, mas não existe regra para dividir os contatos.`,
      causas:['Leads podem ficar sem dono ou receber respostas duplicadas.'], investigar:['Quem responde cada novo contato e como isso é decidido.'],
      corrigir:['Definir responsáveis por horário, canal ou rodízio.'], material:[MAT.manual], perdas:null, est:null, porque:'Evita contatos esquecidos e respostas duplicadas.'});
  }

  // ---------- CONVERSÃO ----------
  const cvTrans = m.trans.filter(tr=>tr.valid && tr.rate!=null && ['qual','agend','comp','prop','vendas'].includes(tr.to.k) && tr.from.k!=='L');
  let worst = null;
  for (const tr of cvTrans){ if (!worst || tr.rate < worst.rate) worst = tr; }
  m.worst = worst;
  if (worst && cvTrans.length>=2){
    const T = TRANS[worst.to.k]; const fat = T.fatores(m);
    const sev = fat.length>=2 ? 'alta' : fat.length===1 ? 'media' : 'baixa';
    let est = null;
    if (worst.to.k!=='vendas'){
      const after = m.vendas!=null && worst.to.v>0 ? m.vendas/worst.to.v : null;
      if (after!=null && after>0){ const extra = worst.from.v*0.10*after; est = `Se mais 10% dos ${fInt(worst.from.v)} ${STAGE_NAMES[worst.from.k].toLowerCase()} avançassem para ${STAGE_SHORT[worst.to.k].toLowerCase()}, mantendo as taxas seguintes atuais, seriam cerca de ${fNum(extra,1)} venda${extra>=1.5?'s':''} a mais.`; }
    }
    F.push({id:'worst', pilar:'cv', sev, titulo:T.titulo, acao: worst.to.k==='agend' ? 'Melhorar a passagem para agendamento' : worst.to.k==='comp' ? 'Reduzir faltas nos agendamentos' : worst.to.k==='vendas' ? 'Aumentar o fechamento de vendas' : worst.to.k==='qual' ? 'Melhorar a qualificação dos leads' : 'Garantir proposta em todo atendimento',
      dado:`A passagem ${STAGE_SHORT[worst.from.k]} → ${STAGE_SHORT[worst.to.k]} é a que tem a maior perda proporcional do seu funil: apenas ${fPct(worst.rate)} avançam (${fInt(worst.to.v)} de ${fInt(worst.from.v)}). ${fInt(worst.perdas)} oportunidades ficaram nessa etapa.`,
      causas:[...fat, ...T.causas.slice(0, Math.max(1, 3-fat.length))], investigar:T.investigar, corrigir:T.corrigir, material:T.material, perdas:worst.perdas, est,
      porque:`É o ponto do funil onde, proporcionalmente, mais oportunidades deixam de avançar (comparado às suas próprias etapas).`, confirmados:fat.length});
  }
  if (S.cv.confirmacao==='nao' && m.faltas>0 && !(worst && worst.to.k==='comp')){
    F.push({id:'confirm', pilar:'cv', sev: (m.taxaFaltas!=null && m.taxaFaltas>=CRIT.noShowAlta) ? 'alta':'media', titulo:'Faltas sem processo de confirmação', acao:'Criar rotina de confirmação de agendamentos',
      dado:`${fInt(m.faltas)} de ${fInt(m.agend)} agendamentos não compareceram (${fPct(m.taxaFaltas)}) e não existe processo de confirmação.`,
      causas:['Esquecimento por parte do cliente.','Baixo compromisso no momento do agendamento.'], investigar:['Quantos faltosos foram contatados para reagendar.'],
      corrigir:['Confirmar 24h antes e lembrar no dia.','Reagendar faltosos no mesmo dia.'], material:[MAT.scAgenda], perdas:m.faltas, est:null,
      porque:`São ${fInt(m.faltas)} pessoas que já tinham decidido agendar; confirmar é uma ação simples para recuperar parte delas.`});
  }
  if ((S.cv.followup==='nao'||S.cv.followup==='esporadico') && !(worst && ['agend','vendas'].includes(worst.to.k))){
    F.push({id:'follow', pilar:'cv', sev: S.cv.followup==='nao' ? 'media':'baixa', titulo: S.cv.followup==='nao' ? 'Sem processo de follow-up' : 'Follow-up esporádico', acao:'Estruturar o follow-up comercial',
      dado: S.cv.followup==='nao' ? 'Você indicou que não existe follow-up com quem não avançou. Contatos que não decidem na primeira conversa tendem a ser perdidos.' : 'Você indicou que o follow-up acontece só às vezes, sem rotina definida.',
      causas:['Falta de uma cadência definida.','Ausência de registro de quem precisa de retorno.'], investigar:['Quantos leads qualificados ficaram sem retorno.','Quanto tempo depois do último contato é feita a retomada.'],
      corrigir:['Definir uma cadência de follow-up (dias e mensagens).','Registrar o próximo passo de cada lead.'], material:[MAT.scFollow], perdas:null, est:null,
      porque:'Muitos contatos não decidem na primeira conversa; sem retomada, eles se perdem.'});
  }
  if (S.cv.objecoes.length){
    const fixes = S.cv.objecoes.map(o=>OBJ_FIX[o]).filter(Boolean);
    F.push({id:'obj', pilar:'cv', sev: S.cv.objecoes.length>=3 ? 'media':'baixa', titulo:'Objeções frequentes no processo de venda', acao:'Preparar respostas para as objeções',
      dado:`Objeções mais relatadas: ${S.cv.objecoes.map(o=>labelOf(OBJ,o)).join(', ')}.`,
      causas:['Valor do serviço pouco explicado antes da proposta.','Dúvidas que não foram antecipadas durante a conversa.'],
      investigar:['Em que momento cada objeção aparece.','Como a equipe responde hoje a cada uma.'],
      corrigir:fixes, material:[MAT.scObjecoes, MAT.scPrecos], perdas:null, est:null,
      porque:'Objeções recorrentes indicam pontos previsíveis da conversa que podem ser preparados com antecedência.'});
  }

  // ---------- AQUISIÇÃO ----------
  if (m.inv>0 && m.L===0){
    F.push({id:'semLeads', pilar:'aq', sev:'alta', titulo:'Investimento sem geração de leads', acao:'Revisar campanhas que não geram contatos',
      dado:`Foram investidos ${fMoney(m.inv)} no período e nenhum lead foi registrado.`, causas:['Campanhas com objetivo, público ou destino mal configurados.','Leads chegando sem registro.'],
      investigar:['Configuração e objetivo das campanhas.','Se o link ou botão de contato funciona.'], corrigir:['Revisar objetivo, público e destino das campanhas.','Testar o caminho completo do anúncio até o contato.'],
      material:[MAT.pilarAq], perdas:null, est:null, porque:'Investimento sem retorno em contatos precisa ser revisto antes de qualquer outra melhoria.'});
  }
  if (S.aq.rastreio==='nao' || S.aq.rastreio==='as_vezes'){
    F.push({id:'rastreio', pilar:'aq', sev: S.aq.rastreio==='nao' ? 'media':'baixa', titulo:'Origem dos leads não é acompanhada', acao:'Registrar a origem de cada lead',
      dado: S.aq.rastreio==='nao' ? 'Você indicou que não sabe de qual canal vem cada lead. Sem essa informação, não é possível saber onde vale a pena investir.' : 'Você indicou que a origem dos leads é registrada só às vezes.',
      causas:['Falta de uma pergunta ou campo de origem no atendimento.','Links e mensagens sem identificação por canal.'],
      investigar:['Como o lead chega (anúncio, perfil, indicação) e se isso é anotado.'],
      corrigir:['Perguntar ou registrar a origem em todo novo contato.','Usar mensagens iniciais ou links diferentes por canal.'], material:[MAT.pilarAq], perdas:null, est:null,
      porque:'Saber a origem dos leads permite investir mais no que funciona e cortar o que não traz resultado.'});
  }
  if (S.aq.qualidade==='fora' || (S.aq.qualidade==='misto' && !(worst && worst.to.k==='qual'))){
    const tq = m.taxaQual!=null ? ` A taxa de qualificação calculada é de ${fPct(m.taxaQual)}.` : '';
    F.push({id:'qualidade', pilar:'aq', sev: S.aq.qualidade==='fora' ? 'media':'baixa', titulo:'Qualidade dos contatos abaixo do desejado', acao:'Atrair contatos mais qualificados',
      dado:`Você indicou que ${S.aq.qualidade==='fora' ? 'a maioria dos contatos chega fora do perfil' : 'a qualidade dos contatos é misturada'}.${tq}`,
      causas:truthy([S.aq.clareza==='nao' && 'A comunicação não deixa claro o que é oferecido e para quem.', S.aq.clareza==='parcial' && 'A comunicação deixa parcialmente claro o que é oferecido.', 'Segmentação de público ampla nos anúncios.', 'Ofertas que atraem curiosos mais do que interessados.']),
      investigar:['Quais canais e campanhas trazem mais contatos fora do perfil.','O que os anúncios prometem e para quem falam.'],
      corrigir:['Deixar claro nos anúncios o serviço, para quem é e uma faixa de investimento quando fizer sentido.','Ajustar público e criativos dos canais com pior qualidade.'], material:[MAT.pilarAq, MAT.scInteresse], perdas:null, est:null,
      porque:'Contatos fora do perfil ocupam o tempo da equipe e reduzem a conversão em todas as etapas.'});
  } else if (S.aq.clareza==='nao'){
    F.push({id:'clareza', pilar:'aq', sev:'media', titulo:'Comunicação pouco clara sobre a oferta', acao:'Deixar a oferta clara na divulgação',
      dado:'Você indicou que a divulgação não deixa claro o que é oferecido e para quem.', causas:['Mensagens genéricas nos anúncios e perfis.'],
      investigar:['O que um desconhecido entende ao ver seus anúncios.'], corrigir:['Reescrever anúncios com serviço, público e benefício principal.'], material:[MAT.pilarAq], perdas:null, est:null,
      porque:'Uma comunicação clara atrai pessoas com mais chance de comprar.'});
  }
  const cc = m.canais.filter(x=>x.share!=null).sort((a,b)=>b.share-a.share);
  if (cc.length>=1 && cc[0].share>=CRIT.concentracao && m.canais.length>=1){
    F.push({id:'concentr', pilar:'aq', sev:'baixa', titulo:'Dependência de um único canal', acao:'Diversificar canais de aquisição',
      dado:`${esc(cc[0].nome)} responde por ${fPct(cc[0].share)} dos leads do período.`,
      causas:['Concentração natural no canal que deu certo primeiro.'], investigar:['O que aconteceria com o volume de leads se esse canal parasse ou encarecesse.'],
      corrigir:['Testar pelo menos um canal complementar com orçamento controlado.','Fortalecer canais próprios (indicação, perfil da empresa, base de clientes).'], material:[MAT.pilarAq], perdas:null, est:null,
      porque:'Reduz o risco de uma queda brusca de contatos caso o canal principal mude.'});
  }
  const cpls = m.canais.filter(x=>x.cpl!=null && x.leads>0);
  if (cpls.length>=2){
    const mx = cpls.reduce((a,b)=>b.cpl>a.cpl?b:a), mn = cpls.reduce((a,b)=>b.cpl<a.cpl?b:a);
    if (mn.cpl>0 && mx.cpl/mn.cpl>=CRIT.cplDisparidade){
      F.push({id:'cplCanal', pilar:'aq', sev:'baixa', titulo:'Diferença relevante de custo por lead entre canais', acao:'Rever a distribuição do investimento por canal',
        dado:`${esc(mx.nome)} tem custo por lead de ${fMoney(mx.cpl)}, ${fNum(mx.cpl/mn.cpl,1)}x o de ${esc(mn.nome)} (${fMoney(mn.cpl)}).`,
        causas:['Diferenças de público, formato ou maturidade das campanhas.'], investigar:['Se os leads do canal mais caro são mais qualificados ou compram mais.'],
        corrigir:['Comparar canais pelo custo por venda, não só pelo custo por lead, antes de mudar o orçamento.'], material:[MAT.pilarAq], perdas:null, est:null,
        porque:'Ajuda a direcionar o orçamento para onde cada contato custa menos, desde que a qualidade se mantenha.'});
    }
  }

  // ---------- RETENÇÃO ----------
  const faltaRt = [['posvenda','acompanhamento pós-venda'],['relacionamento','campanhas de relacionamento'],['recompraAcoes','ações de recompra'],['indicacao','ações de indicação']];
  const nao = faltaRt.filter(([k])=>S.rt[k]==='nao'), parc = faltaRt.filter(([k])=>S.rt[k]==='parcial');
  if (nao.length || parc.length){
    const sev = nao.length>=3 ? 'alta' : nao.length>=1 ? 'media' : 'baixa';
    const dRec = m.recompra!=null ? ` A taxa de recompra calculada é de ${fPct(m.recompra)}${m.recorrentes!=null?` e ${fPct(m.recorrentes)} dos clientes retornaram`:''}.` : m.recorrentes!=null ? ` ${fPct(m.recorrentes)} dos clientes retornaram no período.` : '';
    F.push({id:'retencao', pilar:'rt', sev, titulo:'Falta de rotina de relacionamento após a venda', acao:'Estruturar acompanhamento e recompra',
      dado:`${nao.length ? 'Não existem: '+nao.map(x=>x[1]).join(', ')+'.' : ''}${parc.length ? ' Existem só parcialmente: '+parc.map(x=>x[1]).join(', ')+'.' : ''}${dRec}`.trim(),
      causas:['Foco da equipe concentrado em novos clientes.','Ausência de uma agenda de contatos pós-venda.','Base de clientes sem organização para campanhas.'],
      investigar:['Quando e como o cliente é contatado depois da compra.','Se a base de clientes está organizada (nome, serviço, data, contato).','Quanto tempo depois os clientes que voltam costumam retornar.'],
      corrigir:truthy([S.rt.posvenda!=='sim' && 'Criar uma mensagem de acompanhamento após cada atendimento.', S.rt.recompraAcoes!=='sim' && 'Programar lembretes de retorno conforme o ciclo do serviço.', S.rt.relacionamento!=='sim' && 'Fazer campanhas periódicas para a base de clientes.', S.rt.indicacao!=='sim' && 'Pedir indicações de forma estruturada, no momento de maior satisfação.']),
      material:[MAT.pilarRt, MAT.scFollow], perdas:null, est:null,
      porque:'Clientes que já compraram conhecem seu trabalho; vender de novo para eles costuma exigir menos esforço do que conquistar um novo contato.'});
  }
  if (m.clientes!=null && m.retornaram==null && m.recompraram==null){
    F.push({id:'rtMedir', pilar:'rt', sev:'baixa', titulo:'Retorno dos clientes não é medido', acao:'Começar a medir retorno e recompra',
      dado:'Não foram informados os clientes que retornaram ou compraram novamente. A análise de retenção fica inconclusiva.', causas:['Ausência de registro de histórico por cliente.'],
      investigar:['Se é possível identificar no sistema ou agenda quem já é cliente.'], corrigir:['Marcar cada atendimento como cliente novo ou recorrente.'], material:[MAT.pilarRt], perdas:null, est:null,
      porque:'Sem esse dado, não é possível saber se a base de clientes está gerando novas vendas.'});
  }
  F.forEach(f=> f.sevN = SEV[f.sev]);
  const ord = {aq:1,at:2,cv:3,rt:4};
  F.sort((a,b)=> b.sevN-a.sevN || ((b.perdas||0)-(a.perdas||0)) || ord[a.pilar]-ord[b.pilar]);
  return F;
}

function pillarStatus(k, m, F){
  const fs = F.filter(f=>f.pilar===k);
  const max = fs.reduce((a,f)=>Math.max(a,f.sevN),0);
  const enough = {
    aq: m.L!=null && (S.aq.qualidade||S.aq.rastreio||S.aq.clareza),
    at: m.atend!=null || m.tempoMin!=null || S.at.scripts,
    cv: m.vendas!=null && m.trans.filter(t=>t.valid && t.from.k!=='L').length>=1,
    rt: (m.clientes!=null && (m.recorrentes!=null||m.recompra!=null)) || ['posvenda','relacionamento','recompraAcoes','indicacao'].filter(x=>S.rt[x]).length>=2
  }[k];
  if (max===3) return {c:'bad', l:'Precisa melhorar'};
  if (max===2) return {c:'warn', l:'Atenção'};
  if (!enough) return {c:'na', l:'Inconclusivo'};
  return {c:'ok', l:'Saudável'};
}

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
