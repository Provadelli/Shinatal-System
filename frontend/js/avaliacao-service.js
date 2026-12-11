// Shinatal — Avaliação de desempenho (Seção 11, novo esquema de 12/2026): acesso ao Firestore.
//
// Fluxo (cada passo é validado de verdade em backend/firestore.rules):
//   1. O Presidente ou o Admin abre o ciclo do ano, com os três formulários (sem prazo: o ciclo
//      fica aberto até ser fechado, e o que já foi enviado continua valendo)
//      (configuracoes/avaliacaoDesempenho).
//   2. Cada pessoa da tabela de gestores (configuracoes/avaliadoresFixos) tem o ciclo
//      ciclosAvaliacao/{ano}_{uid}, criado por ela ou pelo gestor dela, e escolhe um colega.
//   3. Gestor, colega e a própria pessoa avaliam (respostasAvaliacao/{ano}_{uid}_{papel}), cada
//      envio junto com a marcação em ciclo.concluidas.
//   4. Com as três, a nota fecha (70/20/10): a própria pessoa (ao abrir a página) ou o Presidente
//      grava nota e conceito no ciclo e cria avaliacoes/desempenho_{ano}_{uid}, que o motor de
//      cálculo (calculo-shinatal.js, TABELA_AVALIACAO) já transforma em percentual.
//   5. A pessoa lê o resultado e pode escrever a devolutiva ao gestor (devolutivas/{ano}_{uid}).
import { db } from "./firebase-init.js";
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, addDoc, collection, query, where, onSnapshot,
  writeBatch, runTransaction, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import {
  calcularNotaFinal, mediaDaAvaliacao, mediaParcial, conceitoPorMedia, formatarNota, avaliacoesConcluidas,
  quantasConcluidas, passosDoCiclo, progressoDosPassos, etapaDoCiclo, calcularPendencias, NOTA_MAXIMA, PESOS
} from "./avaliacao-calculo.js";
import {
  PAPEIS, ROTULOS_PAPEL, MODELOS, ROTULOS_MODELO, DESCRICAO_MODELO, PERGUNTAS_PADRAO, NOTAS_POR_MODELO,
  TEXTO_MINIMO, TEXTO_MAXIMO, PERGUNTA_MAXIMA, modeloDoPapel, perguntasDoModelo, partesDaPergunta, ehPerguntaDeTexto
} from "./avaliacao-modelos.js";

const ROTULOS_CONCEITO = { excelente: "Excelente", bom: "Bom", regular: "Regular", insatisfatorio: "Insatisfatório" };
/** Efeito de cada conceito na cota (Regulamento 2026): bônus pelo subfundo ou desconto. */
const EFEITO_CONCEITO = {
  excelente: "Bônus pelo subfundo",
  bom: "Bônus pelo subfundo",
  regular: "Desconto de 5%",
  insatisfatorio: "Desconto de 15%"
};

/* ------------------------------------------------------------------ */
/* Firestore                                                           */
/* ------------------------------------------------------------------ */

const refConfig = () => doc(db, "configuracoes", "avaliacaoDesempenho");
const idCiclo = (ano, uid) => `${ano}_${uid}`;
const refCiclo = (ano, uid) => doc(db, "ciclosAvaliacao", idCiclo(ano, uid));
const refResposta = (ano, uid, papel) => doc(db, "respostasAvaliacao", `${ano}_${uid}_${papel}`);
const refDevolutiva = (ano, uid) => doc(db, "devolutivas", idCiclo(ano, uid));
// Com escrita local pendente, serverTimestamp() viria null; a estimativa evita que a tela ache que
// o passo ainda não aconteceu e tente gravar de novo (a regra recusaria).
const comId = (snap) => ({ id: snap.id, ...snap.data({ serverTimestamps: "estimate" }) });

function avisarErro(contexto) {
  return (erro) => console.error(`[Shinatal] Falha ao ler ${contexto} (as regras do Firestore foram publicadas?):`, erro);
}

