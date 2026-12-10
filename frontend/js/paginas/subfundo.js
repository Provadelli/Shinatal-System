// Shinatal — página "Subfundo dos bônus" (Admin e Presidente).
// Abre, recalcula a distribuição do fundo, sincroniza o subfundo (punições, desligamentos e bônus)
// e mostra o resumo e o bônus de cada colaborador. Regras de negócio em subfundo-calculo.js; a
// gravação com histórico em subfundo-service.js; o acesso é barrado no servidor (firestore.rules).
import { exigirAutenticacao } from "../auth.js";
import { escaparHTML, formatarMoeda, formatarData, formatarDataHora, mostrarToast, itemRegistro, itemEstadoVazio } from "../ui-utils.js";
import { registrarLog } from "../log-service.js";
import { carregarContratosEmpresariais, carregarUsuarios, carregarMapaDados } from "../fundo-service.js";
import { calcularFundo, calcularDistribuicaoFundo, dataFechamento } from "../calculo-shinatal.js?v=v2-2026-12c";
import {
  calcularTotaisSubfundo, acoesPermitidas, divergenciaBonus, podeEditarPercentuais, validarPercentuais,
  lerValorEmReais, EXIGE_JUSTIFICATIVA, CHAVES_PERCENTUAIS
} from "../subfundo-calculo.js?v=2026-12-09a";
import { sincronizarSubfundo, executarAcaoBonus, salvarPercentuais } from "../subfundo-service.js";

const perfil = await exigirAutenticacao(["admin", "presidente"]);
const ANO = new Date().getFullYear();
const $ = (id) => document.getElementById(id);
const reais = (centavos) => formatarMoeda((centavos || 0) / 100);

const ROTULO_STATUS = {
  previsto: ["Previsto", "badge-info"], confirmado: ["Confirmado", "badge-atencao"],
  pago: ["Pago", "badge-sucesso"], cancelado: ["Perdeu o bônus", "badge-neutro"]
};
const ROTULO_TIPO = { excelencia: "Sem punição", avaliacao: "Avaliação" };
const ROTULO_ACAO = {
  confirmar: "Confirmar", pagar: "Pagar", corrigir: "Corrigir valor", cancelar: "Cancelar",
  reabrir: "Reabrir", desfazer_pagamento: "Desfazer pagamento"
};

const estado = { usuarios: [], mapaDados: {}, distribuicao: null, sub: null };

async function carregar() {
  $("sf-atualizado").textContent = "Atualizando...";
  try {
    const [contratos, usuarios, mapaDados] = await Promise.all([carregarContratosEmpresariais(), carregarUsuarios(), carregarMapaDados()]);
    const { saldoDisponivel } = calcularFundo(contratos, ANO);
    estado.usuarios = usuarios;
    estado.mapaDados = mapaDados;
    estado.distribuicao = calcularDistribuicaoFundo(usuarios, mapaDados, saldoDisponivel, ANO);
    estado.sub = await sincronizarSubfundo({ distribuicao: estado.distribuicao, mapaDados, ano: ANO, uid: perfil.uid });
    render();
    $("sf-atualizado").textContent = `Atualizado em ${formatarDataHora(new Date())}. Fechamento geral em ${formatarData(dataFechamento(ANO))}.`;
  } catch (erro) {
    console.error("[Shinatal] Falha ao carregar o subfundo:", erro);
    $("sf-atualizado").textContent = "Não foi possível atualizar.";
    if (!estado.sub) {
      $("sf-linhas").innerHTML = `<tr><td colspan="6" class="estado-vazio"><p class="estado-vazio-titulo">Não foi possível carregar os bônus</p><p>Tente novamente em instantes.</p></td></tr>`;
      $("sf-punicoes").innerHTML = itemEstadoVazio("error", "Não foi possível carregar as entradas", "Tente novamente em instantes.");
    }
    mostrarToast("Não foi possível carregar o subfundo. Tente novamente.", "erro");
  }
}

/* ------------------------------------------------------------------ */
/* Renderização                                                        */
/* ------------------------------------------------------------------ */

function render() {
  const punicoes = Object.values(estado.sub.punicoes);
  const bonus = Object.values(estado.sub.bonus);
  renderResumo(calcularTotaisSubfundo(punicoes, bonus));
  renderLinhas();
  renderPunicoes(punicoes);
  renderPercentuais();
}

