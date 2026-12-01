// Rateio do Fundo Shinatal: base sem punições, punição integral e redistribuição cronológica só a
// quem não tinha punição. A soma é o saldo menos a perda sem recebedor, em centavos (Seções 2, 6 e 16).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calcularDistribuicaoFundo, calcularCotaColaborador, montarAgregadosFundo, montarCotasPublicadas, arredondarCentavos,
  contarPontosAtraso, adicionarPontosSimulados, montarDemonstrativo
} from "../../../frontend/js/calculo-shinatal.js";

const ANO = 2026;
const pessoa = (uid, extra = {}) => ({ uid, role: "colaborador", status: "ativo", dataAdmissao: "2020-01-01", cargaHoraria: 8, ...extra });
const com = (extra = {}) => ({ faltas: [], atrasos: [], advertencias: [], avaliacoes: [], ...extra });
const c = (v) => Math.round(v * 100);
const adv = (tipo, data = "2026-05-01") => ({ tipo, data });
const meses = (n) => Array.from({ length: n }, (_, i) => ({ mesAno: `2026-${String(i + 1).padStart(2, "0")}`, quantidadeAtrasos: 6 }));
const atraso = (m, q = 6) => ({ mesAno: `2026-${m}`, quantidadeAtrasos: q });
const faltas = (n) => Array.from({ length: n }, (_, i) => ({ data: `2026-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + i % 28).padStart(2, "0")}`, justificada: false }));
const aval = (conceito, data = "2026-12-01") => [{ ano: ANO, conceito, validadoRH: true, data }];
const soma = (d) => Object.values(d.porUid).reduce((s, r) => s + c(r.cotaFinal), 0);
const confere = (r, rotulo) => {
  const d = montarDemonstrativo(r);
  const perdas = d.punicoes.reduce((s, p) => s + c(p.valor), 0);
  assert.equal(c(d.base) - perdas + c(d.recebido), c(r.cotaFinal), rotulo);
  assert.equal(perdas, d.punicoes.flatMap((p) => p.eventos).reduce((s, e) => s + e.centavos, 0), rotulo);
  assert.ok(d.punicoes.every((p) => p.valor >= 0) && r.cotaFinal >= 0, rotulo);
};

test("quadro de 01/12/2026: cada perda só para quem não tinha punição na data", () => {
  const us = [
    ["dayane"], ["erickson"], ["juliana"], ["marcelo"], ["guido"], ["david"],
    ["nathalia", { dataAdmissao: "2026-02-19" }], ["danilo", { cargaHoraria: 6 }],
    ["pedro", { dataAdmissao: "2026-07-01", cargaHoraria: 4 }], ["kleber", { dataAdmissao: "2026-08-03", cargaHoraria: 4 }],
    ["ana", { dataAdmissao: "2026-10-26", cargaHoraria: 6 }], ["pres", { role: "presidente" }]
  ].map(([u, x]) => pessoa(u, x));
  const mapa = {
    david: com({ advertencias: [adv("verbal", "2026-09-16")] }),
    guido: com({ atrasos: [atraso("10", 11)] }), nathalia: com({ atrasos: [atraso("10")] })
  };
  const d = calcularDistribuicaoFundo(us, mapa, 11650, ANO);
  const esperado = { dayane: 1441.39, guido: 1422.21, david: 1355.2, nathalia: 1185.18, danilo: 1081.04, pedro: 360.34, kleber: 300.29, ana: 180.18, pres: 0 };
  for (const [u, v] of Object.entries(esperado)) assert.ok(Math.abs(d.porUid[u].cotaFinal - v) <= 0.011, `${u}: ${d.porUid[u].cotaFinal}`);
  assert.equal(d.totalDistribuido, 11650);
  assert.ok(Math.abs(d.totalPerdido - 97.49) <= 0.011);
  assert.deepEqual(d.eventos.map((e) => [e.uid, e.data]), [["david", "2026-09-16"], ["guido", "2026-10-31"], ["nathalia", "2026-10-31"]]);
});

test("a data decide: punido antes ou no mesmo dia não recebe; punido depois mantém o que recebeu", () => {
  const us = ["a", "b", "x"].map((u) => pessoa(u));
  const recebidoDeA = (dataB) => {
    const d = calcularDistribuicaoFundo(us, { a: com({ advertencias: [adv("suspensao3", "2026-06-10")] }), b: com({ advertencias: [adv("verbal", dataB)] }) }, 30000, ANO);
    assert.equal(d.porUid.a.cotaFinal, 0);
    return d.porUid.b.recebido; // da perda de A apenas (a própria nunca volta)
  };
  assert.equal(recebidoDeA("2026-06-11"), 5000);
  assert.equal(recebidoDeA("2026-06-09"), 0);
  assert.equal(recebidoDeA("2026-06-10"), 0); // empate
});