/** O ciclo aceita avaliações agora (ativo e do ano certo)? Não há prazo: fecha quando é fechado. */
function cicloEstaAberto(config, ano = config?.ano) {
  return !!config?.ativo && config.ano === ano;
}

/** O ciclo do ano configurado foi aberto e depois fechado (as avaliações enviadas continuam valendo)? */
function cicloFechado(config) {
  return !!config && config.ativo === false;
}

/** Configuração do processo; `null` quando nunca foi criada (processo fechado). */
function assinarConfig(cb) {
  return onSnapshot(refConfig(), (snap) => cb(snap.exists() ? snap.data() : null), (erro) => {
    avisarErro("a configuração da avaliação")(erro);
    cb(null);
  });
}

/** Grava a configuração inteira (abrir/fechar o ciclo, ano e texto dos formulários). */
async function salvarConfig({ ativo, ano, modelos }, uid) {
  await setDoc(refConfig(), { ativo, ano, modelos, atualizadoPor: uid, atualizadoEm: serverTimestamp() });
}

/** Tabela oficial: { pares: { avaliado: gestor }, modelos: { avaliado: "lideranca"|"liderado" } }. */
function assinarTabelaGestores(cb) {
  return onSnapshot(doc(db, "configuracoes", "avaliadoresFixos"), (snap) => {
    const d = snap.exists() ? snap.data() : {};
    cb({ pares: d.pares || {}, modelos: d.modelos || {} });
  }, (erro) => {
    avisarErro("a tabela de gestores")(erro);
    cb({ pares: {}, modelos: {} });
  });
}

/** Quem a pessoa avalia como gestora, pela tabela. */
function lideradosDe(tabela, uid) {
  return Object.entries(tabela?.pares || {}).filter(([, gestor]) => gestor === uid).map(([avaliado]) => avaliado);
}

/** O próprio ciclo do ano (ou `null` enquanto ainda não existe). */
function assinarMeuCiclo(ano, uid, cb) {
  return onSnapshot(refCiclo(ano, uid), (snap) => cb(snap.exists() ? comId(snap) : null), (erro) => {
    avisarErro("o seu ciclo de avaliação")(erro);
    cb(null);
  });
}

/**
 * Presidente: todos os ciclos do ano. Demais: o próprio ciclo e os ciclos em que são gestor ou
 * colega escolhido (consultas só de igualdade, sem índice composto, unidas aqui).
 */
function assinarCiclosVisiveis(ano, papel, uid, cb) {
  const ciclos = collection(db, "ciclosAvaliacao");
  const erro = (e) => { avisarErro("os ciclos de avaliação")(e); cb([]); };
  if (papel === "presidente") {
    return onSnapshot(query(ciclos, where("ano", "==", ano)), (snap) => cb(snap.docs.map(comId)), erro);
  }
  const partes = { fixo: null, escolhido: null, meu: null };
  const emitir = () => {
    if (!partes.fixo || !partes.escolhido || !partes.meu) return;
    const porId = new Map([...partes.fixo, ...partes.escolhido, ...partes.meu].map((c) => [c.id, c]));
    cb([...porId.values()]);
  };
  const cancelar = ["fixo", "escolhido"].map((parte) => onSnapshot(
    query(ciclos, where("ano", "==", ano), where(parte === "fixo" ? "avaliadorFixoUid" : "avaliadorEscolhidoUid", "==", uid)),
    (snap) => { partes[parte] = snap.docs.map(comId); emitir(); },
    erro
  ));
  cancelar.push(assinarMeuCiclo(ano, uid, (c) => { partes.meu = c ? [c] : []; emitir(); }));
  return () => cancelar.forEach((c) => c());
}

function cicloNovo(ano, uid, tabela, escolhidoUid = null) {
  return {
    uid, ano,
    avaliadorFixoUid: tabela.pares[uid],
    avaliadorEscolhidoUid: escolhidoUid,
    modeloGestor: tabela.modelos[uid] === "lideranca" ? "lideranca" : "liderado",
    concluidas: { fixo: false, escolhido: false, auto: false },
    notaFechadaEm: null, media: null, conceito: null, resultadoLidoEm: null, devolutivaEm: null,
    criadoEm: serverTimestamp(), atualizadoEm: serverTimestamp()
  };
}

