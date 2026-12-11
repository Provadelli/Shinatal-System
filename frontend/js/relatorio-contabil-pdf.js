// Shinatal — PDF do relatório para a contabilidade, no papel timbrado da Shine Rio.
import { carregarScript, carregarImagemDataUrl } from "./meus-dados-pdf.js";

const URL_JSPDF = "/js/vendor/jspdf-2.5.2.umd.min.js";
const URL_TIMBRADO = "/assets/timbrado-shinerio.jpg";
// Mesmas margens do timbrado usadas em meus-dados-pdf.js (mm, A4 retrato).
const MARGEM = { x: 18, topo: 40, base: 262 };
const LARGURA = 210 - MARGEM.x * 2;
const COR = { titulo: [31, 45, 77], texto: [40, 48, 66], suave: [110, 118, 135], destaque: [28, 150, 236], faixa: [236, 240, 247] };

const reais = (c) => `R$ ${(c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (v) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");
const TIPO_BONUS = { excelencia: "Bônus de boa conduta (sem punição)", avaliacao: "Bônus da avaliação de desempenho" };
const CONCEITO = { excelente: "Excelente", bom: "Bom", regular: "Regular", insatisfatorio: "Insatisfatório" };

/** @param {ReturnType<import("./relatorio-contabil.js").montarRelatorioContabil>} rel */
export async function gerarPdfContabil(rel, { ano, geradoPor }) {
  const [, timbrado] = await Promise.all([carregarScript(URL_JSPDF), carregarImagemDataUrl(URL_TIMBRADO)]);
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  pdf.setProperties({ title: `Shinatal ${ano}: relatório para a contabilidade`, author: "Shine Rio Serviços Ltda.", creator: "Shinatal" });
  pdf.setLanguage("pt-BR");

  const fundoPagina = () => pdf.addImage(timbrado, "JPEG", 0, 0, 210, 297, "timbrado", "FAST");
  fundoPagina();
  let y = MARGEM.topo;
  const novaPagina = () => { pdf.addPage(); fundoPagina(); y = MARGEM.topo; };
  const garantir = (h) => { if (y + h > MARGEM.base) { novaPagina(); return true; } return false; };
  const fonte = (tamanho, estilo = "normal", cor = COR.texto) => {
    pdf.setFont("helvetica", estilo); pdf.setFontSize(tamanho); pdf.setTextColor(...cor);
  };

  const paragrafo = (texto, { tamanho = 9.5, estilo = "normal", cor = COR.texto, recuo = 0, depois = 1.5 } = {}) => {
    fonte(tamanho, estilo, cor);
    const alturaLinha = tamanho * 0.3528 * 1.35;
    for (const linha of pdf.splitTextToSize(texto, LARGURA - recuo)) {
      if (garantir(alturaLinha)) fonte(tamanho, estilo, cor);
      pdf.text(linha, MARGEM.x + recuo, y + alturaLinha * 0.75);
      y += alturaLinha;
    }
    y += depois;
  };
  const titulo = (texto) => {
    garantir(24);
    y += 3;
    paragrafo(texto, { tamanho: 12.5, estilo: "bold", cor: COR.titulo, depois: 0.5 });
    pdf.setDrawColor(...COR.destaque); pdf.setLineWidth(0.4);
    pdf.line(MARGEM.x, y, MARGEM.x + 30, y);
    y += 3;
  };

  /** Tabela com cabeçalho repetido a cada página. colunas: [{t, w, dir}]; a primeira quebra linha. */
  const tabela = (colunas, linhas, rodape) => {
    const desenhar = (celulas, { negrito = false, faixa = false, cabecalho = false } = {}) => {
      fonte(8.2, negrito ? "bold" : "normal", cabecalho ? COR.titulo : COR.texto);
      const partes = celulas.map((c, i) => pdf.splitTextToSize(String(c), colunas[i].w - 3));
      const h = Math.max(...partes.map((p) => p.length)) * 3.6 + 2.4;
      if (faixa) { pdf.setFillColor(...COR.faixa); pdf.rect(MARGEM.x, y, LARGURA, h, "F"); }
      let x = MARGEM.x;
      partes.forEach((linhasCelula, i) => {
        const { w, dir } = colunas[i];
        linhasCelula.forEach((t, j) => pdf.text(t, dir ? x + w - 1.5 : x + 1.5, y + 4.1 + j * 3.6, dir ? { align: "right" } : undefined));
        x += w;
      });
      y += h;
      pdf.setDrawColor(215, 220, 230); pdf.setLineWidth(0.15);
      pdf.line(MARGEM.x, y, MARGEM.x + LARGURA, y);
    };
    const cabecalho = () => desenhar(colunas.map((c) => c.t), { negrito: true, faixa: true, cabecalho: true });
    garantir(22);
    cabecalho();
    linhas.forEach((linha, i) => {
      // A última linha vai junto com o total, para ele não ficar sozinho na página seguinte.
      if (garantir(rodape && i === linhas.length - 1 ? 20 : 10)) cabecalho();
      desenhar(linha);
    });
    if (rodape) desenhar(rodape, { negrito: true, faixa: true });
    y += 3;
  };
  const resumo = (pares) => tabela(
    [{ t: "Item", w: LARGURA - 45 }, { t: "Valor", w: 45, dir: true }], pares);

  // Abertura
  paragrafo(`Shinatal ${ano}: relatório para a contabilidade`, { tamanho: 16, estilo: "bold", cor: COR.titulo, depois: 1 });
  paragrafo(`Gerado em ${new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })} por ${geradoPor}. Documento confidencial: contém valores individuais.`, { tamanho: 8.5, cor: COR.suave });
  const previstos = rel.subfundo.previsto;
  paragrafo(previstos > 0
    ? `ATENÇÃO: valores estimados. Há ${reais(previstos)} em bônus ainda previstos (sem confirmação), marcados com * na tabela.`
    : "Os valores são os calculados na data de geração e podem mudar até o fechamento do exercício.", { estilo: "bold" });

  titulo("1. Fundo geral");
  resumo([
    ["Arrecadado com contratos", reais(rel.fundo.arrecadado)],
    ["Descontos e estornos de contratos", reais(rel.fundo.estornos)],
    ["Saldo do fundo", reais(rel.fundo.saldo)],
    ["Soma das cotas finais (antes dos bônus)", reais(rel.totais.final)],
    ["Contratos ativos / encerrados", `${rel.fundo.ativos} / ${rel.fundo.encerrados}`]
  ]);

  titulo("2. Subfundo (punições e bônus)");
  paragrafo("O valor descontado por punição não volta aos demais colaboradores: vai para o subfundo, que paga os bônus. O que faltar é completado pela empresa; a sobra permanece no subfundo.");
  const s = rel.subfundo;
  resumo([
    ["Recolhido com punições", reais(s.recolhido)],
    ["Bônus previstos (a confirmar)", reais(s.previsto)],
    ["Bônus confirmados (a pagar)", reais(s.confirmado)],
    ["Bônus já pagos", reais(s.pago)],
    ["Saldo do subfundo", reais(s.saldo)],
    ["Falta para cobrir os bônus pendentes (aporte da empresa)", reais(s.falta)],
    ["Sobra depois dos bônus pendentes", reais(s.sobra)],
    ["Pago além do recolhido (já aportado)", reais(s.aporte)]
  ]);

  titulo("3. Valores por colaborador");
  tabela(
    [{ t: "Colaborador", w: 54 }, { t: "Cota base", w: 24, dir: true }, { t: "Descontos", w: 24, dir: true }, { t: "Cota final", w: 24, dir: true }, { t: "Bônus", w: 22, dir: true }, { t: "Total", w: 26, dir: true }],
    rel.participantes.map((p) => [
      p.elegivel ? p.nome : `${p.nome} (inelegível)`, reais(p.base), p.descontos ? `-${reais(p.descontos)}` : reais(0),
      reais(p.final), `${reais(p.totalBonus)}${p.temPrevisto ? "*" : ""}`, reais(p.total)
    ]),
    ["Total", reais(rel.totais.base), `-${reais(rel.totais.descontos)}`, reais(rel.totais.final), reais(rel.totais.bonus), reais(rel.totais.total)]
  );

  titulo("4. Punições e bônus explicados");
  const percentuais = rel.percentuais || {};
  const regras = [["Boa conduta (sem punição)", percentuais.semPunicao], ["Avaliação Excelente", percentuais.excelente], ["Avaliação Bom", percentuais.bom], ["Avaliação Regular", percentuais.regular], ["Avaliação Insatisfatório", percentuais.insatisfatorio]]
    .map(([nome, v]) => `${nome}: ${v > 0 ? pct(v) : "sem bônus"}`).join("; ");
  paragrafo(`Percentuais de bônus sobre a cota base: ${regras}. Todos os descontos incidem sobre a cota base, somados, sem juros sobre juros.`);
  const comDetalhe = rel.participantes.filter((p) => p.punicoes.length || p.bonus.length || !p.elegivel);
  if (!comDetalhe.length) paragrafo("Nenhuma punição ou bônus no período.", { cor: COR.suave });
  for (const p of comDetalhe) {
    garantir(16);
    paragrafo(`${p.nome}${p.cargo ? `, ${p.cargo}` : ""}`, { estilo: "bold", cor: COR.titulo, depois: 0.5 });
    paragrafo(`Cota base ${reais(p.base)}`, { recuo: 4, depois: 0.3 });
    if (!p.elegivel) paragrafo("Inelegível: a cota inteira vai para o subfundo.", { recuo: 4, depois: 0.3 });
    for (const x of p.punicoes) {
      const quando = x.datas.length ? ` em ${x.datas.map(dataBR).join(", ")}` : "";
      paragrafo(`Punição: ${x.rotulo} (${pct(x.percentual * 100)})${quando}: ${x.aplicada ? `-${reais(x.valor)}` : "não aplicada (limite de dois redutores)"}`, { recuo: 4, depois: 0.3 });
    }
    for (const b of p.bonus) {
      const conceito = b.conceito ? `, conceito ${CONCEITO[b.conceito] || b.conceito}` : "";
      paragrafo(`${TIPO_BONUS[b.tipo] || "Bônus"}${conceito}: ${pct(b.percentual)} da cota base, ${b.status}: +${reais(b.valor)}`, { recuo: 4, depois: 0.3 });
    }
    paragrafo(`Cota final ${reais(p.final)} + bônus ${reais(p.totalBonus)} = ${reais(p.total)}`, { recuo: 4, estilo: "bold", depois: 2.5 });
  }

  titulo("5. Punições e desligamentos em ordem de data");
  if (!rel.eventos.length) paragrafo("Nenhum registro.", { cor: COR.suave });
  else tabela(
    [{ t: "Data", w: 24 }, { t: "Colaborador", w: 55 }, { t: "Motivo", w: 69 }, { t: "Valor", w: 26, dir: true }],
    rel.eventos.map((e) => [dataBR(e.data), e.nome, e.rotulo, reais(e.valor)])
  );

  if (rel.foraDoRateio.length) {
    titulo("6. Fora do rateio");
    tabela([{ t: "Pessoa", w: 70 }, { t: "Motivo", w: LARGURA - 70 }], rel.foraDoRateio.map((p) => [p.nome, p.motivo]));
  }

  const total = pdf.getNumberOfPages();
  for (let n = 1; n <= total; n++) {
    pdf.setPage(n);
    fonte(8, "normal", COR.suave);
    pdf.text(`Página ${n} de ${total}`, 210 - MARGEM.x, 267, { align: "right" });
  }
  return pdf.output("blob");
}