function renderResumo(t) {
  const caixa = $("sf-resumo");
  caixa.querySelector('[data-valor="recolhido"]').textContent = reais(t.recolhido);
  caixa.querySelector('[data-valor="pendente"]').textContent = reais(t.pendente);
  caixa.querySelector('[data-valor="saldo"]').textContent = reais(t.saldo);
  const falta = t.falta > 0;
  const destaque = caixa.querySelector("[data-situacao]");
  destaque.classList.toggle("sf-metrica--falta", falta);
  destaque.classList.toggle("sf-metrica--sobra", !falta);
  caixa.querySelector("[data-rotulo-situacao]").textContent = falta ? "Falta completar" : "Há sobra";
  caixa.querySelector('[data-valor="situacao"]').textContent = reais(falta ? t.falta : t.sobra);
  caixa.querySelector("[data-texto-situacao]").textContent = falta
    ? "Valor que a empresa precisa completar para pagar os bônus."
    : "Valor que permanece no subfundo depois dos bônus.";
}

const ROTULO_CONCEITO = { excelente: "Excelente", bom: "Bom", regular: "Regular", insatisfatorio: "Insatisfatório" };
const CLASSE_CONCEITO = { excelente: "badge-sucesso", bom: "badge-sucesso", regular: "badge-atencao", insatisfatorio: "badge-perigo" };
/** Indica o conceito da Avaliação de desempenho e o efeito dele no bônus ou no desconto. */
function avaliacaoHTML(r) {
  const c = r.avaliacao?.conceito;
  if (!c) return `<span class="registro-detalhe sf-avaliacao">Avaliação: em andamento</span>`;
  // Bônus pelo percentual vigente do subfundo; os descontos são os do regulamento, já tirados da cota.
  const pct = (v) => String(v ?? 0).replace(".", ",");
  const efeito = c === "excelente" || c === "bom"
    ? (r.punido ? "sem bônus (punição)" : `+${pct(estado.sub?.percentuais?.[c])}%`)
    : { regular: "-5%", insatisfatorio: "-15%" }[c];
  return `<span class="sf-avaliacao"><span class="registro-detalhe">Avaliação</span> <span class="badge ${CLASSE_CONCEITO[c]}">${ROTULO_CONCEITO[c]} ${efeito}</span></span>`;
}

const nomeDe = (uid) => estado.usuarios.find((u) => u.uid === uid)?.nome || "Colaborador removido";

function renderLinhas() {
  const bonusPorUid = {};
  for (const [id, b] of Object.entries(estado.sub.bonus)) (bonusPorUid[b.uid] ??= []).push({ id, ...b });
  const linhas = Object.entries(estado.distribuicao.porUid)
    .filter(([, r]) => r.cotaBase > 0)
    .map(([uid, r]) => ({ uid, r, bonus: (bonusPorUid[uid] || []).sort((a, b) => a.tipo.localeCompare(b.tipo)) }))
    .sort((a, b) => nomeDe(a.uid).localeCompare(nomeDe(b.uid), "pt-BR"));

  if (!linhas.length) {
    $("sf-linhas").innerHTML = `<tr><td colspan="6" class="estado-vazio"><p class="estado-vazio-titulo">Ainda não há cotas no exercício</p></td></tr>`;
    return;
  }
  $("sf-linhas").innerHTML = linhas.map(({ uid, r, bonus }) => {
    const ativos = bonus.filter((b) => b.status !== "cancelado");
    const aPagar = ativos.filter((b) => b.status !== "pago").reduce((s, b) => s + b.valorCentavos, 0);
    const doBonus = ativos.reduce((s, b) => s + b.valorCentavos, 0);
    const total = Math.round(r.cotaFinal * 100) + doBonus;
    const descontos = Math.round(r.totalPerdas * 100);
    const motivo = r.desligado ? "Desligamento" : r.punicoes.filter((p) => p.aplicada && p.valor > 0).map((p) => p.rotulo).join(", ");
    return `
      <tr>
        <td class="celula-principal" data-rotulo="Colaborador"><span class="registro-titulo">${escaparHTML(nomeDe(uid))}</span>${avaliacaoHTML(r)}</td>
        <td data-rotulo="Cota base" class="sf-num">${formatarMoeda(r.cotaBase)}</td>
        <td data-rotulo="Descontos" class="sf-num">${descontos ? `${reais(descontos)}<span class="registro-detalhe block">${escaparHTML(motivo)}</span>` : reais(0)}</td>
        <td data-rotulo="Bônus a pagar" class="sf-num"><strong>${reais(aPagar)}</strong></td>
        <td data-rotulo="Total a receber" class="sf-num">${reais(total)}</td>
        <td data-rotulo="Bônus e ações" class="sf-cel-bonus">${bonusHTML(bonus, r)}</td>
      </tr>`;
  }).join("");
}

