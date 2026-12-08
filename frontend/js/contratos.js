// Shinatal — Contratos Empresariais (CNPJ). Página restrita a Admin/Presidente — DP/RH não
// têm acesso a esta aba (nem leitura), conforme exigirAutenticacao abaixo.
// Sem subcoleção de funcionários: o quadro inicial é uma quantidade, e tanto as saídas do
// quadro inicial quanto as entradas durante o contrato são listas de {data, motivo} direto
// no documento do contrato — nenhum funcionário precisa ser nomeado, só contado e datado.
import { db } from "./firebase-init.js";
import {
  collection, doc, getDocs, addDoc, updateDoc, deleteDoc, serverTimestamp, query, where, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { exigirAutenticacao, fazerLogout } from "./auth.js";
import { formatarMoeda, formatarData, formatarDataHora, mostrarToast, confirmarAcao, ativarRevelacaoAoRolar, escaparHTML, sincronizarAlturaHeader, construirAvatarHTML, preencherAvatarLink, debounce } from "./ui-utils.js";
import {
  normalizarCNPJ, formatarCNPJ, validarCNPJ, MESES_ANO, CREDITO_POR_CONTRATO,
  calcularDuracaoMesesPrevista, calcularMesesVigentesContrato, calcularResumoContratoEmpresarial,
  quantidadeDoRegistro, calcularMesReferenciaImplantacao, formatarMesReferencia,
  montarPausasAposTransicao, calcularContribuicaoNoAno, calcularVisaoSemestral, hojeISOLocal, partesISO, VERSAO_REGRA_CALCULO,
  detalharRegistroFuncionarios, faixaMesesContabilizados
} from "./calculo-shinatal.js?v=v2-2026-12c";
import { recalcularEPublicarFundo as publicarFundo } from "./fundo-service.js";
import { buscarCNPJReceitaFederal } from "./cnpj-service.js";
import { criarSolicitacao } from "./solicitacoes-service.js";

const ANO_EXERCICIO = new Date().getFullYear();
const ROTULOS_ROLE = { admin: "Administrador", dp: "Departamento Pessoal", rh: "Recursos Humanos", presidente: "Presidente" };
const ROTULOS_STATUS_CONTRATO = {
  ativo: { texto: "Ativo", classe: "bg-secondary-container/40 text-on-secondary-container" },
  pausado: { texto: "Pausado", classe: "bg-tertiary-container/40 text-on-tertiary-container" },
  encerrado: { texto: "Encerrado", classe: "bg-surface-container-highest text-on-surface-variant" }
};

// Esta página só é acessível a Admin/Presidente (DP/RH perderam acesso à aba Contratos).
const perfil = await exigirAutenticacao(["admin", "presidente"]);
ativarRevelacaoAoRolar();
sincronizarAlturaHeader();
const ehPresidente = perfil.role === "presidente";
// "podeGerenciar" é sempre true aqui (só admin/presidente chegam nesta página); quem
// realmente grava direto ou só solicita aprovação é decidido por `ehPresidente`, dentro de
// cada handler de escrita (ver confirmarEAplicarMovimentacao e o submit do formulário).
const podeGerenciar = perfil.role === "admin" || ehPresidente;
if (!ehPresidente) {
  document.getElementById("subtitulo-pagina").textContent =
    "Suas alterações aqui (criar, editar, entradas/saídas, excluir) viram uma solicitação — só valem depois que o Presidente aprovar.";
}
if (podeGerenciar) {
  const btnNovo = document.getElementById("btn-novo-contrato-emp");
  btnNovo.classList.remove("hidden");
  btnNovo.classList.add("flex");
}

const state = { usuarios: [], contratosBase: [], contratosEmpresariais: [] };
let contratoEmEdicao = null;
let contratoFuncionariosAberto = null;
let funcionariosHabilitado = false;

// Envolvido em try/catch: uma falha aqui (ex.: rede, regra do Firestore) não pode impedir o
// resto do script — abaixo — de rodar e ligar os botões/modais da página.
try {
  await carregarTudo();
  renderTabela();
} catch (erro) {
  console.error("[Shinatal] Falha ao carregar contratos empresariais:", erro);
  mostrarToast("Não foi possível carregar todos os dados. Alguns números podem estar desatualizados.", "erro");
}
// Em segundo plano: não bloqueia a página nem mostra erro ao usuário.
sincronizarFundoPublicado().catch((erro) => console.error("[Shinatal] Falha ao sincronizar o fundo publicado:", erro));

/* ------------------------------------------------------------------ */
/* Carregamento                                                        */
/* ------------------------------------------------------------------ */

async function carregarTudo() {
  const [usuariosSnap, contratosSnap, contratosEmpresariaisSnap] = await Promise.all([
    getDocs(collection(db, "usuarios")),
    getDocs(collection(db, "contratos")),
    getDocs(collection(db, "contratosEmpresariais"))
  ]);
  state.usuarios = usuariosSnap.docs.map((d) => ({ uid: d.id, ...d.data() }));
  state.contratosBase = contratosSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  state.contratosEmpresariais = contratosEmpresariaisSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function recalcularEPublicarFundo() {
  await publicarFundo({
    usuarios: state.usuarios, anoExercicio: ANO_EXERCICIO, atualizadoPorUid: perfil.uid
  });
}

/** Ao abrir a página, confere o fundo publicado (`fundo/{ano}` e `estatisticas/publico`) com o
 * recálculo — saldo, soma dos pesos e a cota de cada um — e só regrava se houver diferença. Assim a tela nunca mostra um número e o
 * banco outro, mesmo que a regra de cálculo ou um lançamento tenha mudado em outro lugar. */
async function sincronizarFundoPublicado() {
  if (!state.contratosEmpresariais.length) return;
  await publicarFundo({
    usuarios: state.usuarios, anoExercicio: ANO_EXERCICIO, atualizadoPorUid: perfil.uid, soSeMudou: true
  });
}

/* ------------------------------------------------------------------ */
/* Tabela de contratos                                                 */
/* ------------------------------------------------------------------ */

/** Mostra em cada opção do filtro de status quantos contratos existem nele (e o total em
 * "Todos"). O número também entra no nome acessível do rádio, via aria-label. */
function atualizarContadoresFiltroStatus() {
  const contagens = { todos: state.contratosEmpresariais.length, ativo: 0, pausado: 0, encerrado: 0 };
  state.contratosEmpresariais.forEach((c) => { if (contagens[c.status] !== undefined) contagens[c.status]++; });
  document.querySelectorAll("[data-contagem-status]").forEach((el) => {
    const n = contagens[el.dataset.contagemStatus] ?? 0;
    el.textContent = String(n);
    const radio = el.closest("label").querySelector("input");
    radio.setAttribute("aria-label", `${el.previousElementSibling.textContent} (${n})`);
  });
}

/** Valor do status escolhido no filtro segmentado ("" = todos). */
function statusSelecionado() {
  return document.querySelector('input[name="filtro-status-contrato"]:checked')?.value || "";
}

/** "X de Y meses (mm/aaaa a mm/aaaa)" — meses do contrato já contabilizados pela régua v2. */
function textoMesesContabilizados(contrato, resumo, duracaoPrevista) {
  const faixa = faixaMesesContabilizados(contrato.dataInicio, resumo.dataReferencia, "referencia");
  const limite = contrato.prazoIndeterminado ? Infinity : duracaoPrevista;
  const contados = Math.min(resumo.mesesContabilizados, limite);
  if (!faixa || contados <= 0) {
    return `Nenhum mês contabilizado ainda — começa em ${formatarMesReferencia(calcularMesReferenciaImplantacao(contrato.dataInicio))}`;
  }
  const ate = contrato.prazoIndeterminado || resumo.mesesContabilizados <= limite
    ? faixa.fim
    : calcularMesReferenciaFim(contrato.dataFimPrevista);
  const pausas = resumo.mesesPausados ? ` · ${resumo.mesesPausados} pausado(s) não contam` : "";
  const total = contrato.prazoIndeterminado ? `${contados} ${contados === 1 ? "mês" : "meses"}` : `${contados} de ${duracaoPrevista} meses`;
  return `${total} (${formatarMesReferencia(faixa.inicio)} a ${formatarMesReferencia(ate)})${pausas}`;
}

/** Mês ({ano, mes}) de uma data final de contrato — o mês do término previsto sempre conta. */
function calcularMesReferenciaFim(dataISO) {
  const p = partesISO(dataISO);
  return p ? { ano: p.ano, mes: p.mes } : { ano: NaN, mes: NaN };
}

/** "mm/aaaa a mm/aaaa" de uma faixa de meses, ou "nenhum mês". */
function textoFaixa(faixa) {
  return faixa ? `${formatarMesReferencia(faixa.inicio)} a ${formatarMesReferencia(faixa.fim)}` : "nenhum mês";
}

/** Visão global do exercício por semestre: ativos, positivo (créditos e saldo remanescente das
 * saídas), negativo (descontos de contratos de anos anteriores) e valor total. Mesmo motor do fundo. */
function renderVisaoSemestral() {
  const alvo = document.getElementById("visao-semestral");
  if (!alvo) return;
  const v = calcularVisaoSemestral(state.contratosEmpresariais, ANO_EXERCICIO);
  const linha = (rotulo, d, destaque = false) => `
    <tr class="${destaque ? "font-semibold border-t border-outline-variant/60" : ""}">
      <th scope="row" class="py-1.5 pr-4 text-left font-medium text-on-surface">${rotulo}</th>
      <td class="py-1.5 px-3 text-right">${d.ativos}</td>
      <td class="py-1.5 px-3 text-right text-secondary">${formatarMoeda(d.positivo)}</td>
      <td class="py-1.5 px-3 text-right text-on-surface-variant">${formatarMoeda(d.remanescente)}</td>
      <td class="py-1.5 px-3 text-right text-christmas-red">${formatarMoeda(d.negativo)}</td>
      <td class="py-1.5 pl-3 text-right text-primary">${formatarMoeda(d.valorTotal)}</td>
    </tr>`;
  alvo.innerHTML = `
    <table class="w-full min-w-[34rem] font-body text-body-md">
      <caption class="sr-only">Visão global do Shinatal ${ANO_EXERCICIO} por semestre</caption>
      <thead class="text-label-sm text-on-surface-variant">
        <tr>
          <th scope="col" class="py-1 pr-4 text-left font-normal">Exercício ${ANO_EXERCICIO}</th>
          <th scope="col" class="py-1 px-3 text-right font-normal">Ativos</th>
          <th scope="col" class="py-1 px-3 text-right font-normal">Positivo</th>
          <th scope="col" class="py-1 px-3 text-right font-normal">dos quais remanescente</th>
          <th scope="col" class="py-1 px-3 text-right font-normal">Negativo</th>
          <th scope="col" class="py-1 pl-3 text-right font-normal">Valor total</th>
        </tr>
      </thead>
      <tbody>
        ${linha("1º semestre", v.semestres[1])}
        ${linha("2º semestre", v.semestres[2])}
        ${linha("Total", v.total, true)}
      </tbody>
    </table>
    <p class="mt-2 font-body text-label-sm text-on-surface-variant">Positivo: R$ 150 por funcionário que entrou no exercício (semestre da entrada); quem já saiu deixa só o saldo remanescente. Negativo: desconto de saída de quem foi creditado em ano anterior (semestre da saída). Contratos com ajuste manual não entram.</p>`;
}

function renderTabela() {
  atualizarContadoresFiltroStatus();
  renderVisaoSemestral();
  const termo = document.getElementById("busca-contratos").value.trim().toLowerCase();
  const statusFiltro = statusSelecionado();

  const contratos = state.contratosEmpresariais
    .filter((c) => {
      const bateTermo = !termo
        || (c.nomeEmpresa || "").toLowerCase().includes(termo)
        || normalizarCNPJ(c.cnpj).includes(normalizarCNPJ(termo));
      const bateStatus = !statusFiltro || c.status === statusFiltro;
      return bateTermo && bateStatus;
    })
    .sort((a, b) => (a.nomeEmpresa || "").localeCompare(b.nomeEmpresa || ""));

  const corpo = document.getElementById("corpo-contratos-empresariais");
  if (!contratos.length) {
    corpo.innerHTML = `<p class="col-span-full py-8 text-center font-body text-on-surface-variant">Nenhum contrato encontrado.</p>`;
    return;
  }

  corpo.innerHTML = contratos.map((c) => {
    const resumo = calcularResumoContratoEmpresarial(c);
    const status = ROTULOS_STATUS_CONTRATO[c.status] || ROTULOS_STATUS_CONTRATO.ativo;
    const rotuloEstorno = c.status === "encerrado" ? "aplicado no encerramento" : "se encerrar hoje";
    const duracaoPrevista = calcularDuracaoMesesPrevista(c.dataInicio, c.dataFimPrevista);
    const noAno = calcularContribuicaoNoAno(c, ANO_EXERCICIO);
    const anoImplantacao = c.dataInicio ? calcularMesReferenciaImplantacao(c.dataInicio).ano : ANO_EXERCICIO;
    const acoesAdmin = podeGerenciar ? `
        <button data-editar-contrato="${c.id}" title="Editar contrato" aria-label="Editar contrato ${escaparHTML(c.nomeEmpresa || "")}" class="text-on-surface-variant hover:text-primary transition-colors p-1">
          <span class="material-symbols-outlined" aria-hidden="true">edit</span>
        </button>
        <button data-excluir-contrato="${c.id}" title="Excluir contrato" aria-label="Excluir contrato ${escaparHTML(c.nomeEmpresa || "")}" class="text-christmas-red hover:opacity-70 transition-opacity p-1">
          <span class="material-symbols-outlined" aria-hidden="true">delete</span>
        </button>` : "";
    return `
      <div class="glow-gold border-t-4 border-t-festive-gold bg-white/80 rounded-xl p-4 flex flex-col gap-3 hover:shadow-lg transition-shadow">
        <div class="flex items-start justify-between gap-2">
          <div>
            <p class="font-body font-medium text-on-surface leading-tight">${escaparHTML(c.nomeEmpresa) || "—"}</p>
            <p class="font-body text-label-sm text-on-surface-variant leading-tight">${formatarCNPJ(c.cnpj)}</p>
          </div>
          <span class="inline-flex items-center px-2 py-1 rounded-full font-body text-label-sm shrink-0 ${status.classe}">${status.texto}</span>
        </div>
        ${resumo.ajusteManual ? `
        <p class="-mt-2 font-body text-label-sm rounded-lg bg-tertiary-container/40 text-on-tertiary-container px-2 py-1">
          <span class="font-semibold">Ajuste manual:</span> contribui com R$ 0,00 (${escaparHTML(resumo.ajusteManual.motivo)}). Pela régua seriam crédito de ${formatarMoeda(resumo.ajusteManual.creditoRegua)} e desconto de ${formatarMoeda(resumo.ajusteManual.descontoRegua)}.
        </p>` : ""}
        ${resumo.mesesPausados || resumo.qtdPausadaAtual ? `
        <p class="-mt-2 font-body text-label-sm text-on-surface-variant">
          ${[
            resumo.mesesPausados ? `${resumo.mesesPausados} ${resumo.mesesPausados === 1 ? "mês pausado" : "meses pausados"}` : "",
            resumo.qtdPausadaAtual ? `${resumo.qtdPausadaAtual} ${resumo.qtdPausadaAtual === 1 ? "funcionário pausado" : "funcionários pausados"}` : ""
          ].filter(Boolean).join(" · ")}
        </p>` : ""}

        <div class="grid grid-cols-2 gap-x-3 gap-y-2.5 font-body text-body-md">
          <div>
            <p class="text-label-sm text-on-surface-variant">Valor do contrato</p>
            <p class="text-on-surface">${c.valorContrato ? formatarMoeda(c.valorContrato) : "—"}</p>
          </div>
          <div>
            <p class="text-label-sm text-on-surface-variant">Funcionários</p>
            <button data-ver-funcionarios="${c.id}" title="Ver funcionários" class="inline-flex items-center gap-1.5 -ml-2 font-semibold rounded-full px-2 py-0.5 transition-colors ${resumo.qtdAtual ? "text-primary hover:bg-primary-container/30" : "text-christmas-red hover:bg-error-container/40"}">
              <span class="material-symbols-outlined text-lg" aria-hidden="true">groups</span>${resumo.qtdAtual}
            </button>
          </div>
          <div>
            <p class="text-label-sm text-on-surface-variant">Início</p>
            <p class="text-on-surface">${formatarData(c.dataInicio)}</p>
            <p class="text-label-sm text-on-surface-variant">Mês ref.: ${formatarMesReferencia(calcularMesReferenciaImplantacao(c.dataInicio))}</p>
          </div>
          <div>
            <p class="text-label-sm text-on-surface-variant">Encerramento previsto</p>
            ${c.prazoIndeterminado ? `
            <p class="text-on-surface">Indeterminado</p>
            <p class="text-label-sm text-on-surface-variant">sem data de encerramento</p>` : `
            <p class="text-on-surface">${formatarData(c.dataFimPrevista)}</p>
            <p class="text-label-sm text-on-surface-variant">${duracaoPrevista} meses previstos</p>`}
          </div>
          <div class="col-span-2 rounded-lg bg-surface-container px-3 py-2">
            <p class="text-label-sm text-on-surface-variant">Meses contabilizados <span class="font-semibold">(régua v2)</span></p>
            <p class="text-on-surface font-semibold">${textoMesesContabilizados(c, resumo, duracaoPrevista)}</p>
            <p class="text-label-sm text-on-surface-variant">Entrada até o dia 14 conta o mês · desligamento só conta meses completos · crédito de até ${resumo.mesesCreditoPrevistos} ${resumo.mesesCreditoPrevistos === 1 ? "mês" : "meses"} por funcionário</p>
          </div>
          <div>
            <p class="text-label-sm text-on-surface-variant">Descontado (saídas/prazo)</p>
            <p class="${resumo.descontado ? "text-christmas-red font-semibold" : "text-on-surface-variant"}">${formatarMoeda(resumo.descontado)}</p>
          </div>
          <div>
            <p class="text-label-sm text-on-surface-variant">Acrescido (entradas/prazo)</p>
            <p class="${resumo.acrescido ? "text-secondary font-semibold" : "text-on-surface-variant"}">${formatarMoeda(resumo.acrescido)}</p>
          </div>
          <div>
            <p class="text-label-sm text-on-surface-variant">Estorno (${rotuloEstorno})</p>
            <p class="${resumo.estorno ? "text-christmas-red font-semibold" : "text-on-surface-variant"}">${formatarMoeda(resumo.estorno)}</p>
          </div>
          <div>
            <p class="text-label-sm text-on-surface-variant">Contribuindo ao fundo</p>
            <p class="font-semibold text-primary">${formatarMoeda(resumo.totalCreditadoFundo)}</p>
          </div>
          <div class="col-span-2">
            <p class="text-label-sm text-on-surface-variant">No Shinatal ${ANO_EXERCICIO}</p>
            <p class="font-semibold ${noAno.liquido < 0 ? "text-christmas-red" : noAno.liquido > 0 ? "text-secondary" : "text-on-surface-variant"}">${formatarMoeda(noAno.liquido)}</p>
            ${anoImplantacao < ANO_EXERCICIO ? `
            <p class="text-label-sm text-on-surface-variant">Implantado em ${anoImplantacao} — o crédito já foi contabilizado no Shinatal ${anoImplantacao}; aqui só entram as movimentações de ${ANO_EXERCICIO}.</p>` : ""}
          </div>
        </div>

        ${acoesAdmin ? `<div class="flex justify-end gap-1 border-t border-outline-variant/40 pt-2 -mb-1">${acoesAdmin}</div>` : ""}
      </div>`;
  }).join("");
}

document.getElementById("busca-contratos").addEventListener("input", debounce(renderTabela, 200));
document.getElementById("filtro-status-contrato").addEventListener("change", renderTabela);

/* ------------------------------------------------------------------ */
/* CNPJ — máscara + validação em tempo real                            */
/* ------------------------------------------------------------------ */

// Evita que a resposta de uma consulta antiga (usuário já digitou outro CNPJ) sobrescreva o
// status na tela — só a consulta mais recente pode escrever o resultado.
let tokenConsultaCNPJ = 0;
// Só a chamada de rede é adiada (a validação local abaixo continua instantânea) — evita
// disparar uma consulta a cada tecla digitada enquanto o usuário ainda está editando o CNPJ.
let debounceConsultaCNPJ = null;
const DEBOUNCE_CONSULTA_CNPJ_MS = 400;

function atualizarStatusCNPJ(bruto) {
  const el = document.getElementById("ce-cnpj-status");
  clearTimeout(debounceConsultaCNPJ);
  if (!bruto) { el.textContent = ""; return; }
  if (bruto.length < 14) {
    el.textContent = "Continue digitando...";
    el.className = "font-body text-label-sm mt-1.5 min-h-[1em] text-on-surface-variant";
    return;
  }
  const valido = validarCNPJ(bruto);
  if (!valido) {
    el.textContent = "CNPJ inválido — verifique os dígitos.";
    el.className = "font-body text-label-sm mt-1.5 min-h-[1em] text-christmas-red";
    return;
  }
  el.textContent = "CNPJ válido. Consultando na Receita Federal...";
  el.className = "font-body text-label-sm mt-1.5 min-h-[1em] text-secondary";
  debounceConsultaCNPJ = setTimeout(() => consultarCNPJNaReceita(bruto), DEBOUNCE_CONSULTA_CNPJ_MS);
}

const MENSAGENS_FALHA_CONSULTA_CNPJ = {
  timeout: "CNPJ válido. A consulta à Receita Federal demorou demais e foi cancelada. Tente novamente.",
  rede: "CNPJ válido. Não foi possível confirmar na Receita Federal agora (falha de conexão).",
  servidor: "CNPJ válido. A Receita Federal (via BrasilAPI) está indisponível no momento."
};

async function consultarCNPJNaReceita(bruto) {
  const minhaVez = ++tokenConsultaCNPJ;
  const resultado = await buscarCNPJReceitaFederal(bruto);
  if (minhaVez !== tokenConsultaCNPJ) return; // CNPJ mudou enquanto a consulta rodava

  const el = document.getElementById("ce-cnpj-status");
  const campoNome = document.getElementById("ce-nome");

  if (!resultado.ok) {
    // Formato alfanumérico (vigente desde jul/2026): já passou na validação local do dígito
    // verificador, então uma falha aqui é mais provável ser o serviço de consulta ainda não
    // suportando o formato novo do que o CNPJ em si estar errado — mensagem não deve sugerir isso.
    el.textContent = /[A-Z]/.test(bruto)
      ? "CNPJ válido, formato alfanumérico novo. A consulta automática pode não estar disponível ainda nesse serviço. Confirme manualmente na Receita Federal."
      : (MENSAGENS_FALHA_CONSULTA_CNPJ[resultado.motivo] || MENSAGENS_FALHA_CONSULTA_CNPJ.rede);
    el.className = "font-body text-label-sm mt-1.5 min-h-[1em] text-secondary";
    return;
  }
  if (!resultado.encontrado) {
    el.textContent = "CNPJ com formato válido, mas não encontrado na Receita Federal — confira antes de prosseguir.";
    el.className = "font-body text-label-sm mt-1.5 min-h-[1em] text-tertiary";
    return;
  }

  // Nome fantasia só entra como substituto quando não há razão social — nunca sem avisar,
  // já que o rótulo do campo é "razão social".
  const nomeParaPreencher = resultado.razaoSocial || resultado.nomeFantasia;
  if (!campoNome.value.trim() && nomeParaPreencher) campoNome.value = nomeParaPreencher;
  const nomeParaExibir = resultado.razaoSocial || (resultado.nomeFantasia ? `${resultado.nomeFantasia} (nome fantasia — razão social não informada)` : "empresa ativa");

  if (resultado.ativo) {
    el.textContent = `CNPJ válido na Receita Federal: ${nomeParaExibir}`;
    el.className = "font-body text-label-sm mt-1.5 min-h-[1em] text-secondary";
  } else {
    el.textContent = `Atenção: CNPJ encontrado, mas com situação "${resultado.situacao}" na Receita Federal (não ativa).`;
    el.className = "font-body text-label-sm mt-1.5 min-h-[1em] text-christmas-red";
  }
}

document.getElementById("ce-cnpj").addEventListener("input", (e) => {
  const bruto = normalizarCNPJ(e.target.value).slice(0, 14);
  e.target.value = formatarCNPJ(bruto);
  atualizarStatusCNPJ(bruto);
});

/* ------------------------------------------------------------------ */
/* Painel do contrato (seções Dados, Funcionários e Histórico)          */
/* ------------------------------------------------------------------ */

/** Soma meses a uma data de calendário sem passar por UTC (31/01 + 1 mês = 28 ou 29/02). */
function somarMeses(dataISO, meses) {
  const p = partesISO(dataISO);
  if (!p) return "";
  const total = p.ano * 12 + p.mes + meses;
  const ano = Math.floor(total / 12);
  const mes = total % 12;
  const ultimoDia = new Date(ano, mes + 1, 0).getDate();
  return `${ano}-${String(mes + 1).padStart(2, "0")}-${String(Math.min(p.dia, ultimoDia)).padStart(2, "0")}`;
}

/* Painel do contrato: dados, funcionários e histórico ficam numa só rolagem (nada de conteúdo
   dentro de conteúdo). O índice no topo leva a cada seção e acompanha a rolagem. */
const corpoContrato = document.getElementById("ce-corpo");
const botoesSecao = [...document.querySelectorAll("[data-ir-secao]")];
const semMovimento = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function marcarSecaoAtual(nome) {
  botoesSecao.forEach((b) => {
    if (b.dataset.irSecao === nome) b.setAttribute("aria-current", "true");
    else b.removeAttribute("aria-current");
  });
}

/** Rola o painel até a seção pedida. Ao abrir o painel, vai direto; ao clicar no índice, desliza. */
function alternarTabContrato(nome, suave = false) {
  marcarSecaoAtual(nome);
  requestAnimationFrame(() => {
    const alvo = document.querySelector(`[data-tab-painel="${nome}"]`);
    if (!alvo || alvo.hidden) return;
    const topo = nome === "dados" ? 0 : alvo.offsetTop - 12;
    corpoContrato.scrollTo({ top: topo, behavior: suave && !semMovimento() ? "smooth" : "auto" });
  });
}

botoesSecao.forEach((b) => b.addEventListener("click", () => alternarTabContrato(b.dataset.irSecao, true)));

let quadroPendente = 0;
corpoContrato.addEventListener("scroll", () => {
  cancelAnimationFrame(quadroPendente);
  quadroPendente = requestAnimationFrame(() => {
    const visiveis = [...corpoContrato.querySelectorAll("[data-tab-painel]")].filter((s) => !s.hidden);
    const noFim = corpoContrato.scrollTop + corpoContrato.clientHeight >= corpoContrato.scrollHeight - 4;
    const atual = noFim ? visiveis.at(-1)
      : visiveis.filter((s) => s.offsetTop - corpoContrato.scrollTop <= 96).at(-1) || visiveis[0];
    if (atual) marcarSecaoAtual(atual.dataset.tabPainel);
  });
}, { passive: true });

const ROTULO_STATUS_CONTRATO = { ativo: "Ativo", pausado: "Pausado", encerrado: "Encerrado" };

/** Linha de identificação sob o título: CNPJ, situação e quadro atual, sempre à vista. */
function atualizarResumoCabecalho() {
  const el = document.getElementById("ce-resumo-cabecalho");
  if (!contratoEmEdicao) { el.hidden = true; el.innerHTML = ""; return; }
  const { qtdAtual } = calcularResumoContratoEmpresarial(contratoEmEdicao);
  const status = contratoEmEdicao.status || "ativo";
  el.innerHTML = `
    <span class="ce-resumo-cnpj">${escaparHTML(formatarCNPJ(contratoEmEdicao.cnpj || ""))}</span>
    <span class="ce-resumo-status ce-resumo-status--${escaparHTML(status)}">${escaparHTML(ROTULO_STATUS_CONTRATO[status] || status)}</span>
    <span>${qtdAtual} ${qtdAtual === 1 ? "funcionário" : "funcionários"}</span>`;
  el.hidden = false;
}

/** Mostra/esconde os botões "Registrar saída/entrada" — só aparecem com o contrato já salvo
 * (funcionariosHabilitado) e para Admin. Única fonte de verdade desse estado: chamada tanto
 * por habilitarTabFuncionarios (abrir/criar/resetar o modal) quanto pelos esconderForm* (depois
 * de cancelar ou salvar um lançamento), pra nunca ficar com um botão preso escondido. */
function atualizarVisibilidadeBotoesFuncionarios() {
  const podeEditar = funcionariosHabilitado && podeGerenciar;
  document.getElementById("btn-saida-inicial").classList.toggle("hidden", !podeEditar);
  document.getElementById("btn-nova-entrada").classList.toggle("hidden", !podeEditar);
  document.getElementById("btn-pausar-quadro-inicial").classList.toggle("hidden", !podeEditar);
  document.getElementById("btn-pausar-entradas").classList.toggle("hidden", !podeEditar);
}

/** As seções "Funcionários" e "Histórico" (e o índice) só aparecem depois que o contrato tem id. */
function habilitarTabFuncionarios(habilitar) {
  funcionariosHabilitado = habilitar;
  // Contrato novo: só a seção de dados. Funcionários e histórico aparecem depois de salvo.
  document.getElementById("painel-funcionarios").hidden = !habilitar;
  document.getElementById("painel-historico").hidden = !habilitar;
  document.getElementById("ce-navegacao").hidden = !habilitar;
  document.getElementById("ce-funcionarios-aviso").classList.toggle("hidden", habilitar);
  atualizarVisibilidadeBotoesFuncionarios();
}

/** Checkbox "Prazo indeterminado" marcado? */
function prazoIndeterminadoMarcado() {
  return document.getElementById("ce-prazo-indeterminado").checked;
}

/** Esconde/mostra a data de encerramento previsto conforme o checkbox de prazo indeterminado. */
function aplicarEstadoPrazoIndeterminado() {
  const indeterminado = prazoIndeterminadoMarcado();
  const fim = document.getElementById("ce-fim-previsto");
  fim.disabled = indeterminado;
  fim.required = !indeterminado;
  fim.closest("div").classList.toggle("opacity-50", indeterminado);
  if (indeterminado) fim.value = "";
}

/** Preview ao vivo: duração prevista entre início e encerramento previsto (informativo). */
function atualizarPreviewDuracao() {
  const inicio = document.getElementById("ce-inicio").value;
  const fimPrevisto = document.getElementById("ce-fim-previsto").value;
  const el = document.getElementById("ce-duracao-prevista");
  if (prazoIndeterminadoMarcado()) {
    el.textContent = "Prazo indeterminado: R$150 por funcionário. Se o contrato encerrar (ou o funcionário sair), conta só os meses que cada um permaneceu, até 12.";
    return;
  }
  if (!inicio || !fimPrevisto) { el.textContent = ""; return; }
  const meses = calcularDuracaoMesesPrevista(inicio, fimPrevisto);
  const aviso = meses > MESES_ANO ? " O crédito ao fundo é limitado a 12 meses (Seção 2)." : "";
  el.textContent = `Duração prevista: ${meses} ${meses === 1 ? "mês" : "meses"}.${aviso}`;
}

/** Preview ao vivo: quadro inicial × R$150/12 × meses vigentes previstos, limitados a 12 (Seção 2.1). */
function atualizarPreviewCreditoInicial() {
  const qtd = Number(document.getElementById("ce-qtd-iniciais").value) || 0;
  const inicio = document.getElementById("ce-inicio").value;
  const fimPrevisto = document.getElementById("ce-fim-previsto").value;
  const meses = prazoIndeterminadoMarcado() ? MESES_ANO : calcularMesesVigentesContrato(inicio, fimPrevisto);
  document.getElementById("ce-preview-credito-inicial").textContent =
    formatarMoeda((CREDITO_POR_CONTRATO / MESES_ANO) * qtd * meses);
}
document.getElementById("ce-qtd-iniciais").addEventListener("input", atualizarPreviewCreditoInicial);

/** Texto + selo informativos da seção "Funcionários": headcount atual e valor já creditado. */
function atualizarResumoQuadro() {
  atualizarResumoCabecalho();
  const el = document.getElementById("ce-resumo-quadro");
  if (!contratoEmEdicao) {
    el.textContent = "Cada funcionário é contado individualmente: entrada até o dia 14 conta o mês; desligamento só conta meses completos. Se o contrato encerrar antes do previsto, o valor é estornado pelos meses que faltaram.";
    document.getElementById("ce-tab-qtd-badge").textContent = "0";
    return;
  }
  const resumo = calcularResumoContratoEmpresarial(contratoEmEdicao);
  document.getElementById("ce-tab-qtd-badge").textContent = String(resumo.qtdAtual);
  const infoPausados = resumo.qtdPausadaAtual ? ` ${resumo.qtdPausadaAtual} pausado(s) no momento.` : "";
  el.textContent = `Quadro atual: ${resumo.qtdAtual} funcionário(s) ativo(s) — ${formatarMoeda(resumo.totalCreditadoFundo)} creditados ao Fundo Shinatal. Se o contrato encerrar antes do previsto, cada funcionário tem estornados os meses que faltaram.${infoPausados}`;
}

/** Chip de estatística (quadro/entradas) — mais legível e acessível que uma frase corrida. */
function chipEstatistica(rotulo, valor, tom = "neutro") {
  const tons = {
    neutro: "bg-surface-container text-on-surface-variant",
    positivo: "bg-secondary-container/50 text-on-secondary-container",
    negativo: "bg-error-container/60 text-on-error-container"
  };
  return `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-body text-label-sm font-semibold ${tons[tom] || tons.neutro}">${valor} ${rotulo}</span>`;
}

/** Bloco "Quadro inicial": quantos entraram na implantação, quantos já saíram e a lista de saídas. */
function renderQuadroInicial() {
  const resumoEl = document.getElementById("ce-quadro-inicial-resumo");
  const lista = document.getElementById("lista-saidas-iniciais");
  if (!contratoEmEdicao) {
    resumoEl.textContent = "Salve o contrato para gerenciar o quadro inicial.";
    lista.innerHTML = "";
    return;
  }
  const qtdIniciais = contratoEmEdicao.quantidadeFuncionariosIniciais || 0;
  const saidas = contratoEmEdicao.saidasIniciais || [];
  const totalSaidas = saidas.reduce((soma, s) => soma + quantidadeDoRegistro(s), 0);
  const ativos = Math.max(0, qtdIniciais - totalSaidas);
  const resumoQuadro = calcularResumoContratoEmpresarial(contratoEmEdicao);
  resumoEl.innerHTML = [
    chipEstatistica("no quadro inicial", qtdIniciais),
    chipEstatistica(totalSaidas === 1 ? "saída" : "saídas", totalSaidas, totalSaidas ? "negativo" : "neutro"),
    chipEstatistica(ativos === 1 ? "ativo" : "ativos", ativos, "positivo"),
    ativos ? chipEstatistica(`de ${resumoQuadro.mesesCreditoPrevistos} meses contabilizados por funcionário ativo`, Math.min(resumoQuadro.mesesContabilizados, resumoQuadro.mesesCreditoPrevistos)) : ""
  ].join("");

  if (!saidas.length) {
    lista.innerHTML = `<li class="font-body text-label-sm text-on-surface-variant">Nenhuma saída do quadro inicial registrada.</li>`;
    return;
  }
  lista.innerHTML = saidas.map((s, i) => {
    const qtd = quantidadeDoRegistro(s);
    const det = detalharRegistroFuncionarios(contratoEmEdicao, s, "saida_inicial");
    const calculo = det.saida
      ? `Contou ${textoFaixa(det.faixa)}: ${det.mesesContados} de ${det.mesesCreditados} meses creditados · desconto de ${formatarMoeda(det.desconto)}`
      : "Saída futura — ainda não descontada";
    return `
    <li class="flex items-center justify-between gap-2 font-body text-label-sm bg-surface-container rounded-lg px-3 py-2">
      <span class="text-on-surface-variant"><strong class="text-christmas-red">${qtd} ${qtd === 1 ? "saída" : "saídas"}</strong> em ${formatarData(s.data)}${s.motivo ? ` — ${escaparHTML(s.motivo)}` : ""}
        <span class="block">${calculo}</span></span>
      ${podeGerenciar ? `<button data-remover-saida-inicial="${i}" title="Desfazer esta saída" aria-label="Desfazer esta saída" class="text-christmas-red hover:opacity-70 transition-opacity p-1"><span class="material-symbols-outlined text-lg" aria-hidden="true">undo</span></button>` : ""}
    </li>`;
  }).join("");
}

/** Bloco "Entradas durante o contrato": lista de {dataEntrada, dataSaida?, motivo}, sem nome. */
function renderEntradasContrato() {
  const resumoEl = document.getElementById("ce-entradas-resumo");
  const lista = document.getElementById("lista-entradas-contrato");
  if (!contratoEmEdicao) {
    resumoEl.textContent = "Salve o contrato para registrar entradas.";
    lista.innerHTML = "";
    return;
  }
  const entradas = contratoEmEdicao.entradasContrato || [];
  const totalEntradas = entradas.reduce((soma, e) => soma + quantidadeDoRegistro(e), 0);
  const totalAtivas = entradas.filter((e) => !e.dataSaida).reduce((soma, e) => soma + quantidadeDoRegistro(e), 0);
  resumoEl.innerHTML = [
    chipEstatistica(totalEntradas === 1 ? "entrada registrada" : "entradas registradas", totalEntradas),
    chipEstatistica(totalAtivas === 1 ? "ainda ativa" : "ainda ativas", totalAtivas, "positivo")
  ].join("");

  if (!entradas.length) {
    lista.innerHTML = `<li class="font-body text-label-sm text-on-surface-variant">Nenhum funcionário entrou durante o contrato ainda.</li>`;
    return;
  }
  lista.innerHTML = entradas.map((en, i) => {
    const qtd = quantidadeDoRegistro(en);
    const acoesAdmin = podeGerenciar ? `
        ${!en.dataSaida ? `<button data-marcar-saida-entrada="${i}" title="Registrar saída" aria-label="Registrar saída" class="text-on-surface-variant hover:text-christmas-red transition-colors p-1"><span class="material-symbols-outlined text-lg" aria-hidden="true">person_remove</span></button>` : ""}
        <button data-remover-entrada="${i}" title="Remover este registro" aria-label="Remover este registro" class="text-christmas-red hover:opacity-70 transition-opacity p-1"><span class="material-symbols-outlined text-lg" aria-hidden="true">undo</span></button>` : "";
    const texto = en.dataSaida
      ? `<strong class="text-secondary">${qtd} ${qtd === 1 ? "entrada" : "entradas"}</strong> em ${formatarData(en.dataEntrada)} <span class="material-symbols-outlined align-middle text-[16px] mx-0.5" aria-hidden="true">arrow_forward</span><span class="sr-only">depois</span> <strong class="text-christmas-red">saída</strong> em ${formatarData(en.dataSaida)}`
      : `<strong class="text-secondary">${qtd} ${qtd === 1 ? "entrada" : "entradas"}</strong> em ${formatarData(en.dataEntrada)} — ainda ativo(s)`;
    const det = detalharRegistroFuncionarios(contratoEmEdicao, en, "entrada");
    const credito = `Crédito de ${det.mesesCreditados} ${det.mesesCreditados === 1 ? "mês" : "meses"} (${formatarMoeda(det.credito)})`;
    const calculo = det.saida
      ? `${credito} · contou ${textoFaixa(det.faixa)}: ${det.mesesContados} ${det.mesesContados === 1 ? "mês" : "meses"} · desconto de ${formatarMoeda(det.desconto)}`
      : `${credito} · ${det.mesesContados} ${det.mesesContados === 1 ? "mês contabilizado" : "meses contabilizados"} até agora${det.faixa ? ` (${textoFaixa(det.faixa)})` : ""}`;
    return `
      <li class="flex items-center justify-between gap-2 font-body text-label-sm bg-surface-container rounded-lg px-3 py-2">
        <span class="text-on-surface-variant">${texto}${en.motivo ? ` — ${escaparHTML(en.motivo)}` : ""}
          <span class="block">${calculo}</span></span>
        <span class="flex items-center">${acoesAdmin}</span>
      </li>`;
  }).join("");
}

/** Bloco "Funcionários pausados": lista de {dataPausa, dataRetomada?, quantidade, motivo}, sem
 * nome — mesma lógica de entradas/saídas, mas não ajusta o crédito na hora: só desconta do
 * estorno, proporcionalmente à fração do quadro pausada (ver calcularEstornoContratoEmpresarial). */
/** Bloco genérico de "funcionários pausados" — reaproveitado tanto para o quadro inicial quanto
 * para as entradas durante o contrato (dois pools separados, mesmo formato de registro). */
function renderBlocoPausas(pausas, resumoElId, listaElId, mensagemVazia) {
  const resumoEl = document.getElementById(resumoElId);
  const lista = document.getElementById(listaElId);
  if (!contratoEmEdicao) {
    resumoEl.textContent = "Salve o contrato para pausar funcionários.";
    lista.innerHTML = "";
    return;
  }
  const totalPausas = pausas.reduce((soma, p) => soma + quantidadeDoRegistro(p), 0);
  const totalAbertas = pausas.filter((p) => !p.dataRetomada).reduce((soma, p) => soma + quantidadeDoRegistro(p), 0);
  resumoEl.innerHTML = [
    chipEstatistica(totalPausas === 1 ? "pausa registrada" : "pausas registradas", totalPausas),
    chipEstatistica(totalAbertas === 1 ? "pausado agora" : "pausados agora", totalAbertas, totalAbertas ? "negativo" : "neutro")
  ].join("");

  if (!pausas.length) {
    lista.innerHTML = `<li class="font-body text-label-sm text-on-surface-variant">${mensagemVazia}</li>`;
    return;
  }
  lista.innerHTML = pausas.map((p, i) => {
    const qtd = quantidadeDoRegistro(p);
    const acoesAdmin = podeGerenciar ? `
        ${!p.dataRetomada ? `<button data-marcar-retomada="${i}" title="Registrar retomada" aria-label="Registrar retomada" class="text-on-surface-variant hover:text-secondary transition-colors p-1"><span class="material-symbols-outlined text-lg" aria-hidden="true">play_circle</span></button>` : ""}
        <button data-remover-pausa="${i}" title="Remover este registro" aria-label="Remover este registro" class="text-christmas-red hover:opacity-70 transition-opacity p-1"><span class="material-symbols-outlined text-lg" aria-hidden="true">undo</span></button>` : "";
    const texto = p.dataRetomada
      ? `<strong class="text-tertiary">${qtd} ${qtd === 1 ? "funcionário" : "funcionários"}</strong> pausado(s) em ${formatarData(p.dataPausa)} <span class="material-symbols-outlined align-middle text-[16px] mx-0.5" aria-hidden="true">arrow_forward</span><span class="sr-only">depois</span> <strong class="text-secondary">retomou</strong> em ${formatarData(p.dataRetomada)}`
      : `<strong class="text-tertiary">${qtd} ${qtd === 1 ? "funcionário" : "funcionários"}</strong> pausado(s) em ${formatarData(p.dataPausa)} — ainda pausado(s)`;
    return `
      <li class="flex items-center justify-between gap-2 font-body text-label-sm bg-surface-container rounded-lg px-3 py-2">
        <span class="text-on-surface-variant">${texto}${p.motivo ? ` — ${escaparHTML(p.motivo)}` : ""}</span>
        <span class="flex items-center">${acoesAdmin}</span>
      </li>`;
  }).join("");
}

function renderPausasQuadroInicial() {
  renderBlocoPausas(
    contratoEmEdicao?.pausasQuadroInicial || [], "ce-pausas-quadro-inicial-resumo", "lista-pausas-quadro-inicial",
    "Nenhum funcionário do quadro inicial pausado ainda."
  );
}

function renderPausasEntradas() {
  renderBlocoPausas(
    contratoEmEdicao?.pausasEntradas || [], "ce-pausas-entradas-resumo", "lista-pausas-entradas",
    "Nenhum funcionário (entrada durante o contrato) pausado ainda."
  );
}

// Dados originais: definidos só no cadastro, travados depois (ver travarDadosOriginais).
const CAMPOS_ORIGINAIS_TRAVADOS = ["ce-nome", "ce-cnpj", "ce-valor-contrato", "ce-inicio", "ce-qtd-iniciais"];

function travarDadosOriginais(travar) {
  CAMPOS_ORIGINAIS_TRAVADOS.forEach((id) => { document.getElementById(id).disabled = travar; });
  document.getElementById("ce-aviso-bloqueio").classList.toggle("hidden", !travar);
}

function resetarModalContrato() {
  contratoEmEdicao = null;
  contratoFuncionariosAberto = null;
  document.getElementById("ce-titulo").textContent = "Novo contrato empresarial";
  document.getElementById("ce-botao-submit").textContent = "Cadastrar contrato";
  document.getElementById("form-contrato-empresarial").reset();
  aplicarEstadoPrazoIndeterminado();
  travarDadosOriginais(false);
  document.getElementById("ce-cnpj-status").textContent = "";
  document.getElementById("ce-duracao-prevista").textContent = "";
  document.getElementById("ce-bloco-status").classList.add("hidden");
  document.getElementById("ce-bloco-pausa").classList.add("hidden");
  document.getElementById("ce-bloco-retomada").classList.add("hidden");
  document.getElementById("ce-info-pausado").classList.add("hidden");
  document.getElementById("ce-bloco-encerramento").classList.add("hidden");
  esconderFormSaidaInicial();
  esconderFormNovaEntrada();
  esconderFormSaidaEntrada();
  esconderFormPausarQuadroInicial();
  esconderFormRetomarPausaQuadroInicial();
  esconderFormPausarEntradas();
  esconderFormRetomarPausaEntradas();
  habilitarTabFuncionarios(false);
  atualizarPreviewCreditoInicial();
  atualizarResumoQuadro();
  renderQuadroInicial();
  renderEntradasContrato();
  renderPausasQuadroInicial();
  renderPausasEntradas();
  renderHistoricoMovimentacoes();
  alternarTabContrato("dados");
}

/** A partir do status selecionado agora e do estado salvo do contrato, monta a lista de pausas
 * atualizada — usada tanto na prévia ao vivo (atualizarPreviewEstornoContrato) quanto no submit.
 * Só lê o DOM aqui; a regra em si é a função pura montarPausasAposTransicao. */
function montarPausasAtualizadas(statusSelecionado) {
  const estavaPausado = contratoEmEdicao?.status === "pausado";
  return montarPausasAposTransicao(
    contratoEmEdicao?.pausas,
    estavaPausado,
    statusSelecionado,
    document.getElementById("ce-data-pausa").value,
    document.getElementById("ce-data-retomada").value
  );
}

function atualizarPreviewEstornoContrato() {
  if (!contratoEmEdicao) return;
  const dataInicio = document.getElementById("ce-inicio").value;
  const prazoIndeterminado = prazoIndeterminadoMarcado();
  const dataFimPrevista = prazoIndeterminado ? null : (document.getElementById("ce-fim-previsto").value || contratoEmEdicao.dataFimPrevista);
  const dataFimReal = document.getElementById("ce-fim-real").value || hojeISOLocal();
  const statusSelecionado = document.getElementById("ce-status").value;
  const pausas = montarPausasAtualizadas(statusSelecionado) ?? contratoEmEdicao.pausas;
  const resumo = calcularResumoContratoEmpresarial(
    { ...contratoEmEdicao, status: "encerrado", dataInicio, dataFimPrevista, prazoIndeterminado, dataEncerramentoReal: dataFimReal, pausas }
  );
  document.getElementById("ce-preview-estorno").textContent = formatarMoeda(resumo.estorno);
}

/* ------------------------------------------------------------------ */
/* Confirmação + histórico de movimentações — núcleo compartilhado por todo ponto que muda o
   valor creditado ao fundo (prazo, saídas, entradas, encerramento). Cada mutação passa por
   aqui: calcula o impacto no fundo, pede confirmação com uma descrição legível do que vai
   mudar e só então grava o(s) campo(s) junto com uma nova entrada no histórico — tudo num
   único updateDoc. Desfazer uma saída/entrada NUNCA edita o histórico existente: gera uma
   nova entrada revertendo o delta, mantendo o histórico como um registro imutável. */
/* ------------------------------------------------------------------ */

/** Traduz o resultado de confirmarEAplicarMovimentacao pro toast certo. */
function mensagemResultado(resultado, mensagemSeAplicado) {
  return resultado === "aplicado" ? mensagemSeAplicado : "Solicitação enviada — aguardando aprovação do Presidente.";
}

function descreverDeltaFundo(antes, depois) {
  if (depois > antes) return `o valor creditado sobe de ${formatarMoeda(antes)} para ${formatarMoeda(depois)}`;
  if (depois < antes) return `o valor creditado cai de ${formatarMoeda(antes)} para ${formatarMoeda(depois)}`;
  return `sem alteração no valor creditado ao fundo (${formatarMoeda(depois)})`;
}

/**
 * @param {{idContrato:string, contratoBase:object, contratoDepois:object, tipo:string,
 *   descricaoEvento:string, camposParaSalvar:object}} args
 * @returns {Promise<"aplicado"|"solicitado"|null>} null se cancelado ou falhou; "aplicado" se
 *   gravado direto (Presidente); "solicitado" se virou um pedido pendente de aprovação.
 */
async function confirmarEAplicarMovimentacao({ idContrato, contratoBase, contratoDepois, tipo, descricaoEvento, camposParaSalvar }) {
  const antes = calcularResumoContratoEmpresarial(contratoBase).totalCreditadoFundo;
  const depois = calcularResumoContratoEmpresarial(contratoDepois).totalCreditadoFundo;
  // Impacto no fundo DESTE ano — num contrato implantado em ano anterior, é aqui que aparece o
  // desconto de um encerramento antecipado ou de uma saída.
  const noAnoAntes = calcularContribuicaoNoAno(contratoBase, ANO_EXERCICIO).liquido;
  const noAnoDepois = calcularContribuicaoNoAno(contratoDepois, ANO_EXERCICIO).liquido;
  const deltaAno = noAnoDepois - noAnoAntes;
  const textoAno = Math.abs(deltaAno) >= 0.005
    ? ` No Fundo Shinatal ${ANO_EXERCICIO}: ${deltaAno > 0 ? "+" : "−"}${formatarMoeda(Math.abs(deltaAno))}.`
    : "";
  const ok = await confirmarAcao({
    titulo: "Confirmar alteração no contrato",
    mensagem: `${descricaoEvento} — ${descreverDeltaFundo(antes, depois)}.${textoAno}${ehPresidente ? "" : " Isso vai virar uma solicitação, só valendo depois que o Presidente aprovar."}`,
    perigo: depois < antes || deltaAno < 0
  });
  if (!ok) return null;

  const entrada = {
    tipo, descricao: descricaoEvento, fundoAntes: antes, fundoDepois: depois,
    data: new Date(), registradoPor: perfil.uid, versaoRegra: VERSAO_REGRA_CALCULO
  };
  const historicoMovimentacoes = [...(contratoBase.historicoMovimentacoes || []), entrada];
  const camposCompletos = { ...camposParaSalvar, historicoMovimentacoes };
  try {
    if (ehPresidente) {
      await updateDoc(doc(db, "contratosEmpresariais", idContrato), camposCompletos);
      return "aplicado";
    }
    await criarSolicitacao(db, {
      tipo: "contrato_empresarial_editar", descricao: descricaoEvento,
      alvoUid: null, alvoNome: contratoBase.nomeEmpresa,
      dadosAcao: { docId: idContrato, campos: camposCompletos }, operador: perfil
    });
    return "solicitado";
  } catch (erro) {
    console.error(erro);
    mostrarToast("Não foi possível salvar a alteração.", "erro");
    return null;
  }
}

/** Bloco "Histórico": lista de movimentações mais recentes primeiro, com data e hora. */
function renderHistoricoMovimentacoes() {
  const lista = document.getElementById("lista-historico-movimentacoes");
  if (!lista) return;
  if (!contratoEmEdicao) {
    lista.innerHTML = `<li class="font-body text-label-sm text-on-surface-variant">Salve o contrato para começar a registrar o histórico.</li>`;
    return;
  }
  const historico = [...(contratoEmEdicao.historicoMovimentacoes || [])].sort((a, b) => {
    const dataA = a.data?.toDate ? a.data.toDate() : new Date(a.data);
    const dataB = b.data?.toDate ? b.data.toDate() : new Date(b.data);
    return dataB - dataA;
  });
  if (!historico.length) {
    lista.innerHTML = `<li class="font-body text-label-sm text-on-surface-variant">Nenhuma movimentação registrada ainda.</li>`;
    return;
  }
  // Entradas gravadas pelo script de migração (`recalculo_regra`/`reversao_regra`) recebem um selo
  // de auditoria — são ajustes de regra, não movimentações feitas por um gestor.
  const ROTULOS_AUDITORIA = {
    recalculo_regra: "Recálculo de regra", reversao_regra: "Recálculo de regra",
    importacao_planilha: "Planilha de controle", reversao_planilha: "Planilha de controle",
    ajuste_manual: "Ajuste manual", reversao_ajuste_manual: "Ajuste manual"
  };
  const seloAuditoria = (h) => ROTULOS_AUDITORIA[h.tipo]
    ? `<span class="inline-block mr-1 px-1.5 rounded bg-tertiary-container/40 text-on-tertiary-container">${ROTULOS_AUDITORIA[h.tipo]}${h.versaoRegra ? ` ${escaparHTML(h.versaoRegra)}` : ""}</span>`
    : "";
  const motivo = (h) => (h.tipo === "ajuste_manual" || h.tipo === "importacao_planilha") && h.motivo
    ? `<span class="block">Motivo: ${escaparHTML(h.motivo)}</span>` : "";
  lista.innerHTML = historico.map((h) => `
    <li class="flex items-center justify-between gap-3 font-body text-label-sm bg-surface-container rounded-lg px-3 py-2">
      <span class="text-on-surface-variant">
        <span class="block text-on-surface font-medium">${seloAuditoria(h)}${escaparHTML(h.descricao)}</span>
        ${motivo(h)}${formatarDataHora(h.data)}
      </span>
      <span class="whitespace-nowrap font-semibold ${h.fundoDepois < h.fundoAntes ? "text-christmas-red" : "text-secondary"}">
        ${formatarMoeda(h.fundoAntes)} <span class="material-symbols-outlined align-middle text-[16px] mx-0.5" aria-hidden="true">arrow_forward</span><span class="sr-only">para</span> ${formatarMoeda(h.fundoDepois)}
      </span>
    </li>`).join("");
}

/** Preenche o painel a partir de um contrato já existente e o abre na seção pedida. */
function prepararModalContrato(contrato, tabInicial) {
  resetarModalContrato();
  contratoEmEdicao = contrato;
  contratoFuncionariosAberto = contrato.id;
  travarDadosOriginais(true);
  document.getElementById("ce-titulo").textContent = contrato.nomeEmpresa;
  document.getElementById("ce-botao-submit").textContent = "Salvar alterações";
  document.getElementById("ce-nome").value = contrato.nomeEmpresa;
  document.getElementById("ce-cnpj").value = formatarCNPJ(contrato.cnpj);
  atualizarStatusCNPJ(contrato.cnpj);
  document.getElementById("ce-valor-contrato").value = contrato.valorContrato ?? "";
  document.getElementById("ce-inicio").value = contrato.dataInicio;
  document.getElementById("ce-prazo-indeterminado").checked = !!contrato.prazoIndeterminado;
  aplicarEstadoPrazoIndeterminado();
  document.getElementById("ce-fim-previsto").value = contrato.dataFimPrevista || "";
  atualizarPreviewDuracao();
  document.getElementById("ce-qtd-iniciais").value = contrato.quantidadeFuncionariosIniciais ?? 0;
  atualizarPreviewCreditoInicial();
  document.getElementById("ce-bloco-status").classList.remove("hidden");
  document.getElementById("ce-status").value = contrato.status;
  if (contrato.status === "encerrado") {
    document.getElementById("ce-bloco-encerramento").classList.remove("hidden");
    document.getElementById("ce-fim-real").value = contrato.dataEncerramentoReal || "";
    atualizarPreviewEstornoContrato();
  }
  if (contrato.status === "pausado") {
    const resumo = calcularResumoContratoEmpresarial(contrato);
    const pausaAberta = [...(contrato.pausas || [])].reverse().find((p) => !p.dataRetomada);
    const rotuloMeses = `${resumo.mesesPausados} ${resumo.mesesPausados === 1 ? "mês pausado" : "meses pausados"}`;
    document.getElementById("ce-info-pausado").textContent = pausaAberta
      ? `Pausado desde ${formatarData(pausaAberta.dataPausa)} — ${rotuloMeses} até agora (não contam para os 12 meses de vigência).`
      : `${rotuloMeses} até agora (não contam para os 12 meses de vigência).`;
    document.getElementById("ce-info-pausado").classList.remove("hidden");
  }
  habilitarTabFuncionarios(true);
  renderQuadroInicial();
  renderEntradasContrato();
  renderPausasQuadroInicial();
  renderPausasEntradas();
  renderHistoricoMovimentacoes();
  atualizarResumoQuadro();
  alternarTabContrato(tabInicial);
  abrirModal("modal-contrato-empresarial");
}

document.getElementById("btn-novo-contrato-emp").addEventListener("click", resetarModalContrato);

document.getElementById("ce-inicio").addEventListener("change", (e) => {
  const fimPrevisto = document.getElementById("ce-fim-previsto");
  if (!fimPrevisto.value && e.target.value && !prazoIndeterminadoMarcado()) fimPrevisto.value = somarMeses(e.target.value, MESES_ANO);
  atualizarPreviewDuracao();
  atualizarPreviewCreditoInicial();
  atualizarPreviewEstornoContrato();
});
document.getElementById("ce-prazo-indeterminado").addEventListener("change", () => {
  aplicarEstadoPrazoIndeterminado();
  const inicio = document.getElementById("ce-inicio").value;
  const fimPrevisto = document.getElementById("ce-fim-previsto");
  // Desmarcou: sugere 12 meses a partir do início (mesmo comportamento do cadastro normal).
  if (!prazoIndeterminadoMarcado() && !fimPrevisto.value && inicio) {
    fimPrevisto.value = contratoEmEdicao?.dataFimPrevista || somarMeses(inicio, MESES_ANO);
  }
  atualizarPreviewDuracao();
  atualizarPreviewCreditoInicial();
  atualizarPreviewEstornoContrato();
});
document.getElementById("ce-fim-previsto").addEventListener("input", () => {
  atualizarPreviewDuracao();
  atualizarPreviewCreditoInicial();
  atualizarPreviewEstornoContrato();
});

document.getElementById("ce-status").addEventListener("change", (e) => {
  const status = e.target.value;
  const estavaPausado = contratoEmEdicao?.status === "pausado";
  const hoje = hojeISOLocal();

  const mostrarEncerramento = status === "encerrado";
  document.getElementById("ce-bloco-encerramento").classList.toggle("hidden", !mostrarEncerramento);
  if (mostrarEncerramento) {
    const fimReal = document.getElementById("ce-fim-real");
    if (!fimReal.value) fimReal.value = hoje;
  }

  // "Data da pausa" só aparece ao entrar em pausado agora; "Data de retomada" só ao sair de
  // pausado — nunca as duas juntas (ver montarPausasAtualizadas).
  const mostrarPausa = status === "pausado" && !estavaPausado;
  document.getElementById("ce-bloco-pausa").classList.toggle("hidden", !mostrarPausa);
  if (mostrarPausa) {
    const dataPausa = document.getElementById("ce-data-pausa");
    if (!dataPausa.value) dataPausa.value = hoje;
  }

  const mostrarRetomada = estavaPausado && status !== "pausado";
  document.getElementById("ce-bloco-retomada").classList.toggle("hidden", !mostrarRetomada);
  if (mostrarRetomada) {
    const dataRetomada = document.getElementById("ce-data-retomada");
    if (!dataRetomada.value) dataRetomada.value = hoje;
  }

  atualizarPreviewEstornoContrato();
});
document.getElementById("ce-fim-real").addEventListener("input", atualizarPreviewEstornoContrato);
document.getElementById("ce-data-pausa").addEventListener("input", atualizarPreviewEstornoContrato);
document.getElementById("ce-data-retomada").addEventListener("input", atualizarPreviewEstornoContrato);

document.getElementById("form-contrato-empresarial").addEventListener("submit", async (e) => {
  e.preventDefault();
  const eraEdicao = !!contratoEmEdicao;
  const prazoIndeterminado = prazoIndeterminadoMarcado();
  const dataFimPrevista = prazoIndeterminado ? null : document.getElementById("ce-fim-previsto").value;
  const ERRO_DATA_FIM = "Informe uma data de encerramento prevista a partir do início — ou marque \"Prazo indeterminado\".";

  let dados;
  if (eraEdicao) {
    // Dados originais (nome, CNPJ, valor, início, quadro inicial) são travados após o cadastro
    // — só o prazo previsto pode mudar aqui (mais status/encerramento, abaixo).
    const dataInicio = contratoEmEdicao.dataInicio;
    if (!prazoIndeterminado && (!dataFimPrevista || dataFimPrevista < dataInicio)) return mostrarToast(ERRO_DATA_FIM, "erro");
    const duracaoMesesPrevista = prazoIndeterminado ? null : calcularDuracaoMesesPrevista(dataInicio, dataFimPrevista);
    // Só grava o campo quando ele está em jogo — contratos antigos (com prazo) não ganham o campo.
    dados = { dataFimPrevista, duracaoMesesPrevista };
    if (prazoIndeterminado || contratoEmEdicao.prazoIndeterminado) dados.prazoIndeterminado = prazoIndeterminado;
  } else {
    const nomeEmpresa = document.getElementById("ce-nome").value.trim();
    const cnpj = normalizarCNPJ(document.getElementById("ce-cnpj").value);
    const valorContratoBruto = document.getElementById("ce-valor-contrato").value;
    const valorContrato = valorContratoBruto === "" ? null : Number(valorContratoBruto);
    const dataInicio = document.getElementById("ce-inicio").value;
    const quantidadeFuncionariosIniciais = Number(document.getElementById("ce-qtd-iniciais").value);

    if (!validarCNPJ(cnpj)) return mostrarToast("CNPJ inválido. Confira os dígitos e tente novamente.", "erro");
    if (!dataInicio) return mostrarToast("Informe a data de início do contrato.", "erro");
    if (!prazoIndeterminado && (!dataFimPrevista || dataFimPrevista < dataInicio)) return mostrarToast(ERRO_DATA_FIM, "erro");
    if (!Number.isInteger(quantidadeFuncionariosIniciais) || quantidadeFuncionariosIniciais < 0) {
      return mostrarToast("Informe a quantidade de funcionários do quadro inicial (0 ou mais).", "erro");
    }

    const duracaoMesesPrevista = prazoIndeterminado ? null : calcularDuracaoMesesPrevista(dataInicio, dataFimPrevista);
    // dataFimPrevistaOriginal fica travada para sempre (nunca entra em "dados" na edição) —
    // é a base de comparação para mostrar o efeito de futuras mudanças de prazo como
    // acréscimo/desconto na planilha (ver calcularResumoContratoEmpresarial).
    dados = {
      nomeEmpresa, cnpj, valorContrato, dataInicio, dataFimPrevista, dataFimPrevistaOriginal: dataFimPrevista,
      duracaoMesesPrevista, quantidadeFuncionariosIniciais
    };
    if (prazoIndeterminado) dados.prazoIndeterminado = true;
  }
  const statusVisivel = !document.getElementById("ce-bloco-status").classList.contains("hidden");
  if (statusVisivel) {
    const status = document.getElementById("ce-status").value;
    const pausas = montarPausasAtualizadas(status);
    if (pausas === null) {
      return mostrarToast(`Informe a data de ${status === "pausado" ? "pausa" : "retomada"}.`, "erro");
    }
    dados.status = status;
    dados.dataEncerramentoReal = status === "encerrado" ? (document.getElementById("ce-fim-real").value || null) : null;
    dados.pausas = pausas;
  }

  try {
    let idContrato = contratoEmEdicao?.id || null;
    if (eraEdicao) {
      // Descreve exatamente o que muda (prazo e/ou status) para a confirmação + o histórico.
      // Sem mudança real (reenvio do formulário sem editar nada): não pede confirmação nem
      // grava movimentação, só fecha o modal.
      const partesDescricao = [];
      const eraIndeterminado = !!contratoEmEdicao.prazoIndeterminado;
      if (dados.prazoIndeterminado && !eraIndeterminado) {
        partesDescricao.push("Prazo alterado para indeterminado");
      } else if (!dados.prazoIndeterminado && eraIndeterminado) {
        partesDescricao.push(`Prazo definido: ${dados.duracaoMesesPrevista} meses (até ${formatarData(dados.dataFimPrevista)})`);
      } else if (!dados.prazoIndeterminado && dados.dataFimPrevista !== contratoEmEdicao.dataFimPrevista) {
        const duracaoAntiga = calcularDuracaoMesesPrevista(contratoEmEdicao.dataInicio, contratoEmEdicao.dataFimPrevista);
        partesDescricao.push(`Prazo previsto alterado de ${duracaoAntiga} para ${dados.duracaoMesesPrevista} meses`);
      }
      if (statusVisivel && dados.status !== contratoEmEdicao.status) {
        const eraPausado = contratoEmEdicao.status === "pausado";
        if (dados.status === "pausado") {
          const dataPausa = dados.pausas[dados.pausas.length - 1]?.dataPausa;
          partesDescricao.push(`Contrato pausado em ${formatarData(dataPausa)}`);
        } else if (eraPausado) {
          const dataRetomada = dados.pausas[dados.pausas.length - 1]?.dataRetomada;
          partesDescricao.push(dados.status === "encerrado"
            ? `Contrato retomado em ${formatarData(dataRetomada)} e encerrado em ${formatarData(dados.dataEncerramentoReal)}`
            : `Contrato retomado em ${formatarData(dataRetomada)} (status voltou para Ativo)`);
        } else if (dados.status === "encerrado") {
          partesDescricao.push(`Contrato encerrado em ${formatarData(dados.dataEncerramentoReal)}`);
        } else {
          partesDescricao.push("Contrato reaberto (status voltou para Ativo)");
        }
      }
      if (!partesDescricao.length) {
        fecharModal("modal-contrato-empresarial");
        return;
      }
      const resultado = await confirmarEAplicarMovimentacao({
        idContrato,
        contratoBase: contratoEmEdicao,
        contratoDepois: { ...contratoEmEdicao, ...dados },
        tipo: "edicao_prazo",
        descricaoEvento: partesDescricao.join("; "),
        camposParaSalvar: dados
      });
      if (!resultado) return;
      mostrarToast(mensagemResultado(resultado, "Contrato atualizado! Fundo Shinatal recalculado."), "sucesso");
      await carregarTudo();
      await recalcularEPublicarFundo();
      renderTabela();
      fecharModal("modal-contrato-empresarial");
      return;
    }

    // Criação de contrato novo: só o Presidente grava direto; qualquer outro papel vira uma
    // solicitação pendente — nesse caso não existe contrato de verdade ainda, então não faz
    // sentido abrir a aba Funcionários, só avisar e fechar o modal.
    const contratoBaseCriacao = { ...dados, status: "ativo", dataEncerramentoReal: null, saidasIniciais: [], entradasContrato: [], pausas: [], pausasQuadroInicial: [], pausasEntradas: [] };
    const creditoInicial = calcularResumoContratoEmpresarial(contratoBaseCriacao).totalCreditadoFundo;
    const historicoMovimentacoes = [{
      tipo: "criacao",
      descricao: dados.prazoIndeterminado
        ? `Crédito inicial lançado: ${dados.quantidadeFuncionariosIniciais} funcionário(s) × R$150 (prazo indeterminado)`
        : `Crédito inicial lançado: ${dados.quantidadeFuncionariosIniciais} funcionário(s) × ${dados.duracaoMesesPrevista} meses previstos`,
      fundoAntes: 0, fundoDepois: creditoInicial, data: new Date(), registradoPor: perfil.uid, versaoRegra: VERSAO_REGRA_CALCULO
    }];
    const payloadCriacao = { ...contratoBaseCriacao, historicoMovimentacoes, registradoPor: perfil.uid, criadoEm: serverTimestamp() };

    if (!ehPresidente) {
      await criarSolicitacao(db, {
        tipo: "contrato_empresarial_criar",
        descricao: `Novo contrato empresarial: ${dados.nomeEmpresa} (${dados.quantidadeFuncionariosIniciais} funcionário(s))`,
        alvoUid: null, alvoNome: dados.nomeEmpresa,
        dadosAcao: payloadCriacao, operador: perfil
      });
      mostrarToast("Solicitação enviada — aguardando aprovação do Presidente.", "sucesso");
      fecharModal("modal-contrato-empresarial");
      return;
    }

    const ref = await addDoc(collection(db, "contratosEmpresariais"), payloadCriacao);
    idContrato = ref.id;
    mostrarToast(`Contrato cadastrado! ${dados.quantidadeFuncionariosIniciais} funcionário(s) do quadro inicial já creditados ao fundo.`, "sucesso");
    await carregarTudo();
    await recalcularEPublicarFundo();
    renderTabela();

    {
      // Contrato novo: mantemos o modal aberto e trocamos para a aba Funcionários (mesmo
      // diálogo) já com o quadro inicial contabilizado — como ninguém precisa de nome, não
      // há formulário extra a preencher aqui, só a confirmação visual do quadro.
      const contratoCriado = state.contratosEmpresariais.find((c) => c.id === idContrato)
        || { id: idContrato, ...dados, status: "ativo", dataEncerramentoReal: null, saidasIniciais: [], entradasContrato: [], pausas: [], pausasQuadroInicial: [], pausasEntradas: [] };
      contratoEmEdicao = contratoCriado;
      contratoFuncionariosAberto = idContrato;
      travarDadosOriginais(true);
      document.getElementById("ce-titulo").textContent = contratoCriado.nomeEmpresa;
      document.getElementById("ce-botao-submit").textContent = "Salvar alterações";
      habilitarTabFuncionarios(true);
      renderQuadroInicial();
      renderEntradasContrato();
      renderHistoricoMovimentacoes();
      atualizarResumoQuadro();
      alternarTabContrato("funcionarios");
    }
  } catch (erro) {
    console.error(erro);
    mostrarToast("Não foi possível salvar o contrato.", "erro");
  }
});

document.getElementById("corpo-contratos-empresariais").addEventListener("click", async (e) => {
  const btnEditar = e.target.closest("[data-editar-contrato]");
  if (btnEditar) {
    const contrato = state.contratosEmpresariais.find((c) => c.id === btnEditar.dataset.editarContrato);
    if (contrato) prepararModalContrato(contrato, "dados");
    return;
  }

  const btnExcluir = e.target.closest("[data-excluir-contrato]");
  if (btnExcluir) {
    const id = btnExcluir.dataset.excluirContrato;
    const contratoAlvo = state.contratosEmpresariais.find((c) => c.id === id);
    const ok = await confirmarAcao({
      titulo: "Excluir contrato",
      mensagem: "ATENÇÃO: AO EXCLUIR ESTE CONTRATO, ELE DESAPARECE COMPLETAMENTE DO SISTEMA E DE TODOS OS FILTROS (ATIVOS E ENCERRADOS) — O HISTÓRICO DE MOVIMENTAÇÕES TAMBÉM SE PERDE. ESTA AÇÃO NÃO PODE SER DESFEITA."
        + (ehPresidente ? "" : " Isso vai virar uma solicitação, só valendo depois que o Presidente aprovar."),
      textoConfirmar: "Excluir",
      perigo: true
    });
    if (!ok) return;
    try {
      if (ehPresidente) {
        await deleteDoc(doc(db, "contratosEmpresariais", id));
        mostrarToast("Contrato excluído e fundo atualizado.", "sucesso");
        await carregarTudo();
        await recalcularEPublicarFundo();
        renderTabela();
      } else {
        await criarSolicitacao(db, {
          tipo: "contrato_empresarial_excluir",
          descricao: `Excluir contrato — ${contratoAlvo?.nomeEmpresa || id}`,
          alvoUid: null,
          alvoNome: contratoAlvo?.nomeEmpresa || null,
          dadosAcao: { docId: id },
          operador: perfil
        });
        mostrarToast("Solicitação enviada — aguardando aprovação do Presidente.", "sucesso");
      }
    } catch (erro) {
      console.error(erro);
      mostrarToast("Não foi possível excluir o contrato.", "erro");
    }
    return;
  }

  const btnVer = e.target.closest("[data-ver-funcionarios]");
  if (btnVer) {
    const contrato = state.contratosEmpresariais.find((c) => c.id === btnVer.dataset.verFuncionarios);
    if (contrato) prepararModalContrato(contrato, "funcionarios");
  }
});

/** Recarrega tudo, republica o fundo e atualiza a UI da seção Funcionários + tabela externa. */
async function atualizarAposMovimentacao(mensagemSucesso) {
  mostrarToast(mensagemSucesso, "sucesso");
  await carregarTudo();
  await recalcularEPublicarFundo();
  contratoEmEdicao = state.contratosEmpresariais.find((c) => c.id === contratoFuncionariosAberto) || contratoEmEdicao;
  renderQuadroInicial();
  renderEntradasContrato();
  renderPausasQuadroInicial();
  renderPausasEntradas();
  renderHistoricoMovimentacoes();
  atualizarResumoQuadro();
  renderTabela();
}

/* ------------------------------------------------------------------ */
/* Quadro inicial — saídas registradas por contagem, sem nome individual */
/* ------------------------------------------------------------------ */

function esconderFormSaidaInicial() {
  document.getElementById("form-saida-inicial").classList.add("hidden");
  document.getElementById("form-saida-inicial").reset();
  atualizarVisibilidadeBotoesFuncionarios();
}

document.getElementById("btn-saida-inicial").addEventListener("click", () => {
  document.getElementById("form-saida-inicial").classList.remove("hidden");
  document.getElementById("btn-saida-inicial").classList.add("hidden");
  document.getElementById("si-data").value = hojeISOLocal();
  document.getElementById("si-quantidade").value = "1";
});

document.getElementById("si-botao-cancelar").addEventListener("click", esconderFormSaidaInicial);

document.getElementById("form-saida-inicial").addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = document.getElementById("si-data").value;
  const motivo = document.getElementById("si-motivo").value.trim();
  const quantidade = Number(document.getElementById("si-quantidade").value);
  if (!data) return mostrarToast("Informe a data de saída.", "erro");
  if (!Number.isInteger(quantidade) || quantidade < 1) return mostrarToast("Informe uma quantidade válida (1 ou mais).", "erro");
  const ativosNoQuadro = (contratoEmEdicao.quantidadeFuncionariosIniciais || 0)
    - (contratoEmEdicao.saidasIniciais || []).reduce((soma, s) => soma + quantidadeDoRegistro(s), 0);
  if (quantidade > ativosNoQuadro) {
    return mostrarToast(`Só há ${ativosNoQuadro} funcionário(s) ativo(s) nesse grupo — quantidade maior que isso.`, "erro");
  }

  const novaLista = [...(contratoEmEdicao.saidasIniciais || []), { data, motivo: motivo || null, quantidade }];
  const resultado = await confirmarEAplicarMovimentacao({
    idContrato: contratoFuncionariosAberto,
    contratoBase: contratoEmEdicao,
    contratoDepois: { ...contratoEmEdicao, saidasIniciais: novaLista },
    tipo: "saida_inicial",
    descricaoEvento: `${quantidade} funcionário(s) saíram do quadro inicial em ${formatarData(data)}${motivo ? ` (${motivo})` : ""}`,
    camposParaSalvar: { saidasIniciais: novaLista }
  });
  if (!resultado) return;
  esconderFormSaidaInicial();
  try {
    await atualizarAposMovimentacao(mensagemResultado(resultado, "Saída do quadro inicial registrada — fundo atualizado."));
  } catch (erro) {
    console.error(erro);
    mostrarToast("Saída salva, mas houve um problema ao atualizar a tela.", "erro");
  }
});

