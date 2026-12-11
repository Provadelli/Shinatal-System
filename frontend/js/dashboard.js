// Shinatal — lógica do painel do colaborador.
import { db } from "./firebase-init.js";
import {
  collection, query, where, getDocs, doc, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { exigirAutenticacao } from "./auth.js";
import {
  formatarMoeda, formatarData, mostrarToast,
  alternarAccordion, rolarValor, ativarRevelacaoAoRolar, escaparHTML, sincronizarAlturaHeader,

} from "./ui-utils.js";
import { calcularCotaColaborador, adicionarPontosSimulados, hojeISOLocal } from "./calculo-shinatal.js?v=v2-2026-12c";
import { sincronizarDiretorio } from "./diretorio-service.js";
import { carregarMeusBonus } from "./subfundo-service.js";
import { somarBonusPorUid } from "./subfundo-calculo.js?v=2026-12-09a";

// Sem onclick inline no HTML (a CSP proíbe) — os gatilhos são ligados aqui, antes de qualquer await.
document.querySelectorAll("[data-rolar-para]").forEach((botao) => {
  botao.addEventListener("click", () => document.getElementById(botao.dataset.rolarPara).scrollIntoView({ behavior: "smooth" }));
});
document.querySelectorAll("[data-accordion]").forEach((botao) => {
  botao.addEventListener("click", () => alternarAccordion(botao.dataset.accordion, botao.dataset.accordionIcone, botao));
});

const ANO_EXERCICIO = new Date().getFullYear();

const perfil = await exigirAutenticacao(["colaborador"]);
ativarRevelacaoAoRolar();
sincronizarAlturaHeader();
renderizarPerfil(perfil);
sincronizarDiretorio(perfil);

const dados = await carregarRegistrosDoColaborador(perfil.uid);
// Bônus do subfundo já confirmados ou pagos entram no valor mostrado (o previsto, não).
const meusBonus = await carregarMeusBonus(perfil.uid, ANO_EXERCICIO).catch((erro) => {
  console.error("[Shinatal] Falha ao ler os próprios bônus:", erro);
  return null;
});
const bonusCentavos = somarBonusPorUid(meusBonus || [], ["confirmado", "pago"])[perfil.uid]?.totalCentavos || 0;

// Fundo compartilhado (somaPesos + saldoDisponível) mantido pelo painel de gestão.
// Recalcula a cota ao vivo sempre que o fundo mudar (novo contrato, etc).
let fundoAtual = { saldoDisponivel: 0, somaPesos: 0 };

let cotaPublicada = null;

function atualizarCota() {
  renderizarCota(calcularMinhaCota(dados));
  simular();
}

function calcularMinhaCota(lancamentos) {
  return calcularCotaColaborador(
    perfil, lancamentos, fundoAtual.saldoDisponivel || 0, fundoAtual.somaPesos || 0, ANO_EXERCICIO, cotaPublicada
  );
}

onSnapshot(doc(db, "fundo", String(ANO_EXERCICIO)), (snap) => {
  fundoAtual = snap.exists() ? snap.data() : { saldoDisponivel: 0, somaPesos: 0 };
  document.getElementById("qtd-contratos-ativos").textContent = fundoAtual.totalContratosAtivos ?? 0;
  document.getElementById("qtd-contratos-encerrados").textContent = fundoAtual.totalContratosEncerrados ?? 0;
  document.getElementById("valor-fundo-total").textContent = formatarMoeda(fundoAtual.saldoDisponivel || 0);
  atualizarCota();
});
// A cota publicada traz a parte recebida das punições dos outros, sem expor nada sobre eles.
onSnapshot(doc(db, "cotas", `${ANO_EXERCICIO}_${perfil.uid}`), (snap) => {
  cotaPublicada = snap.exists() ? snap.data() : null;
  atualizarCota();
}, (erro) => console.error("[Shinatal] Falha ao ler a própria cota:", erro));

/* ------------------------------------------------------------------ */

async function carregarRegistrosDoColaborador(uid) {
  const [faltas, atrasos, advertencias, avaliacoes] = await Promise.all([
    buscarPorUid("faltas", uid),
    buscarPorUid("atrasos", uid),
    buscarPorUid("advertencias", uid),
    buscarPorUid("avaliacoes", uid)
  ]);
  return { faltas, atrasos, advertencias, avaliacoes };
}

async function buscarPorUid(nomeColecao, uid) {
  const q = query(collection(db, nomeColecao), where("uid", "==", uid));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

function renderizarPerfil(p) {
  document.getElementById("saudacao-nome").textContent = `Bem-vindo(a), ${(p.nome || "").split(" ")[0] || "colaborador(a)"}!`;
  document.getElementById("saudacao-data").textContent =
    new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });
}

