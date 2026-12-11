// Shinatal — serviço compartilhado de recálculo/publicação do Fundo Shinatal.
// Usado por gestao.js, contratos.js, solicitacoes.js e pela Avaliação de desempenho sempre que
// uma mutação puder mudar o saldo do fundo OU a divisão dele: contrato empresarial (CNPJ) que
// entra/sai, colaborador ativado/desligado, jornada, faltas, atrasos, advertências e avaliação.
// Contrato individual do colaborador (aba RH) nunca afeta nada aqui — é dado interno.
import { db } from "./firebase-init.js";
import {
  collection, doc, getDoc, getDocs, query, where, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { montarAgregadosFundo } from "./calculo-shinatal.js?v=v2-2026-12c";

const COLECOES_LANCAMENTOS = ["faltas", "atrasos", "advertencias", "avaliacoes"];

/**
 * Carrega os contratos empresariais. Cada documento já carrega seu próprio
 * `quantidadeFuncionariosIniciais`/`saidasIniciais`/`entradasContrato` — sem subcoleção.
 */
async function carregarContratosEmpresariais() {
  const snap = await getDocs(collection(db, "contratosEmpresariais"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function carregarUsuarios() {
  const snap = await getDocs(collection(db, "usuarios"));
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
}

/** Lançamentos de todos, agrupados por uid — a cota de cada um depende deles. */
async function carregarMapaDados() {
  const snaps = await Promise.all(COLECOES_LANCAMENTOS.map((c) => getDocs(collection(db, c))));
  const mapa = {};
  snaps.forEach((snap, i) => {
    for (const d of snap.docs) {
      const dado = { id: d.id, ...d.data() };
      mapa[dado.uid] ??= { faltas: [], atrasos: [], advertencias: [], avaliacoes: [] };
      mapa[dado.uid][COLECOES_LANCAMENTOS[i]].push(dado);
    }
  });
  return mapa;
}

const difere = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) >= 1e-9;
const difereValor = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) >= 0.005;

/**
 * Recalcula o Fundo Shinatal e publica, num lote só: `fundo/{ano}` (saldo e soma dos pesos),
 * `cotas/{ano}_{uid}` (a cota de cada um, lida só por ele e pela gestão) e `estatisticas/publico`
 * (só quantidade de colaboradores).
 *
 * `usuarios` e `mapaDados` são opcionais: quem já tem os dados em memória passa; os demais deixam
 * o serviço buscar. Com `soSeMudou`, compara com o que está gravado e só regrava se houver
 * diferença — usado ao abrir as telas de gestão, para corrigir sozinho qualquer valor desatualizado.
 * @param {{usuarios?: object[], mapaDados?: object, anoExercicio: number, atualizadoPorUid: string, soSeMudou?: boolean}} params
 */
async function recalcularEPublicarFundo({ usuarios, mapaDados, anoExercicio, atualizadoPorUid, soSeMudou = false }) {
  const [contratosEmpresariais, listaUsuarios, dados] = await Promise.all([
    carregarContratosEmpresariais(),
    usuarios ? Promise.resolve(usuarios) : carregarUsuarios(),
    mapaDados ? Promise.resolve(mapaDados) : carregarMapaDados()
  ]);

  // Mesmo montador usado pelo script de migração (backend/scripts/recalcular-regra-v2.mjs).
  // "Colaboradores" públicos = headcount atual dos contratos empresariais (sem PII, sem contrato
  // individual). O valor do Fundo fica só em `fundo/{ano}`, por ser privado.
  const { fundo, publico, cotas } = montarAgregadosFundo(contratosEmpresariais, listaUsuarios, anoExercicio, undefined, dados);
  const resultado = {
    saldoDisponivel: fundo.saldoDisponivel, somaPesos: fundo.somaPesos,
    contratosEmpresariais
  };

  // Cotas que mudaram e as órfãs (pessoa excluída).
  const cotasGravadas = Object.fromEntries((await getDocs(query(collection(db, "cotas"), where("ano", "==", anoExercicio))))
    .docs.map((d) => [d.id, d.data()]));
  const cotasMudadas = Object.entries(cotas).filter(([id, c]) => !cotasGravadas[id]
    || ["base", "perdas", "recebido", "final"].some((k) => difereValor(cotasGravadas[id][k], c[k])));
  const cotasOrfas = Object.keys(cotasGravadas).filter((id) => !cotas[id]);

  // O documento atual é lido sempre: a próxima versão do histórico parte da que está gravada.
  const [fundoSnap, publicoSnap] = await Promise.all([
    getDoc(doc(db, "fundo", String(anoExercicio))),
    soSeMudou ? getDoc(doc(db, "estatisticas", "publico")) : Promise.resolve(null)
  ]);
  const atual = fundoSnap.exists() ? fundoSnap.data() : null;
  if (soSeMudou) {
    const atualPublico = publicoSnap.exists() ? publicoSnap.data() : null;
    const mudou = !atual
      || ["arrecadado", "estornos", "saldoDisponivel"].some((k) => difereValor(atual[k], fundo[k]))
      || difere(atual.somaPesos, fundo.somaPesos)
      || ["totalContratosAtivos", "totalContratosEncerrados"].some((k) => atual[k] !== fundo[k])
      || atualPublico?.colaboradores !== publico.colaboradores;
    if (!mudou && !cotasMudadas.length && !cotasOrfas.length) return resultado;
  }

  // Cada gravação de fundo e cota vai com a cópia imutável em `versoes/{n}` (as rules exigem as duas
  // no mesmo lote). Duas escritas por cota mudada, duas do fundo e uma da estatística: o limite de 500
  // do lote comporta até ~240 pessoas, muito acima do quadro atual.
  const operacoes = cotasMudadas.length * 2 + cotasOrfas.length + 3;
  if (operacoes > 500) throw new Error(`Publicação do fundo com ${operacoes} escritas: acima do limite de um lote.`);
  const lote = writeBatch(db);
  const gravarComVersao = (ref, dados, versaoAtual) => {
    const versao = (versaoAtual || 0) + 1;
    const registro = { ...dados, versao, atualizadoEm: serverTimestamp(), atualizadoPor: atualizadoPorUid };
    lote.set(ref, registro);
    lote.set(doc(ref, "versoes", String(versao)), registro);
  };
  for (const [id, cota] of cotasMudadas) {
    gravarComVersao(doc(db, "cotas", id), cota, cotasGravadas[id]?.versao);
  }
  for (const id of cotasOrfas) lote.delete(doc(db, "cotas", id));
  gravarComVersao(doc(db, "fundo", String(anoExercicio)), fundo, atual?.versao);

  lote.set(doc(db, "estatisticas", "publico"), {
    ...publico,
    atualizadoEm: serverTimestamp()
  }, { merge: true });
  await lote.commit();

  return resultado;
}

export { carregarContratosEmpresariais, carregarUsuarios, carregarMapaDados, recalcularEPublicarFundo };