/** Cria o ciclo de `uid` se ainda não existe (pela própria pessoa ou pelo gestor). Devolve o ciclo. */
async function garantirCiclo(ano, uid, tabela) {
  if (!tabela?.pares?.[uid]) throw new Error("Esta pessoa não está na tabela de gestores.");
  const ref = refCiclo(ano, uid);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) tx.set(ref, cicloNovo(ano, uid, tabela));
  });
  const snap = await getDoc(ref);
  return comId(snap);
}

/** A pessoa escolhe ou troca o colega (enquanto ele ainda não avaliou). */
async function escolherColega({ ano, uid, tabela, escolhidoUid, ciclo }) {
  if (ciclo) {
    await updateDoc(refCiclo(ano, uid), { avaliadorEscolhidoUid: escolhidoUid, atualizadoEm: serverTimestamp() });
    return;
  }
  await setDoc(refCiclo(ano, uid), cicloNovo(ano, uid, tabela, escolhidoUid));
}

/**
 * Envia uma avaliação: resposta + marcação no ciclo numa única escrita em lote (a regra exige as
 * duas juntas). Cria o ciclo antes, se o gestor ou a própria pessoa chegam primeiro.
 */
async function enviarAvaliacao({ ano, avaliadoUid, papel, tabela, avaliadorUid, perguntas, notas, comentario }) {
  const ciclo = await garantirCiclo(ano, avaliadoUid, tabela);
  const lote = writeBatch(db);
  lote.set(refResposta(ano, avaliadoUid, papel), {
    ano, avaliadoUid, avaliadorUid, papel, modelo: modeloDoPapel(papel, ciclo),
    perguntas, notas, comentario, criadoEm: serverTimestamp()
  });
  lote.update(refCiclo(ano, avaliadoUid), { [`concluidas.${papel}`]: true, atualizadoEm: serverTimestamp() });
  await lote.commit();
}

/** As avaliações sobre um ciclo que quem está logado pode ler (Presidente, ou o avaliado depois das três). */
async function buscarRespostas(ciclo) {
  // Permissão negada é esperada (a pessoa não lê a resposta de outro papel antes da hora): vira
  // "não disponível". Falha de rede ou outra qualquer sobe, para não parecer "ainda não enviada".
  const ler = (p) => getDoc(refResposta(ciclo.ano, ciclo.uid, p)).catch((e) => (e?.code === "permission-denied" ? null : Promise.reject(e)));
  const snaps = await Promise.all(PAPEIS.map(ler));
  return Object.fromEntries(PAPEIS.map((p, i) => [p, snaps[i]?.exists() ? snaps[i].data() : null]));
}

/** Uma avaliação que a própria pessoa escreveu (para reabrir o que já enviou). */
async function buscarMinhaResposta(ciclo, papel) {
  const snap = await getDoc(refResposta(ciclo.ano, ciclo.uid, papel));
  return snap.exists() ? snap.data() : null;
}

function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Fecha a nota de um ciclo com as três avaliações. Lê as respostas DENTRO da transação (nada de
 * nota vinda da tela), grava nota e conceito no ciclo e cria a avaliação que o motor de cálculo
 * usa. Idempotente: se outra aba ou o Presidente já fechou, só devolve o que está gravado.
 * @param {object} ciclo
 * @param {{uid:string, nome?:string, email?:string}} operador a própria pessoa ou o Presidente
 * @returns {Promise<{media:number, conceito:string, jaEstava:boolean}>}
 */
