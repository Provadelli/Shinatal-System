// Gera docs/regras/Regulamento_Interno_Shinatal.pdf no papel timbrado da Shine Rio.
// O texto do regulamento fica no vetor SECOES abaixo: para mudar uma regra, edite lá e rode
//   node scripts/gerar-regulamento-pdf.mjs
// Mantenha frontend/regulamento.html (resumo do site) coerente com este texto.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const { jsPDF } = createRequire(import.meta.url)(join(raiz, "frontend/js/vendor/jspdf-2.5.2.umd.min.js"));
const SAIDA = join(raiz, "docs/regras/Regulamento_Interno_Shinatal.pdf");
const TIMBRADO = `data:image/jpeg;base64,${readFileSync(join(raiz, "frontend/assets/timbrado-shinerio.jpg")).toString("base64")}`;

const VERSAO = "Shine Rio Serviços Ltda. — versão final, dezembro de 2026";

/* Blocos: p (parágrafo), f (fórmula em negrito), l (lista), t (tabela), h (subtítulo). */
const SECOES = [
  { n: "01", t: "Objetivo", b: [
    ["p", "O Shinatal é um programa interno de premiação anual por desempenho, comprometimento, disciplina, assiduidade e contribuição para os resultados da Shine Rio Serviços Ltda."],
    ["p", "O programa possui natureza exclusivamente premial, concedido por liberalidade da empresa, não se incorporando ao contrato de trabalho, não gerando habitualidade, direito adquirido ou obrigação de pagamento em exercícios futuros, podendo ser alterado, suspenso ou cancelado pela diretoria a qualquer tempo, conforme critérios administrativos e disponibilidade financeira da empresa."]
  ] },
  { n: "02", t: "Formação do Fundo Shinatal", b: [
    ["p", "O fundo do Shinatal será formado pela seguinte regra: R$ 150,00 para cada funcionário ativado em contrato conquistado pela Shine Rio."],
    ["h", "2.1 Crédito antecipado"],
    ["p", "O valor de R$ 150,00 será lançado integralmente no caixa do Shinatal no momento da ativação do colaborador no contrato."],
    ["h", "2.2 Encerramento antecipado de contrato"],
    ["p", "Caso o contrato seja encerrado antes de completar 12 meses, será realizado estorno proporcional por avos, conforme a fórmula:"],
    ["f", "Valor a descontar = (R$ 150,00 ÷ 12) × quantidade de meses faltantes para completar 12 meses"],
    ["p", "Exemplo: crédito inicial R$ 150,00; contrato durou 5 meses; meses faltantes 7; desconto do caixa Shinatal: 7/12 de R$ 150,00 = R$ 87,50."],
    ["p", "Se o contrato atingir 12 meses completos ou mais, não haverá qualquer estorno."],
    ["h", "2.3 Virada de exercício"],
    ["p", "O saldo do caixa Shinatal será zerado ao final de cada exercício anual, após o pagamento da premiação. Entretanto, os estornos proporcionais de contratos encerrados continuarão sendo contabilizados normalmente, ainda que ocorram após a mudança do ano-calendário."]
  ] },
  { n: "03", t: "Participantes Elegíveis", b: [
    ["l", ["empregados operacionais;", "empregados administrativos;", "gestores;", "estagiários;", "jovens aprendizes;", "demais colaboradores orgânicos vinculados à estrutura da Shine Rio na data do pagamento."]]
  ] },
  { n: "04", t: "Critério de Proporcionalidade", b: [
    ["p", "A premiação será calculada de forma proporcional aos avos trabalhados e à carga horária contratual."],
    ["h", "4.1 Contagem dos avos"],
    ["l", ["Admissão até o dia 15: o mês será contado integralmente.", "Admissão a partir do dia 16: a contagem terá início no mês seguinte."]],
    ["h", "4.2 Proporcionalidade da jornada"],
    ["p", "O valor da premiação será convertido em valor-hora, considerando a jornada padrão de 8 horas diárias."],
    ["t", [["Jornada", "Percentual da cota"], ["8h/dia", "100%"], ["6h/dia", "75%"], ["4h/dia", "50%"]], [60, 60]],
    ["p", "O cálculo final observará simultaneamente os avos trabalhados e a carga horária contratual. O resultado corresponderá à cota individual ajustada de cada participante."]
  ] },
  { n: "05", t: "Hipóteses de Perda Integral do Direito", b: [
    ["p", "Perderá integralmente o direito ao Shinatal o colaborador que:"],
    ["l", ["pedir demissão antes da data de pagamento;", "for demitido antes da data de pagamento;", "estiver cumprindo aviso prévio, trabalhado ou indenizado, na data do pagamento;", "abandonar o emprego;", "praticar fraude, falsificação, desvio de conduta ética ou ato doloso que cause prejuízo à empresa ou ao cliente."]]
  ] },
  { n: "06", t: "Critério de Distribuição", b: [
    ["p", "O valor líquido disponível no fundo será dividido entre os colaboradores elegíveis, observando-se:"],
    ["l", ["proporcionalidade de avos;", "proporcionalidade de carga horária;", "aplicação dos redutores disciplinares e de assiduidade previstos neste regulamento."]],
    ["p", "O resultado corresponderá à cota individual ajustada de cada participante. Antes de qualquer desconto, essa cota é chamada neste regulamento de cota base."]
  ] },
  { n: "07", t: "Assiduidade – Faltas Injustificadas", b: [
    ["p", "As faltas injustificadas gerarão desconto financeiro direto sobre a cota base."],
    ["h", "7.1 Fórmula"],
    ["f", "Valor do desconto por falta = Cota base ÷ 30"],
    ["p", "Todos os descontos deste regulamento incidem sempre sobre a cota base e são somados entre si, nunca um sobre o outro. O total descontado de um colaborador não pode ultrapassar a sua cota base."],
    ["h", "7.2 Aplicação"],
    ["t", [["Faltas", "Desconto"], ["1", "1/30 da cota base"], ["2", "2/30 da cota base"], ["3", "3/30 da cota base"], ["n", "n/30 da cota base"]], [60, 60]],
    ["p", "Exemplo: cota base R$ 1.500,00; valor do dia R$ 50,00; 3 faltas injustificadas: R$ 150,00 de desconto."],
    ["h", "7.3 Não serão consideradas faltas para fins de desconto"],
    ["l", ["férias;", "licença paternidade, desde que não ultrapasse o prazo máximo de 5 dias;", "atestados médicos válidos entregues no prazo interno, desde que não ultrapassem o prazo máximo anual de 15 dias no total;", "ausências legalmente justificadas pela CLT, desde que não ultrapasse o prazo máximo anual de 15 dias no total."]]
  ] },
  { n: "08", t: "Pontualidade – Atrasos", b: [
    ["h", "8.1 Tolerância mensal"],
    ["p", "O colaborador poderá ter até 5 atrasos no mês sem qualquer impacto no Shinatal."],
    ["h", "8.2 Geração de pontos"],
    ["p", "A partir de 6 atrasos no mesmo mês, o colaborador receberá 1 ponto de atraso referente àquele mês. Cada mês com 6 atrasos ou mais equivale a 1 ponto, independentemente da quantidade superior de atrasos ocorridos no período."],
    ["h", "8.3 Conversão em desconto"],
    ["p", "Cada ponto acumulado corresponderá a 1% de desconto sobre a cota base."],
    ["t", [["Pontos acumulados no ano", "Desconto"], ["1", "1%"], ["2", "2%"], ["6", "6%"], ["12", "12%"]], [80, 40]],
    ["p", "O limite máximo de desconto por pontualidade será de 12% da cota base."],
    ["h", "8.4 Conceito de atraso"],
    ["p", "Para fins de apuração do Shinatal, será considerado atraso o registro de entrada ocorrido a partir de 20 (vinte) minutos após o horário contratual, inclusive. Atrasos inferiores a 20 minutos não serão computados para efeito de pontuação prevista neste regulamento."]
  ] },
  { n: "09", t: "Medidas Disciplinares", b: [
    ["t", [["Ocorrência", "Desconto"], ["Advertência verbal formalizada", "5%"], ["Advertência escrita", "10%"], ["1ª suspensão disciplinar", "25%"], ["2ª suspensão disciplinar", "50%"], ["3ª suspensão disciplinar", "Perda integral"]], [90, 40]],
    ["p", "Os percentuais serão aplicados sobre a cota base do colaborador. Entre as advertências e suspensões do ano vale apenas a mais grave."]
  ] },
  { n: "10", t: "Bônus por Excelência", b: [
    ["p", "Com o objetivo de valorizar os colaboradores com histórico exemplar durante o exercício, será concedido bônus adicional de até 3% sobre a cota base ao colaborador que, cumulativamente, apresentar:"],
    ["l", ["zero faltas injustificadas;", "zero pontos de atraso durante todo o ano;", "zero advertências, verbais formalizadas ou escritas;", "zero suspensões disciplinares;", "nenhuma avaliação de desempenho com conceito Regular ou Insatisfatório no ano (Seção 11)."]],
    ["p", "O percentual (padrão de 3%, podendo ser alterado pelo Presidente) é pago pelo Subfundo dos Bônus (Seção 17), e não é somado diretamente à cota individual: fica sujeito à confirmação e ao pagamento previstos naquela seção, inclusive ao fechamento geral de 15 de dezembro."],
    ["p", "Uma avaliação de desempenho com conceito Regular ou Insatisfatório, ainda que o colaborador não tenha faltas, atrasos, advertências ou suspensões, cancela integralmente o bônus desta seção (decisão da diretoria de dezembro de 2026)."]
  ] },
  { n: "11", t: "Avaliação de Desempenho", b: [
    ["p", "Cada participante é avaliado uma vez por ano por três notas de 0 a 5, uma de cada avaliador: o gestor fixo responsável por ele, um colega de sua escolha e a própria pessoa, em autoavaliação."],
    ["p", "A nota final é a média ponderada das três avaliações, com os seguintes pesos:"],
    ["t", [["Avaliador", "Peso na nota final"], ["Gestor fixo", "70%"], ["Colega escolhido pelo participante", "20%"], ["Autoavaliação", "10%"]], [90, 50]],
    ["p", "A nota final define o conceito e o efeito sobre a cota base ou sobre o Subfundo dos Bônus (Seção 17), conforme a tabela:"],
    ["t", [["Nota final", "Conceito", "Efeito"],
      ["De 4,5 a 5,0", "Excelente", "+2% (padrão), pago pelo Subfundo"],
      ["De 3,5 a 4,4", "Bom", "0% (padrão), elegível ao Subfundo se o Presidente alterar o percentual"],
      ["De 2,5 a 3,4", "Regular", "-5% da cota base, descontado direto da cota"],
      ["Abaixo de 2,5", "Insatisfatório", "-15% da cota base, descontado direto da cota"]], [32, 34, 96]],
    ["p", "Os percentuais de Excelente e Bom são definidos pelo Presidente e podem mudar de um ano para o outro; os percentuais de Regular e Insatisfatório deste regulamento (-5% e -15%) são fixos e incidem como redutor sobre a cota base, nos termos da Seção 16."],
    ["p", "O resultado da avaliação fecha automaticamente assim que as três notas (gestor, colega escolhido e autoavaliação) tiverem sido registradas, sem necessidade de homologação adicional para produzir efeito. Depois de conhecer o resultado, o participante pode escrever uma devolutiva ao seu gestor; a devolutiva é um registro de comunicação e não altera o resultado já fechado."]
  ] },
  { n: "12", t: "Colaboradores Admitidos Durante o Ano", b: [
    ["p", "A participação observará exclusivamente as regras de proporcionalidade previstas no item 4, considerando:"],
    ["l", ["data de admissão;", "regra do dia 15;", "avos efetivamente trabalhados;", "carga horária contratual."]],
    ["p", "Não haverá exigência de tempo mínimo de empresa para participação no Shinatal."]
  ] },
  { n: "13", t: "Forma e Data de Pagamento", b: [
    ["p", "O Shinatal será pago em parcela única, preferencialmente no mês de dezembro, em data definida pela diretoria da Shine Rio."],
    ["p", "O pagamento poderá ocorrer por:"],
    ["l", ["folha de pagamento identificada como Prêmio Shinatal;", "transferência bancária específica;", "outro meio definido pela administração."]]
  ] },
  { n: "14", t: "Natureza do Programa", b: [
    ["p", "O Shinatal:"],
    ["l", ["constitui prêmio por desempenho e comprometimento;", "não possui natureza salarial;", "não substitui salário, gratificação legal, PLR, comissão ou qualquer benefício previsto em lei ou convenção coletiva;", "não gera incorporação ao contrato de trabalho;", "não cria expectativa de direito para exercícios futuros."]]
  ] },
  { n: "15", t: "Comissão de Apuração", b: [
    ["p", "A apuração anual do Shinatal será realizada pela:"],
    ["l", ["Diretoria Executiva;", "Departamento Financeiro;", "Recursos Humanos."]],
    ["p", "Compete à comissão:"],
    ["l", ["validar os créditos e estornos do fundo;", "calcular as cotas proporcionais;", "aplicar os redutores previstos;", "homologar os valores finais para pagamento."]],
    ["p", "As decisões da comissão terão caráter administrativo definitivo no âmbito do programa."]
  ] },
  { n: "16", t: "Disposição Final", b: [
    ["p", "O presente regulamento entra em vigor na data de sua divulgação interna e aplica-se ao programa Shinatal da Shine Rio Serviços Ltda."],
    ["p", "Os redutores percentuais (atrasos, medidas disciplinares e avaliação Regular ou Insatisfatório) terão caráter acumulativo em no máximo dois índices (um maior + um menor) e incidirão sobre a cota base. O desconto de faltas (Seção 7) não entra nesse limite e sempre se aplica, também sobre a cota base. Os adicionais poderão ser acumulativos entre si."],
    ["p", "A participação no programa pressupõe ciência e concordância com todos os critérios aqui estabelecidos."]
  ] },
  { n: "17", t: "Subfundo dos Bônus", b: [
    ["p", "O Subfundo dos Bônus é a reserva financeira que sustenta os bônus desta Seção 17, previstos nas Seções 10 (Bônus por Excelência) e 11 (Avaliação de Desempenho), separada do fundo descrito na Seção 2."],
    ["h", "17.1 Formação do Subfundo"],
    ["p", "O valor descontado de um colaborador, seja por falta (Seção 7), atraso (Seção 8), medida disciplinar (Seção 9) ou avaliação Regular ou Insatisfatório (Seção 11), seja por perda integral do direito, inclusive desligamento (Seção 5), não é redistribuído entre os demais colegas: é creditado integralmente ao Subfundo dos Bônus."],
    ["h", "17.2 Pagamento dos bônus"],
    ["p", "O Subfundo paga os bônus de boa conduta (Seção 10) e os bônus de avaliação Excelente ou Bom (Seção 11), nos percentuais vigentes definidos pelo Presidente. Se o saldo do Subfundo não for suficiente para cobrir todos os bônus devidos no ano, a empresa completa a diferença; se o saldo do Subfundo for maior do que os bônus devidos, o excedente permanece no Subfundo para o exercício seguinte."],
    ["h", "17.3 Fechamento e cancelamento"],
    ["p", "Descontos que alimentam o Subfundo e bônus pagos por ele valem até o dia 15 de dezembro, data do fechamento geral e do pagamento da premiação. Um desconto por punição (falta, atraso, medida disciplinar ou avaliação negativa) ou um desligamento ocorridos até essa data cancelam o bônus de boa conduta (Seção 10) já previsto para o colaborador atingido, mesmo que esse bônus já estivesse confirmado antes da punição. O bônus de avaliação de desempenho (Seção 11) não é afetado pela punição: segue seu próprio cálculo e é pago normalmente, mesmo que o colaborador tenha sido punido no ano."],
    ["h", "17.4 Lançamentos e auditoria"],
    ["p", "Nenhum lançamento do Subfundo (desconto ou bônus) pode ser apagado depois de registrado. Um cancelamento é sempre uma nova entrada que substitui a anterior, nunca uma remoção, preservando o histórico completo das decisões tomadas durante o ano."]
  ] }
];

