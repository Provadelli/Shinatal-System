// Shinatal — página "Avaliação de desempenho" (novo esquema de 12/2026, todos os papéis).
//
// Blocos, cada um só para quem precisa dele:
//   - Para fazer: as avaliações que a pessoa tem de preencher (como gestora, como colega escolhida
//     e a própria autoavaliação) e a escolha do colega.
//   - Minha avaliação: a linha do tempo de 7 marcos, a escolha do colega, o resultado e a
//     devolutiva (só para quem está na tabela de gestores).
//   - Minha equipe: o gestor acompanha os liderados e lê as devolutivas recebidas.
//   - Acompanhamento (Presidente): prazo, abrir/fechar o ciclo, etapa e notas de cada pessoa.
//   - Formulários (Presidente e Admin): as 6 perguntas dos 4 formulários, uma a uma com o lápis.
// As permissões de verdade estão em backend/firestore.rules; aqui só se monta a tela.
import { db } from "../firebase-init.js";
import { collection, getDocs } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { exigirAutenticacao } from "../auth.js";
import { escaparHTML, mostrarToast, debounce, confirmarAcao, animarNumero, ativarRevelacaoAoRolar } from "../ui-utils.js";
import { sincronizarDiretorio, assinarDiretorio } from "../diretorio-service.js";
import {
  PAPEIS, ROTULOS_PAPEL, MODELOS, ROTULOS_MODELO, DESCRICAO_MODELO, NOTAS_POR_MODELO, TEXTO_MINIMO, TEXTO_MAXIMO,
  PERGUNTA_MAXIMA, ROTULOS_CONCEITO, EFEITO_CONCEITO, NOTA_MAXIMA,
  modeloDoPapel, perguntasDoModelo, partesDaPergunta,
  mediaDaAvaliacao, mediaParcial, formatarNota, avaliacoesConcluidas, quantasConcluidas,
  passosDoCiclo, progressoDosPassos, etapaDoCiclo, calcularPendencias,
  cicloEstaAberto, prazoEncerrado, prazoComoData, lideradosDe,
  assinarConfig, salvarConfig, assinarTabelaGestores, assinarCiclosVisiveis,
  escolherColega, enviarAvaliacao, buscarRespostas, fecharNota, marcarResultadoLido,
  enviarDevolutiva, buscarDevolutiva, cancelarAvaliacao
} from "../avaliacao-service.js";

const perfil = await exigirAutenticacao(null);
const papel = document.documentElement.dataset.papel || perfil.role;
const EH_PRESIDENTE = papel === "presidente";
// Presidente e Admin editam as perguntas e abrem/fecham o ciclo. O Admin não vê o painel de
// acompanhamento (notas de todos, só o Presidente lê); os controles dele ficam no cartão de formulários.
const PODE_EDITAR_PERGUNTAS = papel === "presidente" || papel === "admin";
const ANO_CORRENTE = new Date().getFullYear();
const reduzMovimento = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
  || document.documentElement.classList.contains("movimento-pausado");

const el = (id) => document.getElementById(id);
// Ícones trocados por JS ficam neste objeto para scripts/fonte-icones.mjs incluí-los na fonte.
const icones = {
  avaliar: "rate_review", auto: "edit_note", escolher: "groups", fechar: "lock", abrir: "lock_open",
  feito: "check_circle", pendente: "schedule", espera: "hourglass_empty", ninguem: "group_off", erro: "error",
  editar: "edit", salvar: "check", cancelar: "close", remover: "delete", carta: "mark_email_read", relogio: "schedule", selo: "verified"
};

const estado = {
  config: undefined,      // undefined = carregando; null = nunca configurado
  tabela: undefined,      // { pares, modelos } da tabela de gestores
  ciclos: undefined,      // ciclos que esta pessoa enxerga (todos, para o Presidente)
  diretorio: [],
  usuarios: new Map(),    // só gestores do sistema leem usuarios/{uid} (nome completo)
  anoAssinado: null,
  resultado: null,        // { cicloId, respostas, devolutiva } da própria pessoa, buscado uma vez
  fechando: new Set(),    // ciclos com fechamento de nota em andamento nesta aba
  trocandoColega: false,
  filtroGestao: "todos",
  modeloAberto: "lideranca",
  editandoPergunta: null, // índice em edição no cartão de formulários
  guia: null              // formulário guiado aberto
};
let cancelarCiclos = () => {};

sincronizarDiretorio(perfil);
ativarRevelacaoAoRolar();

/* ------------------------------------------------------------------ */
/* Dados                                                               */
/* ------------------------------------------------------------------ */

const anoDoCiclo = () => estado.config?.ano ?? ANO_CORRENTE;
const aberto = () => cicloEstaAberto(estado.config, anoDoCiclo());
const naTabela = (uid = perfil.uid) => !!estado.tabela?.pares?.[uid];
const meuCiclo = () => estado.ciclos?.find((c) => c.uid === perfil.uid) || null;
const cicloDe = (uid) => estado.ciclos?.find((c) => c.uid === uid) || null;

function nomeDe(uid, { completo = true } = {}) {
  if (uid === perfil.uid) return completo ? (perfil.nome || "Você") : (perfil.nome || "Você").split(" ")[0];
  const u = estado.usuarios.get(uid);
  if (u?.nome) return completo ? u.nome : u.nome.split(" ")[0];
  const d = estado.diretorio.find((x) => x.uid === uid);
  return d?.primeiroNome || "Colaborador";
}

assinarDiretorio((lista) => { estado.diretorio = lista; renderTudo(); });
assinarTabelaGestores((tabela) => { estado.tabela = tabela; renderTudo(); });

if (papel !== "colaborador") {
  try {
    const snap = await getDocs(collection(db, "usuarios"));
    snap.docs.forEach((d) => estado.usuarios.set(d.id, { uid: d.id, ...d.data() }));
  } catch (erro) {
    console.error("[Shinatal] Falha ao carregar colaboradores:", erro);
  }
}

assinarConfig((config) => {
  estado.config = config;
  const ano = anoDoCiclo();
  if (ano !== estado.anoAssinado) {
    estado.anoAssinado = ano;
    estado.resultado = null;
    cancelarCiclos();
    cancelarCiclos = assinarCiclosVisiveis(ano, papel, perfil.uid, (ciclos) => {
      estado.ciclos = ciclos;
      fecharNotasProntas();
      renderTudo();
    });
  }
  renderTudo();
});

/**
 * A nota fecha sozinha: com as três avaliações enviadas, a própria pessoa (ao abrir a página) ou
 * o Presidente grava a nota. A regra do Firestore refaz a conta; aqui só se dispara a escrita.
 */
function fecharNotasProntas() {
  const prontos = (estado.ciclos || []).filter((c) => avaliacoesConcluidas(c) && !c.notaFechadaEm
    && (c.uid === perfil.uid || EH_PRESIDENTE) && !estado.fechando.has(c.id));
  if (!prontos.length) return;
  let algumFechou = false;
  Promise.all(prontos.map(async (ciclo) => {
    estado.fechando.add(ciclo.id);
    try {
      const r = await fecharNota(ciclo, perfil, nomeDe(ciclo.uid));
      if (!r.jaEstava) algumFechou = true;
    } catch (erro) {
      console.error("[Shinatal] Falha ao fechar a nota:", erro);
      estado.fechando.delete(ciclo.id);
    }
  })).then(() => {
    // O conceito muda o peso de cada pessoa no fundo: o Presidente republica a divisão.
    if (algumFechou && EH_PRESIDENTE) {
      import("../fundo-service.js")
        .then(({ recalcularEPublicarFundo }) => recalcularEPublicarFundo({ anoExercicio: anoDoCiclo(), atualizadoPorUid: perfil.uid, soSeMudou: true }))
        .catch((erro) => console.error("[Shinatal] Falha ao republicar o fundo após o fechamento:", erro));
    }
  });
}

/* ------------------------------------------------------------------ */
/* Peças de interface reaproveitadas                                    */
/* ------------------------------------------------------------------ */

function vazio(icone, titulo, texto = "") {
  return `<div class="estado-vazio"><span class="material-symbols-outlined" aria-hidden="true">${icone}</span><p class="estado-vazio-titulo">${titulo}</p>${texto ? `<p>${texto}</p>` : ""}</div>`;
}

function avatar(uid) {
  return `<span class="avatar w-10 h-10 text-sm" aria-hidden="true">${escaparHTML(nomeDe(uid).slice(0, 1).toUpperCase() || "?")}</span>`;
}

