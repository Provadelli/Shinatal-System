import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularDistribuicaoFundo } from "../../../frontend/js/calculo-shinatal.js";
import { somarBonusPorUid, calcularBonusSubfundo, projetarSubfundo } from "../../../frontend/js/subfundo-calculo.js";
import { montarRelatorioContabil } from "../../../frontend/js/relatorio-contabil.js";

const ANO = 2026;
const pessoa = (uid, extra = {}) => ({ uid, nome: uid.toUpperCase(), role: "colaborador", status: "ativo", cargaHoraria: 8, dataAdmissao: "2025-01-01", ...extra });

test("somarBonusPorUid ignora cancelado e respeita os status pedidos", () => {
  const lista = [
    { uid: "a", status: "previsto", valorCentavos: 100 }, { uid: "a", status: "confirmado", valorCentavos: 200 },
    { uid: "a", status: "pago", valorCentavos: 300 }, { uid: "a", status: "cancelado", valorCentavos: 999 }
  ];
  assert.equal(somarBonusPorUid(lista).a.totalCentavos, 600);
  assert.equal(somarBonusPorUid(lista, ["confirmado", "pago", "cancelado"]).a.totalCentavos, 500);
});

test("relatório fecha as contas: base - descontos = final, final + bônus = total", () => {
  const usuarios = [pessoa("ana"), pessoa("bia"), pessoa("pres", { role: "presidente" })];
  const vazio = { faltas: [], atrasos: [], advertencias: [], avaliacoes: [] };
  const mapa = { ana: vazio, bia: { ...vazio, faltas: [{ data: "2026-03-02", justificada: false }] }, pres: vazio };
  const distribuicao = calcularDistribuicaoFundo(usuarios, mapa, 10000, ANO);
  const bonus = Object.fromEntries(Object.entries(calcularBonusSubfundo(distribuicao, ANO)).map(([id, b]) => [id, { ...b, status: "previsto" }]));
  const rel = montarRelatorioContabil({ usuarios, distribuicao, fundo: { saldoDisponivel: 10000 }, subfundo: { punicoes: {}, bonus, percentuais: {} } });

  assert.deepEqual(rel.participantes.map((p) => p.uid), ["ana", "bia"]);
  assert.deepEqual(rel.foraDoRateio.map((p) => p.uid), ["pres"]);
  for (const p of rel.participantes) {
    assert.equal(p.base - p.descontos, p.final);
    assert.equal(p.final + p.totalBonus, p.total);
  }
  const [ana, bia] = rel.participantes;
  assert.ok(ana.totalBonus > 0 && ana.temPrevisto);
  assert.equal(bia.totalBonus, 0);
  assert.ok(bia.descontos > 0);
  assert.equal(rel.totais.total, ana.total + bia.total);
});

test("projetarSubfundo calcula o que a sincronização gravaria, sem mexer no que foi confirmado", () => {
  const calc = { uid: "a", tipo: "excelencia", baseCentavos: 2000, percentual: 3, valorCentavos: 60, ano: ANO, conceito: null };
  const confirmado = { ...calc, uid: "b", valorCentavos: 10, status: "confirmado", versao: 2 };
  const gravado = { punicoes: {}, bonus: { b: confirmado }, percentuais: {} };
  const saida = projetarSubfundo(gravado, {}, { a: calc, b: { ...confirmado, valorCentavos: 99 } });
  assert.equal(saida.bonus.a.status, "previsto");
  assert.equal(saida.bonus.b.valorCentavos, 10);
  assert.deepEqual(Object.keys(gravado.bonus), ["b"]);
});
