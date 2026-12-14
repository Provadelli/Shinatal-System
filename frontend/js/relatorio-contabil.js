// Shinatal — dados do relatório para a contabilidade. Puro (sem Firebase nem DOM), com os valores
// somados em centavos inteiros; o desenho do PDF fica em relatorio-contabil-pdf.js.
import { calcularTotaisSubfundo, somarBonusPorUid } from "./subfundo-calculo.js?v=2026-12-09a";

const CONCEITO = { regular: "Regular", insatisfatorio: "Insatisfatório" };
const centavos = (v) => Math.round((v || 0) * 100);

/** A avaliação diz o conceito que gerou o desconto. */
const rotular = (rotulo, tipo, r) =>
  tipo === "avaliacao" && CONCEITO[r?.avaliacao?.conceito] ? `${rotulo}, conceito ${CONCEITO[r.avaliacao.conceito]}` : rotulo;

/**
 * @param {{usuarios:object[], distribuicao:object, fundo:object, subfundo:{punicoes:object, bonus:object, percentuais:object}}} entrada
 * @returns {{participantes:object[], foraDoRateio:object[], totais:object, subfundo:object, eventos:object[], fundo:object, percentuais:object}}
 *   Todos os valores em dinheiro estão em CENTAVOS.
 */
export function montarRelatorioContabil({ usuarios, distribuicao, fundo, subfundo }) {
  const bonusPorUid = somarBonusPorUid(Object.values(subfundo.bonus));
  const nomes = new Map(usuarios.map((u) => [u.uid, u.nome || u.email || "Não informado"]));
  const participantes = [];
  const foraDoRateio = [];

  for (const u of usuarios) {
    const r = distribuicao.porUid[u.uid];
    const nome = nomes.get(u.uid);
    const base = centavos(r?.cotaBase);
    if (!r || (!r.elegivel && !base)) {
      foraDoRateio.push({ uid: u.uid, nome, cargo: u.cargo || "", motivo: r?.motivoInelegibilidade || "Não participa do rateio" });
      continue;
    }
    const punicoes = (r.punicoes || []).map((p) => ({
      rotulo: rotular(p.rotulo, p.tipo, r), percentual: p.percentual, aplicada: p.aplicada, valor: p.aplicada ? centavos(p.valor) : 0,
      datas: [...new Set((p.eventos || []).map((e) => e.data))]
    }));
    const bonus = r.elegivel ? (bonusPorUid[u.uid]?.itens || []) : [];
    const final = r.elegivel ? centavos(r.cotaFinal) : 0;
    const totalBonus = bonus.reduce((s, b) => s + b.valorCentavos, 0);
    participantes.push({
      uid: u.uid, nome, cargo: u.cargo || "", elegivel: r.elegivel, motivo: r.motivoInelegibilidade || "",
      base, punicoes, descontos: base - final, final,
      bonus: bonus.map((b) => ({ tipo: b.tipo, conceito: b.conceito, percentual: b.percentual, status: b.status, valor: b.valorCentavos })),
      totalBonus, temPrevisto: bonus.some((b) => b.status === "previsto"), total: final + totalBonus
    });
  }
  const porNome = (a, b) => a.nome.localeCompare(b.nome, "pt-BR");
  participantes.sort(porNome);
  foraDoRateio.sort(porNome);

  const soma = (campo) => participantes.reduce((s, p) => s + p[campo], 0);
  return {
    participantes, foraDoRateio,
    totais: { base: soma("base"), descontos: soma("descontos"), final: soma("final"), bonus: soma("totalBonus"), total: soma("total") },
    subfundo: calcularTotaisSubfundo(Object.values(subfundo.punicoes), Object.values(subfundo.bonus)),
    eventos: (distribuicao.eventos || []).map((e) => ({ data: e.data, nome: nomes.get(e.uid) || "Não informado", rotulo: rotular(e.rotulo, e.rotulo === "Avaliação de desempenho" ? "avaliacao" : "", distribuicao.porUid[e.uid]), valor: centavos(e.valor) })),
    fundo: {
      arrecadado: centavos(fundo.arrecadado), estornos: centavos(fundo.estornos), saldo: centavos(fundo.saldoDisponivel),
      ativos: fundo.totalContratosAtivos, encerrados: fundo.totalContratosEncerrados
    },
    percentuais: subfundo.percentuais
  };
}