function badge(qtd, limiteAtencao) {
  if (qtd === 0) return { classe: "bg-secondary-container/40 text-on-secondary-container", icone: "check_circle", texto: "Excelente" };
  if (qtd <= limiteAtencao) return { classe: "bg-tertiary-container/30 text-tertiary", icone: "warning", texto: "Atenção" };
  return { classe: "bg-error-container text-on-error-container", icone: "error", texto: "Crítico" };
}

function aplicarBadge(idValor, idBadge, qtd, limiteAtencao) {
  document.getElementById(idValor).textContent = qtd;
  const b = badge(qtd, limiteAtencao);
  const el = document.getElementById(idBadge);
  el.className = `px-3 py-1 rounded-full flex items-center gap-1 ${b.classe}`;
  el.innerHTML = `<span class="material-symbols-outlined text-sm" aria-hidden="true">${b.icone}</span><span class="font-body text-label-sm">${b.texto}</span>`;
}

function renderizarCota(resultado) {
  const valorEl = document.getElementById("valor-cota");
  valorEl.classList.remove("skeleton", "w-48", "h-12");
  const bonus = resultado.elegivel ? bonusCentavos / 100 : 0;
  rolarValor(valorEl, formatarMoeda(resultado.cotaFinal + bonus));
  const composicao = document.getElementById("cota-composicao");
  composicao.hidden = meusBonus !== null && !(bonus > 0);
  composicao.textContent = meusBonus === null
    ? "Não foi possível carregar seus bônus agora: o valor mostra só a cota."
    : `Cota ${formatarMoeda(resultado.cotaFinal)} + bônus ${formatarMoeda(bonus)}, confirmado pela direção`;

  const statusEl = document.getElementById("badge-status-cota");
  if (!resultado.elegivel) {
    statusEl.className = "mt-5 flex items-center gap-2 bg-error-container px-4 py-2 rounded-full border border-white/50";
    statusEl.innerHTML = `<span class="material-symbols-outlined text-on-error-container text-base" aria-hidden="true">block</span><span class="font-body text-label-sm text-on-error-container font-semibold">Inelegível: ${resultado.motivoInelegibilidade}</span>`;
  } else if (resultado.bonusExcelencia > 0) {
    statusEl.className = "mt-5 flex items-center gap-2 bg-festive-gold/20 px-4 py-2 rounded-full border border-white/50";
    statusEl.innerHTML = `<span class="material-symbols-outlined text-tertiary text-base" aria-hidden="true">military_tech</span><span class="font-body text-label-sm text-tertiary font-semibold">Com direito ao bônus de boa conduta</span>`;
  } else {
    statusEl.className = "mt-5 flex items-center gap-2 bg-surface-glass px-4 py-2 rounded-full border border-white/50";
    statusEl.innerHTML = `<span class="material-symbols-outlined text-secondary text-base" aria-hidden="true">trending_up</span><span class="font-body text-label-sm text-secondary font-semibold">Projeção atual</span>`;
  }

  renderizarAvaliacaoNaCota(resultado);

  aplicarBadge("qtd-faltas", "badge-faltas", resultado.numeroFaltas, 2);
  aplicarBadge("qtd-atrasos", "badge-atrasos", resultado.pontosAtraso, 5);
  aplicarBadge("qtd-disciplinar", "badge-disciplinar", resultado.disciplinar.ocorrencias.length, 0);

  const titulo = document.getElementById("motivacional-titulo");
  const texto = document.getElementById("motivacional-texto");
  if (resultado.bonusExcelencia > 0) {
    titulo.textContent = "Conduta exemplar";
    texto.textContent = "Sem punições, você tem direito ao bônus de boa conduta. Continue assim até o fechamento, em 15/12: uma punição até essa data tira o bônus.";
  } else if (resultado.numeroFaltas > 0 || resultado.pontosAtraso > 0 || resultado.disciplinar.ocorrencias.length > 0) {
    titulo.textContent = "Ainda dá tempo de melhorar";
    texto.textContent = "Reduza faltas, atrasos e ocorrências disciplinares até o fim do ano para maximizar sua cota estimada.";
  } else {
    titulo.textContent = "Quase lá!";
    texto.textContent = "Mantenha zero faltas, zero atrasos e zero advertências até o fechamento, em 15/12, para garantir o bônus de boa conduta.";
  }
}

