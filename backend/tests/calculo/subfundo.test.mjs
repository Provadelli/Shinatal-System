// Subfundo das punições (decisão da direção, 12/2026). Tudo em centavos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularDistribuicaoFundo } from "../../../frontend/js/calculo-shinatal.js";
import {
  calcularPunicoesSubfundo, calcularBonusSubfundo, planejarPunicoes, planejarBonus, calcularTotaisSubfundo,
  divergenciaBonus, aplicarAcaoBonus, acoesPermitidas, validarPercentuais, aplicarPercentual, lerValorEmReais, idBonus
} from "../../../frontend/js/subfundo-calculo.js";

const ANO = 2026;
const pessoa = (uid, extra = {}) => ({ uid, role: "colaborador", status: "ativo", dataAdmissao: "2020-01-01", cargaHoraria: 8, ...extra });
const vazio = () => ({ faltas: [], atrasos: [], advertencias: [], avaliacoes: [] });
const P = { semPunicao: 3, excelente: 5, bom: 2, regular: null, insatisfatorio: null };
const tres = [pessoa("ana"), pessoa("bruno"), pessoa("carla")];

function cenario(mapa = {}, usuarios = tres, saldo = 3000) {
  const d = calcularDistribuicaoFundo(usuarios, mapa, saldo, ANO);
  const punicoes = Object.values(calcularPunicoesSubfundo(d, mapa, ANO)).map((p) => ({ ...p, status: "ativo" }));
  const bonus = Object.values(calcularBonusSubfundo(d, ANO, P)).map((b) => ({ ...b, status: "previsto" }));
  return { d, punicoes, bonus, totais: calcularTotaisSubfundo(punicoes, bonus) };
}

test("sem punições: subfundo zerado e a empresa completa todos os bônus", () => {
  const { totais, bonus } = cenario();
  assert.equal(totais.recolhido, 0);
  assert.equal(bonus.length, 3);
  assert.equal(totais.pendente, 3 * 3000);
  assert.equal(totais.falta, 9000);
  assert.equal(totais.sobra, 0);
});

test("exemplo do plano: uma falta paga parte dos bônus, a empresa completa o resto", () => {
  const { totais, bonus } = cenario({ bruno: { ...vazio(), faltas: [{ data: "2026-03-10", justificada: false }] } });
  assert.equal(totais.recolhido, 3333);
  assert.deepEqual(bonus.map((b) => b.uid).sort(), ["ana", "carla"]);
  assert.equal(totais.pendente, 6000);
  assert.equal(totais.falta, 6000 - 3333);
});

test("subfundo com sobra: a sobra fica no subfundo", () => {
  const mapa = { bruno: { ...vazio(), advertencias: [{ tipo: "suspensao3", data: "2026-04-01" }] } };
  const { totais } = cenario(mapa);
  assert.equal(totais.recolhido, 100000);
  assert.equal(totais.sobra, 100000 - 6000);
  assert.equal(totais.falta, 0);
});

test("desligado: a cota inteira vai para o subfundo e ele não tem bônus", () => {
  const us = [...tres, pessoa("davi", { status: "demitido", dataDesligamento: "2026-08-31" })];
  const { punicoes, bonus } = cenario({}, us, 4000);
  assert.deepEqual(punicoes.map((p) => [p.uid, p.tipo, p.valorCentavos]), [["davi", "desligamento", 100000]]);
  assert.ok(!bonus.some((b) => b.uid === "davi"));
});

test("bônus por avaliação usa o percentual do conceito; conceito sem percentual não gera bônus", () => {
  const mapa = { ana: { ...vazio(), avaliacoes: [{ ano: ANO, conceito: "excelente", validadoRH: true }] },
    carla: { ...vazio(), avaliacoes: [{ ano: ANO, conceito: "regular", validadoRH: true }] } };
  const { bonus } = cenario(mapa);
  const av = bonus.filter((b) => b.tipo === "avaliacao");
  assert.deepEqual(av.map((b) => [b.uid, b.valorCentavos]), [["ana", 5000]]);
  assert.ok(!bonus.some((b) => b.uid === "carla" && b.tipo === "excelencia"), "avaliação negativa tira os 3%");
});

