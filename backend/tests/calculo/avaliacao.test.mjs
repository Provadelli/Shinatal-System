// Avaliação de desempenho (novo esquema, 12/2026) — nota final 70/20/10, faixas do conceito,
// linha do tempo de 7 marcos, etapas, pendências (frontend/js/avaliacao-calculo.js), formulários
// (frontend/js/avaliacao-modelos.js) e a tabela de gestores (backend/scripts/lib/avaliadores-fixos.mjs).
// A nota final e as faixas são refeitas pela regra do Firestore no fechamento
// (notaFinalConfere/conceitoDaMedia): estes casos valem para as duas.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calcularNotaFinal, mediaDaAvaliacao, mediaParcial, conceitoPorMedia, passosDoCiclo, progressoDosPassos,
  calcularPendencias, avaliacoesConcluidas, etapaDoCiclo, NOTA_MAXIMA, PESOS
} from "../../../frontend/js/avaliacao-calculo.js";
import {
  PERGUNTAS_PADRAO, NOTAS_POR_MODELO, MODELOS, modeloDoPapel, perguntasDoModelo, partesDaPergunta, ehPerguntaDeTexto
} from "../../../frontend/js/avaliacao-modelos.js";
import { resolverTabela, normalizarNome, TABELA_AVALIADORES_FIXOS } from "../../scripts/lib/avaliadores-fixos.mjs";

const g = (...notas) => ({ notas }); // gestor: 6 notas
const tres = (fixo, escolhido, auto) => ({ fixo: { notas: fixo }, escolhido: { notas: escolhido }, auto: { notas: auto } });
const seis = (n) => Array(6).fill(n);
const cinco = (n) => Array(5).fill(n);

test("escala de 0 a 5 e pesos 70/20/10", () => {
  assert.equal(NOTA_MAXIMA, 5);
  assert.deepEqual(PESOS, { fixo: 0.7, escolhido: 0.2, auto: 0.1 });
});

// A autoavaliação usa o mesmo formulário do gestor (decisão de 10/12/2026): 6 notas, não 5.
test("nota final: 70% gestor, 20% colega, 10% autoavaliação (6 notas, mesmo formulário do gestor)", () => {
  assert.equal(calcularNotaFinal(tres(seis(5), cinco(5), seis(5))), 5);
  assert.equal(calcularNotaFinal(tres(seis(0), cinco(0), seis(0))), 0);
  assert.equal(calcularNotaFinal(tres(seis(4), cinco(5), seis(5))), 4.3); // 2,8 + 1,0 + 0,5
  assert.equal(calcularNotaFinal(tres(seis(3), cinco(5), seis(5))), 3.6); // 2,1 + 1,0 + 0,5
  assert.equal(calcularNotaFinal(tres(seis(5), cinco(0), seis(0))), 3.5);
});

test("proteção do peso: com colega e auto em 5, Excelente só com gestor 4,3 ou mais", () => {
  // Soma 26 no gestor = média 4,33: 3,03 + 1,0 + 0,5 = 4,53 → 4,5 (Excelente).
  const g26 = [5, 5, 4, 4, 4, 4];
  assert.equal(calcularNotaFinal(tres(g26, cinco(5), seis(5))), 4.5);
  assert.equal(conceitoPorMedia(calcularNotaFinal(tres(g26, cinco(5), seis(5)))), "excelente");
  // Soma 25 no gestor = 4,17: 2,92 + 1,0 + 0,5 = 4,42 → 4,4 (Bom).
  const g25 = [5, 4, 4, 4, 4, 4];
  assert.equal(calcularNotaFinal(tres(g25, cinco(5), seis(5))), 4.4);
  assert.equal(conceitoPorMedia(4.4), "bom");
});

test("arredondamento em inteiros, igual à regra do Firestore (meio para cima)", () => {
  // total = 35·sG + 12·sC + 5·sA; nota = round(total / 30) / 10
  for (let sG = 0; sG <= 30; sG += 1) {
    for (const sC of [0, 7, 13, 25]) {
      for (const sA of [0, 9, 25]) {
        const fixo = Array.from({ length: 6 }, (_, i) => Math.min(5, Math.max(0, sG - 5 * i)));
        const col = Array.from({ length: 5 }, (_, i) => Math.min(5, Math.max(0, sC - 5 * i)));
        const aut = Array.from({ length: 6 }, (_, i) => Math.min(5, Math.max(0, sA - 5 * i)));
        const esperado = Math.round((35 * sG + 12 * sC + 5 * sA) / 30) / 10;
        assert.equal(calcularNotaFinal(tres(fixo, col, aut)), esperado);
      }
    }
  }
});