async function fecharNota(ciclo, operador, alvoNome = null) {
  const resultado = await runTransaction(db, async (tx) => {
    const refC = refCiclo(ciclo.ano, ciclo.uid);
    const atual = await tx.get(refC);
    const dados = atual.data();
    if (dados.notaFechadaEm) return { media: dados.media, conceito: dados.conceito, jaEstava: true };
    if (!avaliacoesConcluidas(dados)) throw new Error("Avaliações incompletas.");
    const snaps = await Promise.all(PAPEIS.map((p) => tx.get(refResposta(ciclo.ano, ciclo.uid, p))));
    if (snaps.some((s) => !s.exists())) throw new Error("Avaliações incompletas.");
    const respostas = Object.fromEntries(PAPEIS.map((p, i) => [p, snaps[i].data()]));
    const media = calcularNotaFinal(respostas);
    const conceito = conceitoPorMedia(media);
    tx.update(refC, { notaFechadaEm: serverTimestamp(), media, conceito, atualizadoEm: serverTimestamp() });
    tx.set(doc(db, "avaliacoes", `desempenho_${ciclo.ano}_${ciclo.uid}`), {
      uid: ciclo.uid, data: hojeISO(), ano: ciclo.ano, conceito,
      justificativa: `Nota ${formatarNota(media)} na Avaliação de desempenho ${ciclo.ano} (gestor, colega e autoavaliação)`,
      validadoRH: true, avaliadoPor: operador.uid, criadoEm: serverTimestamp()
    });
    return { media, conceito, jaEstava: false };
  });
  if (!resultado.jaEstava) {
    try {
      await addDoc(collection(db, "logs"), {
        tipo: "avaliacao",
        descricao: `Avaliação de desempenho ${ciclo.ano}: nota fechada em ${formatarNota(resultado.media)} (${ROTULOS_CONCEITO[resultado.conceito]})`,
        alvoUid: ciclo.uid, alvoNome,
        operadorUid: operador.uid, operadorNome: operador.nome || operador.email || "",
        criadoEm: serverTimestamp()
      });
    } catch (erro) {
      console.error("[Shinatal] Falha ao registrar log:", erro);
    }
  }
  return resultado;
}

async function marcarResultadoLido(ciclo) {
  await updateDoc(refCiclo(ciclo.ano, ciclo.uid), { resultadoLidoEm: serverTimestamp(), atualizadoEm: serverTimestamp() });
}

/** Devolutiva ao gestor + marca no ciclo, na mesma escrita (a regra amarra as duas). */
async function enviarDevolutiva(ciclo, texto) {
  const lote = writeBatch(db);
  lote.set(refDevolutiva(ciclo.ano, ciclo.uid), {
    uid: ciclo.uid, ano: ciclo.ano, gestorUid: ciclo.avaliadorFixoUid, texto, criadoEm: serverTimestamp()
  });
  lote.update(refCiclo(ciclo.ano, ciclo.uid), { devolutivaEm: serverTimestamp(), atualizadoEm: serverTimestamp() });
  await lote.commit();
}

/** A devolutiva de `uid` (autor, gestor e Presidente leem). */
async function buscarDevolutiva(ano, uid) {
  const snap = await getDoc(refDevolutiva(ano, uid));
  return snap.exists() ? snap.data() : null;
}

/**
 * Pendências ao vivo de quem está logado (alimenta o contador da navegação e os avisos).
 * Segue o ano da configuração; sem configuração, o ano corrente. Com o ciclo fechado, nada é pendência.
 * @returns {() => void} cancela as assinaturas
 */
function assinarPendencias(papel, uid, cb) {
  let cancelarCiclos = () => {};
  let config = null;
  let tabela = null;
  let anoAtual = null;
  let ultimosCiclos = null;
  const emitir = () => {
    if (!ultimosCiclos || !tabela) return;
    const pendencias = cicloEstaAberto(config, anoAtual)
      ? calcularPendencias(uid, ultimosCiclos, { liderados: lideradosDe(tabela, uid), naTabela: !!tabela.pares[uid] })
      : [];
    cb(pendencias, ultimosCiclos, config, tabela);
  };
  const cancelarTabela = assinarTabelaGestores((t) => { tabela = t; emitir(); });
  const cancelarConfig = assinarConfig((c) => {
    config = c;
    const ano = c?.ano ?? new Date().getFullYear();
    if (ano !== anoAtual) {
      anoAtual = ano;
      ultimosCiclos = null;
      cancelarCiclos();
      cancelarCiclos = assinarCiclosVisiveis(ano, papel, uid, (ciclos) => { ultimosCiclos = ciclos; emitir(); });
    }
    emitir();
  });
  return () => { cancelarConfig(); cancelarTabela(); cancelarCiclos(); };
}

