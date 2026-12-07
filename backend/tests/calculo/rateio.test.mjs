// Rateio do Fundo Shinatal (regra de 12/2026): base sem punições pelo peso, punição integral sobre a
// base e SEM redistribuição. O valor perdido vai para o subfundo (subfundo.test.mjs). Em centavos.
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
  assert.equal(c(d.base) - perdas, c(r.cotaFinal), rotulo);
  assert.equal(perdas, d.punicoes.flatMap((p) => p.eventos).reduce((s, e) => s + e.centavos, 0), rotulo);
  assert.ok(d.punicoes.every((p) => p.valor >= 0) && r.cotaFinal >= 0, rotulo);
  assert.equal(r.recebido, 0, rotulo);
};

test("quadro fictício de 12/2026: cada um perde só o próprio desconto e ninguém recebe", () => {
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
  for (const r of Object.values(d.porUid)) assert.equal(c(r.cotaFinal), c(r.cotaBase) - c(r.totalPerdas));
  assert.equal(d.porUid.dayane.cotaFinal, d.porUid.dayane.cotaBase);
  assert.equal(d.porUid.david.cotaFinal, arredondarCentavos(d.porUid.david.cotaBase * 0.95));
  assert.equal(d.porUid.pres.cotaFinal, 0);
  assert.ok(Math.abs(d.totalPerdido - 97.49) <= 0.011, String(d.totalPerdido));
  assert.equal(c(d.totalDistribuido), c(11650) - c(d.totalPerdido));
  assert.deepEqual(d.eventos.map((e) => [e.uid, e.data]), [["david", "2026-09-16"], ["guido", "2026-10-31"], ["nathalia", "2026-10-31"]]);
  assert.ok(d.eventos.every((e) => !("redistribuido" in e)));
});

test("a punição de um não muda a cota de mais ninguém", () => {
  const us = ["a", "b", "x"].map((u) => pessoa(u));
  const sem = calcularDistribuicaoFundo(us, {}, 30000, ANO);
  const comPunicao = calcularDistribuicaoFundo(us, { a: com({ advertencias: [adv("suspensao3", "2026-06-10")] }) }, 30000, ANO);
  assert.equal(comPunicao.porUid.a.cotaFinal, 0);
  for (const u of ["b", "x"]) assert.equal(comPunicao.porUid[u].cotaFinal, sem.porUid[u].cotaFinal);
  assert.equal(comPunicao.totalPerdido, 10000);
  assert.equal(comPunicao.totalDistribuido, 20000);
});

test("sem punições: divisão simples pelo peso", () => {
  const d = calcularDistribuicaoFundo([pessoa("a"), pessoa("b"), pessoa("c", { cargaHoraria: 4 })], {}, 1000, ANO);
  assert.deepEqual(["a", "b", "c"].map((u) => d.porUid[u].cotaFinal), [400, 400, 200]);
  assert.equal(d.totalPerdido, 0);
  assert.deepEqual(d.eventos, []);
});

test("cada punição desconta o percentual exato da base, e o outro fica com a própria base", () => {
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
    assert.equal(d.porUid.b.cotaFinal, 1000);
    assert.equal(c(d.totalPerdido), 100000 - c(esperado));
    confere(d.porUid.a);
  }
});

test("Seção 16: com três redutores aplica o maior e o menor", () => {
  const dados = com({ advertencias: [adv("escrita")], atrasos: meses(1), avaliacoes: aval("regular") });
  const r = calcularDistribuicaoFundo([pessoa("a"), pessoa("b")], { a: dados }, 2000, ANO).porUid.a;
  assert.deepEqual(r.punicoes.map((p) => [p.tipo, p.valor, p.aplicada]), [["disciplina", 100, true], ["avaliacao", 0, false], ["atraso", 10, true]]);
});

test("faltas em dias diferentes viram eventos diferentes", () => {
  const a = com({ faltas: [{ data: "2026-02-01", justificada: false }, { data: "2026-08-01", justificada: false }] });
  const d = calcularDistribuicaoFundo(["a", "b", "x"].map((u) => pessoa(u)), { a }, 30000, ANO);
  assert.deepEqual(d.eventos.map((e) => [e.data, e.valor]), [["2026-02-01", 333.33], ["2026-08-01", 333.34]]);
});

