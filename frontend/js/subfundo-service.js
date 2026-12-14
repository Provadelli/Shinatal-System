// Shinatal — gravação do subfundo das punições (Firestore). O cálculo fica em subfundo-calculo.js
// (puro e testado); aqui só se lê, se grava e se guarda o histórico.
//
// Toda gravação vai num lote com duas escritas: o documento (estado atual, com `versao`) e a
// cópia imutável em `versoes/{n}`. As firestore.rules exigem as duas juntas, então não existe
// mudança sem rastro. Nada é apagado: correção e cancelamento são versões novas.
import { db } from "./firebase-init.js";
import {
  collection, doc, getDoc, getDocs, query, where, writeBatch, setDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import {
  calcularPunicoesSubfundo, calcularBonusSubfundo, planejarPunicoes, planejarBonus,
  normalizarPercentuais, aplicarAcaoBonus, projetarSubfundo
} from "./subfundo-calculo.js?v=2026-12-09a";

const PUNICOES = "subfundoPunicoes";
const BONUS = "subfundoBonus";
const OPERACOES_POR_LOTE = 200; // 2 escritas cada; o limite do Firestore é 500 por lote

async function lerColecao(nome, ano) {
  const snap = await getDocs(query(collection(db, nome), where("ano", "==", ano)));
  return Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
}

/** Punições, bônus e percentuais gravados do exercício. */
export async function carregarSubfundo(ano) {
  const [punicoes, bonus, config] = await Promise.all([
    lerColecao(PUNICOES, ano), lerColecao(BONUS, ano), getDoc(doc(db, "configuracoes", "bonusSubfundo"))
  ]);
  return { punicoes, bonus, percentuais: normalizarPercentuais(config.exists() ? config.data() : null) };
}

/** Bônus do próprio colaborador já confirmados ou pagos (o que as rules deixam ele ler). */
export async function carregarMeusBonus(uid, ano) {
  const snap = await getDocs(query(collection(db, BONUS),
    where("uid", "==", uid), where("ano", "==", ano), where("status", "in", ["confirmado", "pago"])));
  return snap.docs.map((d) => d.data());
}

function gravarVersao(lote, colecao, id, versao, dados, uid) {
  const registro = { ...dados, versao, atualizadoPor: uid, atualizadoEm: serverTimestamp() };
  lote.set(doc(db, colecao, id), registro);
  lote.set(doc(db, colecao, id, "versoes", String(versao)), registro);
}

async function gravarOperacoes(operacoes, uid) {
  for (let i = 0; i < operacoes.length; i += OPERACOES_POR_LOTE) {
    const lote = writeBatch(db);
    for (const { colecao, id, versao, dados } of operacoes.slice(i, i + OPERACOES_POR_LOTE)) {
      gravarVersao(lote, colecao, id, versao, dados, uid);
    }
    await lote.commit();
  }
}

/**
 * Deixa o subfundo igual ao cálculo atual: registra punições novas, cancela as que sumiram e
 * cria, atualiza ou derruba bônus. Bônus pago ou ajustado à mão não muda sozinho.
 * @returns {Promise<{punicoes:object, bonus:object, percentuais:object, calculados:object, gravadas:number}>}
 */
export async function sincronizarSubfundo({ distribuicao, mapaDados, ano, uid }) {
  const atual = await carregarSubfundo(ano);
  const calcPunicoes = calcularPunicoesSubfundo(distribuicao, mapaDados, ano);
  const calcBonus = calcularBonusSubfundo(distribuicao, ano, atual.percentuais);
  const operacoes = [
    ...planejarPunicoes(atual.punicoes, calcPunicoes).map((o) => ({ ...o, colecao: PUNICOES })),
    ...planejarBonus(atual.bonus, calcBonus).map((o) => ({ ...o, colecao: BONUS }))
  ];
  if (operacoes.length) await gravarOperacoes(operacoes, uid);
  const depois = operacoes.length ? await carregarSubfundo(ano) : atual;
  return { ...depois, calculados: calcBonus, gravadas: operacoes.length };
}

/** Leitura sincronizada sem escrita (relatório de DP e RH). */
export async function carregarSubfundoProjetado({ distribuicao, mapaDados, ano }) {
  const atual = await carregarSubfundo(ano);
  return projetarSubfundo(atual,
    calcularPunicoesSubfundo(distribuicao, mapaDados, ano),
    calcularBonusSubfundo(distribuicao, ano, atual.percentuais));
}

/** Ação manual num bônus (confirmar, pagar, corrigir, cancelar...). Lança Error com a mensagem. */
export async function executarAcaoBonus({ id, registro, acao, opcoes, uid }) {
  const r = aplicarAcaoBonus(registro, acao, opcoes);
  if (!r.ok) throw new Error(r.erro);
  const lote = writeBatch(db);
  gravarVersao(lote, BONUS, id, (registro.versao || 0) + 1, r.dados, uid);
  await lote.commit();
}

/** Percentuais dos bônus (só o Presidente; as rules recusam os demais). */
export async function salvarPercentuais(percentuais, uid) {
  await setDoc(doc(db, "configuracoes", "bonusSubfundo"), { ...percentuais, atualizadoPor: uid, atualizadoEm: serverTimestamp() });
}