/* Um bloco por bônus: o que é, quanto vale e a situação; logo abaixo, as ações daquele bônus.
   A ação que faz o bônus andar (confirmar, pagar, reabrir) é a única preenchida. */
const icones = { confirmar: "check", pagar: "payments", corrigir: "edit", cancelar: "close", reabrir: "undo", desfazer_pagamento: "undo" };
const PESO_ACAO = { confirmar: "primario", pagar: "primario", reabrir: "primario", corrigir: "discreto", desfazer_pagamento: "discreto", cancelar: "perigo" };
const ORDEM_PESO = { primario: 0, discreto: 1, perigo: 2 };

function bonusHTML(bonus, r) {
  if (!bonus.length) return `<span class="badge badge-neutro">${r.punido ? "Sem bônus (punição)" : "Sem bônus"}</span>`;
  return `<ul class="sf-bonus-lista">${bonus.map((b) => {
    const [rotulo, classe] = b.status === "cancelado" && b.cancelamento === "manual" ? ["Cancelado", "badge-neutro"] : ROTULO_STATUS[b.status] || [b.status, "badge-neutro"];
    const aviso = divergenciaBonus(b, estado.sub.calculados[b.id]);
    const avisoHTML = aviso ? `<span class="badge badge-perigo">${aviso.motivo === "valor" ? `Cálculo atual: ${reais(aviso.valorCalculado)}` : "Perdeu o direito depois do pagamento"}</span>` : "";
    const cancelado = b.status === "cancelado";
    return `
      <li class="sf-bonus${cancelado ? " sf-bonus--cancelado" : ""}">
        <div class="sf-bonus-topo">
          <span class="sf-bonus-tipo">${ROTULO_TIPO[b.tipo]}</span>
          <strong class="sf-num-inline">${reais(b.valorCentavos)}</strong>
          <span class="badge ${classe}">${rotulo}</span>
          ${avisoHTML}
        </div>
        ${acoesHTML(b)}
      </li>`;
  }).join("")}</ul>`;
}

function acoesHTML(b) {
  const acoes = acoesPermitidas(b, perfil.role, perfil.uid)
    .sort((x, y) => ORDEM_PESO[PESO_ACAO[x]] - ORDEM_PESO[PESO_ACAO[y]]);
  if (!acoes.length) return "";
  return `<div class="sf-acoes">${acoes.map((acao) => `
    <button type="button" class="sf-botao sf-botao--${PESO_ACAO[acao]}" data-bonus="${escaparHTML(b.id)}" data-acao="${acao}"
      aria-label="${ROTULO_ACAO[acao]}: bônus ${ROTULO_TIPO[b.tipo].toLowerCase()} de ${escaparHTML(nomeDe(b.uid))}"><span class="material-symbols-outlined" aria-hidden="true">${icones[acao]}</span>${acao === "corrigir" ? "Corrigir" : ROTULO_ACAO[acao]}</button>`).join("")}</div>`;
}

function renderPunicoes(punicoes) {
  const ativas = punicoes.filter((p) => p.status === "ativo").sort((a, b) => (a.data < b.data ? 1 : -1));
  $("sf-punicoes").innerHTML = ativas.length
    ? ativas.map((p) => itemRegistro({
      titulo: escaparHTML(nomeDe(p.uid)),
      detalhe: escaparHTML(p.motivo || p.tipo),
      selo: `<strong class="sf-num-inline">${reais(p.valorCentavos)}</strong>`,
      data: formatarData(p.data)
    })).join("")
    : itemEstadoVazio("savings", "Nenhuma entrada no subfundo");
}

function renderPercentuais() {
  const editar = podeEditarPercentuais(perfil.role);
  $("sf-perc-campos").disabled = !editar;
  $("sf-perc-salvar").hidden = !editar;
  for (const chave of CHAVES_PERCENTUAIS) {
    const v = estado.sub.percentuais[chave];
    $(`p-${chave}`).value = v === null || v === undefined ? "" : String(v).replace(".", ",");
  }
}

/* ------------------------------------------------------------------ */
/* Ações                                                               */
/* ------------------------------------------------------------------ */