document.getElementById("lista-saidas-iniciais").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-remover-saida-inicial]");
  if (!btn) return;

  const idx = Number(btn.dataset.removerSaidaInicial);
  const saidaRemovida = (contratoEmEdicao.saidasIniciais || [])[idx];
  const qtdRemovida = quantidadeDoRegistro(saidaRemovida);
  const novaLista = (contratoEmEdicao.saidasIniciais || []).filter((_, i) => i !== idx);
  const resultado = await confirmarEAplicarMovimentacao({
    idContrato: contratoFuncionariosAberto,
    contratoBase: contratoEmEdicao,
    contratoDepois: { ...contratoEmEdicao, saidasIniciais: novaLista },
    tipo: "estorno_saida_inicial",
    descricaoEvento: `Saída de ${qtdRemovida} funcionário(s) do quadro inicial em ${formatarData(saidaRemovida?.data)} desfeita`,
    camposParaSalvar: { saidasIniciais: novaLista }
  });
  if (!resultado) return;
  try {
    await atualizarAposMovimentacao(mensagemResultado(resultado, "Saída removida — fundo atualizado."));
  } catch (erro) {
    console.error(erro);
    mostrarToast("Não foi possível desfazer a saída.", "erro");
  }
});

/* ------------------------------------------------------------------ */
/* Entradas durante o contrato — mesma lógica, também sem nome          */
/* ------------------------------------------------------------------ */