/**
 * Virada de ano: apaga todas as avaliações de `ano` (ciclo, as três respostas, a devolutiva e o
 * lançamento da nota de cada pessoa). Presidente ou Admin, e só com o ciclo FECHADO: a regra
 * reinicioDeAno() recusa qualquer exclusão enquanto o ciclo está aberto.
 * Os ids são montados a partir de `uids` (o Admin não lê ciclos nem respostas, então não dá para
 * listá-los por consulta); apagar um documento que não existe não é erro.
 * @returns {Promise<number>} quantas pessoas foram processadas
 */
async function apagarAvaliacoesDoAno(ano, uids) {
  const POR_LOTE = 80; // até 6 exclusões por pessoa: fica abaixo do limite de 500 por lote
  const lista = [...new Set(uids)];
  for (let i = 0; i < lista.length; i += POR_LOTE) {
    const fatia = lista.slice(i, i + POR_LOTE);
    // A regra de avaliacoes lê o documento: só entra no lote a nota que existe.
    const notas = await Promise.all(fatia.map((uid) =>
      getDoc(doc(db, "avaliacoes", `desempenho_${ano}_${uid}`)).catch(() => null)));
    const lote = writeBatch(db);
    fatia.forEach((uid, j) => {
      PAPEIS.forEach((p) => lote.delete(refResposta(ano, uid, p)));
      lote.delete(refDevolutiva(ano, uid));
      lote.delete(refCiclo(ano, uid));
      if (notas[j]?.exists()) lote.delete(notas[j].ref);
    });
    await lote.commit();
  }
  return lista.length;
}

/**
 * Põe no lote a exclusão de todos os dados de avaliação de uma pessoa (ciclo, três respostas e
 * devolutiva) nos anos indicados. Usado só na exclusão do colaborador: as rules aceitam porque o
 * perfil dela sai no mesmo lote. Apagar um documento que não existe é inofensivo.
 * @returns {number} quantas exclusões foram postas no lote
 */
function excluirAvaliacoesDaPessoaNoLote(lote, uid, anos) {
  let n = 0;
  for (const ano of anos) {
    PAPEIS.forEach((p) => { lote.delete(refResposta(ano, uid, p)); n++; });
    lote.delete(refDevolutiva(ano, uid));
    lote.delete(refCiclo(ano, uid));
    n += 2;
  }
  return n;
}

export {
  excluirAvaliacoesDaPessoaNoLote,
  PAPEIS, ROTULOS_PAPEL, MODELOS, ROTULOS_MODELO, DESCRICAO_MODELO, PERGUNTAS_PADRAO, NOTAS_POR_MODELO,
  TEXTO_MINIMO, TEXTO_MAXIMO, PERGUNTA_MAXIMA, ROTULOS_CONCEITO, EFEITO_CONCEITO,
  modeloDoPapel, perguntasDoModelo, partesDaPergunta, ehPerguntaDeTexto,
  calcularNotaFinal, mediaDaAvaliacao, mediaParcial, conceitoPorMedia, formatarNota, avaliacoesConcluidas, quantasConcluidas,
  passosDoCiclo, progressoDosPassos, etapaDoCiclo, calcularPendencias, NOTA_MAXIMA, PESOS,
  cicloEstaAberto, cicloFechado, lideradosDe,
  assinarConfig, salvarConfig, assinarTabelaGestores, assinarMeuCiclo, assinarCiclosVisiveis,
  garantirCiclo, escolherColega, enviarAvaliacao, buscarRespostas, buscarMinhaResposta,
  fecharNota, marcarResultadoLido, enviarDevolutiva, buscarDevolutiva, assinarPendencias,
  apagarAvaliacoesDoAno
};