/** Boca de cada rostinho (notas 1 a 5). A nota 0 não tem rosto: aparece um círculo vazio. */
const BOCAS = {
  1: '<path d="M7.8 17.2Q12 12.2 16.2 17.2"/>',
  2: '<path d="M8.3 16.4Q12 13.9 15.7 16.4"/>',
  3: '<path d="M8.3 15.6H15.7"/>',
  4: '<path d="M8 14.4Q12 18 16 14.4"/>',
  5: '<path class="rosto-cheio" d="M7.3 13.6H16.7Q16.2 18.6 12 18.6T7.3 13.6Z"/>'
};
/** Rostinho decorativo de uma nota: o número ao lado é o que o leitor de tela lê. */
function rostinho(nota) {
  const n = Number(nota);
  const traco = BOCAS[n]
    ? `<circle class="rosto-cheio" cx="8.8" cy="9.8" r="1.15"/><circle class="rosto-cheio" cx="15.2" cy="9.8" r="1.15"/>${BOCAS[n]}`
    : "";
  return `<svg class="rostinho rostinho--${BOCAS[n] ? n : 0}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle class="rosto-fundo" cx="12" cy="12" r="10"/>${traco}</svg>`;
}

const ROTULO_NOTA = ["Muito abaixo", "Abaixo", "Regular", "Bom", "Muito bom", "Excelente"];

function textoPergunta(pergunta) {
  const { titulo, texto } = partesDaPergunta(pergunta);
  return titulo ? `<strong>${escaparHTML(titulo)}.</strong> ${escaparHTML(texto)}` : escaparHTML(texto);
}

/** Bloco com as notas de uma avaliação: barra por pergunta (só transform) e o texto escrito. */
function blocoResposta(papelAvaliador, resposta, ciclo, { mostrarNome = true } = {}) {
  const uidAutor = papelAvaliador === "fixo" ? ciclo.avaliadorFixoUid : papelAvaliador === "escolhido" ? ciclo.avaliadorEscolhidoUid : ciclo.uid;
  const quem = papelAvaliador === "escolhido" && !mostrarNome
    ? ROTULOS_PAPEL.escolhido
    : `${ROTULOS_PAPEL[papelAvaliador]} · ${escaparHTML(nomeDe(uidAutor, { completo: false }))}`;
  // Os pesos só aparecem para o Presidente; o colaborador vê apenas as notas.
  const peso = EH_PRESIDENTE ? { fixo: "70%", escolhido: "20%", auto: "10%" }[papelAvaliador] : "";
  if (!resposta) {
    return `<article class="resposta-avaliacao resposta-avaliacao--pendente">
      <header class="resposta-avaliacao-cabecalho"><p class="registro-titulo">${quem}</p><span class="badge badge-neutro">Pendente</span></header>
    </article>`;
  }
  const qtdNotas = resposta.notas.length;
  // Sem pergunta de texto dedicada (fixo, auto, Liderança e Liderado: todas as perguntas são de nota):
  // o comentário é um parecer livre. Só o Colega (5 notas + 1 de texto) rotula pela própria pergunta.
  const textoRotulo = qtdNotas >= resposta.perguntas.length ? "Parecer" : partesDaPergunta(resposta.perguntas[qtdNotas]).texto;
  return `<article class="resposta-avaliacao">
    <header class="resposta-avaliacao-cabecalho">
      <div class="min-w-0"><p class="registro-titulo">${quem}</p><p class="registro-detalhe !mt-0">${peso ? `Peso ${peso} · ` : ""}${escaparHTML(ROTULOS_MODELO[resposta.modelo] || "")}</p></div>
      <p class="resposta-avaliacao-media"><span class="sr-only">Média desta avaliação: </span>${formatarNota(mediaDaAvaliacao(resposta))}</p>
    </header>
    <ol class="notas-lista">
      ${resposta.perguntas.slice(0, qtdNotas).map((pergunta, i) => `
        <li class="nota-item">
          <span class="nota-pergunta">${escaparHTML(partesDaPergunta(pergunta).titulo || pergunta)}</span>
          <span class="nota-barra" aria-hidden="true"><span style="--nota:${resposta.notas[i] / NOTA_MAXIMA}"></span></span>
          <span class="nota-valor"><span class="sr-only">Nota </span>${rostinho(resposta.notas[i])}${resposta.notas[i]}</span>
        </li>`).join("")}
    </ol>
    ${resposta.comentario ? `<p class="rotulo-secao mt-3">${escaparHTML(textoRotulo)}</p><blockquote class="resposta-comentario">${escaparHTML(resposta.comentario)}</blockquote>` : ""}
  </article>`;
}

const classeConceito = (c) => (c === "excelente" || c === "bom" ? "badge-sucesso" : c === "regular" ? "badge-atencao" : "badge-perigo");

/** O momento especial da tela: a nota fechada aparece uma vez, contando até o valor final. */
function blocoNota(media, conceito, { revelar = false } = {}) {
  return `<div class="media-avaliacao ${revelar ? "nota-revelada" : ""}">
    <div>
      <p class="rotulo-secao">Nota final</p>
      <p class="media-avaliacao-valor" data-media="${media}">${formatarNota(media)}</p>
      ${EH_PRESIDENTE ? `<p class="registro-detalhe !mt-1">Gestor 70% · colega 20% · autoavaliação 10%</p>` : `<p class="registro-detalhe !mt-1">Gestor, colega e autoavaliação</p>`}
    </div>
    <div class="media-avaliacao-conceito">
      <span class="badge ${classeConceito(conceito)}">${ROTULOS_CONCEITO[conceito]}</span>
      <p class="registro-detalhe">${EFEITO_CONCEITO[conceito]} no Shinatal</p>
    </div>
  </div>`;
}

function animarMedias(raiz) {
  raiz.querySelectorAll("[data-media]").forEach((n) => {
    if (reduzMovimento()) return;
    animarNumero(n, Number(n.dataset.media), { duracaoMs: 700, formatador: (v) => formatarNota(Math.round(v * 10) / 10) });
  });
}

function traduzirErro(erro, padrao) {
  if (erro?.code === "permission-denied") return `${padrao} O prazo pode ter terminado ou a etapa já mudou. Recarregue a página.`;
  return padrao;
}

function dataCurta(ts) {
  const d = ts?.toDate?.();
  return d ? d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "";
}

function textoPrazo() {
  const d = estado.config?.prazoFim?.toDate?.();
  if (!d) return "";
  return `até ${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "long" })}, 23h59`;
}

/* ------------------------------------------------------------------ */
/* Selo do ciclo                                                        */
/* ------------------------------------------------------------------ */

function renderSelo() {
  const selo = el("selo-ciclo");
  if (estado.config === undefined) return;
  selo.hidden = false;
  selo.className = `badge ${aberto() ? "badge-sucesso" : "badge-neutro"}`;
  selo.textContent = aberto()
    ? `Ciclo ${anoDoCiclo()} aberto${textoPrazo() ? ` ${textoPrazo()}` : ""}`
    : prazoEncerrado(estado.config) ? `Ciclo ${anoDoCiclo()} encerrado` : `Ciclo ${anoDoCiclo()} fechado`;
}

/* ------------------------------------------------------------------ */
/* Para fazer                                                           */
/* ------------------------------------------------------------------ */

function pendenciasAtuais() {
  if (!aberto() || !estado.ciclos || !estado.tabela) return [];
  return calcularPendencias(perfil.uid, estado.ciclos, { liderados: lideradosDe(estado.tabela, perfil.uid), naTabela: naTabela() });
}

function renderAvisos() {
  const pendencias = pendenciasAtuais();
  const secao = el("secao-avisos");
  secao.hidden = !pendencias.length;
  if (!pendencias.length) return;
  el("avisos-total").textContent = pendencias.length === 1 ? "1 pendência" : `${pendencias.length} pendências`;
  const prazo = el("avisos-prazo");
  prazo.hidden = !textoPrazo();
  prazo.innerHTML = `<span class="material-symbols-outlined align-middle text-base" aria-hidden="true">${icones.relogio}</span> Prazo: ${escaparHTML(textoPrazo())}. Quem não concluir fica sem nota neste ano.`;
  el("lista-avisos").innerHTML = pendencias.map((p, i) => {
    const nome = escaparHTML(nomeDe(p.avaliadoUid, { completo: false }));
    let titulo, texto, botao, icone;
    if (p.tipo === "escolher") {
      [titulo, texto, botao, icone] = ["Escolha o colega que vai avaliar você", "Pode ser qualquer pessoa, menos o seu gestor. Dá para trocar até ela enviar.", "Escolher", icones.escolher];
    } else if (p.papel === "auto") {
      const modeloAuto = estado.tabela?.modelos?.[p.avaliadoUid] === "lideranca" ? "Liderança" : "Liderado";
      [titulo, texto, botao, icone] = ["Faça a sua autoavaliação", `Formulário de ${modeloAuto}: 6 notas de 0 a 5 e um parecer. Só você e o Presidente leem.`, "Começar", icones.auto];
    } else if (p.papel === "escolhido") {
      [titulo, texto, botao, icone] = [`Avalie ${nome}`, `${nome} escolheu você como colega. 5 notas e um comentário.`, "Avaliar", icones.avaliar];
    } else {
      const modelo = estado.tabela?.modelos?.[p.avaliadoUid] === "lideranca" ? "Liderança" : "Liderado";
      [titulo, texto, botao, icone] = [`Avalie ${nome}`, `Você é o gestor. Formulário de ${modelo}: 6 notas e um parecer.`, "Avaliar", icones.avaliar];
    }
    return `<li class="aviso-item cartao-vivo" style="--i:${i}">
      <div class="flex items-start gap-3 min-w-0">
        <span class="aviso-icone" aria-hidden="true"><span class="material-symbols-outlined">${icone}</span></span>
        <div class="min-w-0">
          <p class="registro-titulo">${titulo}</p>
          <p class="registro-detalhe">${texto}</p>
        </div>
      </div>
      <button type="button" class="btn-pilula btn-pilula--solido btn-pilula--compacto shrink-0" data-aviso="${i}">${botao}</button>
    </li>`;
  }).join("");
  el("lista-avisos").querySelectorAll("[data-aviso]").forEach((b) => {
    b.addEventListener("click", (e) => {
      const p = pendencias[Number(b.dataset.aviso)];
      if (p.tipo === "escolher") {
        estado.trocandoColega = true;
        renderProcesso();
        el("secao-processo").scrollIntoView({ behavior: reduzMovimento() ? "auto" : "smooth", block: "start" });
        setTimeout(() => el("escolha-colaborador")?.focus(), reduzMovimento() ? 0 : 400);
      } else {
        abrirGuia({ avaliadoUid: p.avaliadoUid, papel: p.papel, origem: e.currentTarget });
      }
    });
  });
}