/* ---------------- desenho ---------------- */
const COR = { azul: [11, 58, 107], azulClaro: [28, 110, 190], texto: [38, 44, 58], suave: [110, 118, 135], titulo: [22, 30, 50] };
const M = { x: 18, topo: 42, base: 262 };
const LARG = 210 - M.x * 2;

const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
pdf.setProperties({ title: "Regulamento Interno – Shinatal", author: "Shine Rio Serviços Ltda.", creator: "Shinatal" });
pdf.setLanguage("pt-BR");
const fundo = () => pdf.addImage(TIMBRADO, "JPEG", 0, 0, 210, 297, "timbrado", "FAST");
let y = M.topo;
const nova = () => { if (process.env.DEBUG_PAG) console.log("quebra na pág", pdf.getNumberOfPages(), "em y=", y.toFixed(0)); pdf.addPage(); fundo(); y = M.topo; };
const garantir = (h) => { if (y + h > M.base) { nova(); return true; } return false; };
const fonte = (tam, est = "normal", cor = COR.texto) => { pdf.setFont("helvetica", est); pdf.setFontSize(tam); pdf.setTextColor(...cor); };
const LINHA = (tam) => tam * 0.3528 * 1.5;

function paragrafo(texto, { tam = 10, est = "normal", cor = COR.texto, recuo = 0, depois = 3.2 } = {}) {
  fonte(tam, est, cor);
  const h = LINHA(tam);
  const linhas = pdf.splitTextToSize(texto, LARG - recuo);
  // Evita deixar uma única linha sozinha no fim ou no começo da página.
  garantir(Math.min(linhas.length, 2) * h);
  for (const l of linhas) { if (garantir(h)) fonte(tam, est, cor); pdf.text(l, M.x + recuo, y + h * 0.75); y += h; }
  y += depois;
}
function lista(itens) {
  const h = LINHA(10);
  for (const item of itens) {
    const linhas = pdf.splitTextToSize(item, LARG - 7);
    garantir(Math.min(linhas.length, 2) * h);
    fonte(10);
    pdf.setFillColor(...COR.azulClaro); pdf.circle(M.x + 2, y + h * 0.58, 0.55, "F");
    for (const l of linhas) { if (garantir(h)) fonte(10); pdf.text(l, M.x + 6, y + h * 0.75); y += h; }
    y += 0.6;
  }
  y += 2.6;
}
function tabela(linhas, larguras) {
  const [cab, ...corpo] = linhas;
  const desenhar = (cels, tipo) => {
    fonte(9, tipo === "cab" ? "bold" : "normal", tipo === "cab" ? [255, 255, 255] : COR.texto);
    const partes = cels.map((c, i) => pdf.splitTextToSize(String(c), larguras[i] - 5));
    const h = Math.max(...partes.map((p) => p.length)) * 4.1 + 3.6;
    let x = M.x;
    partes.forEach((p, i) => {
      if (tipo === "cab") { pdf.setFillColor(...COR.azul); pdf.rect(x, y, larguras[i], h, "F"); }
      pdf.setDrawColor(...COR.azul); pdf.setLineWidth(0.25); pdf.rect(x, y, larguras[i], h);
      p.forEach((l, j) => pdf.text(l, x + 2.5, y + 5 + j * 4.1));
      x += larguras[i];
    });
    y += h;
  };
  garantir(8 + 14);
  desenhar(cab, "cab");
  for (const l of corpo) {
    const parte = Math.max(...l.map((c, i) => pdf.splitTextToSize(String(c), larguras[i] - 5).length)) * 4.1 + 3.6;
    if (y + parte > M.base) { nova(); desenhar(cab, "cab"); }
    desenhar(l, "corpo");
  }
  y += 4.5;
}

