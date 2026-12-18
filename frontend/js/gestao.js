// Shinatal — painel de gestão (DP / RH / Admin).
import { db, firebaseConfig, ativarAppCheck } from "./firebase-init.js";
import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-app.js";
import { initializeAuth, inMemoryPersistence, createUserWithEmailAndPassword, sendEmailVerification, signOut } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js";
import {
  collection, doc, getDoc, getDocs, addDoc, setDoc, updateDoc, deleteDoc, serverTimestamp,
  onSnapshot, query, orderBy, limit, where, writeBatch
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { exigirAutenticacao, fazerLogout, traduzirErroAuth, gravarCadastroPendente } from "./auth.js";
import { formatarMoeda, formatarData, formatarMesAno, formatarDataHora, mostrarToast, rolarValor, confirmarAcao, ativarRevelacaoAoRolar, escaparHTML, sincronizarAlturaHeader, formatarJornadaSemanal, construirAvatarHTML, preencherAvatarLink, debounce } from "./ui-utils.js";
import {
  calcularCotaColaborador, calcularFundo, calcularResumoContratoEmpresarial,
  calcularDistribuicaoFundo,
  calcularContribuicaoNoAno, contarPontosAtraso, adicionarPontosSimulados, hojeISOLocal, CREDITO_POR_CONTRATO
} from "./calculo-shinatal.js?v=v2-2026-12c";
import { recalcularEPublicarFundo as publicarFundo } from "./fundo-service.js";
import { renderizarPerfilDetalhado, ROTULOS_CONCEITO } from "./perfil-view.js";
import { excluirAvaliacoesDaPessoaNoLote } from "./avaliacao-service.js";
import { registrarLog as registrarLogCompartilhado } from "./log-service.js";
import { sincronizarDiretorio } from "./diretorio-service.js";
import { carregarSubfundo, sincronizarSubfundo } from "./subfundo-service.js";
import { montarRelatorioContabil } from "./relatorio-contabil.js";
import { somarBonusPorUid, calcularTotaisSubfundo } from "./subfundo-calculo.js?v=2026-12-09a";

const ANO_EXERCICIO = new Date().getFullYear();
const ROTULOS_ROLE = { admin: "Administrador", dp: "Departamento Pessoal", rh: "Recursos Humanos", presidente: "Presidente" };
const EH_ADMIN_OU_PRESIDENTE = () => perfil.role === "admin" || perfil.role === "presidente";
// DP e RH também podem abrir o perfil detalhado de qualquer colaborador (controle/auditoria) —
// sem ganhar "editar"/"excluir colaborador", que continuam exclusivos de Admin/Presidente.
const PODE_VER_PERFIL = () => ["dp", "rh", "admin", "presidente"].includes(perfil.role);

const perfil = await exigirAutenticacao(["admin", "dp", "rh", "presidente"]);
ativarRevelacaoAoRolar();
sincronizarAlturaHeader();
document.getElementById("fundo-titulo").textContent = `Fundo do Shinatal ${ANO_EXERCICIO}`;
sincronizarDiretorio(perfil); // o Presidente também entra (pode ser escolhido como colega)


/* Busca, filtro e ordem do diretório ficam aqui para sobreviver a cada lançamento. */
const visaoDiretorio = { termo: "", filtro: "", coluna: "nome", decrescente: false };

const state = {
  usuarios: [], contratos: [], contratosEmpresariais: [], mapaDados: {}, estatisticasPublico: {},
  distribuicao: { porUid: {}, somaPesos: 0, eventos: [], totalDistribuido: 0, totalPerdido: 0, totalRedistribuido: 0 },
  fundo: { saldoDisponivel: 0, somaPesos: 0, totalContratosAtivos: null, totalContratosEncerrados: null, estornos: null },
  // Subfundo (só Admin e Presidente leem). null = não carregado: a tabela mostra só a cota.
  subfundo: null, bonusPorUid: {}
};
// Bônus e total só para quem gere o subfundo (decisão de 11/12/2026: DP e RH continuam sem ver).
const VE_BONUS = () => EH_ADMIN_OU_PRESIDENTE() && state.subfundo !== null;

// Envolvido em try/catch: uma falha aqui (ex.: rede, regra do Firestore) não pode impedir o
// resto do script — abaixo — de rodar e ligar os botões/modais da página.
try {
  await carregarTudo();
  renderTudo();
  // Corrige sozinho o fundo publicado se algo mudou desde a última gravação (contrato, lançamento,
  // regra de cálculo). Também publica os números públicos da landing page.
  await recalcularEPublicarFundo();
  // Preenche o diretório público para quem ainda não tem entrada (colaboradores cadastrados
  // antes desta feature existir, ou que nunca logaram desde então) — sem isto, o lado do
  // colaborador comum (dashboard.js, que não pode ler usuarios/{uid} de terceiros) ficaria com
  // uma lista incompleta até cada um logar pelo menos uma vez.
  await Promise.all(
    state.usuarios.map((u) => sincronizarDiretorio(u))
  );
} catch (erro) {
  console.error("[Shinatal] Falha ao carregar o painel de gestão:", erro);
  mostrarToast("Não foi possível carregar todos os dados. Alguns números podem estar desatualizados.", "erro");
}

// Links antigos (/gestao?abrir=log|solicitacoes) agora levam às páginas próprias.
const abrirViaQuery = new URLSearchParams(location.search).get("abrir");
if (abrirViaQuery === "log") location.replace("/atividade");
else if (abrirViaQuery === "solicitacoes") location.replace("/solicitacoes");

/* ------------------------------------------------------------------ */
/* Carregamento                                                        */
/* ------------------------------------------------------------------ */

async function carregarTudo() {
  const [usuariosSnap, contratosSnap, contratosEmpresariaisSnap, faltasSnap, atrasosSnap, advertenciasSnap, avaliacoesSnap, estatisticasSnap] =
    await Promise.all([
      getDocs(collection(db, "usuarios")),
      getDocs(collection(db, "contratos")),
      getDocs(collection(db, "contratosEmpresariais")),
      getDocs(collection(db, "faltas")),
      getDocs(collection(db, "atrasos")),
      getDocs(collection(db, "advertencias")),
      getDocs(collection(db, "avaliacoes")),
      getDoc(doc(db, "estatisticas", "publico"))
    ]);

  state.usuarios = usuariosSnap.docs.map((d) => ({ uid: d.id, ...d.data() }));
  state.contratos = contratosSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  state.contratosEmpresariais = contratosEmpresariaisSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  state.estatisticasPublico = estatisticasSnap.exists() ? estatisticasSnap.data() : {};

  state.mapaDados = {};
  for (const u of state.usuarios) state.mapaDados[u.uid] = { faltas: [], atrasos: [], advertencias: [], avaliacoes: [] };
  distribuir(faltasSnap, "faltas");
  distribuir(atrasosSnap, "atrasos");
  distribuir(advertenciasSnap, "advertencias");
  distribuir(avaliacoesSnap, "avaliacoes");

  function distribuir(snap, chave) {
    snap.docs.forEach((d) => {
      const dado = { id: d.id, ...d.data() };
      if (!state.mapaDados[dado.uid]) state.mapaDados[dado.uid] = { faltas: [], atrasos: [], advertencias: [], avaliacoes: [] };
      state.mapaDados[dado.uid][chave].push(dado);
    });
  }

  const { saldoDisponivel } = calcularFundo(state.contratosEmpresariais, ANO_EXERCICIO);
  state.fundo = { ...state.fundo, saldoDisponivel };
  recalcularDistribuicao();
  await carregarBonus();
}

/** Bônus do subfundo por pessoa (previsto, confirmado e pago; cancelado não entra). Sincroniza
    antes de ler, como a página do Subfundo, para a tabela e o relatório não saírem desatualizados. */
async function carregarBonus() {
  if (!EH_ADMIN_OU_PRESIDENTE()) return;
  state.bonusDesatualizados = false;
  try {
    try {
      state.subfundo = await sincronizarSubfundo({ distribuicao: state.distribuicao, mapaDados: state.mapaDados, ano: ANO_EXERCICIO, uid: perfil.uid });
    } catch (erro) {
      console.error("[Shinatal] Falha ao sincronizar o subfundo:", erro);
      state.subfundo = await carregarSubfundo(ANO_EXERCICIO);
      state.bonusDesatualizados = true;
      mostrarToast("Os bônus podem estar desatualizados: confira na página do Subfundo.", "erro");
    }
    state.bonusPorUid = somarBonusPorUid(Object.values(state.subfundo.bonus));
  } catch (erro) {
    console.error("[Shinatal] Falha ao ler o subfundo:", erro);
    state.subfundo = null;
    state.bonusPorUid = {};
    mostrarToast("Não foi possível carregar os bônus do subfundo: a tabela mostra só a cota.", "erro");
  }
}

/** Bônus (em reais) que entram no total da pessoa; inelegível não recebe. */
function bonusDe(uid, resultado) {
  return resultado.elegivel ? (state.bonusPorUid[uid]?.totalCentavos || 0) / 100 : 0;
}

function tituloBonus(uid) {
  const itens = state.bonusPorUid[uid]?.itens || [];
  if (!itens.length) return "Sem bônus registrado no subfundo";
  const rotulo = { excelencia: "Boa conduta", avaliacao: "Avaliação" };
  return itens.map((b) => `${rotulo[b.tipo] || b.tipo}: ${formatarMoeda(b.valorCentavos / 100)} (${b.status})`).join("; ");
}

/** Divide o saldo entre todos (Seções 2, 6 e 16): a soma das cotas é exatamente o saldo. */
function recalcularDistribuicao() {
  state.distribuicao = calcularDistribuicaoFundo(state.usuarios, state.mapaDados, state.fundo.saldoDisponivel, ANO_EXERCICIO);
  state.fundo.somaPesos = state.distribuicao.somaPesos;
}

/** Recalcula e publica o agregado do fundo em `fundo/{ano}` para os dashboards dos colaboradores. */
async function recalcularEPublicarFundo() {
  const resultado = await publicarFundo({
    usuarios: state.usuarios, mapaDados: state.mapaDados, anoExercicio: ANO_EXERCICIO,
    atualizadoPorUid: perfil.uid, soSeMudou: true
  });
  state.fundo = { ...state.fundo, saldoDisponivel: resultado.saldoDisponivel };
  state.contratosEmpresariais = resultado.contratosEmpresariais;
  recalcularDistribuicao();
}

/* ------------------------------------------------------------------ */
/* Renderização                                                        */
/* ------------------------------------------------------------------ */

function renderTudo() {
  renderFundoCard();
  renderDiretorio();
  renderContratosResumo();
  popularSelects();
  filtrarAcoesPorRole();

}

function renderFundoCard() {
  const el = document.getElementById("fundo-saldo");
  el.classList.remove("skeleton", "w-40", "h-9");
  rolarValor(el, formatarMoeda(state.fundo.saldoDisponivel));
  const ativos = state.contratosEmpresariais.filter((c) => c.status === "ativo").length;
  const { totalPerdido } = state.distribuicao;
  // Quadro atual de todos os contratos (o mesmo total que a página inicial publica). O exercício
  // já aparece no título do cartão.
  const funcionarios = state.contratosEmpresariais
    .reduce((soma, c) => soma + calcularResumoContratoEmpresarial(c).qtdAtual, 0);
  // Total de todos os anos: o quadro atual mais os de anos anteriores (informado pela gestão no
  // botão do cartão, em estatisticas/publico).
  const totalGeral = funcionarios + (Number(state.estatisticasPublico.colaboradoresAnosAnteriores) || 0);
  const numeros = [
    ["Funcionários nos contratos", funcionarios.toLocaleString("pt-BR")],
    ["Funcionários no total", totalGeral.toLocaleString("pt-BR")],
    [ativos === 1 ? "Contrato ativo" : "Contratos ativos", String(ativos)],
    ["Soma das cotas", formatarMoeda(state.distribuicao.totalDistribuido)],
    ...(totalPerdido > 0 ? [["Recolhido ao subfundo", formatarMoeda(totalPerdido)]] : [])
  ];
  document.getElementById("fundo-detalhe").innerHTML = numeros
    .map(([rotulo, valor]) => `<div><dt>${rotulo}</dt><dd>${escaparHTML(valor)}</dd></div>`).join("");
  renderEventosPunicao();
}

/** Linha do tempo das punições e desligamentos: cada perda vai para o subfundo. */
function renderEventosPunicao() {
  const { eventos } = state.distribuicao;
  document.getElementById("fundo-eventos").classList.toggle("hidden", !eventos.length);
  document.getElementById("fundo-eventos-lista").innerHTML = eventos.map((e) => {
    const nome = state.usuarios.find((u) => u.uid === e.uid)?.nome || "Não informado";
    return `<li class="flex justify-between gap-3"><span><strong class="font-semibold">${escaparHTML(nome)}</strong>, ${escaparHTML(e.rotulo)} <span class="opacity-75">em ${formatarData(e.data)}</span></span><span class="shrink-0 tabular-nums">-${formatarMoeda(e.valor)}</span></li>`;
  }).join("");
}

function computarResultado(usuario) {
  const daDistribuicao = state.distribuicao.porUid[usuario.uid];
  if (daDistribuicao) return daDistribuicao;
  const dados = state.mapaDados[usuario.uid] || { faltas: [], atrasos: [], advertencias: [], avaliacoes: [] };
  return calcularCotaColaborador(usuario, dados, state.fundo.saldoDisponivel, state.fundo.somaPesos, ANO_EXERCICIO);
}

/** Números que aparecem na linha de cada colaborador. Os pontos vêm direto dos lançamentos (e não
    do resultado da cota) para aparecerem também em quem está inelegível. */
function ocorrencias(uid) {
  const dados = state.mapaDados[uid] || {};
  const { pontos, porMes } = contarPontosAtraso(dados.atrasos || [], ANO_EXERCICIO);
  return {
    faltas: (dados.faltas || []).length,
    atrasos: pontos,
    totalAtrasos: Object.values(porMes).reduce((soma, qtd) => soma + qtd, 0),
    advertencias: (dados.advertencias || []).length
  };
}

function temOcorrencia(o) {
  return o.faltas + o.atrasos + o.advertencias > 0;
}

function celulaOcorrencia(rotulo, qtd, dica = "") {
  return `<td data-rotulo="${rotulo}" class="centro"${dica ? ` title="${dica}"` : ""}><span class="ocorrencia${qtd ? " ocorrencia--ha" : ""}">${qtd}</span>${dica ? `<span class="sr-only"> (${dica})</span>` : ""}</td>`;
}

function renderDiretorio() {
  const corpo = document.getElementById("corpo-diretorio");
  document.querySelectorAll("[data-so-subfundo]").forEach((el) => { el.hidden = !VE_BONUS(); });
  // Com as colunas de bônus, o cargo vai para baixo do nome para a tabela caber sem cortar o total.
  document.querySelector(".tabela-diretorio").classList.toggle("tabela-diretorio--bonus", VE_BONUS());
  document.getElementById("btn-relatorio-contabil")?.toggleAttribute("hidden", !VE_BONUS());
  const { filtro, coluna, decrescente } = visaoDiretorio;
  const termo = visaoDiretorio.termo.trim().toLowerCase();
  const linhas = state.usuarios.map((u) => ({ u, resultado: computarResultado(u), oc: ocorrencias(u.uid) }));

  const contar = (chave, qtd) => { document.querySelector(`[data-contagem-diretorio="${chave}"]`).textContent = qtd; };
  const comOcorrencia = linhas.filter((l) => temOcorrencia(l.oc)).length;
  contar("todos", linhas.length);
  contar("com", comOcorrencia);
  contar("sem", linhas.length - comOcorrencia);

  const valorDaColuna = (l) => ({ participacao: participacaoNoFundo(l.resultado), cota: l.resultado.cotaFinal, bonus: bonusDe(l.u.uid, l.resultado), total: l.resultado.cotaFinal + bonusDe(l.u.uid, l.resultado) })[coluna] ?? l.oc[coluna] ?? 0;
  const porNome = (a, b) => (a.u.nome || "").localeCompare(b.u.nome || "");
  const sentido = decrescente ? -1 : 1;
  const visiveis = linhas
    .filter(({ u }) => !termo || (u.nome || "").toLowerCase().includes(termo) || (u.cargo || "").toLowerCase().includes(termo))
    .filter(({ oc }) => !filtro || temOcorrencia(oc) === (filtro === "com"))
    .sort((a, b) => (coluna === "nome" ? sentido * porNome(a, b) : sentido * (valorDaColuna(a) - valorDaColuna(b)) || porNome(a, b)));

  document.getElementById("diretorio-contagem").textContent =
    `${visiveis.length} de ${linhas.length} ${linhas.length === 1 ? "colaborador" : "colaboradores"}`;
  document.querySelectorAll("th[data-coluna]").forEach((th) => {
    if (th.dataset.coluna === coluna) th.setAttribute("aria-sort", decrescente ? "descending" : "ascending");
    else th.removeAttribute("aria-sort");
  });

  if (!visiveis.length) {
    corpo.innerHTML = `<tr><td colspan="${VE_BONUS() ? 10 : 8}" class="estado-vazio">Nenhum colaborador encontrado.</td></tr>`;
    return;
  }

  corpo.innerHTML = visiveis.map(({ u, resultado, oc }) => {
    const iniciais = escaparHTML((u.nome || "?").trim().split(/\s+/).slice(0, 2).map((s) => s[0]).join("").toUpperCase());
    const avatar = u.fotoBase64
      ? `<img src="${escaparHTML(u.fotoBase64)}" class="w-full h-full object-cover" alt="" />`
      : iniciais;
    const nome = escaparHTML(u.nome) || "colaborador";
    const cotaLabel = resultado.elegivel ? formatarMoeda(resultado.cotaFinal) : "Inelegível";
    // Participação = cota ÷ saldo. Somam 100%, salvo se todos forem punidos (o perdido fica no fundo).
    const botao = (atributo, icone, rotulo, classe = "") =>
      `<button type="button" ${atributo}="${escaparHTML(u.uid)}" title="${rotulo}" aria-label="${rotulo}: ${nome}" class="btn-icone ${classe}"><span class="material-symbols-outlined" aria-hidden="true">${icone}</span></button>`;
    return `
      <tr data-uid="${escaparHTML(u.uid)}">
        <td class="celula-principal" data-rotulo="Colaborador">
          <div class="flex items-center gap-3">
            <div class="avatar w-9 h-9 text-xs shrink-0 overflow-hidden" aria-hidden="true">${avatar}</div>
            <div>
              <p class="registro-titulo leading-tight">${escaparHTML(u.nome) || "Não informado"}</p>
              <p class="registro-detalhe">${VE_BONUS() ? escaparHTML(u.cargo) || "Sem cargo" : ROTULOS_ROLE[u.role] || "Colaborador"}</p>
            </div>
          </div>
        </td>
        <td data-rotulo="Cargo" class="cel-cargo"><span>${escaparHTML(u.cargo) || "Sem cargo"}<span class="registro-detalhe block">${formatarJornadaSemanal(u.cargaHoraria)}</span></span></td>
        ${celulaOcorrencia("Faltas", oc.faltas)}
        ${celulaOcorrencia("Pontos de atraso", oc.atrasos, `${oc.totalAtrasos} atraso(s) em ${ANO_EXERCICIO}; 6 no mesmo mês = 1 ponto`)}
        ${celulaOcorrencia("Advertências", oc.advertencias)}
        <td data-rotulo="Participação" class="cel-participacao centro" title="${tituloParticipacao(resultado)}">${formatarPercentual(participacaoNoFundo(resultado))}</td>
        <td data-rotulo="Cota estimada" class="cel-cota num ${resultado.elegivel ? "text-on-surface" : "text-christmas-red"}">${cotaLabel}</td>
        ${VE_BONUS() ? celulasBonus(u.uid, resultado) : ""}
        <td class="celula-acoes"><div class="acoes-linha">
          ${PODE_VER_PERFIL() ? botao("data-ver-perfil-uid", "person", "Ver perfil") : ""}
          ${EH_ADMIN_OU_PRESIDENTE() ? botao("data-editar-uid", "edit", "Editar colaborador") : ""}
          ${botao("data-acao-uid", "edit_note", "Registrar ação")}
          ${EH_ADMIN_OU_PRESIDENTE() ? botao("data-excluir-uid", "delete", "Excluir colaborador", "perigo") : ""}
        </div></td>
      </tr>`;
  }).join("");
}

/* Atualização leve do diretório quando só o SALDO do fundo muda (listener da linha ~513) — o
   conjunto de colaboradores não muda aqui (state.usuarios só é populado uma vez, em
   carregarTudo()), então não há necessidade de reconstruir a tabela inteira: só a cota e a
   participação de cada linha já renderizada precisam de um novo valor. Se uma busca estiver
   filtrando a tabela, linhas fora do filtro simplesmente não têm `tr[data-uid]` no DOM e são
   ignoradas — o full-render (renderDiretorio) continua sendo quem decide QUAIS linhas aparecem. */
/** 12.5 vira "12,5%" (vírgula decimal, como no resto do sistema). */
function formatarPercentual(valor) {
  return `${valor.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

function participacaoNoFundo(resultado) {
  return state.fundo.saldoDisponivel > 0 ? (resultado.cotaFinal / state.fundo.saldoDisponivel) * 100 : 0;
}

function tituloParticipacao(resultado) {
  const peso = (v) => v.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  return `Peso bruto: ${peso(resultado.pesoIndividual)} de ${peso(state.fundo.somaPesos)}. ${!resultado.elegivel ? "Inelegível" : resultado.punido ? "Com punição: sem bônus de boa conduta" : "Com direito ao bônus de boa conduta"}`;
}

function celulasBonus(uid, resultado) {
  const bonus = bonusDe(uid, resultado);
  const total = resultado.elegivel ? formatarMoeda(resultado.cotaFinal + bonus) : "Inelegível";
  return `<td data-rotulo="Bônus" class="cel-bonus num" title="${escaparHTML(tituloBonus(uid))}">${bonus > 0 ? "+" + formatarMoeda(bonus) : "—"}</td>
        <td data-rotulo="Total com bônus" class="cel-total num font-semibold ${resultado.elegivel ? "text-on-surface" : "text-christmas-red"}">${total}</td>`;
}

function patchDiretorio() {
  for (const u of state.usuarios) {
    const linha = document.querySelector(`#corpo-diretorio tr[data-uid="${u.uid}"]`);
    if (!linha) continue;
    const resultado = computarResultado(u);
    const cotaLabel = resultado.elegivel ? formatarMoeda(resultado.cotaFinal) : "Inelegível";
    const participacaoPct = participacaoNoFundo(resultado);

    const celCota = linha.querySelector(".cel-cota");
    celCota.textContent = cotaLabel;
    celCota.classList.toggle("text-on-surface", resultado.elegivel);
    celCota.classList.toggle("text-christmas-red", !resultado.elegivel);

    const celParticipacao = linha.querySelector(".cel-participacao");
    celParticipacao.textContent = formatarPercentual(participacaoPct);
    celParticipacao.title = tituloParticipacao(resultado);

    // Bônus e total: troca as duas células pelas recalculadas.
    const celBonus = linha.querySelector(".cel-bonus");
    if (celBonus) {
      linha.querySelector(".cel-total").remove();
      celBonus.insertAdjacentHTML("afterend", celulasBonus(u.uid, resultado));
      celBonus.remove();
    }
  }
}