/* ------------------------------------------------------------------ */
/* Minha avaliação                                                      */
/* ------------------------------------------------------------------ */

function renderLinhaDoTempo(ciclo) {
  const lista = el("linha-processo");
  const passos = passosDoCiclo(ciclo);
  const atual = passos.findIndex((p) => !p.feito);
  lista.innerHTML = passos.map((p, i) => {
    const situacao = p.feito ? "feito" : i === atual ? "atual" : "pendente";
    const leitura = p.feito ? "concluída" : i === atual ? "em andamento" : "pendente";
    return `<li class="linha-processo-passo" data-estado="${situacao}"${i === atual ? ' aria-current="step"' : ""}>
      <span class="linha-processo-marco" aria-hidden="true">${p.feito ? '<span class="material-symbols-outlined">check</span>' : i + 1}</span>
      <span class="linha-processo-rotulo">${p.rotulo}${p.opcional ? ' <span class="linha-processo-opcional">opcional</span>' : ""}<span class="sr-only">: ${leitura}</span></span>
    </li>`;
  }).join("");
  // O fio é um único pseudo-elemento escalado (transform): só compositor, sem relayout. Dois
  // quadros de espera para a primeira pintura sair com 0 e a transição desenhar o avanço.
  const progresso = progressoDosPassos(passos);
  const aplicar = () => lista.style.setProperty("--progresso", String(progresso));
  if (reduzMovimento()) aplicar();
  else requestAnimationFrame(() => requestAnimationFrame(aplicar));
}

/** Quem pode ser escolhido: qualquer pessoa do diretório, menos a própria e o gestor dela. */
function opcoesDeColegas(selecionado = "", gestorUid = null) {
  const pessoas = estado.diretorio
    .filter((u) => u.uid !== perfil.uid && u.uid !== gestorUid)
    .sort((a, b) => (a.primeiroNome || "").localeCompare(b.primeiroNome || "", "pt-BR"));
  return `<option value="">Selecione uma pessoa</option>` + pessoas.map((u) =>
    `<option value="${escaparHTML(u.uid)}" ${u.uid === selecionado ? "selected" : ""}>${escaparHTML(u.primeiroNome || "Colaborador")}${u.cargo ? `, ${escaparHTML(u.cargo)}` : ""}</option>`
  ).join("");
}

function formEscolha(ciclo, gestorUid) {
  const trocando = !!ciclo?.avaliadorEscolhidoUid;
  return `<form id="form-escolha" class="escolha-avaliador" novalidate>
    <label for="escolha-colaborador" class="label-shinatal">${trocando ? "Trocar o colega" : "Colega que vai avaliar você"}</label>
    <div class="flex flex-col sm:flex-row gap-3">
      <select id="escolha-colaborador" required class="input-shinatal !pl-3 flex-1">${opcoesDeColegas(ciclo?.avaliadorEscolhidoUid, gestorUid)}</select>
      <button type="submit" class="btn-pilula btn-pilula--solido shrink-0">${trocando ? "Salvar troca" : "Confirmar"}</button>
    </div>
    <p class="registro-detalhe">Qualquer pessoa ativa, menos você e o seu gestor. Dá para trocar até ela enviar a avaliação.</p>
  </form>`;
}

/** As três avaliações da pessoa, com quem faz cada uma e a situação. */
function cartoesTres(ciclo) {
  const c = ciclo?.concluidas || {};
  const gestorUid = ciclo?.avaliadorFixoUid || estado.tabela?.pares?.[perfil.uid];
  const colegaUid = ciclo?.avaliadorEscolhidoUid;
  const cartao = ({ titulo, quem, feito, acao = "" }) => `<li class="tres-cartao ${feito ? "tres-cartao--feito" : ""}">
      <div class="tres-cartao-topo"><p class="registro-titulo">${titulo}</p>
        <span class="material-symbols-outlined ${feito ? "tres-ok" : "tres-espera"}" aria-hidden="true">${feito ? icones.feito : icones.pendente}</span></div>
      <p class="registro-detalhe !mt-0">${quem}</p>
      <p class="tres-cartao-estado"><span class="sr-only">Situação: </span>${feito ? "Enviada" : "Pendente"}</p>
      ${acao}
    </li>`;
  const podeTrocar = colegaUid && !c.escolhido && aberto();
  return `<ul class="tres-cartoes">
    ${cartao({ titulo: "Gestor", quem: escaparHTML(nomeDe(gestorUid, { completo: false })), feito: c.fixo })}
    ${cartao({
      titulo: "Colega", feito: c.escolhido,
      quem: colegaUid ? escaparHTML(nomeDe(colegaUid, { completo: false })) : "A escolher",
      acao: podeTrocar ? `<button type="button" id="btn-trocar-colaborador" class="link-trocar">Trocar</button>` : ""
    })}
    ${cartao({
      titulo: "Autoavaliação", quem: "Você", feito: c.auto,
      acao: !c.auto && aberto() ? `<button type="button" id="btn-autoavaliacao" class="btn-pilula btn-pilula--solido btn-pilula--compacto mt-2">Começar</button>` : ""
    })}
  </ul>`;
}