function esconderFormNovaEntrada() {
  document.getElementById("form-nova-entrada").classList.add("hidden");
  document.getElementById("form-nova-entrada").reset();
  atualizarVisibilidadeBotoesFuncionarios();
}

document.getElementById("btn-nova-entrada").addEventListener("click", () => {
  document.getElementById("form-nova-entrada").classList.remove("hidden");
  document.getElementById("btn-nova-entrada").classList.add("hidden");
  document.getElementById("ne-data").value = hojeISOLocal();
  document.getElementById("ne-quantidade").value = "1";
});

document.getElementById("ne-botao-cancelar").addEventListener("click", esconderFormNovaEntrada);

document.getElementById("form-nova-entrada").addEventListener("submit", async (e) => {
  e.preventDefault();
  const dataEntrada = document.getElementById("ne-data").value;
  const motivo = document.getElementById("ne-motivo").value.trim();
  const quantidade = Number(document.getElementById("ne-quantidade").value);
  if (!dataEntrada) return mostrarToast("Informe a data de entrada.", "erro");
  if (!Number.isInteger(quantidade) || quantidade < 1) return mostrarToast("Informe uma quantidade válida (1 ou mais).", "erro");

  const novaLista = [...(contratoEmEdicao.entradasContrato || []), { dataEntrada, dataSaida: null, motivo: motivo || null, quantidade }];
  const resultado = await confirmarEAplicarMovimentacao({
    idContrato: contratoFuncionariosAberto,
    contratoBase: contratoEmEdicao,
    contratoDepois: { ...contratoEmEdicao, entradasContrato: novaLista },
    tipo: "entrada",
    descricaoEvento: `${quantidade} funcionário(s) entraram durante o contrato em ${formatarData(dataEntrada)}${motivo ? ` (${motivo})` : ""}`,
    camposParaSalvar: { entradasContrato: novaLista }
  });
  if (!resultado) return;
  esconderFormNovaEntrada();
  try {
    await atualizarAposMovimentacao(mensagemResultado(resultado, "Entrada registrada — fundo atualizado."));
  } catch (erro) {
    console.error(erro);
    mostrarToast("Entrada salva, mas houve um problema ao atualizar a tela.", "erro");
  }
});

