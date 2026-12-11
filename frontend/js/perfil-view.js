// Shinatal — vitrine de "Perfil" (o próprio colaborador, ou visto por admin/DP/RH/Presidente):
// junta tudo que calculo-shinatal.js já calcula numa única tela, sem repetir nenhuma fórmula.
import { formatarMoeda, formatarData, formatarMesAno, escaparHTML, formatarJornadaSemanal } from "./ui-utils.js";
import { contarPontosAtraso, pontosDoMes, montarDemonstrativo } from "./calculo-shinatal.js?v=v2-2026-12c";

const ROTULOS_ADVERTENCIA = {
  verbal: "Advertência verbal", escrita: "Advertência escrita",
  suspensao1: "1ª suspensão", suspensao2: "2ª suspensão", suspensao3: "3ª suspensão"
};
const ROTULOS_CONCEITO = { excelente: "Excelente", bom: "Bom", regular: "Regular", insatisfatorio: "Insatisfatório" };

/** Botão de lixeira — só aparece quando `tipo` está em `tiposExcluiveis` e há um `aoExcluir`. */
function botaoExcluir(tipo, id, tiposExcluiveis) {
  if (!tiposExcluiveis || !tiposExcluiveis.includes(tipo) || !id) return "";
  return `<button data-excluir-registro data-tipo="${tipo}" data-id="${id}" title="Excluir (lançado por engano)" aria-label="Excluir lançamento" class="text-christmas-red hover:opacity-70 transition-opacity p-1 shrink-0">
    <span class="material-symbols-outlined text-lg" aria-hidden="true">delete</span>
  </button>`;
}

/**
 * @param {HTMLElement} container elemento onde o HTML do perfil detalhado será injetado
 * @param {{
 *   usuario: object,
 *   dados: {faltas:object[], atrasos:object[], advertencias:object[], avaliacoes:object[]},
 *   resultado: object,    // saída de calcularCotaColaborador
 *   saldoFundo?: number,  // participação = cota ÷ saldo
 *   anoExercicio: number,
 *   tiposExcluiveis?: string[],           // ex.: ['falta','atraso','advertencia','avaliacao']
 *   aoExcluir?: (tipo:string, id:string) => void
 * }} params
 */