/* Alturas, para manter títulos, listas e tabelas junto do texto que os apresenta. */
function altura([tipo, conteudo, larg]) {
  if (tipo === "h") return 8;
  if (tipo === "l") { fonte(10); return conteudo.reduce((h, i) => h + pdf.splitTextToSize(i, LARG - 7).length * LINHA(10) + 0.6, 2.6); }
  if (tipo === "t") return conteudo.reduce((h, l, k) => h + Math.max(...l.map((c, i) => pdf.splitTextToSize(String(c), larg[i] - 5).length)) * 4.1 + 3.6, 4.5);
  fonte(10, tipo === "f" ? "bold" : "normal");
  return Math.min(pdf.splitTextToSize(conteudo, LARG).length, 2) * LINHA(10) + 3.2;
}

/* Capa: título e sumário na primeira página */
fundo();
y = 58;
fonte(9, "bold", COR.azulClaro);
pdf.text("PROGRAMA DE PREMIAÇÃO ANUAL", 105, y, { align: "center" });
fonte(22, "bold", COR.titulo);
pdf.text("REGULAMENTO INTERNO – SHINATAL", 105, y + 7, { align: "center" });
y += 14;
pdf.setDrawColor(...COR.azulClaro); pdf.setLineWidth(0.6); pdf.line(105 - 15, y, 105 + 15, y);
y += 6;
fonte(10, "normal", COR.suave);
pdf.text(VERSAO, 105, y, { align: "center" });
y += 12;
const pCap = pdf.getNumberOfPages();
// O primeiro título do Sumário é desenhado depois, quando os números das páginas já são conhecidos.
const yTitSumario = y;
y += 10 + SECOES.length * 7.2;