// Mini-form compartilhado para marcar a saída de UMA entrada específica (por índice).
let entradaEmEdicaoIndex = null;

function esconderFormSaidaEntrada() {
  entradaEmEdicaoIndex = null;
  document.getElementById("form-saida-entrada").classList.add("hidden");
  document.getElementById("form-saida-entrada").reset();
}

document.getElementById("se-botao-cancelar").addEventListener("click", esconderFormSaidaEntrada);

document.getElementById("form-saida-entrada").addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = document.getElementById("se-data").value;
  if (!data) return mostrarToast("Informe a data de saída.", "erro");
  if (entradaEmEdicaoIndex === null) return;

  const entradaAlterada = (contratoEmEdicao.entradasContrato || [])[entradaEmEdicaoIndex];
  const qtdAlterada = quantidadeDoRegistro(entradaAlterada);
  const novaLista = (contratoEmEdicao.entradasContrato || []).map((en, i) =>
    i === entradaEmEdicaoIndex ? { ...en, dataSaida: data } : en
  );
  const resultado = await confirmarEAplicarMovimentacao({
    idContrato: contratoFuncionariosAberto,
    contratoBase: contratoEmEdicao,
    contratoDepois: { ...contratoEmEdicao, entradasContrato: novaLista },
    tipo: "saida_entrada",
    descricaoEvento: `Saída de ${qtdAlterada} funcionário(s) em ${formatarData(data)} (do lote que entrou em ${formatarData(entradaAlterada?.dataEntrada)})`,
    camposParaSalvar: { entradasContrato: novaLista }
  });
  if (!resultado) return;
  esconderFormSaidaEntrada();
  try {
    await atualizarAposMovimentacao(mensagemResultado(resultado, "Saída registrada — fundo atualizado."));
  } catch (erro) {
    console.error(erro);
    mostrarToast("Saída salva, mas houve um problema ao atualizar a tela.", "erro");
  }
});