test("sem punições: divisão simples pelo peso", () => {
  const d = calcularDistribuicaoFundo([pessoa("a"), pessoa("b"), pessoa("c", { cargaHoraria: 4 })], {}, 1000, ANO);
  assert.deepEqual(["a", "b", "c"].map((u) => d.porUid[u].cotaFinal), [400, 400, 200]);
});

test("cada punição desconta o percentual exato da base, e o outro recebe", () => {
  const casos = [
    [{ advertencias: [adv("verbal")] }, 950], [{ advertencias: [adv("escrita")] }, 900],
    [{ advertencias: [adv("suspensao1")] }, 750], [{ advertencias: [adv("suspensao2")] }, 500],
    [{ advertencias: [adv("suspensao3")] }, 0], [{ atrasos: meses(1) }, 990], [{ atrasos: meses(12) }, 880],
    [{ faltas: faltas(1) }, 966.67], [{ faltas: faltas(30) }, 0], [{ faltas: faltas(40) }, 0],
    [{ avaliacoes: aval("regular") }, 950], [{ avaliacoes: aval("insatisfatorio") }, 850],
    [{ atrasos: meses(1), avaliacoes: aval("excelente") }, 990]
  ];
  for (const [dados, esperado] of casos) {
    const d = calcularDistribuicaoFundo([pessoa("a"), pessoa("b")], { a: com(dados) }, 2000, ANO);
    assert.equal(d.porUid.a.cotaFinal, esperado, JSON.stringify(dados).slice(0, 70));
    assert.equal(d.porUid.a.bonusExcelencia, 0);
    assert.equal(c(d.porUid.b.cotaFinal), 200000 - c(esperado));
    confere(d.porUid.a);
  }
});

test("Seção 16: com três redutores aplica o maior e o menor", () => {
  const dados = com({ advertencias: [adv("escrita")], atrasos: meses(1), avaliacoes: aval("regular") });
  const r = calcularDistribuicaoFundo([pessoa("a"), pessoa("b")], { a: dados }, 2000, ANO).porUid.a;
  assert.deepEqual(r.punicoes.map((p) => [p.tipo, p.valor, p.aplicada]), [["disciplina", 100, true], ["avaliacao", 0, false], ["atraso", 10, true]]);
});

test("faltas em dias diferentes viram eventos diferentes; a punição posterior não mexe nos anteriores", () => {
  const us = ["a", "b", "x"].map((u) => pessoa(u));
  const a = com({ faltas: [{ data: "2026-02-01", justificada: false }, { data: "2026-08-01", justificada: false }] });
  const d = calcularDistribuicaoFundo(us, { a, b: com({ advertencias: [adv("verbal", "2026-05-01")] }) }, 30000, ANO);
  assert.deepEqual(d.eventos.map((e) => e.data), ["2026-02-01", "2026-05-01", "2026-08-01"]);
  // b: metade da 1ª falta, nada da 2ª; a não recebe da perda de b.
  const parte = 10000 / 30;
  assert.ok(Math.abs(d.porUid.b.recebido - parte / 2) < 0.02);
  assert.equal(d.porUid.a.recebido, 0);
});

test("Excelente pesa +2% no recebido, mas não traz o punido de volta", () => {
  const us = ["a", "b", "x"].map((u) => pessoa(u));
  const recebidoDeB = (atrasos) => calcularDistribuicaoFundo(us, { a: com({ advertencias: [adv("escrita", "2026-06-01")] }), b: com({ atrasos, avaliacoes: aval("excelente") }) }, 30000, ANO).porUid.b.recebido;
  assert.equal(recebidoDeB([]), arredondarCentavos(1000 * 1.05 / 2.08));
  assert.equal(recebidoDeB([atraso("01")]), 0);
});

test("todos punidos: a última perda fica no fundo", () => {
  const mapa = { a: com({ advertencias: [adv("verbal")] }), b: com({ atrasos: meses(1) }) };
  const dois = calcularDistribuicaoFundo([pessoa("a"), pessoa("b")], mapa, 2000, ANO);
  // b (31/01) perde 10 para a; a (01/05) perde 50 sem ninguém para receber.
  assert.deepEqual([dois.porUid.a.cotaFinal, dois.porUid.b.cotaFinal, dois.totalPerdido, dois.totalRedistribuido], [960, 990, 60, 10]);
  assert.deepEqual(dois.eventos.map((e) => e.redistribuido), [true, false]);
  const so = calcularDistribuicaoFundo([pessoa("a")], mapa, 1000, ANO);
  assert.deepEqual([so.porUid.a.cotaFinal, so.totalPerdido, so.totalRedistribuido, so.eventos[0].redistribuido], [950, 50, 0, false]);
});