async function renderProcesso() {
  const secao = el("secao-processo");
  if (estado.config === undefined || estado.tabela === undefined || estado.ciclos === undefined) return;
  if (!naTabela()) {
    // Fora da tabela (o Presidente, por exemplo) não há avaliação própria.
    secao.hidden = EH_PRESIDENTE || !estado.ciclos;
    if (!secao.hidden) {
      el("processo-ano").textContent = `Ciclo ${anoDoCiclo()}`;
      el("linha-processo").innerHTML = "";
      el("processo-conteudo").innerHTML = vazio(icones.ninguem, "Você não está na tabela de avaliação deste ano", "A direção define quem é avaliado e por quem. Se você deveria participar, fale com a direção.");
    }
    return;
  }
  secao.hidden = false;
  const ciclo = meuCiclo();
  const conteudo = el("processo-conteudo");
  el("processo-ano").textContent = `Ciclo ${anoDoCiclo()}${textoPrazo() && aberto() ? `, ${textoPrazo()}` : ""}`;
  renderLinhaDoTempo(ciclo);

  if (!ciclo?.notaFechadaEm) {
    let topo = "";
    if (!aberto() && !avaliacoesConcluidas(ciclo)) {
      topo = prazoEncerrado(estado.config)
        ? vazio(icones.espera, "O prazo terminou", "As três avaliações não foram concluídas a tempo. Neste ano a avaliação fica sem nota: sem desconto e sem bônus por avaliação.")
        : vazio(icones.espera, "A avaliação ainda não foi aberta", "Quando o ciclo abrir, você escolhe o colega e faz a sua autoavaliação aqui.");
    } else if (avaliacoesConcluidas(ciclo)) {
      topo = `<div class="fechando-nota" role="status"><span class="fechando-nota-ponto" aria-hidden="true"></span>As três avaliações chegaram. Fechando a sua nota…</div>`;
    } else {
      topo = `<p class="registro-titulo">Faltam ${3 - quantasConcluidas(ciclo)} de 3 avaliações</p>
        <p class="registro-detalhe">A nota fecha sozinha quando as três chegarem. Você vê o resultado aqui.</p>`;
    }
    const precisaEscolher = aberto() && !ciclo?.avaliadorEscolhidoUid;
    conteudo.innerHTML = `${topo}
      ${aberto() || ciclo ? cartoesTres(ciclo) : ""}
      ${precisaEscolher || estado.trocandoColega ? formEscolha(ciclo, ciclo?.avaliadorFixoUid || estado.tabela.pares[perfil.uid]) : ""}`;
    el("btn-trocar-colaborador")?.addEventListener("click", () => { estado.trocandoColega = true; renderProcesso(); el("escolha-colaborador")?.focus(); });
    el("btn-autoavaliacao")?.addEventListener("click", (e) => abrirGuia({ avaliadoUid: perfil.uid, papel: "auto", origem: e.currentTarget }));
    ligarFormEscolha(ciclo);
    return;
  }

  // Nota fechada: busca as avaliações uma vez (são imutáveis) e a devolutiva, se já enviada.
  const primeiraVez = !estado.resultado || estado.resultado.cicloId !== ciclo.id;
  if (primeiraVez) {
    conteudo.innerHTML = `<div class="skeleton h-24 w-full"></div>`;
    try {
      const [respostas, devolutiva] = await Promise.all([
        buscarRespostas(ciclo),
        ciclo.devolutivaEm ? buscarDevolutiva(ciclo.ano, ciclo.uid) : null
      ]);
      estado.resultado = { cicloId: ciclo.id, respostas, devolutiva, revelado: false };
    } catch (erro) {
      console.error(erro);
      conteudo.innerHTML = vazio(icones.erro, "Não foi possível carregar as avaliações", "Recarregue a página para tentar de novo.");
      return;
    }
    if (meuCiclo()?.id !== ciclo.id) return;
  }
  const { respostas } = estado.resultado;
  if (ciclo.devolutivaEm && !estado.resultado.devolutiva) {
    estado.resultado.devolutiva = await buscarDevolutiva(ciclo.ano, ciclo.uid).catch(() => null);
  }
  const revelar = !estado.resultado.revelado;
  estado.resultado.revelado = true;

  const devolutiva = ciclo.devolutivaEm
    ? `<div class="parecer parecer--enviado">
        <p class="rotulo-secao">Sua devolutiva a ${escaparHTML(nomeDe(ciclo.avaliadorFixoUid, { completo: false }))}</p>
        ${estado.resultado.devolutiva ? `<blockquote class="resposta-comentario">${escaparHTML(estado.resultado.devolutiva.texto)}</blockquote>` : ""}
        <p class="registro-detalhe flex items-center gap-1.5"><span class="material-symbols-outlined text-base text-[var(--natal-pinheiro)]" aria-hidden="true">${icones.selo}</span>Enviada em ${dataCurta(ciclo.devolutivaEm)}.</p>
      </div>`
    : `<form id="form-devolutiva" class="parecer" novalidate>
        <label for="devolutiva-texto" class="label-shinatal">Devolutiva a ${escaparHTML(nomeDe(ciclo.avaliadorFixoUid, { completo: false }))} (opcional)</label>
        <p class="registro-detalhe !mt-0 mb-2">Um retorno ao seu gestor sobre a avaliação, como um agradecimento ou o que você pretende melhorar. Não muda a nota. Leem: você, o seu gestor e o Presidente.</p>
        <textarea id="devolutiva-texto" maxlength="${TEXTO_MAXIMO}" rows="4" class="input-shinatal !pl-3"></textarea>
        <div class="flex justify-end mt-3"><button type="submit" class="btn-pilula btn-pilula--solido"><span class="material-symbols-outlined" aria-hidden="true">send</span>Enviar devolutiva</button></div>
      </form>`;

  conteudo.innerHTML = `${blocoNota(ciclo.media, ciclo.conceito, { revelar })}
    <div class="respostas-grade">
      ${blocoResposta("fixo", respostas.fixo, ciclo)}
      ${blocoResposta("escolhido", respostas.escolhido, ciclo, { mostrarNome: false })}
      ${blocoResposta("auto", respostas.auto, ciclo)}
    </div>
    ${devolutiva}`;
  if (revelar) animarMedias(conteudo);

  if (!ciclo.resultadoLidoEm) marcarResultadoLido(ciclo).catch((erro) => console.error("[Shinatal] Falha ao marcar o resultado como lido:", erro));

  el("form-devolutiva")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const botao = e.currentTarget.querySelector("[type=submit]");
    const campo = el("devolutiva-texto");
    const texto = campo.value.trim();
    if (!texto) { mostrarToast("Escreva a devolutiva antes de enviar.", "erro"); campo.focus(); return; }
    const ok = await confirmarAcao({ titulo: "Enviar devolutiva", mensagem: "Depois de enviada, a devolutiva não pode ser alterada.", textoConfirmar: "Enviar" });
    if (!ok) return;
    botao.disabled = true;
    try {
      await enviarDevolutiva(ciclo, texto);
      estado.resultado.devolutiva = { texto };
      mostrarToast("Devolutiva enviada.", "sucesso");
    } catch (erro) {
      console.error(erro);
      mostrarToast(traduzirErro(erro, "Não foi possível enviar a devolutiva."), "erro");
      botao.disabled = false;
    }
  });
}

function ligarFormEscolha(ciclo) {
  const form = el("form-escolha");
  if (!form) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const escolhidoUid = el("escolha-colaborador").value;
    if (!escolhidoUid) { mostrarToast("Escolha uma pessoa.", "erro"); el("escolha-colaborador").focus(); return; }
    if (ciclo && escolhidoUid === ciclo.avaliadorEscolhidoUid) { estado.trocandoColega = false; renderProcesso(); return; }
    const botao = form.querySelector("[type=submit]");
    botao.disabled = true;
    try {
      await escolherColega({ ano: anoDoCiclo(), uid: perfil.uid, tabela: estado.tabela, escolhidoUid, ciclo });
      estado.trocandoColega = false;
      mostrarToast(`${nomeDe(escolhidoUid, { completo: false })} vai avaliar você.`, "sucesso");
    } catch (erro) {
      console.error(erro);
      mostrarToast(traduzirErro(erro, "Não foi possível salvar a escolha. Confira se a pessoa está ativa."), "erro");
      botao.disabled = false;
    }
  });
}

/* ------------------------------------------------------------------ */
/* Minha equipe (gestores)                                              */
/* ------------------------------------------------------------------ */

function renderEquipe() {
  const secao = el("secao-equipe");
  const liderados = estado.tabela ? lideradosDe(estado.tabela, perfil.uid) : [];
  // O Presidente acompanha todos no painel; aqui fica para os demais gestores.
  if (EH_PRESIDENTE || !liderados.length || estado.ciclos === undefined) { secao.hidden = true; return; }
  secao.hidden = false;
  const linhas = liderados
    .map((uid) => ({ uid, ciclo: cicloDe(uid) }))
    .sort((a, b) => nomeDe(a.uid).localeCompare(nomeDe(b.uid), "pt-BR"));
  const avaliados = linhas.filter((l) => l.ciclo?.concluidas?.fixo).length;
  const devolutivas = linhas.filter((l) => l.ciclo?.devolutivaEm).length;
  el("equipe-resumo").textContent = `${avaliados} de ${linhas.length} avaliados · ${devolutivas} de ${linhas.length} devolutivas`;
  el("lista-equipe").innerHTML = linhas.map(({ uid, ciclo }, i) => {
    const avaliou = !!ciclo?.concluidas?.fixo;
    const acao = !avaliou && aberto()
      ? `<button type="button" class="btn-pilula btn-pilula--solido btn-pilula--compacto" data-equipe-avaliar="${escaparHTML(uid)}">Avaliar</button>`
      : ciclo?.devolutivaEm
        ? `<button type="button" class="btn-pilula btn-pilula--vidro btn-pilula--compacto" data-equipe-devolutiva="${escaparHTML(uid)}"><span class="material-symbols-outlined" aria-hidden="true">${icones.carta}</span>Ler devolutiva</button>`
        : "";
    return `<li class="equipe-item cartao-vivo" style="--i:${i}">
      ${avatar(uid)}
      <div class="min-w-0 flex-1">
        <p class="registro-titulo truncate">${escaparHTML(nomeDe(uid))}</p>
        <p class="registro-detalhe !mt-0">${avaliou ? "Você já avaliou" : "Falta a sua avaliação"}${ciclo?.notaFechadaEm ? " · nota fechada" : ""}</p>
      </div>
      <span class="badge ${avaliou ? "badge-sucesso" : "badge-atencao"} hidden sm:inline-flex">${avaliou ? "Avaliado" : "Pendente"}</span>
      ${acao}
    </li>`;
  }).join("");
}

el("lista-equipe").addEventListener("click", (e) => {
  const avaliar = e.target.closest("[data-equipe-avaliar]");
  if (avaliar) { abrirGuia({ avaliadoUid: avaliar.dataset.equipeAvaliar, papel: "fixo", origem: avaliar }); return; }
  const ler = e.target.closest("[data-equipe-devolutiva]");
  if (ler) abrirDevolutivaDoLiderado(ler.dataset.equipeDevolutiva);
});