document.getElementById("lista-entradas-contrato").addEventListener("click", async (e) => {
  const btnMarcar = e.target.closest("[data-marcar-saida-entrada]");
  if (btnMarcar) {
    entradaEmEdicaoIndex = Number(btnMarcar.dataset.marcarSaidaEntrada);
    document.getElementById("form-saida-entrada").classList.remove("hidden");
    document.getElementById("se-data").value = hojeISOLocal();
    return;
  }

  const btnRemover = e.target.closest("[data-remover-entrada]");
  if (btnRemover) {
    const idx = Number(btnRemover.dataset.removerEntrada);
    const entradaRemovida = (contratoEmEdicao.entradasContrato || [])[idx];
    const qtdRemovida = quantidadeDoRegistro(entradaRemovida);
    const novaLista = (contratoEmEdicao.entradasContrato || []).filter((_, i) => i !== idx);
    const resultado = await confirmarEAplicarMovimentacao({
      idContrato: contratoFuncionariosAberto,
      contratoBase: contratoEmEdicao,
      contratoDepois: { ...contratoEmEdicao, entradasContrato: novaLista },
      tipo: "remocao_entrada",
      descricaoEvento: `Registro de ${qtdRemovida} entrada(s) de ${formatarData(entradaRemovida?.dataEntrada)} removido`,
      camposParaSalvar: { entradasContrato: novaLista }
    });
    if (!resultado) return;
    try {
      await atualizarAposMovimentacao(mensagemResultado(resultado, "Registro removido — fundo atualizado."));
    } catch (erro) {
      console.error(erro);
      mostrarToast("Registro removido, mas houve um problema ao atualizar a tela.", "erro");
    }
  }
});