test("bônus de 3% sem punição fica só como direito (pago pelo subfundo), sem mexer na cota", () => {
  const d = calcularDistribuicaoFundo([pessoa("a"), pessoa("b")], { b: com({ advertencias: [adv("verbal")] }) }, 2000, ANO);
  assert.equal(d.porUid.a.bonusExcelencia, 0.03);
  assert.equal(d.porUid.a.cotaFinal, 1000);
  assert.equal(d.porUid.b.bonusExcelencia, 0);
  const negativa = calcularDistribuicaoFundo([pessoa("a")], { a: com({ avaliacoes: aval("regular") }) }, 1000, ANO);
  assert.equal(negativa.porUid.a.bonusExcelencia, 0);
});

test("Presidente não participa; desligado no ano entra no rateio e perde tudo para o subfundo (12/2026)", () => {
  const us = [pessoa("a"), pessoa("pres", { role: "presidente" }), pessoa("dem", { status: "demitido", dataDesligamento: "2026-06-30" })];
  const d = calcularDistribuicaoFundo(us, { dem: com({ advertencias: [adv("verbal")] }) }, 500, ANO);
  assert.equal(d.porUid.pres.cotaFinal, 0);
  assert.equal(d.porUid.dem.cotaFinal, 0);
  assert.equal(d.porUid.a.cotaFinal, 250, "a parte do desligado não vai para o colega");
  assert.equal(d.totalPerdido, 250);
  assert.deepEqual(d.eventos.map((e) => [e.uid, e.tipo, e.data, e.valor]), [["dem", "desligamento", "2026-06-30", 250]]);
});

test("desligado em ano anterior não participa", () => {
  const d = calcularDistribuicaoFundo([pessoa("a"), pessoa("velho", { status: "demitido", dataDesligamento: "2025-03-01" })], {}, 500, ANO);
  assert.equal(d.porUid.a.cotaFinal, 500);
  assert.equal(d.totalPerdido, 0);
});

test("fechamento geral em 15/12: lançamento posterior não desconta no exercício", () => {
  const us = [pessoa("a"), pessoa("b")];
  const dentro = calcularDistribuicaoFundo(us, { a: com({ faltas: [{ data: "2026-12-15", justificada: false }] }) }, 600, ANO);
  const depois = calcularDistribuicaoFundo(us, { a: com({ faltas: [{ data: "2026-12-16", justificada: false }] }) }, 600, ANO);
  assert.equal(dentro.porUid.a.cotaFinal, 290);
  assert.equal(depois.porUid.a.cotaFinal, 300);
  assert.equal(depois.porUid.a.bonusExcelencia, 0.03, "sem punição até o fechamento, mantém o direito ao bônus");
});

test("a ordem da lista não muda o resultado", () => {
  const us = ["a", "b", "x"].map((u) => pessoa(u));
  const mapa = { a: com({ atrasos: meses(1) }) };
  const ida = calcularDistribuicaoFundo(us, mapa, 100, ANO).porUid;
  const volta = calcularDistribuicaoFundo([...us].reverse(), mapa, 100, ANO).porUid;
  for (const u of ["a", "b", "x"]) assert.equal(ida[u].cotaFinal, volta[u].cotaFinal);
});

test("mil cenários: soma = saldo − perdido, demonstrativo fecha e a tela individual é idêntica", () => {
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
    assert.equal(soma(d), c(saldo) - c(d.totalPerdido), `cenário ${i}`);
    assert.equal(c(d.totalPerdido), d.eventos.reduce((s, e) => s + c(e.valor), 0), `cenário ${i}`);
    const cotas = montarCotasPublicadas(d, ANO);
    for (const u of us) {
      const r = d.porUid[u.uid];
      if (r.cotaBase > 0) confere(r, `cenário ${i} ${u.uid}`);
      const publicada = cotas[`${ANO}_${u.uid}`];
      assert.equal(publicada.recebido, 0);
      assert.equal(calcularCotaColaborador(u, mapa[u.uid] || com(), saldo, d.somaPesos, ANO, publicada).cotaFinal, r.cotaFinal);
    }
  }
});

test("cota publicada antiga com recebido não volta a somar na tela do colaborador", () => {
  const r = calcularCotaColaborador(pessoa("a"), com(), 1000, 1, ANO, { base: 1000, recebido: 50 });
  assert.equal(r.cotaFinal, 1000);
  assert.equal(r.recebido, 0);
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