/* Card "Status de contratos": alimentado diretamente pela aba Contratos (coleção
   contratosEmpresariais) — a contagem acompanha automaticamente os contratos cadastrados,
   editados ou encerrados por lá, sem depender de um recálculo manual. */
function renderContratosResumo() {
  const ativos = state.contratosEmpresariais.filter((c) => c.status === "ativo").length;
  const pausados = state.contratosEmpresariais.filter((c) => c.status === "pausado").length;
  const encerrados = state.contratosEmpresariais.filter((c) => c.status === "encerrado").length;
  // Só o que os contratos movimentaram no fundo DESTE ano (contratos de anos anteriores só
  // entram aqui com descontos/estornos que aconteceram neste ano).
  const totalCreditadoEmp = state.contratosEmpresariais.reduce(
    (soma, c) => soma + calcularContribuicaoNoAno(c, ANO_EXERCICIO).liquido, 0
  );

  document.getElementById("resumo-contratos").innerHTML = `
    <dl class="status-contratos">
      <div class="status-contratos-item"><dt>Ativos</dt><dd class="text-primary">${ativos}</dd></div>
      <div class="status-contratos-item"><dt>Pausados</dt><dd>${pausados}</dd></div>
      <div class="status-contratos-item"><dt>Encerrados</dt><dd class="text-christmas-red">${encerrados}</dd></div>
    </dl>
    <p class="status-contratos-movimento">Movimentado no fundo em ${ANO_EXERCICIO}: <strong>${formatarMoeda(totalCreditadoEmp)}</strong></p>
    <a href="/contratos" class="status-contratos-link">
      ${perfil.role === "admin" ? "Ver planilha de contratos" : "Ver contratos"}<span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
    </a>`;
}

