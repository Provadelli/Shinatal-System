// Shinatal — contas da Avaliação de desempenho, sem Firestore (testadas em
// backend/tests/calculo/avaliacao.test.mjs). A regra do Firestore refaz a nota final e a faixa do
// conceito no fechamento (notaFinalConfere/conceitoDaMedia em backend/firestore.rules): qualquer
// mudança aqui precisa ser repetida lá.

/** Escala de cada nota: inteiros de 0 a NOTA_MAXIMA (notaValida em firestore.rules). */
export const NOTA_MAXIMA = 5;

/** Peso de cada avaliação na nota final (decisão de 09/12/2026). */
export const PESOS = Object.freeze({ fixo: 0.7, escolhido: 0.2, auto: 0.1 });

/** Notas de cada avaliação: gestor 6, colega 5, autoavaliação 6 (mesmo formulário do gestor,
 *  decisão de 10/12/2026). */
export const NOTAS_POR_PAPEL = Object.freeze({ fixo: 6, escolhido: 5, auto: 6 });

const soma = (notas) => (notas || []).reduce((t, n) => t + n, 0);

/** Média de uma avaliação (0 a 5), arredondada a 1 casa, para exibição. */
export function mediaDaAvaliacao(resposta) {
  const notas = resposta?.notas || [];
  if (!notas.length) return null;
  return Math.round((soma(notas) * 10) / notas.length) / 10;
}

/**
 * Nota final = 70% da média do gestor + 20% da do colega + 10% da autoavaliação, a 1 casa.
 * A conta é feita em inteiros (base 300) para dar exatamente o mesmo resultado na regra do
 * Firestore: 0,7·sG/6 + 0,2·sC/5 + 0,1·sA/6 = (35·sG + 12·sC + 5·sA) / 300.
 * @param {{fixo:{notas:number[]}, escolhido:{notas:number[]}, auto:{notas:number[]}}} respostas
 * @returns {number|null} null se faltar alguma das três
 */
export function calcularNotaFinal(respostas) {
  const { fixo, escolhido, auto } = respostas || {};
  if (!fixo?.notas || !escolhido?.notas || !auto?.notas) return null;
  if (fixo.notas.length !== 6 || escolhido.notas.length !== 5 || auto.notas.length !== 6) return null;
  const total = 35 * soma(fixo.notas) + 12 * soma(escolhido.notas) + 5 * soma(auto.notas);
  return Math.round(total / 30) / 10;
}

/** Prévia ao vivo no formulário: média das notas já marcadas (null enquanto nenhuma). */
export function mediaParcial(notas) {
  const marcadas = (notas || []).filter((n) => Number.isInteger(n));
  if (!marcadas.length) return null;
  return Math.round((soma(marcadas) * 10) / marcadas.length) / 10;
}

/** Faixas da nota (0 a 5) para o conceito da Seção 11 (TABELA_AVALIACAO em calculo-shinatal.js). */
export function conceitoPorMedia(media) {
  if (media >= 4.5) return "excelente";
  if (media >= 3.5) return "bom";
  if (media >= 2.5) return "regular";
  return "insatisfatorio";
}