/* ------------------------------------------------------------------ */
/* Funcionários pausados — dois pools separados (quadro inicial e       */
/* entradas durante o contrato), mesma lógica de entradas/saídas        */
/* (contagem, sem nome). O desconto vai só para o estorno (proporcional */
/* à fração do quadro pausada), não para o crédito na hora.             */
/* ------------------------------------------------------------------ */

/** Liga os 3 fluxos (pausar / retomar / remover registro) de UM pool de "funcionários
 * pausados" — a mesma função monta tanto o bloco do quadro inicial quanto o das entradas
 * durante o contrato, só muda de onde vem/vai a lista (campo do contrato), os elementos do
 * DOM e como calcular quantos ainda estão disponíveis pra pausar nesse pool específico. */
function configurarBlocoPausar({
  campo, tipoMovPausa, tipoMovRetomada, tipoMovRemocao,
  idBtnPausar, idFormPausar, idQuantidade, idData, idMotivo, idBotaoCancelarPausar,
  idFormRetomar, idDataRetomada, idBotaoCancelarRetomar, idLista, poolDisponivel
}) {
  function esconderFormPausar() {
    document.getElementById(idFormPausar).classList.add("hidden");
    document.getElementById(idFormPausar).reset();
    atualizarVisibilidadeBotoesFuncionarios();
  }

  document.getElementById(idBtnPausar).addEventListener("click", () => {
    document.getElementById(idFormPausar).classList.remove("hidden");
    document.getElementById(idBtnPausar).classList.add("hidden");
    document.getElementById(idData).value = hojeISOLocal();
    document.getElementById(idQuantidade).value = "1";
  });

  document.getElementById(idBotaoCancelarPausar).addEventListener("click", esconderFormPausar);

  document.getElementById(idFormPausar).addEventListener("submit", async (e) => {
    e.preventDefault();
    const dataPausa = document.getElementById(idData).value;
    const motivo = document.getElementById(idMotivo).value.trim();
    const quantidade = Number(document.getElementById(idQuantidade).value);
    if (!dataPausa) return mostrarToast("Informe a data da pausa.", "erro");
    if (!Number.isInteger(quantidade) || quantidade < 1) return mostrarToast("Informe uma quantidade válida (1 ou mais).", "erro");

    const disponivel = poolDisponivel(contratoEmEdicao);
    if (quantidade > disponivel) {
      return mostrarToast(`Só há ${disponivel} funcionário(s) ativo(s) e não pausado(s) nesse grupo — quantidade maior que isso.`, "erro");
    }

    const novaLista = [...(contratoEmEdicao[campo] || []), { dataPausa, dataRetomada: null, motivo: motivo || null, quantidade }];
    const resultado = await confirmarEAplicarMovimentacao({
      idContrato: contratoFuncionariosAberto,
      contratoBase: contratoEmEdicao,
      contratoDepois: { ...contratoEmEdicao, [campo]: novaLista },
      tipo: tipoMovPausa,
      descricaoEvento: `${quantidade} funcionário(s) pausado(s) em ${formatarData(dataPausa)}${motivo ? ` (${motivo})` : ""}`,
      camposParaSalvar: { [campo]: novaLista }
    });
    if (!resultado) return;
    esconderFormPausar();
    try {
      await atualizarAposMovimentacao(mensagemResultado(resultado, "Pausa registrada."));
    } catch (erro) {
      console.error(erro);
      mostrarToast("Pausa salva, mas houve um problema ao atualizar a tela.", "erro");
    }
  });

  // Mini-form compartilhado para marcar a retomada de UM grupo pausado específico (por índice).
  let indiceEmRetomada = null;

  function esconderFormRetomar() {
    indiceEmRetomada = null;
    document.getElementById(idFormRetomar).classList.add("hidden");
    document.getElementById(idFormRetomar).reset();
  }

  document.getElementById(idBotaoCancelarRetomar).addEventListener("click", esconderFormRetomar);

  document.getElementById(idFormRetomar).addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = document.getElementById(idDataRetomada).value;
    if (!data) return mostrarToast("Informe a data de retomada.", "erro");
    if (indiceEmRetomada === null) return;

    const pausaAlterada = (contratoEmEdicao[campo] || [])[indiceEmRetomada];
    const qtdAlterada = quantidadeDoRegistro(pausaAlterada);
    const novaLista = (contratoEmEdicao[campo] || []).map((p, i) => (i === indiceEmRetomada ? { ...p, dataRetomada: data } : p));
    const resultado = await confirmarEAplicarMovimentacao({
      idContrato: contratoFuncionariosAberto,
      contratoBase: contratoEmEdicao,
      contratoDepois: { ...contratoEmEdicao, [campo]: novaLista },
      tipo: tipoMovRetomada,
      descricaoEvento: `Retomada de ${qtdAlterada} funcionário(s) em ${formatarData(data)} (pausados desde ${formatarData(pausaAlterada?.dataPausa)})`,
      camposParaSalvar: { [campo]: novaLista }
    });
    if (!resultado) return;
    esconderFormRetomar();
    try {
      await atualizarAposMovimentacao(mensagemResultado(resultado, "Retomada registrada."));
    } catch (erro) {
      console.error(erro);
      mostrarToast("Retomada salva, mas houve um problema ao atualizar a tela.", "erro");
    }
  });

  document.getElementById(idLista).addEventListener("click", async (e) => {
    const btnMarcar = e.target.closest("[data-marcar-retomada]");
    if (btnMarcar) {
      indiceEmRetomada = Number(btnMarcar.dataset.marcarRetomada);
      document.getElementById(idFormRetomar).classList.remove("hidden");
      document.getElementById(idDataRetomada).value = hojeISOLocal();
      return;
    }

    const btnRemover = e.target.closest("[data-remover-pausa]");
    if (btnRemover) {
      const idx = Number(btnRemover.dataset.removerPausa);
      const pausaRemovida = (contratoEmEdicao[campo] || [])[idx];
      const qtdRemovida = quantidadeDoRegistro(pausaRemovida);
      const novaLista = (contratoEmEdicao[campo] || []).filter((_, i) => i !== idx);
      const resultado = await confirmarEAplicarMovimentacao({
        idContrato: contratoFuncionariosAberto,
        contratoBase: contratoEmEdicao,
        contratoDepois: { ...contratoEmEdicao, [campo]: novaLista },
        tipo: tipoMovRemocao,
        descricaoEvento: `Registro de pausa de ${qtdRemovida} funcionário(s) em ${formatarData(pausaRemovida?.dataPausa)} removido`,
        camposParaSalvar: { [campo]: novaLista }
      });
      if (!resultado) return;
      try {
        await atualizarAposMovimentacao(mensagemResultado(resultado, "Registro removido."));
      } catch (erro) {
        console.error(erro);
        mostrarToast("Registro removido, mas houve um problema ao atualizar a tela.", "erro");
      }
    }
  });

  return { esconderFormPausar, esconderFormRetomar };
}