function popularSelects() {
  const opcoes = state.usuarios
    .sort((a, b) => (a.nome || "").localeCompare(b.nome || ""))
    // escaparHTML: `nome` é editável pelo próprio colaborador (perfil) — sem escape aqui, um nome
    // com HTML virava XSS armazenado executando na sessão de todo gestor que abrisse o painel.
    .map((u) => `<option value="${escaparHTML(u.uid)}">${escaparHTML(u.nome)}, ${escaparHTML(u.cargo || "")}</option>`).join("");
  const cargos = [...new Set(state.usuarios.map((u) => (u.cargo || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  document.getElementById("lista-cargos").innerHTML = cargos.map((c) => `<option value="${escaparHTML(c)}"></option>`).join("");
  document.getElementById("acao-uid").innerHTML = `<option value="">Selecione...</option>${opcoes}`;
  document.getElementById("sim-colaborador").innerHTML = `<option value="">Selecione um colaborador...</option>${opcoes}`;
}

/* Mostra só as ações/tipos permitidos ao papel do usuário logado. */
function filtrarAcoesPorRole() {
  document.querySelectorAll(".acao-rapida").forEach((btn) => {
    const roles = btn.dataset.roles.split(",");
    btn.classList.toggle("hidden", !roles.includes(perfil.role));
  });
  document.querySelectorAll("#acao-tipo option").forEach((opt) => {
    const roles = (opt.dataset.roles || "").split(",");
    opt.classList.toggle("hidden", !roles.includes(perfil.role));
    opt.disabled = !roles.includes(perfil.role);
  });
  const primeiraPermitida = [...document.querySelectorAll("#acao-tipo option")].find((o) => !o.disabled);
  if (primeiraPermitida) document.getElementById("acao-tipo").value = primeiraPermitida.value;

  // "Novo colaborador": só Admin/Presidente.
  const vePrivilegiado = EH_ADMIN_OU_PRESIDENTE();
  const btnNovoColaborador = document.getElementById("btn-novo-colaborador");
  btnNovoColaborador.classList.toggle("hidden", !vePrivilegiado);
  btnNovoColaborador.classList.toggle("flex", vePrivilegiado);

  // Colaboradores de anos anteriores (histórico do Fundo) — mesmo escopo de acesso da aba Contratos.
  document.getElementById("btn-editar-colab-anteriores").classList.toggle("hidden", !vePrivilegiado);
}

/* ------------------------------------------------------------------ */
/* Modal: Nova ação — campos dinâmicos                                 */
/* ------------------------------------------------------------------ */

const CAMPOS_POR_TIPO = {
  falta: ["data-generica", "justificada", "motivo"],
  atraso: ["atraso-mes-ano", "atraso-quantidade"],
  advertencia: ["data-generica", "tipo-advertencia", "motivo"],
  ativar_contrato: ["data-generica"],
  encerrar_contrato: ["contrato-ativo", "data-generica"],
  alterar_status_colaborador: ["data-generica", "status-colaborador", "motivo"],
  cargo: ["cargo"],
  role: ["role"]
};

/* Mês e ano do atraso em dois campos numéricos (03 / 2026), em vez do seletor de mês do
   navegador, que muda de aparência em cada um. Abre no mês atual; o ano vai do exercício
   anterior ao atual. O valor gravado continua "AAAA-MM". */
const NOMES_MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const doisDigitos = (n) => String(n).padStart(2, "0");
function mesAnoAtual() {
  const hoje = new Date();
  return `${hoje.getFullYear()}-${doisDigitos(hoje.getMonth() + 1)}`;
}
function mesAnoAtrasoSelecionado() {
  const mes = document.getElementById("acao-mes").value;
  const ano = document.getElementById("acao-ano").value;
  return mes && ano ? `${ano}-${mes}` : "";
}
function atualizarResumoMesAno() {
  const valor = mesAnoAtrasoSelecionado();
  const resumo = document.getElementById("acao-mes-ano-resumo");
  if (!valor) { resumo.textContent = ""; return; }
  const futuro = valor > mesAnoAtual();
  resumo.textContent = futuro
    ? "Esse mês ainda não chegou."
    : `Atrasos de ${NOMES_MESES[Number(valor.slice(5)) - 1]} de ${valor.slice(0, 4)}.`;
  resumo.classList.toggle("campo-mes-ano-resumo--erro", futuro);
}
function prepararMesAnoAtraso() {
  const hoje = new Date();
  const selMes = document.getElementById("acao-mes");
  const selAno = document.getElementById("acao-ano");
  if (!selMes.options.length) {
    selMes.innerHTML = NOMES_MESES.map((nome, i) => `<option value="${doisDigitos(i + 1)}" aria-label="${doisDigitos(i + 1)}, ${nome}">${doisDigitos(i + 1)}</option>`).join("");
    selAno.innerHTML = [hoje.getFullYear(), hoje.getFullYear() - 1].map((a) => `<option value="${a}">${a}</option>`).join("");
    selMes.addEventListener("change", atualizarResumoMesAno);
    selAno.addEventListener("change", atualizarResumoMesAno);
  }
  selMes.value = doisDigitos(hoje.getMonth() + 1);
  selAno.value = String(hoje.getFullYear());
  atualizarResumoMesAno();
}

function alternarCamposAcao(tipo) {
  const todosOsCampos = ["data-generica", "justificada", "tipo-justificativa", "motivo", "atraso-mes-ano", "atraso-quantidade", "tipo-advertencia", "cargo", "role", "contrato-ativo", "status-colaborador"];
  todosOsCampos.forEach((campo) => {
    document.querySelectorAll(`[data-campo="${campo}"]`).forEach((el) => el.classList.add("hidden"));
  });
  (CAMPOS_POR_TIPO[tipo] || []).forEach((campo) => {
    document.querySelectorAll(`[data-campo="${campo}"]`).forEach((el) => el.classList.remove("hidden"));
  });
  if (tipo === "atraso") prepararMesAnoAtraso();
  document.getElementById("acao-data").placeholder = tipo === "ativar_contrato" ? "Data de ativação" : tipo === "encerrar_contrato" ? "Data de encerramento" : tipo === "alterar_status_colaborador" ? "Data do desligamento" : "Data";
}

// "Tipo de justificativa" só aparece quando o gestor marca "Falta justificada" — evita
// mostrar um campo de justificativa junto de uma falta que ainda vai descontar do fundo.
document.getElementById("acao-justificada").addEventListener("change", (e) => {
  document.querySelectorAll('[data-campo="tipo-justificativa"]').forEach((el) => el.classList.toggle("hidden", !e.target.checked));
});

function popularContratosAtivos(uid) {
  const ativos = state.contratos.filter((c) => c.uid === uid && c.status === "ativo");
  document.getElementById("acao-contrato").innerHTML = ativos.length
    ? ativos.map((c) => `<option value="${escaparHTML(c.id)}">Ativado em ${escaparHTML(c.dataAtivacao)}</option>`).join("")
    : `<option value="">Nenhum contrato ativo</option>`;
}

document.getElementById("acao-tipo").addEventListener("change", (e) => {
  alternarCamposAcao(e.target.value);
  renderLancamentosExistentesAcao();
});
document.getElementById("acao-uid").addEventListener("change", (e) => {
  popularContratosAtivos(e.target.value);
  renderLancamentosExistentesAcao();
});

// Mapeia a opção escolhida em "Alterar status do colaborador" pros campos gravados em
// usuarios/{uid} — motivoPerdaIntegral é o campo que verificarElegibilidade() checa primeiro
// (Seção 5); "status" é mantido em paralelo só para os dois casos que também têm um valor de
// status equivalente (demitido/aviso_previo). Abandono/fraude não mexem em "status" — não haveria
// um valor de status correspondente a inventar, motivoPerdaIntegral sozinho já desqualifica.
const MAPA_STATUS_COLABORADOR = {
  ativo: { status: "ativo", motivoPerdaIntegral: null },
  demitido: { status: "demitido", motivoPerdaIntegral: "demitido" },
  aviso_previo: { status: "aviso_previo", motivoPerdaIntegral: "aviso_previo" },
  abandono: { motivoPerdaIntegral: "abandono" },
  fraude: { motivoPerdaIntegral: "fraude" },
  afastado: { status: "afastado" }
};
const ROTULOS_STATUS_COLABORADOR_ACAO = {
  ativo: "Ativo", demitido: "Demissão", aviso_previo: "Aviso prévio",
  abandono: "Abandono de emprego", fraude: "Fraude / ato doloso", afastado: "Afastado"
};

const TITULOS_ACAO = {
  falta: "Lançar falta", atraso: "Lançar atraso", advertencia: "Registrar advertência",
  ativar_contrato: "Ativar contrato",
  encerrar_contrato: "Encerrar contrato", alterar_status_colaborador: "Alterar status do colaborador",
  cargo: "Alterar cargo", role: "Alterar papel (role)"
};

document.querySelectorAll("[data-nova-acao]").forEach((btn) => {
  btn.addEventListener("click", () => {
    abrirModal("modal-nova-acao");
    document.getElementById("form-nova-acao").reset();
    document.getElementById("acao-tipo").value = btn.dataset.novaAcao;
    document.getElementById("acao-titulo").textContent = TITULOS_ACAO[btn.dataset.novaAcao] || "Nova ação";
    alternarCamposAcao(btn.dataset.novaAcao);
    renderLancamentosExistentesAcao();
  });
});

document.getElementById("corpo-diretorio").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-acao-uid]");
  if (!btn) return;
  abrirModal("modal-nova-acao");
  document.getElementById("form-nova-acao").reset();
  const tipo = document.getElementById("acao-tipo").value;
  document.getElementById("acao-titulo").textContent = TITULOS_ACAO[tipo] || "Nova ação";
  document.getElementById("acao-uid").value = btn.dataset.acaoUid;
  popularContratosAtivos(btn.dataset.acaoUid);
  alternarCamposAcao(tipo);
  renderLancamentosExistentesAcao();
});

document.getElementById("lista-lancamentos-existentes").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-excluir-lancamento-acao]");
  if (!btn) return;
  excluirRegistro(btn.dataset.tipo, btn.dataset.id, btn.dataset.uid);
});