export function formatarNota(valor) {
  return valor === null || valor === undefined
    ? "Não informado"
    : valor.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** As três avaliações (gestor, colega escolhido e autoavaliação) foram enviadas. */
export function avaliacoesConcluidas(ciclo) {
  const c = ciclo?.concluidas || {};
  return !!(c.fixo && c.escolhido && c.auto);
}

export function quantasConcluidas(ciclo) {
  const c = ciclo?.concluidas || {};
  return ["fixo", "escolhido", "auto"].filter((p) => c[p]).length;
}

/**
 * Os 7 marcos do processo do colaborador, na ordem da linha do tempo.
 * @returns {{chave:string, rotulo:string, feito:boolean, opcional?:boolean}[]}
 */
export function passosDoCiclo(ciclo) {
  const c = ciclo?.concluidas || {};
  return [
    { chave: "escolha", rotulo: "Escolha do colega", feito: !!ciclo?.avaliadorEscolhidoUid },
    { chave: "fixo", rotulo: "Avaliação do gestor", feito: !!c.fixo },
    { chave: "escolhido", rotulo: "Avaliação do colega", feito: !!c.escolhido },
    { chave: "auto", rotulo: "Autoavaliação", feito: !!c.auto },
    { chave: "nota", rotulo: "Nota fechada", feito: !!ciclo?.notaFechadaEm },
    { chave: "lido", rotulo: "Resultado lido", feito: !!ciclo?.resultadoLidoEm },
    { chave: "devolutiva", rotulo: "Devolutiva", feito: !!ciclo?.devolutivaEm, opcional: true }
  ];
}

/**
 * Fração da linha do tempo preenchida (0 a 1): vai até o último marco de uma sequência
 * contínua de marcos concluídos. As três avaliações podem chegar em qualquer ordem; um marco
 * concluído fora da sequência aparece marcado, mas a linha só avança quando a sequência fecha.
 */
export function progressoDosPassos(passos) {
  let contiguos = 0;
  while (contiguos < passos.length && passos[contiguos].feito) contiguos++;
  if (passos.length < 2 || contiguos === 0) return 0;
  return (contiguos - 1) / (passos.length - 1);
}

/**
 * Etapa de uma pessoa no painel do Presidente.
 * @param {object|null} ciclo
 * @param {boolean} prazoEncerrado o ciclo já fechou (depois do prazo ou desativado)
 * @returns {{chave:"aguardando"|"avaliacao"|"nota"|"devolutiva"|"sem_nota", rotulo:string}}
 */
export function etapaDoCiclo(ciclo, prazoEncerrado = false) {
  if (ciclo?.devolutivaEm) return { chave: "devolutiva", rotulo: "Devolutiva recebida" };
  if (ciclo?.notaFechadaEm) return { chave: "nota", rotulo: "Nota fechada" };
  if (prazoEncerrado && !avaliacoesConcluidas(ciclo)) return { chave: "sem_nota", rotulo: "Sem nota (não concluiu)" };
  if (!ciclo?.avaliadorEscolhidoUid && quantasConcluidas(ciclo) === 0) return { chave: "aguardando", rotulo: "Aguardando escolha" };
  return { chave: "avaliacao", rotulo: `Em avaliação (${quantasConcluidas(ciclo)}/3)` };
}

/**
 * O que a pessoa logada precisa fazer agora.
 * - Gestor: avaliar cada liderado da tabela (mesmo antes de o liderado ter ciclo).
 * - Colega escolhido: avaliar quem o escolheu.
 * - Própria pessoa (se está na tabela): escolher o colega e fazer a autoavaliação.
 * @param {string} uid
 * @param {object[]} ciclos ciclos visíveis do ano (o próprio, onde é gestor e onde é colega)
 * @param {{liderados?:string[], naTabela?:boolean}} [extra]
 * @returns {{tipo:"avaliar"|"escolher", papel?:"fixo"|"escolhido"|"auto", avaliadoUid:string, ciclo:object|null}[]}
 */
export function calcularPendencias(uid, ciclos, { liderados = [], naTabela = false } = {}) {
  const pendencias = [];
  const porDono = new Map(ciclos.map((c) => [c.uid, c]));
  for (const liderado of liderados) {
    const ciclo = porDono.get(liderado) || null;
    if (!ciclo?.concluidas?.fixo) pendencias.push({ tipo: "avaliar", papel: "fixo", avaliadoUid: liderado, ciclo });
  }
  for (const ciclo of ciclos) {
    if (ciclo.avaliadorEscolhidoUid === uid && !ciclo.concluidas?.escolhido) {
      pendencias.push({ tipo: "avaliar", papel: "escolhido", avaliadoUid: ciclo.uid, ciclo });
    }
  }
  if (naTabela) {
    const meu = porDono.get(uid) || null;
    if (!meu?.avaliadorEscolhidoUid && !meu?.concluidas?.escolhido) pendencias.push({ tipo: "escolher", avaliadoUid: uid, ciclo: meu });
    if (!meu?.concluidas?.auto) pendencias.push({ tipo: "avaliar", papel: "auto", avaliadoUid: uid, ciclo: meu });
  }
  return pendencias;
}