const paginas = {};
for (const s of SECOES) {
  if (pdf.getNumberOfPages() === pCap && y > M.topo + 10) { nova(); }
  // O título da seção nunca fica sozinho no fim da página: leva junto o primeiro bloco (e a tabela ou lista que ele apresenta).
  const [b0, b1] = s.b;
  garantir(Math.min(16 + altura(b0) + (b0[0] === "p" && b1 && (b1[0] === "t" || b1[0] === "l") ? altura(b1) : 0), 150));
  y += 3;
  fonte(13, "bold", COR.azulClaro); pdf.text(`${s.n}.`, M.x, y + 5);
  fonte(13, "bold", COR.titulo); pdf.text(s.t, M.x + 10, y + 5);
  paginas[s.n] = pdf.getNumberOfPages();
  y += 7.5;
  pdf.setDrawColor(...COR.azulClaro); pdf.setLineWidth(0.4); pdf.line(M.x, y, M.x + LARG, y);
  y += 5;
  for (const [i, bloco] of s.b.entries()) {
    const [tipo, conteudo, larg] = bloco;
    const prox = s.b[i + 1];
    // Título e texto que apresenta uma tabela ou lista seguem junto com ela, e tabela e lista curtas não se partem.
    const ehUltimo = s === SECOES.at(-1);
    const assinatura = ehUltimo && (i === s.b.length - 1 ? 44 : i === s.b.length - 2 ? 44 : 0);
    const prox2 = s.b[i + 2];
    // Subtítulo: leva junto o parágrafo seguinte e, se este apresenta uma tabela ou lista, ela também.
    const extra = tipo === "h" && prox && prox[0] === "p" && prox2 && (prox2[0] === "t" || prox2[0] === "l") ? altura(prox2) : 0;
    const junto = extra + ((tipo === "h" || (tipo === "p" && prox && (prox[0] === "t" || prox[0] === "l")) || (tipo === "t" && prox && prox[0] === "p")) && prox ? altura(prox) : 0) + assinatura;
    const proprio = tipo === "t" || tipo === "l" ? altura(bloco) : tipo === "h" ? 8 : altura(bloco);
    if (proprio + junto < M.base - M.topo - 20) garantir(proprio + junto);
    if (tipo === "p") paragrafo(conteudo);
    else if (tipo === "f") paragrafo(conteudo, { est: "bold" });
    else if (tipo === "h") { garantir(16); paragrafo(conteudo, { tam: 10.5, est: "bold", cor: COR.azul, depois: 1.6 }); }
    else if (tipo === "l") lista(conteudo);
    else if (tipo === "t") tabela(conteudo, larg);
  }
  y += 2;
}