async function abrirDevolutivaDoLiderado(uid) {
  const ciclo = cicloDe(uid);
  if (!ciclo) return;
  el("respostas-titulo").textContent = `Devolutiva de ${nomeDe(uid, { completo: false })}`;
  const corpo = el("respostas-corpo");
  el("respostas-rodape").hidden = true;
  corpo.innerHTML = `<div class="skeleton h-24 w-full"></div>`;
  abrirModal("modal-respostas");
  try {
    const d = await buscarDevolutiva(ciclo.ano, uid);
    corpo.innerHTML = d
      ? `<p class="registro-detalhe !mt-0">Enviada em ${dataCurta(ciclo.devolutivaEm)}.</p><blockquote class="resposta-comentario">${escaparHTML(d.texto)}</blockquote>`
      : vazio(icones.carta, "Ainda sem devolutiva");
  } catch (erro) {
    console.error(erro);
    corpo.innerHTML = vazio(icones.erro, "Não foi possível carregar a devolutiva");
  }
}

/* ------------------------------------------------------------------ */
/* Modais                                                               */
/* ------------------------------------------------------------------ */

let origemDoModal = null;
function abrirModal(id, origem = null) {
  const m = el(id);
  origemDoModal = origem || document.activeElement;
  // O modal nasce do botão que o abriu (transform-origin no ponto do clique).
  const caixa = m.querySelector(".modal-avaliar-caixa");
  if (caixa && origem?.getBoundingClientRect) {
    const r = origem.getBoundingClientRect();
    const cx = window.innerWidth / 2, cy = window.innerHeight / 2;
    caixa.style.setProperty("--origem-x", `${Math.round(r.left + r.width / 2 - cx)}px`);
    caixa.style.setProperty("--origem-y", `${Math.round(r.top + r.height / 2 - cy)}px`);
  }
  m.classList.remove("hidden");
  m.classList.add("flex");
  m.querySelector("[data-fechar-modal]")?.focus({ preventScroll: true });
}
function fecharModal(id) {
  const m = el(id);
  m.classList.add("hidden");
  m.classList.remove("flex");
  if (id === "modal-avaliar") estado.guia = null;
  origemDoModal?.focus?.({ preventScroll: true });
}