test("punido perde o bônus de boa conduta, mas a avaliação segue normal", () => {
  const mapa = { ana: { ...vazio(), avaliacoes: [{ ano: ANO, conceito: "excelente", validadoRH: true }],
    faltas: [{ data: "2026-12-10", justificada: false }] } };
  const { bonus } = cenario(mapa);
  assert.ok(!bonus.some((b) => b.uid === "ana" && b.tipo === "excelencia"), "falta antes do fechamento tira o bônus de boa conduta");
  const av = bonus.find((b) => b.uid === "ana" && b.tipo === "avaliacao");
  assert.ok(av, "a avaliação paga mesmo com punição no ano");
  assert.equal(av.valorCentavos, 5000);
});

test("punição depois da confirmação derruba o bônus; o pago fica e gera aviso", () => {
  const id = idBonus(ANO, "ana", "excelencia");
  const base = { ano: ANO, uid: "ana", tipo: "excelencia", conceito: null, baseCentavos: 100000, percentual: 3, valorCentavos: 3000, versao: 2 };
  const [op] = planejarBonus({ [id]: { ...base, status: "confirmado" } }, {});
  assert.equal(op.dados.status, "cancelado");
  assert.equal(op.dados.cancelamento, "automatico");
  assert.equal(op.versao, 3);
  assert.deepEqual(planejarBonus({ [id]: { ...base, status: "pago" } }, {}), []);
  assert.deepEqual(divergenciaBonus({ ...base, status: "pago" }, null), { motivo: "nao_previsto", valorCalculado: null });
});

test("punição apagada por engano: o bônus cancelado automaticamente volta a previsto", () => {
  const id = idBonus(ANO, "ana", "excelencia");
  const calc = { ano: ANO, uid: "ana", tipo: "excelencia", conceito: null, baseCentavos: 100000, percentual: 3, valorCentavos: 3000 };
  const [op] = planejarBonus({ [id]: { ...calc, status: "cancelado", cancelamento: "automatico", versao: 3 } }, { [id]: calc });
  assert.equal(op.dados.status, "previsto");
});

test("punição apagada vira versão cancelada, sem apagar o histórico", () => {
  const g = { "x": { ano: ANO, uid: "bruno", tipo: "faltas", data: "2026-03-10", motivo: "1 falta", valorCentavos: 3333, status: "ativo", versao: 1 } };
  const [op] = planejarPunicoes(g, {});
  assert.equal(op.versao, 2);
  assert.equal(op.dados.status, "cancelado");
});

test("pago além do recolhido aparece como aporte da empresa", () => {
  const t = calcularTotaisSubfundo([{ status: "ativo", valorCentavos: 1000 }], [{ status: "pago", valorCentavos: 3000 }]);
  assert.deepEqual([t.saldo, t.aporte, t.falta], [0, 2000, 0]);
});

test("ações: Administrador não mexe no próprio bônus; justificativa obrigatória ao cancelar", () => {
  const r = { uid: "adm", status: "previsto", valorCentavos: 3000 };
  assert.deepEqual(acoesPermitidas(r, "admin", "adm"), []);
  assert.deepEqual(acoesPermitidas(r, "presidente", "pres"), ["confirmar", "corrigir", "cancelar"]);
  assert.deepEqual(acoesPermitidas(r, "rh", "x"), []);
  assert.deepEqual(acoesPermitidas({ ...r, status: "cancelado", cancelamento: "automatico" }, "presidente", "pres"), []);
  assert.deepEqual(acoesPermitidas({ ...r, status: "cancelado", cancelamento: "manual" }, "presidente", "pres"), ["reabrir"]);
  assert.equal(aplicarAcaoBonus(r, "cancelar", { justificativa: "" }).ok, false);
  assert.equal(aplicarAcaoBonus(r, "confirmar").dados.status, "confirmado");
});

test("percentuais e valores digitados", () => {
  assert.deepEqual(validarPercentuais({ semPunicao: "3", excelente: "2,5", bom: "" }), { ok: true, percentuais: { semPunicao: 3, excelente: 2.5, bom: null, regular: null, insatisfatorio: null } });
  assert.equal(validarPercentuais({ semPunicao: "101" }).ok, false);
  assert.equal(aplicarPercentual(33333, 3), 1000);
  assert.equal(lerValorEmReais("R$ 1.234,56"), 123456);
  assert.equal(lerValorEmReais("abc"), null);
});