const formatarPercentual = (fracao) => `${(fracao * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;

const ROTULOS_TIPO_BONUS = { excelencia: "Bônus de boa conduta (sem punição)", avaliacao: "Bônus da avaliação de desempenho" };
const ROTULOS_STATUS_BONUS = { previsto: "previsto", confirmado: "confirmado", pago: "pago" };

/** Linhas dos bônus do subfundo e o total. `bonus` null = não foi possível ler (mostra aviso). */
function blocoBonus(resultado, bonus) {
  if (bonus === undefined) return "";
  if (bonus === null) return `<p class="font-body text-label-sm text-on-surface-variant mt-2">Não foi possível carregar os bônus agora: o total abaixo mostra só a cota.</p>`;
  const itens = resultado.elegivel ? bonus : [];
  const soma = itens.reduce((s, b) => s + b.valorCentavos, 0) / 100;
  const linhas = itens.map((b) => {
    const conceito = b.conceito ? ` (${ROTULOS_CONCEITO[b.conceito] || b.conceito})` : "";
    return `<div class="flex justify-between gap-3 text-secondary"><span>${ROTULOS_TIPO_BONUS[b.tipo] || "Bônus"}${conceito}: ${String(b.percentual).replace(".", ",")}% da cota base, ${ROTULOS_STATUS_BONUS[b.status] || b.status}</span><span class="shrink-0">+${formatarMoeda(b.valorCentavos / 100)}</span></div>`;
  }).join("");
  return `${linhas}
          <div class="flex justify-between font-bold text-on-surface pt-1 border-t border-outline-variant/20"><span>Total com bônus</span><span>${resultado.elegivel ? formatarMoeda(resultado.cotaFinal + soma) : "Inelegível"}</span></div>`;
}

/**
 * `bonus`: lista de bônus do subfundo que entram no total (o chamador já filtra: o colaborador
 * recebe só confirmados e pagos; a gestão, também os previstos). Ausente = bloco não aparece.
 */
function renderizarPerfilDetalhado(container, { usuario, dados, resultado, saldoFundo = 0, anoExercicio, tiposExcluiveis = [], aoExcluir = null, bonus = undefined }) {
  const participacaoPct = saldoFundo > 0 ? (resultado.cotaFinal / saldoFundo) * 100 : 0;
  const demo = montarDemonstrativo(resultado);
  const descontoFaltas = demo?.punicoes.find((p) => p.tipo === "faltas")?.valor || 0;
  const { porMes } = contarPontosAtraso(dados.atrasos, anoExercicio);
  const mesesComAtraso = Object.entries(porMes).filter(([, qtd]) => qtd > 0).sort(([a], [b]) => a.localeCompare(b));

  const faltasOrdenadas = [...dados.faltas].sort((a, b) => (a.data < b.data ? 1 : -1));
  const atrasosOrdenados = [...dados.atrasos].sort((a, b) => (a.mesAno < b.mesAno ? 1 : -1));
  const advertenciasOrdenadas = [...dados.advertencias].sort((a, b) => (a.data < b.data ? 1 : -1));
  const avaliacaoDoAno = dados.avaliacoes.find((a) => a.ano === anoExercicio);

  container.innerHTML = `
    <div class="space-y-5">
      <div>
        <h3 class="font-display text-headline-md text-on-surface">${escaparHTML(usuario.nome) || "Sem nome"}</h3>
        <p class="font-body text-label-sm text-on-surface-variant">${escaparHTML(usuario.cargo) || "Cargo não informado"}, ${formatarJornadaSemanal(usuario.cargaHoraria)}</p>
      </div>
      <p class="font-body text-label-sm text-on-surface-variant">Admissão em ${usuario.dataAdmissao ? formatarData(usuario.dataAdmissao) : "data não informada"}</p>

      <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div class="bloco-indicador">
          <p class="font-body text-label-sm text-on-surface-variant">Faltas injustificadas</p>
          <p class="font-display text-headline-md text-on-surface">${resultado.numeroFaltas}</p>
          <p class="font-body text-label-sm text-christmas-red">${descontoFaltas ? "-" + formatarMoeda(descontoFaltas) : "Nenhum"}</p>
        </div>
        <div class="bloco-indicador">
          <p class="font-body text-label-sm text-on-surface-variant">Pontos de atraso</p>
          <p class="font-display text-headline-md text-on-surface">${resultado.pontosAtraso}</p>
          <p class="font-body text-label-sm text-christmas-red">${resultado.pontosAtraso ? "-" + resultado.pontosAtraso + "%" : "Nenhum"}</p>
        </div>
        <div class="bloco-indicador">
          <p class="font-body text-label-sm text-on-surface-variant">Participação no fundo</p>
          <p class="font-display text-headline-md text-on-surface">${participacaoPct.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%</p>
        </div>
      </div>

      <div>
        <p class="font-body font-semibold text-on-surface mb-1">Faltas</p>
        ${faltasOrdenadas.length ? `
        <ul class="space-y-1">
          ${faltasOrdenadas.map((f) => `
            <li class="flex items-center justify-between gap-2 font-body text-label-sm linha-registro">
              <span>${formatarData(f.data)}, ${f.justificada ? "justificada" : "injustificada"}${f.motivo ? ` (${escaparHTML(f.motivo)})` : ""}</span>
              ${botaoExcluir("falta", f.id, tiposExcluiveis)}
            </li>`).join("")}
        </ul>` : `<p class="font-body text-label-sm text-on-surface-variant">Nenhuma falta registrada.</p>`}
      </div>

      ${mesesComAtraso.length ? `
      <div>
        <p class="font-body font-semibold text-on-surface mb-1">Atrasos por mês</p>
        <ul class="space-y-1">
          ${mesesComAtraso.map(([mes, qtd]) => `
            <li class="flex justify-between font-body text-label-sm linha-registro">
              <span>${mes}</span><span>${qtd} atraso(s), ${pontosDoMes(qtd)} ponto(s)</span>
            </li>`).join("")}
        </ul>
      </div>` : ""}

      ${atrasosOrdenados.length ? `
      <div>
        <p class="font-body font-semibold text-on-surface mb-1">Atrasos detalhados</p>
        <ul class="space-y-1">
          ${atrasosOrdenados.map((a) => `
            <li class="flex items-center justify-between gap-2 font-body text-label-sm linha-registro">
              <span>${escaparHTML(formatarMesAno(a.mesAno))}: ${escaparHTML(a.quantidadeAtrasos ?? "?")} atraso(s)</span>
              ${botaoExcluir("atraso", a.id, tiposExcluiveis)}
            </li>`).join("")}
        </ul>
      </div>` : ""}

      <div>
        <p class="font-body font-semibold text-on-surface mb-1">Advertências</p>
        ${advertenciasOrdenadas.length ? `
        <ul class="space-y-1">
          ${advertenciasOrdenadas.map((a) => `
            <li class="flex items-center justify-between gap-2 font-body text-label-sm linha-registro">
              <span>${escaparHTML(ROTULOS_ADVERTENCIA[a.tipo] || a.tipo)} em ${formatarData(a.data)}${a.motivo ? ` (${escaparHTML(a.motivo)})` : ""}</span>
              ${botaoExcluir("advertencia", a.id, tiposExcluiveis)}
            </li>`).join("")}
        </ul>` : `<p class="font-body text-label-sm text-on-surface-variant">Nenhuma advertência registrada.</p>`}
      </div>

      <div>
        <p class="font-body font-semibold text-on-surface mb-1">Avaliação de desempenho (${anoExercicio})</p>
        ${avaliacaoDoAno ? `
        <div class="flex items-center justify-between gap-2 font-body text-label-sm linha-registro">
          <span>${escaparHTML(ROTULOS_CONCEITO[avaliacaoDoAno.conceito] || avaliacaoDoAno.conceito)}${avaliacaoDoAno.data ? " em " + formatarData(avaliacaoDoAno.data) : ""}${avaliacaoDoAno.justificativa ? `. ${escaparHTML(avaliacaoDoAno.justificativa)}` : ""}</span>
          ${botaoExcluir("avaliacao", avaliacaoDoAno.id, tiposExcluiveis)}
        </div>` : `<p class="font-body text-label-sm text-on-surface-variant">Ainda não finalizada este ano. Acompanhe em <a href="/avaliacao" class="underline">Avaliação de desempenho</a>.</p>`}
      </div>

      <div class="border-t border-outline-variant/30 pt-4">
        <p class="font-body font-semibold text-on-surface mb-2">Cota estimada</p>
        <div class="space-y-1 font-body text-label-sm">
          <div class="flex justify-between"><span class="text-on-surface-variant">Cota do rateio (sem punições)</span><span>${formatarMoeda(demo ? demo.base : resultado.cotaBase)}</span></div>
          ${(demo?.punicoes || []).map((p) => `<div class="flex justify-between gap-3 text-christmas-red"><span>${escaparHTML(p.rotulo)}: -${formatarPercentual(p.percentual)}${p.eventos.length ? ` em ${[...new Set(p.eventos.map((e) => formatarData(e.data)))].join(", ")}` : ""}</span><span class="shrink-0">${p.aplicada ? "-" + formatarMoeda(p.valor) : "não aplicada (limite de dois redutores)"}</span></div>`).join("")}
          ${demo?.bonusPerdido ? `<div class="flex justify-between gap-3 text-on-surface-variant"><span>Bônus de boa conduta</span><span class="shrink-0">sem direito desde ${formatarData(resultado.primeiraPunicao)}</span></div>` : ""}
          ${demo?.recebido ? `<div class="flex justify-between gap-3 text-secondary"><span>Valor recebido</span><span class="shrink-0">+${formatarMoeda(demo.recebido)}</span></div>` : ""}
          <div class="flex justify-between font-bold text-on-surface pt-1 border-t border-outline-variant/20"><span>Cota final estimada</span><span>${resultado.elegivel ? formatarMoeda(resultado.cotaFinal) : "Inelegível"}</span></div>
          ${blocoBonus(resultado, bonus)}
        </div>
        ${!resultado.elegivel ? `<p class="font-body text-label-sm text-christmas-red mt-2">${resultado.motivoInelegibilidade}</p>` : ""}
      </div>

    </div>`;

  if (aoExcluir) {
    container.querySelectorAll("[data-excluir-registro]").forEach((btn) => {
      btn.addEventListener("click", () => aoExcluir(btn.dataset.tipo, btn.dataset.id));
    });
  }
}

export { renderizarPerfilDetalhado, ROTULOS_CONCEITO };