/** Efeito da Avaliação de desempenho na cota (Seção 11): Regular e Insatisfatório já estão
 *  descontados no valor; Excelente e Bom não mexem na cota e geram bônus pago pelo subfundo, no
 *  percentual que o Presidente define. A punição não cancela esse bônus (decisão de 10/12/2026). */
function renderizarAvaliacaoNaCota(resultado) {
  const linha = document.getElementById("cota-avaliacao");
  const { conceito, percentual } = resultado.avaliacao || {};
  if (!resultado.elegivel || !conceito) { linha.hidden = true; return; }
  const nome = { excelente: "Excelente", bom: "Bom", regular: "Regular", insatisfatorio: "Insatisfatório" }[conceito] || conceito;
  const positiva = conceito === "excelente" || conceito === "bom";
  let texto;
  if (percentual < 0) {
    const pct = (Math.abs(percentual) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
    const valor = formatarMoeda(Math.round(resultado.cotaBase * Math.abs(percentual) * 100) / 100);
    texto = `Avaliação de desempenho: ${nome}, -${pct}% da cota base (${valor}), já descontado acima.`;
  } else if (positiva) {
    texto = `Avaliação de desempenho: ${nome}. Gera bônus pago pelo subfundo, no percentual definido pelo Presidente.`;
  } else {
    texto = `Avaliação de desempenho: ${nome}, sem alteração na cota.`;
  }
  linha.textContent = texto;
  linha.dataset.efeito = positiva ? "bonus" : percentual < 0 ? "desconto" : "neutro";
  linha.hidden = false;
}

/* ------------------------------------------------------------------ */
/* Simulador de impacto (autolimitado ao próprio colaborador)          */
/* ------------------------------------------------------------------ */

function simular() {
  const bloco = document.getElementById("sim-resultado");
  const extraFaltas = Number(document.getElementById("sim-faltas").value) || 0;
  const extraPontos = Number(document.getElementById("sim-pontos").value) || 0;
  if (extraFaltas === 0 && extraPontos === 0) return bloco.classList.add("hidden");

  const dadosSimulados = {
    faltas: [...dados.faltas],
    atrasos: adicionarPontosSimulados(dados.atrasos, extraPontos, ANO_EXERCICIO),
    advertencias: dados.advertencias,
    avaliacoes: dados.avaliacoes
  };
  for (let i = 0; i < extraFaltas; i++) dadosSimulados.faltas.push({ data: hojeISOLocal(), justificada: false });

  // O recebido já publicado não muda: a punição simulada é de hoje em diante.
  const atual = calcularMinhaCota(dados);
  const simulado = calcularMinhaCota(dadosSimulados);

  document.getElementById("sim-atual").textContent = formatarMoeda(atual.cotaFinal);
  document.getElementById("sim-simulada").textContent = formatarMoeda(simulado.cotaFinal);
  bloco.classList.remove("hidden");
}

["sim-faltas", "sim-pontos"].forEach((id) => document.getElementById(id).addEventListener("input", simular));