document.getElementById("busca-diretorio").addEventListener("input", debounce((e) => {
  visaoDiretorio.termo = e.target.value;
  renderDiretorio();
}, 200));
document.getElementById("filtro-diretorio").addEventListener("change", (e) => {
  visaoDiretorio.filtro = e.target.value;
  renderDiretorio();
});
// Números começam do maior para o menor (quem mais perdeu primeiro); clicar de novo inverte.
document.querySelectorAll("[data-ordenar]").forEach((botao) => botao.addEventListener("click", () => {
  const coluna = botao.dataset.ordenar;
  visaoDiretorio.decrescente = visaoDiretorio.coluna === coluna ? !visaoDiretorio.decrescente : coluna !== "nome";
  visaoDiretorio.coluna = coluna;
  renderDiretorio();
}));

/* ------------------------------------------------------------------ */
/* Perfil (próprio ou de outro colaborador) — mesma vitrine do dashboard */
/* ------------------------------------------------------------------ */

// Quais tipos de lançamento cada papel pode apagar "por engano" (ver seção E do plano) —
// só quem participa de criar aquele tipo pode corrigi-lo.
const COLECAO_POR_TIPO_REGISTRO = { falta: "faltas", atraso: "atrasos", advertencia: "advertencias", avaliacao: "avaliacoes" };
const TIPOS_EXCLUIVEIS_POR_ROLE = {
  dp: ["falta", "atraso", "advertencia"],
  admin: ["falta", "atraso", "advertencia", "avaliacao"],
  presidente: ["falta", "atraso", "advertencia", "avaliacao"],
  rh: [] // apagar avaliação de terceiros: só Admin e Presidente (11/12/2026)
};