const blocoPausasQuadroInicial = configurarBlocoPausar({
  campo: "pausasQuadroInicial",
  tipoMovPausa: "pausa_quadro_inicial", tipoMovRetomada: "retomada_quadro_inicial", tipoMovRemocao: "remocao_pausa_quadro_inicial",
  idBtnPausar: "btn-pausar-quadro-inicial", idFormPausar: "form-pausar-quadro-inicial",
  idQuantidade: "pqi-quantidade", idData: "pqi-data", idMotivo: "pqi-motivo", idBotaoCancelarPausar: "pqi-botao-cancelar",
  idFormRetomar: "form-retomar-pausa-quadro-inicial", idDataRetomada: "rpqi-data", idBotaoCancelarRetomar: "rpqi-botao-cancelar",
  idLista: "lista-pausas-quadro-inicial",
  poolDisponivel: (c) => {
    const ativosQuadro = Math.max(0, (c.quantidadeFuncionariosIniciais || 0) - (c.saidasIniciais || []).reduce((soma, s) => soma + quantidadeDoRegistro(s), 0));
    const jaPausados = (c.pausasQuadroInicial || []).filter((p) => !p.dataRetomada).reduce((soma, p) => soma + quantidadeDoRegistro(p), 0);
    return ativosQuadro - jaPausados;
  }
});
function esconderFormPausarQuadroInicial() { blocoPausasQuadroInicial.esconderFormPausar(); }
function esconderFormRetomarPausaQuadroInicial() { blocoPausasQuadroInicial.esconderFormRetomar(); }

