// Testes de regressão dos redutores (auditoria de 11/12/2026). Fixam as regras que ainda não tinham
// teste próprio. Decisão da direção (11/12/2026): todos os descontos incidem sobre a cota base, sem
// cascata; as faltas valem 1/30 da base cada e se somam aos percentuais, limitadas à base.
import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularDistribuicaoFundo, montarDemonstrativo } from "../../../frontend/js/calculo-shinatal.js";

const ANO = 2026;
const c = (v) => Math.round(v * 100);
const com = (extra = {}) => ({ faltas: [], atrasos: [], advertencias: [], avaliacoes: [], ...extra });
const faltas = (n, justificada = false) => Array.from({ length: n }, (_, i) => ({ data: `2026-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`, justificada }));
const adv = (tipo, data = "2026-05-01") => ({ tipo, data });
const pontos = (n) => Array.from({ length: n }, (_, i) => ({ mesAno: `2026-${String(i + 1).padStart(2, "0")}`, quantidadeAtrasos: 6 }));
const aval = (conceito, extra = {}) => [{ ano: ANO, conceito, validadoRH: true, data: "2026-12-01", ...extra }];

/** Uma pessoa sozinha no fundo: a base é o fundo inteiro, o que deixa as contas legíveis. */
function apurar(dados, fundo = 3000) {
  const pessoa = { uid: "a", role: "colaborador", status: "ativo", dataAdmissao: "2020-01-01", cargaHoraria: 8 };
  const r = calcularDistribuicaoFundo([pessoa], { a: com(dados) }, fundo, ANO).porUid.a;
  const d = montarDemonstrativo(r);
  const perdas = d.punicoes.reduce((s, p) => s + c(p.valor), 0);
  assert.equal(c(d.base) - perdas, c(r.cotaFinal), "base − punições = cota final");
  assert.ok(r.cotaFinal >= 0, "cota nunca negativa");
  return { r, d, base: c(d.base), final: c(r.cotaFinal), aplicadas: d.punicoes.filter((p) => p.aplicada !== false) };
}
const perto = (real, esperado, rotulo) => assert.ok(Math.abs(real - esperado) <= 1, `${rotulo}: ${real} ≠ ${esperado}`);

test("faltas e redutor somam sobre a cota base, sem cascata", () => {
  const { base, final } = apurar({ advertencias: [adv("verbal")], faltas: faltas(3) });
  perto(base - final, Math.round(base * (0.05 + 3 / 30)), "verbal 5% + 3 faltas = 15% da base");
});

test("três redutores percentuais: o do meio é descartado, as faltas continuam valendo", () => {
  const { base, final, d } = apurar({ atrasos: pontos(3), advertencias: [adv("escrita")], avaliacoes: aval("regular"), faltas: faltas(2) });
  const avaliacao = d.punicoes.find((p) => p.tipo === "avaliacao");
  assert.equal(avaliacao.aplicada, false, "avaliação (5%) fica entre 10% e 3% e sai");
  assert.equal(c(avaliacao.valor), 0);
  perto(base - final, Math.round(base * (0.10 + 0.03 + 2 / 30)), "10% + 3% + 2 faltas");
});

test("advertências: só a mais grave do ano conta; a do ano anterior é ignorada", () => {
  const { base, final } = apurar({ advertencias: [adv("verbal"), adv("escrita", "2026-07-01"), adv("suspensao2", "2025-11-01")] });
  perto(base - final, Math.round(base * 0.10), "só a escrita de 2026");
});

test("3ª suspensão: perda integral num único evento, sem outros redutores", () => {
  const { final, aplicadas } = apurar({ advertencias: [adv("suspensao3", "2026-06-10")], faltas: faltas(4), atrasos: pontos(2) });
  assert.equal(final, 0);
  assert.equal(aplicadas.length, 1);
  assert.equal(aplicadas[0].tipo, "perda_integral");
  assert.equal(aplicadas[0].eventos.length, 1);
});

test("atrasos: teto de 12% mesmo com mais pontos", () => {
  const { base, final } = apurar({ atrasos: pontos(12).map((m) => ({ ...m, quantidadeAtrasos: 30 })) });
  perto(base - final, Math.round(base * 0.12), "teto de 12%");
});

test("faltas justificadas não descontam", () => {
  const { base, final } = apurar({ faltas: faltas(5, true) });
  assert.equal(final, base);
});

test("31 faltas zeram a cota sem deixá-la negativa", () => {
  const { final } = apurar({ faltas: faltas(31) });
  assert.equal(final, 0);
});

test("descontos que passam de 100% da base param em zero", () => {
  const { base, final, aplicadas } = apurar({ advertencias: [adv("suspensao2")], atrasos: pontos(12), faltas: faltas(20) });
  assert.equal(final, 0);
  assert.equal(aplicadas.reduce((s, p) => s + c(p.valor), 0), base);
});

test("avaliação só conta validada pelo RH e do próprio ano", () => {
  for (const avaliacoes of [aval("insatisfatorio", { validadoRH: false }), aval("insatisfatorio", { ano: 2025 })]) {
    const { base, final } = apurar({ avaliacoes });
    assert.equal(final, base);
  }
  const { base, final } = apurar({ avaliacoes: aval("insatisfatorio") });
  perto(base - final, Math.round(base * 0.15), "insatisfatório −15%");
});

test("avaliação Excelente não aumenta a cota base", () => {
  const { base, final } = apurar({ avaliacoes: aval("excelente") });
  assert.equal(final, base);
});