$("sf-form-perc").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const entrada = Object.fromEntries(CHAVES_PERCENTUAIS.map((c) => [c, $(`p-${c}`).value]));
  const r = validarPercentuais(entrada);
  for (const c of CHAVES_PERCENTUAIS) $(`p-${c}`).setAttribute("aria-invalid", String(!r.ok && r.erros.includes(c)));
  if (!r.ok) {
    $("sf-perc-erro").textContent = "Use números de 0 a 100, com até duas casas decimais, ou deixe o campo vazio.";
    $(`p-${r.erros[0]}`).focus();
    return;
  }
  $("sf-perc-erro").textContent = "";
  try {
    await salvarPercentuais(r.percentuais, perfil.uid);
    await registrarLog(perfil, "subfundo_percentuais", "Percentuais dos bônus do subfundo alterados");
    mostrarToast("Percentuais salvos. Os bônus previstos foram recalculados.", "sucesso");
    await carregar();
  } catch (erro) {
    console.error("[Shinatal] Falha ao salvar percentuais:", erro);
    mostrarToast("Não foi possível salvar os percentuais.", "erro");
  }
});

$("sf-linhas").addEventListener("click", async (evento) => {
  const botao = evento.target.closest("button[data-acao]");
  if (!botao) return;
  const id = botao.dataset.bonus;
  const acao = botao.dataset.acao;
  const registro = estado.sub.bonus[id];
  if (!registro) return;
  const opcoes = await pedirDetalhes(registro, acao);
  if (!opcoes) { botao.focus(); return; }
  botao.disabled = true;
  try {
    await executarAcaoBonus({ id, registro, acao, opcoes: { ...opcoes, calculado: estado.sub.calculados[id] || null }, uid: perfil.uid });
    await registrarLog(perfil, `subfundo_${acao}`, `Bônus (${ROTULO_TIPO[registro.tipo]}): ${ROTULO_ACAO[acao].toLowerCase()}`, registro.uid, nomeDe(registro.uid));
    mostrarToast("Bônus atualizado.", "sucesso");
    await carregar();
  } catch (erro) {
    console.error("[Shinatal] Falha na ação do bônus:", erro);
    mostrarToast(erro.message?.startsWith("Missing") || erro.code ? "Ação não permitida." : erro.message, "erro");
    botao.disabled = false;
  }
});

/** Pede confirmação (e justificativa ou valor, quando a ação exige). Resolve null se desistir. */
function pedirDetalhes(registro, acao) {
  const dialogo = $("sf-dialogo");
  const pedeValor = acao === "corrigir";
  const pedeJustificativa = EXIGE_JUSTIFICATIVA.has(acao);
  $("sf-dialogo-titulo").textContent = `${ROTULO_ACAO[acao]}: ${nomeDe(registro.uid)}`;
  $("sf-dialogo-texto").textContent = `Bônus ${ROTULO_TIPO[registro.tipo].toLowerCase()}, valor atual ${reais(registro.valorCentavos)}. A alteração fica registrada no histórico.`;
  $("sf-dialogo-valor-campo").hidden = !pedeValor;
  $("sf-dialogo-just-campo").hidden = !pedeJustificativa;
  $("sf-dialogo-valor").value = "";
  $("sf-dialogo-just").value = "";
  $("sf-dialogo-erro").textContent = "";
  $("sf-dialogo-ok").textContent = ROTULO_ACAO[acao];

  return new Promise((resolve) => {
    const fechar = (valor) => { dialogo.close(); limpar(); resolve(valor); };
    const enviar = (evento) => {
      evento.preventDefault();
      const opcoes = { justificativa: $("sf-dialogo-just").value };
      if (pedeValor) {
        opcoes.valorCentavos = lerValorEmReais($("sf-dialogo-valor").value);
        if (opcoes.valorCentavos === null) { $("sf-dialogo-erro").textContent = "Informe um valor em reais, por exemplo 30,00."; $("sf-dialogo-valor").focus(); return; }
      }
      if (pedeJustificativa && opcoes.justificativa.trim().length < 5) {
        $("sf-dialogo-erro").textContent = "Escreva uma justificativa com pelo menos 5 caracteres.";
        $("sf-dialogo-just").focus();
        return;
      }
      fechar(opcoes);
    };
    const cancelar = () => fechar(null);
    const limpar = () => {
      $("sf-dialogo-form").removeEventListener("submit", enviar);
      $("sf-dialogo-cancelar").removeEventListener("click", cancelar);
      dialogo.removeEventListener("cancel", cancelar);
    };
    $("sf-dialogo-form").addEventListener("submit", enviar);
    $("sf-dialogo-cancelar").addEventListener("click", cancelar);
    dialogo.addEventListener("cancel", cancelar);
    dialogo.showModal();
    (pedeValor ? $("sf-dialogo-valor") : pedeJustificativa ? $("sf-dialogo-just") : $("sf-dialogo-ok")).focus();
  });
}

carregar();