test("sem as três avaliações, ou com quantidade errada de notas, não há nota", () => {
  assert.equal(calcularNotaFinal({ fixo: g(...seis(5)), escolhido: g(...cinco(5)) }), null);
  assert.equal(calcularNotaFinal(tres(cinco(5), cinco(5), cinco(5))), null); // gestor e auto precisam de 6
  assert.equal(calcularNotaFinal(null), null);
});

test("média de cada avaliação e prévia ao vivo", () => {
  assert.equal(mediaDaAvaliacao(g(5, 4, 4, 4, 4, 4)), 4.2);
  assert.equal(mediaDaAvaliacao(null), null);
  assert.equal(mediaParcial([5, null, 3, undefined]), 4);
  assert.equal(mediaParcial([null, null]), null);
});

test("faixas do conceito nos limites (0 a 5)", () => {
  assert.equal(conceitoPorMedia(5), "excelente");
  assert.equal(conceitoPorMedia(4.5), "excelente");
  assert.equal(conceitoPorMedia(4.4), "bom");
  assert.equal(conceitoPorMedia(3.5), "bom");
  assert.equal(conceitoPorMedia(3.4), "regular");
  assert.equal(conceitoPorMedia(2.5), "regular");
  assert.equal(conceitoPorMedia(2.4), "insatisfatorio");
  assert.equal(conceitoPorMedia(0), "insatisfatorio");
});

test("três formulários de 6 perguntas; a 6ª só do colega é texto", () => {
  assert.deepEqual(MODELOS, ["lideranca", "liderado", "colega"]);
  for (const m of MODELOS) assert.equal(PERGUNTAS_PADRAO[m].length, 6);
  for (const m of MODELOS) for (const p of PERGUNTAS_PADRAO[m]) assert.ok(p.length <= 400);
  assert.deepEqual(NOTAS_POR_MODELO, { lideranca: 6, liderado: 6, colega: 5 });
  assert.equal(ehPerguntaDeTexto("colega", 5), true);
  assert.equal(ehPerguntaDeTexto("liderado", 5), false);
  assert.equal(ehPerguntaDeTexto("lideranca", 5), false);
});

// A autoavaliação ("auto") não tem formulário próprio: usa o do gestor para a mesma pessoa
// (Liderança ou Liderado), decisão de 10/12/2026, pra dar um comparativo direto.
test("formulário de cada papel: autoavaliação usa o mesmo do gestor", () => {
  assert.equal(modeloDoPapel("fixo", { modeloGestor: "lideranca" }), "lideranca");
  assert.equal(modeloDoPapel("fixo", { modeloGestor: "liderado" }), "liderado");
  assert.equal(modeloDoPapel("escolhido", {}), "colega");
  assert.equal(modeloDoPapel("auto", { modeloGestor: "lideranca" }), "lideranca");
  assert.equal(modeloDoPapel("auto", { modeloGestor: "liderado" }), "liderado");
  assert.equal(modeloDoPapel("auto", {}), "liderado"); // sem modeloGestor, cai no padrão
  const editadas = [...PERGUNTAS_PADRAO.liderado.slice(0, 5), "Nova pergunta?"];
  assert.equal(perguntasDoModelo({ modelos: { liderado: editadas } }, "liderado")[5], "Nova pergunta?");
  assert.deepEqual(perguntasDoModelo({ modelos: { liderado: ["curta"] } }, "liderado"), PERGUNTAS_PADRAO.liderado);
  assert.deepEqual(perguntasDoModelo(null, "colega"), PERGUNTAS_PADRAO.colega);
});

test("título e texto da pergunta", () => {
  assert.deepEqual(partesDaPergunta("Produtividade e agilidade: Executa suas atividades?"),
    { titulo: "Produtividade e agilidade", texto: "Executa suas atividades?" });
  assert.equal(partesDaPergunta(PERGUNTAS_PADRAO.colega[0]).titulo, null);
});