document.addEventListener("click", (e) => {
  if (e.target.closest("[data-fechar-modal]")) {
    const modal = e.target.closest('[role="dialog"]');
    if (modal) fecharModal(modal.id);
  } else if (e.target.matches('[role="dialog"][id^="modal-"]')) {
    fecharModal(e.target.id); // clique no fundo escurecido
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const aberto = document.querySelector('[role="dialog"][id^="modal-"]:not(.hidden)');
  if (aberto) fecharModal(aberto.id);
});

/* ------------------------------------------------------------------ */
/* Formulário guiado: uma pergunta por vez                              */
/* ------------------------------------------------------------------ */

const chaveRascunho = (g) => `shinatal:avaliacao:${g.ano}:${g.avaliadoUid}:${g.papel}:${perfil.uid}`;

function salvarRascunho() {
  const g = estado.guia;
  if (!g) return;
  try { localStorage.setItem(chaveRascunho(g), JSON.stringify({ notas: g.notas, texto: g.texto })); } catch { /* armazenamento cheio ou bloqueado */ }
}
function lerRascunho(g) {
  try { return JSON.parse(localStorage.getItem(chaveRascunho(g)) || "null"); } catch { return null; }
}
function apagarRascunho(g) {
  try { localStorage.removeItem(chaveRascunho(g)); } catch { /* sem armazenamento */ }
}

function abrirGuia({ avaliadoUid, papel: papelAvaliador, origem }) {
  const ciclo = cicloDe(avaliadoUid);
  const modelo = papelAvaliador === "fixo"
    ? (estado.tabela?.modelos?.[avaliadoUid] === "lideranca" ? "lideranca" : "liderado")
    : modeloDoPapel(papelAvaliador, ciclo);
  const perguntas = perguntasDoModelo(estado.config, modelo);
  const qtdNotas = NOTAS_POR_MODELO[modelo];
  const passos = [
    ...Array.from({ length: qtdNotas }, (_, i) => ({ tipo: "nota", i })),
    { tipo: "texto", i: qtdNotas < perguntas.length ? qtdNotas : null }, // 6ª pergunta ou parecer do gestor
    { tipo: "resumo" }
  ];
  const guia = { ano: anoDoCiclo(), avaliadoUid, papel: papelAvaliador, modelo, perguntas, qtdNotas, passos, atual: 0, notas: Array(qtdNotas).fill(null), texto: "", direcao: 1 };
  const rascunho = lerRascunho(guia);
  if (rascunho?.notas?.length === qtdNotas) { guia.notas = rascunho.notas; guia.texto = rascunho.texto || ""; }
  estado.guia = guia;
  const alvo = papelAvaliador === "auto" ? "Sua autoavaliação" : `Avaliação de ${nomeDe(avaliadoUid)}`;
  el("avaliar-papel").innerHTML = `<span class="rotulo-numero" aria-hidden="true">${String(guia.ano).slice(-2)}</span><span class="fio-natal" aria-hidden="true"></span><span>${escaparHTML(ROTULOS_MODELO[modelo])}</span>`;
  el("avaliar-titulo").textContent = alvo;
  // Retoma do primeiro passo sem resposta.
  const primeiraVazia = guia.notas.findIndex((n) => n === null);
  guia.atual = primeiraVazia >= 0 ? primeiraVazia : guia.passos.length - 2;
  el("guia-enviar").disabled = false;
  renderPassoGuia({ animar: false });
  abrirModal("modal-avaliar", origem);
  if (rascunho && rascunho.notas?.some((n) => n !== null)) mostrarToast("Rascunho recuperado deste aparelho.", "info");
}

function renderPassoGuia({ animar = true } = {}) {
  const g = estado.guia;
  if (!g) return;
  const passo = g.passos[g.atual];
  const total = g.passos.length - 1; // o resumo não conta como pergunta
  const numero = Math.min(g.atual + 1, total);
  el("guia-passo").textContent = passo.tipo === "resumo" ? "Confira antes de enviar" : `Pergunta ${numero} de ${total}`;
  el("guia-progresso-barra").style.setProperty("--fracao", String(passo.tipo === "resumo" ? 1 : g.atual / total));
  atualizarPrevia();

  let html;
  if (passo.tipo === "nota") {
    const i = passo.i;
    html = `<fieldset class="pergunta-avaliacao guia-passo" data-passo="${g.atual}">
      <legend><span class="pergunta-numero">${String(i + 1).padStart(2, "0")}</span><span>${textoPergunta(g.perguntas[i])}</span></legend>
      <div class="escala-nota escala-nota--grande">
        ${Array.from({ length: NOTA_MAXIMA + 1 }, (_, n) => `
          <label class="escala-opcao">
            <input type="radio" name="nota-guia" value="${n}" class="sr-only" ${g.notas[i] === n ? "checked" : ""} aria-label="${n}, ${ROTULO_NOTA[n]}" />
            <span>${rostinho(n)}<b>${n}</b></span>
          </label>`).join("")}
      </div>
      <div class="escala-legenda" aria-hidden="true"><span>${ROTULO_NOTA[0]}</span><span>${ROTULO_NOTA[5]}</span></div>
    </fieldset>`;
  } else if (passo.tipo === "texto") {
    const rotulo = passo.i !== null ? textoPergunta(g.perguntas[passo.i]) : "Escreva o seu parecer sobre o ano desta pessoa";
    const ajuda = passo.i !== null
      ? (g.papel === "auto" ? "Só você e o Presidente leem." : `${nomeDe(g.avaliadoUid, { completo: false })} lê sem saber que foi você.`)
      : `${nomeDe(g.avaliadoUid, { completo: false })} lê este parecer junto com as notas.`;
    html = `<div class="guia-passo" data-passo="${g.atual}">
      <label for="guia-texto" class="pergunta-avaliacao-legenda"><span class="pergunta-numero">${passo.i !== null ? "06" : "✎"}</span><span>${rotulo}</span></label>
      <textarea id="guia-texto" class="input-shinatal !pl-3 mt-3" rows="6" maxlength="${TEXTO_MAXIMO}" aria-describedby="guia-texto-ajuda">${escaparHTML(g.texto)}</textarea>
      <p id="guia-texto-ajuda" class="registro-detalhe flex justify-between gap-3"><span>${escaparHTML(ajuda)}</span></p>
    </div>`;
  } else {
    html = `<div class="guia-passo guia-resumo" data-passo="${g.atual}">
      <ol class="notas-lista">
        ${g.notas.map((n, i) => `<li class="nota-item">
          <span class="nota-pergunta">${escaparHTML(partesDaPergunta(g.perguntas[i]).titulo || g.perguntas[i])}</span>
          <span class="nota-barra" aria-hidden="true"><span style="--nota:${(n ?? 0) / NOTA_MAXIMA}"></span></span>
          <button type="button" class="nota-valor nota-valor--editar" data-ir-para="${i}" aria-label="Pergunta ${i + 1}: nota ${n}. Alterar">${rostinho(n)}${n}</button>
        </li>`).join("")}
      </ol>
      <p class="rotulo-secao mt-4">${passo.i === null && g.papel === "fixo" ? "Parecer" : "Resposta escrita"}</p>
      <blockquote class="resposta-comentario">${escaparHTML(g.texto)}</blockquote>
      <p class="aviso-envio"><span class="material-symbols-outlined" aria-hidden="true">${icones.fechar}</span>Depois de enviada, a avaliação não pode ser alterada.</p>
    </div>`;
  }

  const palco = el("avaliar-perguntas");
  const trocar = () => {
    palco.innerHTML = html;
    const novo = palco.querySelector(".guia-passo");
    if (animar && !reduzMovimento()) {
      novo.dataset.entrada = g.direcao > 0 ? "frente" : "tras";
      requestAnimationFrame(() => requestAnimationFrame(() => delete novo.dataset.entrada));
    }
    ligarPasso();
  };
  const antigo = palco.querySelector(".guia-passo");
  if (animar && antigo && !reduzMovimento()) {
    antigo.dataset.saida = g.direcao > 0 ? "frente" : "tras";
    setTimeout(trocar, 140);
  } else {
    trocar();
  }

  el("guia-voltar").disabled = g.atual === 0;
  el("guia-avancar").hidden = passo.tipo === "resumo";
  el("guia-enviar").hidden = passo.tipo !== "resumo";
  el("guia-auto-avancar").closest("label").hidden = passo.tipo !== "nota";
}

function ligarPasso() {
  const g = estado.guia;
  const passo = g.passos[g.atual];
  if (passo.tipo === "nota") {
    const marcado = el("avaliar-perguntas").querySelector('input[name="nota-guia"]:checked')
      || el("avaliar-perguntas").querySelector('input[name="nota-guia"]');
    marcado?.focus({ preventScroll: true });
  } else if (passo.tipo === "texto") {
    const campo = el("guia-texto");
    campo.addEventListener("input", () => { g.texto = campo.value; campo.removeAttribute("aria-invalid"); salvarRascunho(); });
    campo.focus({ preventScroll: true });
  } else {
    el("avaliar-perguntas").querySelectorAll("[data-ir-para]").forEach((b) => {
      b.addEventListener("click", () => irParaPasso(Number(b.dataset.irPara)));
    });
    el("guia-enviar").focus({ preventScroll: true });
  }
}

function irParaPasso(indice) {
  const g = estado.guia;
  if (!g || indice < 0 || indice >= g.passos.length) return;
  g.direcao = indice >= g.atual ? 1 : -1;
  g.atual = indice;
  renderPassoGuia();
}

function passoValido() {
  const g = estado.guia;
  const passo = g.passos[g.atual];
  if (passo.tipo === "nota" && g.notas[passo.i] === null) {
    mostrarToast("Escolha uma nota de 0 a 5 para seguir.", "erro");
    el("avaliar-perguntas").querySelector("fieldset")?.setAttribute("data-invalida", "");
    return false;
  }
  if (passo.tipo === "texto" && g.texto.trim().length < TEXTO_MINIMO) {
    mostrarToast("Escreva a resposta para seguir.", "erro");
    el("guia-texto")?.setAttribute("aria-invalid", "true");
    el("guia-texto")?.focus();
    return false;
  }
  return true;
}

let temporizadorAvanco = null;
el("avaliar-perguntas").addEventListener("change", (e) => {
  const g = estado.guia;
  if (!g || !e.target.matches('input[name="nota-guia"]')) return;
  const passo = g.passos[g.atual];
  g.notas[passo.i] = Number(e.target.value);
  e.target.closest("fieldset")?.removeAttribute("data-invalida");
  salvarRascunho();
  atualizarPrevia();
  clearTimeout(temporizadorAvanco);
  if (el("guia-auto-avancar").checked) {
    // Pausa curta para a carinha "assentar" antes de seguir; um novo clique reinicia a contagem.
    temporizadorAvanco = setTimeout(() => { if (estado.guia === g && g.passos[g.atual] === passo) irParaPasso(g.atual + 1); }, reduzMovimento() ? 150 : 420);
  }
});

el("guia-avancar").addEventListener("click", () => { if (passoValido()) irParaPasso(estado.guia.atual + 1); });
el("guia-voltar").addEventListener("click", () => irParaPasso(estado.guia.atual - 1));

function atualizarPrevia() {
  const g = estado.guia;
  if (!g) return;
  const media = mediaParcial(g.notas);
  const alvo = el("avaliar-media-previa");
  alvo.innerHTML = media === null ? "" : `Média <b data-previa>${formatarNota(media)}</b>`;
}

el("form-avaliar").addEventListener("submit", async (e) => {
  e.preventDefault();
  const g = estado.guia;
  if (!g) return;
  const faltando = g.notas.findIndex((n) => n === null);
  if (faltando >= 0) { irParaPasso(faltando); mostrarToast(`Falta a nota da pergunta ${faltando + 1}.`, "erro"); return; }
  if (g.texto.trim().length < TEXTO_MINIMO) { irParaPasso(g.passos.length - 2); return; }
  const botao = el("guia-enviar");
  botao.disabled = true;
  try {
    await enviarAvaliacao({
      ano: g.ano, avaliadoUid: g.avaliadoUid, papel: g.papel, tabela: estado.tabela, avaliadorUid: perfil.uid,
      perguntas: g.perguntas, notas: g.notas, comentario: g.texto.trim()
    });
    apagarRascunho(g);
    fecharModal("modal-avaliar");
    mostrarToast(g.papel === "auto" ? "Autoavaliação enviada." : "Avaliação enviada. Obrigado!", "sucesso");
  } catch (erro) {
    console.error(erro);
    mostrarToast(traduzirErro(erro, "Não foi possível enviar a avaliação."), "erro");
    botao.disabled = false;
  }
});

/* ------------------------------------------------------------------ */
/* Acompanhamento (Presidente)                                          */
/* ------------------------------------------------------------------ */

function pessoasDaTabela() {
  return Object.keys(estado.tabela?.pares || {})
    .sort((a, b) => nomeDe(a).localeCompare(nomeDe(b), "pt-BR"));
}

function renderGestao() {
  const secao = el("secao-gestao");
  if (!EH_PRESIDENTE || estado.config === undefined || estado.tabela === undefined || estado.ciclos === undefined) { secao.hidden = true; return; }
  secao.hidden = false;
  const pessoas = pessoasDaTabela();
  const encerrado = prazoEncerrado(estado.config);
  const fechadas = pessoas.filter((uid) => cicloDe(uid)?.notaFechadaEm).length;
  const devolutivas = pessoas.filter((uid) => cicloDe(uid)?.devolutivaEm).length;
  const faltando = pessoas.length - fechadas;

  el("gestao-ciclo").innerHTML = `<div class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
      <div class="gestao-numeros">
        <div><p class="stat-rotulo">Na tabela</p><p class="stat-valor">${pessoas.length}</p></div>
        <div><p class="stat-rotulo">Nota fechada</p><p class="stat-valor">${fechadas}</p></div>
        <div><p class="stat-rotulo">Faltando</p><p class="stat-valor">${faltando}</p></div>
        <div><p class="stat-rotulo">Devolutivas</p><p class="stat-valor">${devolutivas}</p></div>
      </div>
      ${controlesCiclo("gestao")}
    </div>`;
  ligarControlesCiclo("gestao");

  const termo = el("busca-gestao").value.trim().toLowerCase();
  const linhas = pessoas.filter((uid) => {
    const c = cicloDe(uid);
    if (estado.filtroGestao === "faltando" && c?.notaFechadaEm) return false;
    if (estado.filtroGestao === "fechadas" && !c?.notaFechadaEm) return false;
    const u = estado.usuarios.get(uid);
    return !termo || `${u?.nome || nomeDe(uid)} ${u?.cargo || ""}`.toLowerCase().includes(termo);
  });
  el("corpo-gestao").innerHTML = linhas.length ? linhas.map((uid, i) => {
    const ciclo = cicloDe(uid);
    const u = estado.usuarios.get(uid);
    const etapa = etapaDoCiclo(ciclo, encerrado);
    const classe = { aguardando: "badge-neutro", avaliacao: "badge-info", nota: "badge-sucesso", devolutiva: "badge-sucesso", sem_nota: "badge-perigo" }[etapa.chave];
    const c = ciclo?.concluidas || {};
    const ponto = (feito, rotulo) => `<span class="ponto-avaliacao ${feito ? "ponto-avaliacao--feito" : ""}" title="${rotulo}: ${feito ? "enviada" : "pendente"}"><span class="sr-only">${rotulo}: ${feito ? "enviada" : "pendente"}. </span><span aria-hidden="true">${rotulo.slice(0, 1)}</span></span>`;
    const gestorUid = estado.tabela.pares[uid];
    const presidentePendente = gestorUid === perfil.uid && !c.fixo && aberto();
    const nota = ciclo?.notaFechadaEm
      ? `<span class="nota-tabela">${formatarNota(ciclo.media)}</span><span class="badge ${classeConceito(ciclo.conceito)} ml-2">${ROTULOS_CONCEITO[ciclo.conceito]}</span>`
      : `<span class="registro-detalhe !mt-0">Não informado</span>`;
    return `<tr class="linha-viva" style="--i:${Math.min(i, 8)}">
      <td class="celula-principal" data-rotulo="Pessoa">
        <div class="flex items-center gap-3 min-w-0">${avatar(uid)}
          <div class="min-w-0"><p class="registro-titulo truncate">${escaparHTML(u?.nome || nomeDe(uid))}</p>
          <p class="registro-detalhe truncate">Gestor: ${escaparHTML(gestorUid === perfil.uid ? "você" : nomeDe(gestorUid, { completo: false }))} · ${escaparHTML(ROTULOS_MODELO[estado.tabela.modelos[uid] || "liderado"])}</p></div>
        </div>
      </td>
      <td data-rotulo="Avaliações"><div class="pontos-avaliacao">${ponto(c.fixo, "Gestor")}${ponto(c.escolhido, "Colega")}${ponto(c.auto, "Autoavaliação")}</div>
        <p class="registro-detalhe !mt-1 truncate">Colega: ${ciclo?.avaliadorEscolhidoUid ? escaparHTML(nomeDe(ciclo.avaliadorEscolhidoUid, { completo: false })) : "a escolher"}</p></td>
      <td data-rotulo="Etapa"><span class="badge ${classe}">${etapa.rotulo}</span></td>
      <td class="num" data-rotulo="Nota">${nota}</td>
      <td class="celula-acoes">
        <div class="flex justify-end gap-2">
          ${presidentePendente ? `<button type="button" class="btn-pilula btn-pilula--solido btn-pilula--compacto" data-avaliar="${escaparHTML(uid)}">Avaliar</button>` : ""}
          ${ciclo && quantasConcluidas(ciclo) ? `<button type="button" class="btn-pilula btn-pilula--vidro btn-pilula--compacto" data-respostas="${escaparHTML(uid)}">Ver respostas</button>` : ""}
          ${ciclo ? botaoRemover(uid) : ""}
        </div>
      </td>
    </tr>`;
  }).join("") : `<tr><td colspan="5">${vazio(icones.ninguem, termo ? "Ninguém encontrado" : "Ninguém nesta lista")}</td></tr>`;
}

el("busca-gestao").addEventListener("input", debounce(renderGestao, 150));
el("filtros-gestao").addEventListener("click", (e) => {
  const b = e.target.closest("[data-filtro]");
  if (!b) return;
  estado.filtroGestao = b.dataset.filtro;
  el("filtros-gestao").querySelectorAll("[data-filtro]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  renderGestao();
});
el("corpo-gestao").addEventListener("click", (e) => {
  const avaliar = e.target.closest("[data-avaliar]");
  if (avaliar) { abrirGuia({ avaliadoUid: avaliar.dataset.avaliar, papel: "fixo", origem: avaliar }); return; }
  const ver = e.target.closest("[data-respostas]");
  if (ver) { abrirRespostas(ver.dataset.respostas); return; }
  const cancelar = e.target.closest("[data-cancelar-avaliacao]");
  if (cancelar) cancelarAvaliacaoDe(cancelar.dataset.cancelarAvaliacao, cancelar);
});

// TEMPORÁRIO (fase de testes): apaga a avaliação da pessoa para refazer do zero.
function botaoRemover(uid) {
  const nome = escaparHTML(nomeDe(uid, { completo: false }));
  return `<button type="button" class="btn-pilula btn-pilula--vidro btn-pilula--compacto btn-remover" data-cancelar-avaliacao="${escaparHTML(uid)}" aria-label="Remover a avaliação de ${nome}"><span class="material-symbols-outlined" aria-hidden="true">${icones.remover}</span>Remover avaliação</button>`;
}

/** Admin não vê o painel de notas: remove por esta lista, montada só com a tabela de gestores. */
function renderRemover() {
  const secao = el("secao-remover");
  if (papel !== "admin" || !estado.tabela) { secao.hidden = true; return; }
  secao.hidden = false;
  el("lista-remover").innerHTML = pessoasDaTabela().map((uid) => `<li class="remover-item">
      ${avatar(uid)}<span class="registro-titulo truncate flex-1 min-w-0">${escaparHTML(nomeDe(uid))}</span>${botaoRemover(uid)}
    </li>`).join("");
}
el("lista-remover").addEventListener("click", (e) => {
  const b = e.target.closest("[data-cancelar-avaliacao]");
  if (b) cancelarAvaliacaoDe(b.dataset.cancelarAvaliacao, b);
});

async function cancelarAvaliacaoDe(uid, botao) {
  const nome = nomeDe(uid, { completo: false });
  const ok = await confirmarAcao({ titulo: `Remover a avaliação de ${nome}`, mensagem: "Apaga a escolha do colega, as avaliações enviadas, a nota e a devolutiva deste ano. A pessoa recomeça do zero. Não dá para desfazer.", textoConfirmar: "Remover avaliação", perigo: true });
  if (!ok) return;
  botao.disabled = true;
  try {
    await cancelarAvaliacao(anoDoCiclo(), uid);
    estado.fechando.delete(`${anoDoCiclo()}_${uid}`);
    mostrarToast(`Avaliação de ${nome} removida.`, "sucesso");
    botao.disabled = false;
    import("../fundo-service.js")
      .then(({ recalcularEPublicarFundo }) => recalcularEPublicarFundo({ anoExercicio: anoDoCiclo(), atualizadoPorUid: perfil.uid, soSeMudou: true }))
      .catch((erro) => console.error("[Shinatal] Falha ao republicar o fundo após o cancelamento:", erro));
  } catch (erro) {
    console.error(erro);
    mostrarToast("Não foi possível remover a avaliação.", "erro");
    botao.disabled = false;
  }
}

/** Prazo e abrir/fechar o ciclo (painel do Presidente e cartão de formulários do Admin). */
function controlesCiclo(prefixo) {
  const estaAberto = aberto();
  return `<div class="controles-ciclo">
    <label class="controles-ciclo-prazo"><span class="label-shinatal !mb-1">Prazo final</span>
      <input type="date" id="${prefixo}-prazo" class="input-shinatal !pl-3 !py-2" value="${prazoComoData(estado.config)}" /></label>
    <button type="button" id="${prefixo}-salvar-prazo" class="btn-pilula btn-pilula--vidro btn-pilula--compacto">Salvar prazo</button>
    <button type="button" id="${prefixo}-ciclo" class="btn-pilula ${estaAberto ? "btn-pilula--vidro" : "btn-pilula--solido"} btn-pilula--compacto">
      <span class="material-symbols-outlined" aria-hidden="true">${estaAberto ? icones.fechar : icones.abrir}</span>${estaAberto ? `Fechar ciclo ${anoDoCiclo()}` : `Abrir ciclo ${ANO_CORRENTE}`}
    </button>
  </div>`;
}

function modelosAtuais() {
  return Object.fromEntries(MODELOS.map((m) => [m, [...perguntasDoModelo(estado.config, m)]]));
}

function ligarControlesCiclo(prefixo) {
  el(`${prefixo}-ciclo`)?.addEventListener("click", alternarCiclo);
  el(`${prefixo}-salvar-prazo`)?.addEventListener("click", async (e) => {
    const botao = e.currentTarget;
    const prazo = el(`${prefixo}-prazo`).value || null;
    botao.disabled = true;
    try {
      await salvarConfig({ ativo: !!estado.config?.ativo, ano: anoDoCiclo(), modelos: modelosAtuais(), prazo }, perfil.uid);
      mostrarToast(prazo ? `Prazo salvo: ${prazo.split("-").reverse().join("/")}, 23h59.` : "Prazo removido.", "sucesso");
    } catch (erro) {
      console.error(erro);
      mostrarToast("Não foi possível salvar o prazo.", "erro");
    } finally {
      botao.disabled = false;
    }
  });
}

async function alternarCiclo(e) {
  const botao = e.currentTarget;
  const abrir = !aberto();
  const ano = abrir ? ANO_CORRENTE : anoDoCiclo();
  const prazoCampo = document.querySelector('[id$="-prazo"]')?.value || prazoComoData(estado.config) || null;
  const ok = await confirmarAcao(abrir
    ? { titulo: `Abrir ciclo ${ano}`, mensagem: `Cada pessoa da tabela escolhe o colega e faz a autoavaliação, e os gestores avaliam as equipes.${prazoCampo ? ` Prazo: ${prazoCampo.split("-").reverse().join("/")}, 23h59.` : " Sem prazo definido."}`, textoConfirmar: "Abrir ciclo" }
    : { titulo: `Fechar ciclo ${ano}`, mensagem: "Novas escolhas e avaliações ficam bloqueadas. Notas de quem já tem as três avaliações continuam fechando.", textoConfirmar: "Fechar ciclo", perigo: true });
  if (!ok) return;
  botao.disabled = true;
  try {
    await salvarConfig({ ativo: abrir, ano, modelos: modelosAtuais(), prazo: prazoCampo }, perfil.uid);
    mostrarToast(abrir ? `Ciclo ${ano} aberto.` : `Ciclo ${ano} fechado.`, "sucesso");
  } catch (erro) {
    console.error(erro);
    mostrarToast("Não foi possível atualizar o ciclo. Confira se o prazo não está no passado.", "erro");
    botao.disabled = false;
  }
}

async function abrirRespostas(uid) {
  const ciclo = cicloDe(uid);
  if (!ciclo) return;
  el("respostas-titulo").textContent = `Avaliação de ${nomeDe(uid)}`;
  const corpo = el("respostas-corpo");
  const rodape = el("respostas-rodape");
  corpo.innerHTML = `<div class="skeleton h-24 w-full"></div>`;
  rodape.hidden = true;
  abrirModal("modal-respostas");
  let respostas, devolutiva;
  try {
    [respostas, devolutiva] = await Promise.all([buscarRespostas(ciclo), ciclo.devolutivaEm ? buscarDevolutiva(ciclo.ano, uid) : null]);
  } catch (erro) {
    console.error(erro);
    corpo.innerHTML = vazio(icones.erro, "Não foi possível carregar as avaliações");
    return;
  }
  const etapa = etapaDoCiclo(ciclo, prazoEncerrado(estado.config));
  const mG = mediaDaAvaliacao(respostas.fixo), mA = mediaDaAvaliacao(respostas.auto);
  const comparacao = mG !== null && mA !== null
    ? `<div class="comparacao-auto">
        <p class="rotulo-secao">Autoavaliação × gestor</p>
        <div class="comparacao-barras">
          <span>Autoavaliação</span><span class="nota-barra" aria-hidden="true"><span style="--nota:${mA / NOTA_MAXIMA}"></span></span><b>${formatarNota(mA)}</b>
          <span>Gestor</span><span class="nota-barra" aria-hidden="true"><span style="--nota:${mG / NOTA_MAXIMA}"></span></span><b>${formatarNota(mG)}</b>
        </div>
        <p class="registro-detalhe">${Math.abs(mA - mG) < 0.5 ? "Percepções alinhadas." : mA > mG ? `A pessoa se avaliou ${formatarNota(Math.round((mA - mG) * 10) / 10)} acima do gestor.` : `A pessoa se avaliou ${formatarNota(Math.round((mG - mA) * 10) / 10)} abaixo do gestor.`}</p>
      </div>`
    : "";
  corpo.innerHTML = `
    <div class="flex flex-wrap items-center gap-2 mb-4"><span class="badge badge-neutro">${etapa.rotulo}</span></div>
    ${ciclo.notaFechadaEm ? blocoNota(ciclo.media, ciclo.conceito) : `<p class="registro-detalhe mb-4">A nota fecha quando as três avaliações chegarem (${quantasConcluidas(ciclo)} de 3).</p>`}
    ${comparacao}
    <div class="respostas-grade respostas-grade--tres">
      ${PAPEIS.map((p) => blocoResposta(p, respostas[p], ciclo)).join("")}
    </div>
    <div class="parecer parecer--enviado">
      <p class="rotulo-secao">Devolutiva ao gestor</p>
      ${devolutiva ? `<blockquote class="resposta-comentario">${escaparHTML(devolutiva.texto)}</blockquote>` : `<p class="registro-detalhe">Ainda não enviada (opcional).</p>`}
    </div>`;
}

/* ------------------------------------------------------------------ */
/* Formulários (Presidente e Admin): uma pergunta por vez, com o lápis  */
/* ------------------------------------------------------------------ */

function renderPerguntas() {
  const secao = el("secao-perguntas");
  if (!PODE_EDITAR_PERGUNTAS || estado.config === undefined) { secao.hidden = true; return; }
  secao.hidden = false;
  if (!EH_PRESIDENTE) {
    el("ciclo-admin").innerHTML = controlesCiclo("admin");
    ligarControlesCiclo("admin");
  }
  // Não reescreve a lista enquanto alguém edita: apagaria o que está sendo digitado.
  if (estado.editandoPergunta !== null) return;
  el("abas-modelos").innerHTML = MODELOS.map((m) => `<button type="button" role="tab" class="segmentado-opcao" id="aba-${m}" data-modelo="${m}" aria-selected="${m === estado.modeloAberto}" aria-pressed="${m === estado.modeloAberto}">${escaparHTML(ROTULOS_MODELO[m])}</button>`).join("");
  const m = estado.modeloAberto;
  el("modelo-descricao").textContent = `${DESCRICAO_MODELO[m]}. ${NOTAS_POR_MODELO[m] === 6 ? "6 perguntas com nota." : "5 perguntas com nota e 1 de texto."}`;
  el("lista-perguntas").innerHTML = perguntasDoModelo(estado.config, m).map((p, i) => `
    <li class="pergunta-editavel" data-indice="${i}">
      <span class="pergunta-numero">${String(i + 1).padStart(2, "0")}</span>
      <div class="pergunta-editavel-texto">
        <p>${textoPergunta(p)}</p>
        <span class="pergunta-tipo">${i >= NOTAS_POR_MODELO[m] ? "Texto" : "Nota 0 a 5"}</span>
      </div>
      <button type="button" class="btn-icone btn-lapis" data-editar="${i}" aria-label="Editar a pergunta ${i + 1}"><span class="material-symbols-outlined" aria-hidden="true">${icones.editar}</span></button>
    </li>`).join("");
}

el("abas-modelos").addEventListener("click", (e) => {
  const b = e.target.closest("[data-modelo]");
  if (!b || estado.editandoPergunta !== null) return;
  estado.modeloAberto = b.dataset.modelo;
  renderPerguntas();
});

el("lista-perguntas").addEventListener("click", async (e) => {
  const editar = e.target.closest("[data-editar]");
  if (editar && estado.editandoPergunta === null) {
    const i = Number(editar.dataset.editar);
    estado.editandoPergunta = i;
    const item = editar.closest(".pergunta-editavel");
    const atual = perguntasDoModelo(estado.config, estado.modeloAberto)[i];
    item.classList.add("pergunta-editavel--ativa");
    item.querySelector(".pergunta-editavel-texto").innerHTML = `
      <label for="editar-pergunta" class="sr-only">Texto da pergunta ${i + 1}</label>
      <textarea id="editar-pergunta" class="input-shinatal !pl-3" rows="3" maxlength="${PERGUNTA_MAXIMA}">${escaparHTML(atual)}</textarea>
      <div class="pergunta-editavel-acoes">
        <button type="button" class="btn-pilula btn-pilula--vidro btn-pilula--compacto" data-cancelar><span class="material-symbols-outlined" aria-hidden="true">${icones.cancelar}</span>Cancelar</button>
        <button type="button" class="btn-pilula btn-pilula--solido btn-pilula--compacto" data-salvar><span class="material-symbols-outlined" aria-hidden="true">${icones.salvar}</span>Salvar</button>
      </div>`;
    editar.hidden = true;
    const campo = el("editar-pergunta");
    campo.focus();
    campo.setSelectionRange(campo.value.length, campo.value.length);
    campo.addEventListener("keydown", (ev) => { if (ev.key === "Escape") { ev.stopPropagation(); cancelarEdicao(); } });
    return;
  }
  if (e.target.closest("[data-cancelar]")) { cancelarEdicao(); return; }
  if (e.target.closest("[data-salvar]")) {
    const botao = e.target.closest("[data-salvar]");
    const texto = el("editar-pergunta").value.trim().replace(/\s+/g, " ");
    if (texto.length < 3) { mostrarToast("A pergunta precisa de pelo menos 3 caracteres.", "erro"); el("editar-pergunta").focus(); return; }
    const modelos = modelosAtuais();
    modelos[estado.modeloAberto][estado.editandoPergunta] = texto;
    botao.disabled = true;
    try {
      await salvarConfig({ ativo: !!estado.config?.ativo, ano: anoDoCiclo(), modelos, prazo: prazoComoData(estado.config) || null }, perfil.uid);
      const indice = estado.editandoPergunta;
      estado.editandoPergunta = null;
      renderPerguntas();
      el("lista-perguntas").querySelector(`[data-indice="${indice}"]`)?.classList.add("pergunta-editavel--salva");
      el("lista-perguntas").querySelector(`[data-editar="${indice}"]`)?.focus();
      mostrarToast("Pergunta salva.", "sucesso");
    } catch (erro) {
      console.error(erro);
      mostrarToast("Não foi possível salvar a pergunta.", "erro");
      botao.disabled = false;
    }
  }
});

function cancelarEdicao() {
  const indice = estado.editandoPergunta;
  estado.editandoPergunta = null;
  renderPerguntas();
  el("lista-perguntas").querySelector(`[data-editar="${indice}"]`)?.focus();
}

/* ------------------------------------------------------------------ */

function renderTudo() {
  renderSelo();
  renderAvisos();
  renderProcesso();
  renderEquipe();
  renderGestao();
  renderPerguntas();
  renderRemover();
}
renderTudo();