const blocoPausasEntradas = configurarBlocoPausar({
  campo: "pausasEntradas",
  tipoMovPausa: "pausa_entradas", tipoMovRetomada: "retomada_entradas", tipoMovRemocao: "remocao_pausa_entradas",
  idBtnPausar: "btn-pausar-entradas", idFormPausar: "form-pausar-entradas",
  idQuantidade: "pe-quantidade", idData: "pe-data", idMotivo: "pe-motivo", idBotaoCancelarPausar: "pe-botao-cancelar",
  idFormRetomar: "form-retomar-pausa-entradas", idDataRetomada: "rpe-data", idBotaoCancelarRetomar: "rpe-botao-cancelar",
  idLista: "lista-pausas-entradas",
  poolDisponivel: (c) => {
    const ativasEntradas = (c.entradasContrato || []).filter((e) => !e.dataSaida).reduce((soma, e) => soma + quantidadeDoRegistro(e), 0);
    const jaPausados = (c.pausasEntradas || []).filter((p) => !p.dataRetomada).reduce((soma, p) => soma + quantidadeDoRegistro(p), 0);
    return ativasEntradas - jaPausados;
  }
});
function esconderFormPausarEntradas() { blocoPausasEntradas.esconderFormPausar(); }
function esconderFormRetomarPausaEntradas() { blocoPausasEntradas.esconderFormRetomar(); }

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