let perfilAbertoUid = null;

async function excluirRegistro(tipo, id, uidAlvo = perfilAbertoUid) {
  const ok = await confirmarAcao({
    titulo: "Excluir lançamento",
    mensagem: "Excluir este lançamento (feito por engano)? Esta ação não pode ser desfeita.",
    textoConfirmar: "Excluir",
    perigo: true
  });
  if (!ok) return;
  try {
    await deleteDoc(doc(db, COLECAO_POR_TIPO_REGISTRO[tipo], id));
    await registrarLog(tipo, `Lançamento de ${tipo} removido (correção)`, uidAlvo, null);
    await carregarTudo();
    await recalcularEPublicarFundo();
    renderTudo();
    if (perfilAbertoUid) abrirPerfil(perfilAbertoUid);
    renderLancamentosExistentesAcao();
    mostrarToast("Lançamento excluído.", "sucesso");
  } catch (erro) {
    console.error(erro);
    mostrarToast("Não foi possível excluir.", "erro");
  }
}

const ROTULOS_TIPO_ADVERTENCIA_ACAO = {
  verbal: "Advertência verbal", escrita: "Advertência escrita",
  suspensao1: "1ª suspensão", suspensao2: "2ª suspensão", suspensao3: "3ª suspensão"
};
const ROTULOS_CONCEITO_ACAO = { excelente: "Excelente", bom: "Bom", regular: "Regular", insatisfatorio: "Insatisfatório" };

function descreverLancamentoAcao(tipo, registro) {
  if (tipo === "atraso") return `${formatarMesAno(registro.mesAno)}, ${registro.quantidadeAtrasos ?? "?"} atraso(s)`;
  const data = formatarData(registro.data);
  if (tipo === "falta") return `${data}, ${registro.justificada ? "justificada" : "injustificada"}`;
  if (tipo === "advertencia") return `${data}, ${ROTULOS_TIPO_ADVERTENCIA_ACAO[registro.tipo] || registro.tipo}`;
  if (tipo === "avaliacao") return `${data}, ${ROTULOS_CONCEITO_ACAO[registro.conceito] || registro.conceito}`;
  return data;
}

/* Lista compacta (só data + resumo) dos lançamentos já existentes do colaborador selecionado
   no modal "Registrar ação", com botão de excluir "por engano" — é por aqui que DP/RH corrigem
   lançamentos de OUTRO colaborador, já que eles não têm o ícone "ver perfil" de terceiros. */
function renderLancamentosExistentesAcao() {
  const secao = document.getElementById("acao-lancamentos-existentes");
  const lista = document.getElementById("lista-lancamentos-existentes");
  const tipo = document.getElementById("acao-tipo").value;
  const uid = document.getElementById("acao-uid").value;
  const chave = COLECAO_POR_TIPO_REGISTRO[tipo];
  if (!chave || !uid) {
    secao.classList.add("hidden");
    lista.innerHTML = "";
    return;
  }
  const chaveOrdenacao = (r) => r.data || r.mesAno || "";
  const registros = [...(state.mapaDados[uid]?.[chave] || [])].sort((a, b) => (chaveOrdenacao(a) < chaveOrdenacao(b) ? 1 : -1));
  const podeExcluir = (TIPOS_EXCLUIVEIS_POR_ROLE[perfil.role] || []).includes(tipo);
  secao.classList.remove("hidden");
  if (!registros.length) {
    lista.innerHTML = `<p class="font-body text-label-sm text-on-surface-variant">Nenhum lançamento ainda.</p>`;
    return;
  }
  lista.innerHTML = registros.map((r) => `
    <div class="flex items-center justify-between gap-2 bg-surface-container rounded-lg px-3 py-2">
      <span class="font-body text-label-sm text-on-surface">${escaparHTML(descreverLancamentoAcao(tipo, r))}</span>
      ${podeExcluir ? `<button type="button" data-excluir-lancamento-acao data-tipo="${tipo}" data-id="${r.id}" data-uid="${uid}" title="Excluir (lançado por engano)" aria-label="Excluir lançamento" class="text-christmas-red hover:opacity-70 transition-opacity p-1 shrink-0">
        <span class="material-symbols-outlined text-lg" aria-hidden="true">delete</span>
      </button>` : ""}
    </div>`).join("");
}