const ciclo = (extra = {}) => ({
  uid: "ana", ano: 2026, avaliadorFixoUid: "pres", avaliadorEscolhidoUid: "bruno", modeloGestor: "liderado",
  concluidas: { fixo: false, escolhido: false, auto: false }, notaFechadaEm: null, resultadoLidoEm: null, devolutivaEm: null, ...extra
});

test("linha do tempo: 7 marcos; o fio só avança na sequência contínua", () => {
  assert.equal(passosDoCiclo(null).length, 7);
  assert.equal(progressoDosPassos(passosDoCiclo(null)), 0);
  assert.equal(progressoDosPassos(passosDoCiclo(ciclo())), 0);
  const foraDeOrdem = passosDoCiclo(ciclo({ concluidas: { fixo: false, escolhido: true, auto: true } }));
  assert.equal(foraDeOrdem[2].feito, true);
  assert.equal(progressoDosPassos(foraDeOrdem), 0);
  const tresFeitas = passosDoCiclo(ciclo({ concluidas: { fixo: true, escolhido: true, auto: true } }));
  assert.equal(progressoDosPassos(tresFeitas), 3 / 6);
  const fechada = passosDoCiclo(ciclo({ concluidas: { fixo: true, escolhido: true, auto: true }, notaFechadaEm: 1 }));
  assert.equal(progressoDosPassos(fechada), 4 / 6);
  const tudo = passosDoCiclo(ciclo({ concluidas: { fixo: true, escolhido: true, auto: true }, notaFechadaEm: 1, resultadoLidoEm: 1, devolutivaEm: 1 }));
  assert.equal(progressoDosPassos(tudo), 1);
  assert.equal(tudo[6].opcional, true);
});

test("concluídas só com as três", () => {
  assert.equal(avaliacoesConcluidas(ciclo({ concluidas: { fixo: true, escolhido: true, auto: false } })), false);
  assert.equal(avaliacoesConcluidas(ciclo({ concluidas: { fixo: true, escolhido: true, auto: true } })), true);
  assert.equal(avaliacoesConcluidas(null), false);
});

test("etapa no painel do Presidente", () => {
  assert.equal(etapaDoCiclo(null).chave, "aguardando");
  assert.equal(etapaDoCiclo(ciclo()).rotulo, "Em avaliação (0/3)");
  assert.equal(etapaDoCiclo(ciclo({ concluidas: { fixo: true, escolhido: false, auto: true } })).rotulo, "Em avaliação (2/3)");
  assert.equal(etapaDoCiclo(ciclo({ notaFechadaEm: 1 })).chave, "nota");
  assert.equal(etapaDoCiclo(ciclo({ notaFechadaEm: 1, devolutivaEm: 1 })).chave, "devolutiva");
  assert.equal(etapaDoCiclo(ciclo(), true).chave, "sem_nota");
  assert.equal(etapaDoCiclo(null, true).chave, "sem_nota");
});

test("pendências: gestor avalia cada liderado, mesmo sem ciclo; colega; escolha e autoavaliação", () => {
  // Gestor com dois liderados, um ainda sem ciclo.
  const davi = ciclo({ uid: "davi", avaliadorFixoUid: "mar" });
  const doGestor = calcularPendencias("mar", [davi], { liderados: ["davi", "maria"] });
  assert.deepEqual(doGestor.map((p) => [p.papel, p.avaliadoUid]), [["fixo", "davi"], ["fixo", "maria"]]);
  assert.equal(doGestor[1].ciclo, null);
  // Gestor que já avaliou não tem pendência.
  const avaliado = ciclo({ uid: "davi", avaliadorFixoUid: "mar", concluidas: { fixo: true, escolhido: false, auto: false } });
  assert.equal(calcularPendencias("mar", [avaliado], { liderados: ["davi"] }).length, 0);
  // Colega escolhido.
  assert.deepEqual(calcularPendencias("bruno", [ciclo()]).map((p) => p.papel), ["escolhido"]);
  // A própria pessoa, sem ciclo: escolher e se autoavaliar.
  assert.deepEqual(calcularPendencias("ana", [], { naTabela: true }).map((p) => p.tipo + ":" + (p.papel || "")), ["escolher:", "avaliar:auto"]);
  // Com colega escolhido e auto feita: nada.
  const pronta = ciclo({ concluidas: { fixo: false, escolhido: false, auto: true } });
  assert.equal(calcularPendencias("ana", [pronta], { naTabela: true }).length, 0);
  // Quem não está na tabela não escolhe nem se autoavalia.
  assert.equal(calcularPendencias("pres", [], { naTabela: false }).length, 0);
});