test("inelegível, Presidente e perda integral não recebem", () => {
  const us = [pessoa("a"), pessoa("pres", { role: "presidente" }), pessoa("dem", { status: "demitido" }), pessoa("susp")];
  const d = calcularDistribuicaoFundo(us, { susp: com({ advertencias: [adv("suspensao3")] }), a: com({ advertencias: [adv("verbal")] }) }, 500, ANO);
  assert.deepEqual(["pres", "dem", "susp"].map((u) => d.porUid[u].cotaFinal), [0, 0, 0]);
  assert.equal(d.porUid.a.cotaFinal, 237.5); // mesmo dia: a não recebe de susp
});

test("a ordem da lista não muda o resultado", () => {
  const us = ["a", "b", "x"].map((u) => pessoa(u));
  const mapa = { a: com({ atrasos: meses(1) }) };
  const ida = calcularDistribuicaoFundo(us, mapa, 100, ANO).porUid;
  const volta = calcularDistribuicaoFundo([...us].reverse(), mapa, 100, ANO).porUid;
  for (const u of ["a", "b", "x"]) assert.equal(ida[u].cotaFinal, volta[u].cotaFinal);
});

test("mil cenários: soma = saldo − perda sem recebedor, demonstrativo fecha e a tela individual é idêntica", () => {
  let semente = 7;
  const al = (n) => { semente = (semente * 1103515245 + 12345) % 2147483648; return Math.floor((semente / 2147483648) * n); };
  for (let i = 0; i < 1000; i++) {
    const us = Array.from({ length: 3 + al(15) }, (_, j) => pessoa("u" + j, { cargaHoraria: [4, 6, 8][al(3)], dataAdmissao: `2026-${String(1 + al(12)).padStart(2, "0")}-10` }));
    const mapa = {};
    us.slice(2).forEach((u) => {
      mapa[u.uid] = com({
        faltas: al(3) ? [] : faltas(al(35)), atrasos: al(3) ? [] : meses(al(13)),
        advertencias: al(4) ? [] : [adv(["verbal", "escrita", "suspensao1", "suspensao2", "suspensao3"][al(5)], `2026-0${1 + al(9)}-15`)],
        avaliacoes: al(2) ? [] : aval(["excelente", "bom", "regular", "insatisfatorio"][al(4)])
      });
    });
    const saldo = i < 50 ? (1 + i) / 100 : (1 + al(4000000)) / 100;
    const d = calcularDistribuicaoFundo(us, mapa, saldo, ANO);
    assert.equal(soma(d), c(saldo) - c(d.totalPerdido) + c(d.totalRedistribuido), `cenário ${i}`);
    const cotas = montarCotasPublicadas(d, ANO);
    for (const u of us) {
      const r = d.porUid[u.uid];
      if (r.cotaBase > 0) confere(r, `cenário ${i} ${u.uid}`);
      const publicada = cotas[`${ANO}_${u.uid}`];
      assert.equal(calcularCotaColaborador(u, mapa[u.uid] || com(), saldo, d.somaPesos, ANO, publicada).cotaFinal, r.cotaFinal);
    }
  }
});

test("documento publicado só tem números da própria pessoa", () => {
  const { fundo, cotas } = montarAgregadosFundo([], [pessoa("a")], ANO, "2026-11-27", {});
  assert.equal(fundo.somaPesosAjustados, undefined);
  assert.deepEqual(Object.keys(cotas["2026_a"]).sort(), ["ano", "base", "final", "perdas", "recebido", "uid"]);
  assert.equal(montarAgregadosFundo([], [pessoa("a")], ANO, "2026-11-27").cotas, null);
});

test("Seção 8.2: mês com 6 ou mais atrasos vale 1 ponto, qualquer que seja o excedente", () => {
  const pontos = (a) => contarPontosAtraso(a, ANO).pontos;
  for (const [q, p] of [[5, 0], [6, 1], [18, 1], [31, 1]]) assert.equal(pontos([atraso("03", q)]), p);
  assert.equal(pontos([atraso("03", 3), atraso("03", 3)]), 1);
  assert.equal(pontos(meses(12)), 12);
});

test("simulador: cada ponto extra entra num mês ainda sem ponto, até 12", () => {
  const janeiro = meses(1);
  assert.equal(contarPontosAtraso(adicionarPontosSimulados(janeiro, 1, ANO), ANO).pontos, 2);
  assert.equal(contarPontosAtraso(adicionarPontosSimulados(janeiro, 99, ANO), ANO).pontos, 12);
  assert.equal(janeiro.length, 1);
});

test("arredondarCentavos não erra em valores como 1,005", () => {
  assert.equal(arredondarCentavos(1.005), 1.01);
  assert.equal(arredondarCentavos(2.675), 2.68);
});