async function abrirPerfil(uidAlvo) {
  const usuario = uidAlvo === perfil.uid ? perfil : state.usuarios.find((u) => u.uid === uidAlvo);
  if (!usuario) return;
  perfilAbertoUid = uidAlvo;
  document.getElementById("perfil-modal-titulo").textContent =
    uidAlvo === perfil.uid ? "Meu perfil" : `Perfil de ${usuario.nome || usuario.email}`;
  const dados = state.mapaDados[uidAlvo] || { faltas: [], atrasos: [], advertencias: [], avaliacoes: [] };
  const resultado = computarResultado(usuario);
  renderizarPerfilDetalhado(document.getElementById("perfil-detalhado"), {
    usuario, dados, resultado, saldoFundo: state.fundo.saldoDisponivel, anoExercicio: ANO_EXERCICIO,
    tiposExcluiveis: TIPOS_EXCLUIVEIS_POR_ROLE[perfil.role] || [],
    aoExcluir: excluirRegistro,
    // Admin e Presidente veem o bônus completo (também o previsto); DP e RH, nada de bônus.
    ...(EH_ADMIN_OU_PRESIDENTE() ? { bonus: state.subfundo ? (state.bonusPorUid[uidAlvo]?.itens || []) : null } : {})
  });
  abrirModal("modal-perfil");
}

document.getElementById("corpo-diretorio").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-ver-perfil-uid]");
  if (!btn) return;
  abrirPerfil(btn.dataset.verPerfilUid);
});

/* ------------------------------------------------------------------ */
/* Status de contratos — ao vivo, pra não depender de recarregar a     */
/* página quando outra aba/sessão ativa, encerra ou edita um contrato. */
/* ------------------------------------------------------------------ */

// Só leitura: nunca dispara recalcularEPublicarFundo()/gravações a partir daqui, senão várias
// abas abertas ao mesmo tempo entrariam em disputa de escrita redundante no mesmo agregado.
// Callbacks envolvidos em debounce (~150ms): protege contra rajadas de múltiplas emissões (ex.:
// um writeBatch tocando vários documentos de uma vez) sem mudar nenhuma lógica de renderização.
onSnapshot(doc(db, "fundo", String(ANO_EXERCICIO)), debounce((snap) => {
  if (!snap.exists()) return;
  const dados = snap.data();
  state.fundo = {
    saldoDisponivel: dados.saldoDisponivel || 0,
    somaPesos: dados.somaPesos || 0,
    totalContratosAtivos: dados.totalContratosAtivos ?? 0,
    totalContratosEncerrados: dados.totalContratosEncerrados ?? 0,
    estornos: dados.estornos || 0
  };
  recalcularDistribuicao(); // saldo novo (contrato entrou/saiu em outra aba) → nova divisão
  renderFundoCard();
  renderContratosResumo();
  patchDiretorio();
}, 150));

onSnapshot(collection(db, "contratosEmpresariais"), debounce((snap) => {
  state.contratosEmpresariais = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  renderFundoCard();
  renderContratosResumo();
}, 150));

/* ------------------------------------------------------------------ */
/* Log de atividade — só Admin (ver filtrarAcoesPorRole)                */
/* ------------------------------------------------------------------ */

/** Grava uma entrada imutável no log — chamado a partir de cada ação de gestão abaixo. */
function registrarLog(tipo, descricao, alvoUid = null, alvoNome = null) {
  return registrarLogCompartilhado(perfil, tipo, descricao, alvoUid, alvoNome);
}

/* Editar colaborador (nome, cargo, jornada, admissão) — a jornada define o % da cota
   (Seção 4.2 do regulamento: 8h=100%, 6h=75%, 4h=50%, já aplicado em calculo-shinatal.js). */
document.getElementById("corpo-diretorio").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-editar-uid]");
  if (!btn) return;
  const usuario = state.usuarios.find((u) => u.uid === btn.dataset.editarUid);
  if (!usuario) return;
  document.getElementById("ec-uid").value = usuario.uid;
  document.getElementById("ec-nome").value = usuario.nome || "";
  document.getElementById("ec-cargo").value = usuario.cargo || "";
  document.getElementById("ec-carga").value = usuario.cargaHoraria || 8;
  document.getElementById("ec-admissao").value = usuario.dataAdmissao || "";
  abrirModal("modal-editar-colaborador");
});

/* Excluir colaborador — só Admin (botão só é renderizado para esse role, mas a regra do
   Firestore em usuarios/{uid} também exige ehAdmin() para o delete). Remove o perfil do
   Firestore; a conta do Firebase Auth continua existindo até rodar
   `node backend/scripts/excluir-usuario.js <email>` (Admin SDK, fora do alcance do cliente web). */
document.getElementById("corpo-diretorio").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-excluir-uid]");
  if (!btn) return;
  const usuario = state.usuarios.find((u) => u.uid === btn.dataset.excluirUid);
  if (!usuario) return;

  const ok = await confirmarAcao({
    titulo: "Excluir colaborador",
    mensagem: `Excluir "${usuario.nome || usuario.email}" do sistema? Ele perde o acesso imediatamente e some do diretório e do fundo. Também apaga PERMANENTEMENTE o histórico de faltas, atrasos, advertências e avaliações dele. Esta ação não pode ser desfeita. Se for só um desligamento (demissão, aviso prévio etc.), use "Alterar status do colaborador" em vez disto, assim o histórico fica preservado.`,
    textoConfirmar: "Excluir",
    perigo: true
  });
  if (!ok) return;

  try {
    await excluirColaborador(usuario);
    mostrarToast("Colaborador excluído.", "sucesso");
    await carregarTudo();
    await recalcularEPublicarFundo();
    renderTudo();
  } catch (erro) {
    console.error(erro);
    mostrarToast("Não foi possível excluir o colaborador.", "erro");
  }
});

/**
 * Exclusão do colaborador (LGPD Art. 18), num lote só: registros de conduta (faltas, atrasos,
 * advertências, avaliações), dados da avaliação de desempenho (ciclos, respostas, devolutivas),
 * cadastro pendente, diretório, o perfil e o log `logs/exclusao_{uid}`, que as rules exigem junto.
 * Ou tudo sai, ou nada sai. NÃO mexe em `contratos`: é registro administrativo de RH.
 * Com histórico enorme (acima de um lote), os registros mais antigos saem antes e o perfil por
 * último: se algo falhar no meio, o perfil continua e basta excluir de novo.
 */
async function excluirColaborador(usuario) {
  const uid = usuario.uid;
  const registros = (await Promise.all(["faltas", "atrasos", "advertencias", "avaliacoes"]
    .map((c) => getDocs(query(collection(db, c), where("uid", "==", uid))))))
    .flatMap((s) => s.docs.map((d) => d.ref));
  // A avaliação de desempenho começou em 2026; inclui o ano seguinte, se o ciclo já tiver aberto.
  const anos = Array.from({ length: ANO_EXERCICIO - 2026 + 2 }, (_, i) => 2026 + i);
  const FINAIS = anos.length * 5 + 4; // avaliação + pendente, diretório, perfil e log
  const LIMITE = 500;

  let restantes = registros;
  while (restantes.length + FINAIS > LIMITE) {
    const lote = writeBatch(db);
    restantes.slice(0, LIMITE).forEach((ref) => lote.delete(ref));
    await lote.commit();
    restantes = restantes.slice(LIMITE);
  }

  const lote = writeBatch(db);
  restantes.forEach((ref) => lote.delete(ref));
  excluirAvaliacoesDaPessoaNoLote(lote, uid, anos);
  // Sobra de um cadastro pendente: sem apagar, a pessoa (cuja conta de Auth continua) se
  // re-promoveria no próximo login.
  lote.delete(doc(db, "cadastrosPendentes", uid));
  lote.delete(doc(db, "diretorioPublico", uid));
  lote.delete(doc(db, "usuarios", uid));
  lote.set(doc(db, "logs", `exclusao_${uid}`), {
    tipo: "exclusao_colaborador",
    descricao: `Colaborador excluído do sistema, com ${registros.length} registro(s) de conduta e os dados de avaliação de desempenho`,
    alvoUid: uid, alvoNome: usuario.nome || usuario.email || null,
    operadorUid: perfil.uid, operadorNome: perfil.nome || perfil.email || "",
    criadoEm: serverTimestamp()
  });
  await lote.commit();
}