/* ---------------- Tabela de avaliadores fixos ---------------- */

const u = (uid, nome, extra = {}) => ({ uid, nome, role: "colaborador", status: "ativo", ...extra });
const CADASTROS = [
  u("edu", "Eduardo Lima", { role: "presidente" }), u("nat", "Nathália Rocha"), u("gui", "Guido Alves"),
  u("dan", "Danilo Reis"), u("ped", "Pedro Lucas Mota"), u("mae", "Maria Eduarda Lopes"), u("mar", "Marcelo Dias"), u("dav", "David Melo"),
  u("day", "Dayane Costa"), u("eri", "Erickson Paz"), u("jul", "Juliana Freitas"), u("kle", "Kleber Nunes"),
  u("anj", "Ana Júlia Prado"), u("ana2", "Ana Souza"), u("pedro2", "Pedro Henrique")
];

test("tabela oficial: 12 avaliados, gestor e formulário de cada um", () => {
  const cadastros = CADASTROS.filter((c) => c.uid !== "pedro2"); // "Pedro" sozinho seria ambíguo
  const { pares, modelos, erros } = resolverTabela(TABELA_AVALIADORES_FIXOS, cadastros);
  assert.deepEqual(erros, []);
  assert.equal(Object.keys(pares).length, 12);
  assert.equal(pares.nat, "edu");
  assert.equal(pares.kle, "eri");
  assert.equal(pares.anj, "day");
  assert.equal(pares.ped, "edu");
  assert.equal(pares.mae, "mar"); // Maria Eduarda, liderada do Marcelo
  assert.equal(pares.gui, "edu"); // Guido agora é avaliado pelo Eduardo
  assert.equal(pares.edu, undefined); // o Presidente não é avaliado
  for (const lider of ["day", "mar", "eri", "gui"]) assert.equal(modelos[lider], "lideranca");
  for (const liderado of ["nat", "jul", "ped", "dan", "anj", "kle", "dav", "mae"]) assert.equal(modelos[liderado], "liderado");
});

test("nome que casa com dois cadastros bloqueia em vez de adivinhar", () => {
  assert.match(resolverTabela([{ avaliado: "Pedro", avaliador: "Eduardo" }], CADASTROS).erros[0], /2 cadastros/);
});

test("nome sem cadastro fica de fora sem bloquear; ambíguo bloqueia (nada é adivinhado)", () => {
  const ausente = resolverTabela([{ avaliado: "Zé", avaliador: "Eduardo" }, { avaliado: "Guido", avaliador: "Marcelo" }], CADASTROS);
  assert.deepEqual(ausente.erros, []);
  assert.deepEqual(ausente.semCadastro, ["Zé"]);
  assert.deepEqual(ausente.pares, { gui: "mar" });
  const duplicado = [...CADASTROS, u("gui2", "Guido Ramos")];
  assert.match(resolverTabela([{ avaliado: "Guido", avaliador: "Marcelo" }], duplicado).erros[0], /2 cadastros/);
  const desligado = CADASTROS.map((c) => (c.uid === "dav" ? { ...c, status: "demitido" } : c));
  assert.deepEqual(resolverTabela([{ avaliado: "David", avaliador: "Marcelo" }], desligado).semCadastro, ["David"]);
  // Desempate por e-mail.
  const comEmail = duplicado.map((c) => ({ ...c, email: `${c.uid}@shinerio.com` }));
  const ok = resolverTabela([{ avaliado: "Guido", emailAvaliado: "gui2@shinerio.com", avaliador: "Marcelo" }], comEmail);
  assert.deepEqual(ok.erros, []);
  assert.equal(ok.pares.gui2, "mar");
});

test("Presidente não é avaliado; ninguém avalia a si mesmo", () => {
  assert.match(resolverTabela([{ avaliado: "Eduardo", avaliador: "Marcelo" }], CADASTROS).erros[0], /Presidente/);
  assert.match(resolverTabela([{ avaliado: "Marcelo", avaliador: "Marcelo" }], CADASTROS).erros[0], /a si mesmo/);
  assert.equal(normalizarNome("  Ana   JÚLIA "), "ana julia");
});