// Assinatura
garantir(32);
y += 4;
paragrafo("Shine Rio Serviços Ltda.", { depois: 0 });
paragrafo("Diretoria Executiva", { depois: 8 });
paragrafo("Eduardo Faria", { depois: 0 });

// Sumário na primeira página
pdf.setPage(pCap);
y = yTitSumario;
fonte(13, "bold", COR.titulo); pdf.text("SUMÁRIO", M.x, y + 5);
y += 7.5; pdf.setDrawColor(...COR.azulClaro); pdf.setLineWidth(0.4); pdf.line(M.x, y, M.x + LARG, y);
y += 3;
for (const s of SECOES) {
  fonte(10, "bold", COR.azulClaro); pdf.text(`${s.n}.`, M.x, y + 5);
  fonte(10, "normal", COR.texto); pdf.text(s.t, M.x + 10, y + 5);
  const larguraTitulo = pdf.getTextWidth(s.t);
  const num = String(paginas[s.n]);
  fonte(10, "bold", COR.azulClaro); pdf.text(num, M.x + LARG, y + 5, { align: "right" });
  pdf.setDrawColor(190, 198, 212); pdf.setLineWidth(0.2); pdf.setLineDashPattern([0.2, 1], 0);
  pdf.line(M.x + 12 + larguraTitulo, y + 4.6, M.x + LARG - 6, y + 4.6); pdf.setLineDashPattern([], 0);
  y += 7.2;
}

// Rodapé com a página
const total = pdf.getNumberOfPages();
for (let n = 1; n <= total; n++) {
  pdf.setPage(n);
  fonte(8.5, "normal", COR.suave);
  pdf.text(`Regulamento Interno – Shinatal  |  Página ${n} de ${total}`, 105, 267, { align: "center" });
}
if (process.env.DEBUG_PAG) console.log(JSON.stringify(paginas));
writeFileSync(SAIDA, Buffer.from(pdf.output("arraybuffer")));
console.log(`Gerado: ${SAIDA} (${total} páginas)`);