document.getElementById("form-editar-colaborador").addEventListener("submit", async (e) => {
  e.preventDefault();
  const uid = document.getElementById("ec-uid").value;
  const nome = document.getElementById("ec-nome").value.trim();
  const cargo = document.getElementById("ec-cargo").value.trim();
  const cargaHoraria = Number(document.getElementById("ec-carga").value);
  const dataAdmissao = document.getElementById("ec-admissao").value;

  try {
    // `|| null`: campo de data vazio chega como "", que as firestore.rules recusam (data inválida).
    await updateDoc(doc(db, "usuarios", uid), { nome, cargo, cargaHoraria, dataAdmissao: dataAdmissao || null });
    await registrarLog("edicao_colaborador", `Dados de cadastro atualizados`, uid, nome);
    // Este form não muda o papel — reaproveita o que já está carregado, sem esperar carregarTudo().
    const role = state.usuarios.find((u) => u.uid === uid)?.role || "colaborador";
    await sincronizarDiretorio({ uid, nome, cargo, role });
    mostrarToast("Colaborador atualizado com sucesso!", "sucesso");
    fecharModal("modal-editar-colaborador");
    await carregarTudo();
    await recalcularEPublicarFundo(); // jornada afeta o peso do colaborador no rateio do fundo
    renderTudo();
  } catch (erro) {
    console.error(erro);
    mostrarToast("Não foi possível salvar as alterações.", "erro");
  }
});

/* ------------------------------------------------------------------ */
/* Submissão da ação                                                   */
/* ------------------------------------------------------------------ */

document.getElementById("form-nova-acao").addEventListener("submit", async (e) => {
  e.preventDefault();
  const tipo = document.getElementById("acao-tipo").value;
  const uid = document.getElementById("acao-uid").value;
  if (!uid) return mostrarToast("Selecione um colaborador.", "erro");

  const data = document.getElementById("acao-data").value || hojeISOLocal();
  const motivo = document.getElementById("acao-motivo").value.trim();
  const alvoNome = state.usuarios.find((u) => u.uid === uid)?.nome || null;

  // Tudo aqui grava direto: contrato individual do colaborador (ativar/encerrar) e alteração de
  // status/desligamento são dado interno de RH (ver firestore.rules: contratos/{id} e
  // usuarios/{uid}). A avaliação de desempenho, que antes passava pela fila do Presidente, saiu
  // deste formulário: agora é o processo da página /avaliacao.
  try {
    if (tipo === "falta") {
      const justificada = document.getElementById("acao-justificada").checked;
      await addDoc(collection(db, "faltas"), {
        uid, data, justificada,
        tipoJustificativa: document.getElementById("acao-tipo-justificativa").value || null,
        motivo, registradoPor: perfil.uid, criadoEm: serverTimestamp()
      });
      await registrarLog("falta", `Falta ${justificada ? "justificada" : "injustificada"} lançada em ${data}`, uid, alvoNome);
    } else if (tipo === "atraso") {
      const mesAno = mesAnoAtrasoSelecionado();
      const quantidadeAtrasos = Number(document.getElementById("acao-quantidade-atrasos").value) || 0;
      if (!mesAno || quantidadeAtrasos <= 0) return mostrarToast("Informe o mês, o ano e a quantidade de atrasos.", "erro");
      if (mesAno > mesAnoAtual()) return mostrarToast("O mês do atraso não pode ser depois do mês atual.", "erro");
      await addDoc(collection(db, "atrasos"), {
        uid, mesAno, quantidadeAtrasos,
        registradoPor: perfil.uid, criadoEm: serverTimestamp()
      });
      await registrarLog("atraso", `${quantidadeAtrasos} atraso(s) lançado(s) para ${mesAno.slice(5)}/${mesAno.slice(0, 4)}`, uid, alvoNome);
    } else if (tipo === "advertencia") {
      const tipoAdvertencia = document.getElementById("acao-tipo-advertencia").value;
      await addDoc(collection(db, "advertencias"), {
        uid, data, tipo: tipoAdvertencia, motivo,
        registradoPor: perfil.uid, criadoEm: serverTimestamp()
      });
      await registrarLog("advertencia", `Advertência (${tipoAdvertencia}) registrada em ${data}`, uid, alvoNome);
    } else if (tipo === "ativar_contrato") {
      await addDoc(collection(db, "contratos"), {
        uid, dataAtivacao: data, dataEncerramento: null, valorCredito: CREDITO_POR_CONTRATO, status: "ativo",
        registradoPor: perfil.uid, criadoEm: serverTimestamp()
      });
    } else if (tipo === "encerrar_contrato") {
      const contratoId = document.getElementById("acao-contrato").value;
      if (!contratoId) return mostrarToast("Este colaborador não possui contrato ativo.", "erro");
      await updateDoc(doc(db, "contratos", contratoId), { status: "encerrado", dataEncerramento: data });
    } else if (tipo === "alterar_status_colaborador") {
      const novoStatus = document.getElementById("acao-status-colaborador").value;
      const campos = { ...MAPA_STATUS_COLABORADOR[novoStatus], dataDesligamento: novoStatus === "ativo" ? null : data };
      const descricao = `Status de ${alvoNome || uid} alterado para "${ROTULOS_STATUS_COLABORADOR_ACAO[novoStatus]}"${novoStatus !== "ativo" ? ` em ${data}` : ""}${motivo ? `, ${motivo}` : ""}`;
      await updateDoc(doc(db, "usuarios", uid), campos);
      await registrarLog("alterar_status_colaborador", descricao, uid, alvoNome);
    } else if (tipo === "cargo") {
      const novoCargo = document.getElementById("acao-cargo").value.trim();
      const alvo = state.usuarios.find((u) => u.uid === uid);
      if (!novoCargo) return mostrarToast("Informe o novo cargo.", "erro");
      if (novoCargo === alvo?.cargo) return mostrarToast("Este já é o cargo atual.", "erro");
      await updateDoc(doc(db, "usuarios", uid), { cargo: novoCargo });
      await registrarLog("edicao_colaborador", `Cargo alterado de "${alvo?.cargo || "Não informado"}" para "${novoCargo}"`, uid, alvoNome);
      await sincronizarDiretorio({ uid, nome: alvo?.nome, cargo: novoCargo, role: alvo?.role });
    } else if (tipo === "role") {
      const novoRole = document.getElementById("acao-role").value;
      await updateDoc(doc(db, "usuarios", uid), { role: novoRole });
      await registrarLog("role", `Papel alterado para "${novoRole}"`, uid, alvoNome);
      const alvo = state.usuarios.find((u) => u.uid === uid);
      await sincronizarDiretorio({ uid, nome: alvo?.nome, cargo: alvo?.cargo, role: novoRole });
    }

    mostrarToast("Ação registrada com sucesso!", "sucesso");
    fecharModal("modal-nova-acao");
    await carregarTudo();
    await recalcularEPublicarFundo(); // qualquer lançamento muda o peso ajustado de alguém
    renderTudo();
  } catch (erro) {
    console.error(erro);
    mostrarToast("Não foi possível salvar. Verifique os dados e tente novamente.", "erro");
  }
});

/* ------------------------------------------------------------------ */
/* Novo colaborador (cria login sem derrubar a sessão atual)           */
/* ------------------------------------------------------------------ */

/** Gera uma senha aleatória de uso único (Web Crypto) — nunca é mostrada nem guardada; o
 * colaborador sempre define a própria senha pelo link de verificação + "Esqueci minha senha". */
function gerarSenhaTemporaria() {
  const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%";
  const bytes = new Uint32Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alfabeto[b % alfabeto.length]).join("");
}

document.getElementById("form-novo-colaborador").addEventListener("submit", async (e) => {
  e.preventDefault();
  const nome = document.getElementById("nc-nome").value.trim();
  const cargo = document.getElementById("nc-cargo").value.trim();
  const cargaHoraria = Number(document.getElementById("nc-carga").value);
  const email = document.getElementById("nc-email").value.trim().toLowerCase();
  const dataAdmissao = document.getElementById("nc-admissao").value;

  // A gestão pode convidar com e-mail de qualquer provedor (ex.: hotmail.com) — só o
  // autocadastro (a própria pessoa criando a conta, pagina-cadastro.js) exige @shinerio.com.
  // O formato é o mesmo exigido pelo <input type="email">; a regra do servidor confere de novo.
  if (!/^[^@ ]+@[^@ ]+[.][^@ ]+$/.test(email)) return mostrarToast("Digite um e-mail válido.", "erro");

  const appSecundario = initializeApp(firebaseConfig, `operador-${Date.now()}`);
  ativarAppCheck(appSecundario);
  // Sessão só em memória: o login do convidado nunca é gravado no navegador do operador, e sem
  // popupRedirectResolver (o site não usa login com popup — ver firebase-init.js).
  const authSecundario = initializeAuth(appSecundario, { persistence: inMemoryPersistence });
  try {
    // Senha aleatória de uso único — ninguém (nem o operador) chega a conhecê-la. O colaborador
    // confirma o e-mail (link enviado abaixo) e depois define a própria senha em "Esqueci minha
    // senha", exatamente como no autocadastro — sem senha padrão compartilhada.
    const cred = await createUserWithEmailAndPassword(authSecundario, email, gerarSenhaTemporaria());
    // Cadastro EM ESPERA (cadastrosPendentes), não usuarios/{uid}: a pessoa só entra no painel,
    // no diretório e no rateio do fundo quando confirmar o e-mail e fizer o primeiro login (ver
    // promoverCadastroPendente() em auth.js). Um e-mail digitado errado, portanto, nunca vira
    // colaborador. As firestore.rules não deixam nem o Admin criar o usuarios/{uid} de terceiros.
    await gravarCadastroPendente(cred.user, { nome, email, cargo, cargaHoraria, dataAdmissao, criadoPor: perfil.uid });
    await sendEmailVerification(cred.user);
    await signOut(authSecundario);
    await registrarLog("novo_colaborador", `Colaborador convidado (${email}), aguardando confirmação do e-mail`, cred.user.uid, nome);
    mostrarToast(`Cadastro de ${nome} criado. Enviamos um e-mail de confirmação, ele(a) aparece no painel depois de clicar no link, usar "Esqueci minha senha" para definir a senha e entrar pela primeira vez.`, "sucesso");
    fecharModal("modal-novo-colaborador");
    e.target.reset();
  } catch (erro) {
    mostrarToast(traduzirErroAuth(erro), "erro");
  } finally {
    await deleteApp(appSecundario);
  }
});

/* ------------------------------------------------------------------ */
/* Colaboradores de anos anteriores (histórico do Fundo, ver home)     */
/* ------------------------------------------------------------------ */

document.getElementById("btn-editar-colab-anteriores").addEventListener("click", () => {
  document.getElementById("cah-quantidade").value = state.estatisticasPublico.colaboradoresAnosAnteriores ?? 0;
});

document.getElementById("form-colaboradores-anteriores").addEventListener("submit", async (e) => {
  e.preventDefault();
  const valor = Number(document.getElementById("cah-quantidade").value);
  if (!Number.isInteger(valor) || valor < 0) return mostrarToast("Informe um número inteiro válido (0 ou mais).", "erro");
  try {
    await setDoc(doc(db, "estatisticas", "publico"), { colaboradoresAnosAnteriores: valor, atualizadoEm: serverTimestamp() }, { merge: true });
    state.estatisticasPublico.colaboradoresAnosAnteriores = valor;
    renderFundoCard();
    await registrarLog("colaboradores_anos_anteriores", `Colaboradores de anos anteriores atualizado para ${valor}`);
    mostrarToast("Atualizado com sucesso!", "sucesso");
    fecharModal("modal-colaboradores-anteriores");
  } catch (erro) {
    console.error(erro);
    mostrarToast("Não foi possível salvar.", "erro");
  }
});

/* ------------------------------------------------------------------ */
/* Simulador                                                           */
/* ------------------------------------------------------------------ */

function simular() {
  const uid = document.getElementById("sim-colaborador").value;
  const bloco = document.getElementById("sim-resultado");
  if (!uid) return bloco.classList.add("hidden");

  const usuario = state.usuarios.find((u) => u.uid === uid);
  const dadosReais = state.mapaDados[uid] || { faltas: [], atrasos: [], advertencias: [], avaliacoes: [] };
  const extraFaltas = Number(document.getElementById("sim-faltas").value) || 0;
  const extraPontos = Number(document.getElementById("sim-pontos").value) || 0;

  const dadosSimulados = {
    faltas: [...dadosReais.faltas],
    atrasos: adicionarPontosSimulados(dadosReais.atrasos, extraPontos, ANO_EXERCICIO),
    advertencias: dadosReais.advertencias,
    avaliacoes: dadosReais.avaliacoes
  };
  for (let i = 0; i < extraFaltas; i++) dadosSimulados.faltas.push({ data: hojeISOLocal(), justificada: false });

  const atual = computarResultado(usuario);
  const simulado = calcularDistribuicaoFundo(
    state.usuarios, { ...state.mapaDados, [uid]: dadosSimulados }, state.fundo.saldoDisponivel, ANO_EXERCICIO
  ).porUid[uid];

  document.getElementById("sim-atual").textContent = formatarMoeda(atual.cotaFinal);
  document.getElementById("sim-simulada").textContent = formatarMoeda(simulado.cotaFinal);
  bloco.classList.remove("hidden");
}

["sim-colaborador", "sim-faltas", "sim-pontos"].forEach((id) => document.getElementById(id).addEventListener("input", simular));

/* ------------------------------------------------------------------ */
/* Modais + logout                                                     */
/* ------------------------------------------------------------------ */

function abrirModal(id) {
  const el = document.getElementById(id);
  el.classList.remove("hidden");
  el.classList.add("flex");
}
function fecharModal(id) {
  const el = document.getElementById(id);
  el.classList.add("hidden");
  el.classList.remove("flex");
}

document.addEventListener("click", (e) => {
  const abrir = e.target.closest("[data-abrir-modal]");
  if (abrir) abrirModal(abrir.dataset.abrirModal);
  const fechar = e.target.closest("[data-fechar-modal]");
  if (fechar) {
    const modal = fechar.closest(".fixed.inset-0");
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
  if (e.target.classList.contains("bg-inverse-surface/40")) {
    e.target.classList.add("hidden");
    e.target.classList.remove("flex");
  }
});


/* Relatório para a contabilidade (Admin e Presidente). */
document.getElementById("btn-relatorio-contabil").addEventListener("click", async (e) => {
  const botao = e.currentTarget;
  botao.disabled = true;
  try {
    await carregarTudo(); // o PDF sai sempre com os dados de agora
    renderTudo();
    // Nunca gera relatório com bônus antigos: sem sincronizar, não há PDF.
    if (!VE_BONUS() || state.bonusDesatualizados) throw new Error("Subfundo não sincronizado");
    const fundo = {
      ...calcularFundo(state.contratosEmpresariais, ANO_EXERCICIO),
      totalContratosAtivos: state.contratosEmpresariais.filter((c) => c.status === "ativo").length,
      totalContratosEncerrados: state.contratosEmpresariais.filter((c) => c.status === "encerrado").length
    };
    const relatorio = montarRelatorioContabil({ usuarios: state.usuarios, distribuicao: state.distribuicao, fundo, subfundo: state.subfundo });
    const { gerarPdfContabil } = await import("./relatorio-contabil-pdf.js");
    const blob = await gerarPdfContabil(relatorio, { ano: ANO_EXERCICIO, geradoPor: perfil.nome || perfil.email });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `shinatal-${ANO_EXERCICIO}-contabilidade-${hojeISOLocal()}.pdf`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    mostrarToast("Relatório gerado.", "sucesso");
  } catch (erro) {
    console.error("[Shinatal] Falha ao gerar o relatório:", erro);
    mostrarToast("Não foi possível gerar o relatório. Tente novamente.", "erro");
  } finally {
    botao.disabled = false;
  }
});
