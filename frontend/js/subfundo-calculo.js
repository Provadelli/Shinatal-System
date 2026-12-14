/**
 * Shinatal — subfundo das punições (decisão da direção, 12/2026; ainda não consta no regulamento).
 *
 * O que cada colaborador perde por punição não volta mais aos demais: forma o subfundo, que paga as
 * bonificações. Este módulo é puro (sem Firebase), como calculo-shinatal.js, e trabalha só com
 * centavos inteiros. Ele:
 *   • lê a distribuição do fundo e diz quais punições e bônus deveriam estar registrados;
 *   • compara com o que está gravado e diz o que regravar (cada regravação vira uma versão nova,
 *     com histórico, em subfundo-service.js);
 *   • soma os totais do painel;
 *   • diz quem pode fazer o quê (as firestore.rules repetem as mesmas restrições no servidor).
 *
 * Regras decididas pela direção:
 *   • valor da punição: o mesmo que o portal já desconta da cota (automático);
 *   • bônus: percentual da cota base. "Sem punição" (o antigo adicional de 3%) e um percentual por
 *     conceito da avaliação de desempenho, definidos pelo Presidente; campo vazio não gera bônus;
 *   • a pagar = previsto + confirmado; o bônus para de acompanhar o cálculo ao ser confirmado;
 *   • punição até o fechamento (15/12) derruba o bônus de boa conduta ("sem punição"), mesmo confirmado,
 *     só o pago fica (com aviso); a avaliação de desempenho não é afetada pela punição (decisão de 10/12/2026,
 *     que substitui a de 07/12: punido perde só o bônus de boa conduta, não os dois);
 *   • desligado no ano: a parte dele inteira vai para o subfundo;
 *   • o que falta é completado pela empresa; a sobra permanece no subfundo.
 */

export const TIPOS_PUNICAO = ["faltas", "atraso", "disciplina", "avaliacao", "perda_integral", "desligamento"];
export const TIPOS_BONUS = ["excelencia", "avaliacao"];
export const CONCEITOS = ["excelente", "bom", "regular", "insatisfatorio"];
export const STATUS_BONUS = ["previsto", "confirmado", "pago", "cancelado"];
export const CHAVES_PERCENTUAIS = ["semPunicao", ...CONCEITOS];
// Padrões do regulamento (Seção 11): Excelente +2%, Bom 0%. O Presidente pode mudar na tela do subfundo.
export const PERCENTUAIS_PADRAO = Object.freeze({ semPunicao: 3, excelente: 2, bom: 0, regular: null, insatisfatorio: null });

/** Ações manuais sobre um bônus e as que pedem justificativa. */
export const ACOES_BONUS = ["confirmar", "pagar", "desfazer_pagamento", "cancelar", "reabrir", "corrigir"];
export const EXIGE_JUSTIFICATIVA = new Set(["desfazer_pagamento", "cancelar", "reabrir", "corrigir"]);
export const JUSTIFICATIVA_MINIMA = 5;
export const JUSTIFICATIVA_MAXIMA = 500;

const PAPEIS_SUBFUNDO = ["admin", "presidente"];
const CAMPOS_PUNICAO = ["ano", "uid", "data", "tipo", "motivo", "valorCentavos", "status", "origemPor", "acao"];
const CAMPOS_BONUS = ["ano", "uid", "tipo", "conceito", "baseCentavos", "percentual", "valorCentavos", "status",
  "cancelamento", "ajusteManual", "justificativa", "acao"];

const emCentavos = (valor) => Math.round((Number(valor) || 0) * 100);
const escolher = (obj, campos) => Object.fromEntries(campos.map((c) => [c, obj[c] ?? null]));

/** Percentuais vigentes: os gravados por cima do padrão. Valor ausente, vazio ou inválido = sem bônus. */
export function normalizarPercentuais(percentuais) {
  const saida = { ...PERCENTUAIS_PADRAO };
  if (!percentuais || typeof percentuais !== "object") return saida;
  for (const chave of CHAVES_PERCENTUAIS) {
    if (!(chave in percentuais)) continue;
    const v = percentuais[chave];
    saida[chave] = typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100 ? v : null;
  }
  return saida;
}

/**
 * Confere o que o Presidente digitou. Cada campo: vazio (sem bônus) ou número de 0 a 100 com até
 * duas casas decimais. Devolve os percentuais prontos para gravar ou a lista de erros.
 * @param {Record<string, string|number|null>} entrada
 */
export function validarPercentuais(entrada) {
  const percentuais = {};
  const erros = [];
  for (const chave of CHAVES_PERCENTUAIS) {
    const bruto = entrada?.[chave];
    const texto = bruto === null || bruto === undefined ? "" : String(bruto).trim().replace(",", ".");
    if (texto === "") { percentuais[chave] = null; continue; }
    const v = Number(texto);
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(texto) || !Number.isFinite(v) || v < 0 || v > 100) {
      erros.push(chave);
      continue;
    }
    percentuais[chave] = v;
  }
  return erros.length ? { ok: false, erros } : { ok: true, percentuais };
}

/** Percentual sobre centavos, arredondado ao centavo (meio para cima). */
export function aplicarPercentual(baseCentavos, percentual) {
  if (!(baseCentavos > 0) || !(percentual > 0)) return 0;
  return Math.round((baseCentavos * percentual) / 100 + 1e-7);
}

/* ------------------------------------------------------------------ */
/* O que deveria estar registrado                                      */
/* ------------------------------------------------------------------ */

/** Quem lançou o fato que gerou a punição (falta, atraso, advertência ou avaliação), se der para saber. */
function origemDaPunicao(dados, tipo, data, ano) {
  if (!dados) return null;
  const quem = (registro, campo = "registradoPor") => (registro && typeof registro[campo] === "string" ? registro[campo] : null);
  if (tipo === "faltas") return quem(dados.faltas?.find((f) => f.data === data && f.justificada === false));
  if (tipo === "atraso") return quem(dados.atrasos?.find((a) => a.mesAno === data.slice(0, 7)));
  if (tipo === "disciplina" || tipo === "perda_integral") return quem(dados.advertencias?.find((a) => a.data === data));
  if (tipo === "avaliacao") return quem(dados.avaliacoes?.find((a) => a.ano === ano && a.validadoRH), "avaliadoPor");
  return null;
}

/** Id estável de uma punição no subfundo: uma por pessoa, tipo e data. */
export function idPunicao(ano, uid, tipo, data) {
  return `${ano}_${uid}_${tipo}_${data}`;
}

/** Id estável de um bônus: um de cada tipo por pessoa e exercício. */
export function idBonus(ano, uid, tipo) {
  return `${ano}_${uid}_${tipo}`;
}

/**
 * Punições que o subfundo deveria registrar, a partir dos eventos datados da distribuição.
 * @param {{eventos: object[]}} distribuicao resultado de calcularDistribuicaoFundo
 * @param {Record<string, object>} mapaDados lançamentos por uid (para saber quem lançou cada um)
 * @returns {Record<string, object>} id → { ano, uid, data, tipo, motivo, valorCentavos, origemPor }
 */
export function calcularPunicoesSubfundo(distribuicao, mapaDados, ano) {
  const saida = {};
  for (const e of distribuicao?.eventos || []) {
    const centavos = emCentavos(e.valor);
    if (!(centavos > 0)) continue;
    const id = idPunicao(ano, e.uid, e.tipo, e.data);
    saida[id] ??= {
      ano, uid: e.uid, data: e.data, tipo: e.tipo, motivo: String(e.rotulo || "").slice(0, 200), valorCentavos: 0,
      origemPor: origemDaPunicao(mapaDados?.[e.uid], e.tipo, e.data, ano)
    };
    saida[id].valorCentavos += centavos;
  }
  return saida;
}

/**
 * Bônus que o subfundo deveria registrar. Só para quem tem cota (elegível e base acima de zero).
 *   • excelencia: quem não teve nenhuma punição no ano (a mesma condição do antigo adicional de 3%);
 *   • avaliacao: quem tem avaliação de desempenho com o "ok" do Presidente e percentual definido para o conceito,
 *     independente de punição no ano (decisão da direção em 10/12/2026: a punição cancela só o bônus de boa
 *     conduta acima; a avaliação segue seu próprio cálculo e paga normalmente, mesmo que o colaborador tenha
 *     sido punido no ano).
 * @returns {Record<string, object>} id → { ano, uid, tipo, conceito, baseCentavos, percentual, valorCentavos }
 */
export function calcularBonusSubfundo(distribuicao, ano, percentuais) {
  const p = normalizarPercentuais(percentuais);
  const saida = {};
  for (const [uid, r] of Object.entries(distribuicao?.porUid || {})) {
    if (!r?.elegivel || !(r.cotaBase > 0)) continue;
    const baseCentavos = emCentavos(r.cotaBase);
    const novo = (tipo, conceito, percentual) => ({
      ano, uid, tipo, conceito, baseCentavos, percentual, valorCentavos: aplicarPercentual(baseCentavos, percentual)
    });
    if (r.bonusExcelencia > 0 && p.semPunicao > 0) saida[idBonus(ano, uid, "excelencia")] = novo("excelencia", null, p.semPunicao);
    const conceito = r.avaliacao?.conceito;
    if (conceito && p[conceito] > 0) saida[idBonus(ano, uid, "avaliacao")] = novo("avaliacao", conceito, p[conceito]);
  }
  return saida;
}

/* ------------------------------------------------------------------ */
/* Sincronização: o que regravar                                       */
/* ------------------------------------------------------------------ */

/** Bônus que não acompanha mais o cálculo: confirmado, pago, corrigido à mão ou cancelado à mão. */
export function bonusCongelado(registro) {
  return !!registro && (registro.ajusteManual === true
    || registro.status === "confirmado" || registro.status === "pago"
    || (registro.status === "cancelado" && registro.cancelamento !== "automatico"));
}

/**
 * Punições a regravar. Nova → versão 1, ativa. Valor ou motivo mudou (o lançamento original foi
 * corrigido, ou outra punição mudou os dois redutores aplicados) → nova versão. Sumiu do cálculo
 * (lançamento apagado ou pessoa inelegível) → nova versão cancelada, sem apagar nada.
 * @param {Record<string, object>} gravados id → documento gravado (com `versao`)
 * @param {Record<string, object>} calculados saída de calcularPunicoesSubfundo
 * @returns {{id:string, versao:number, dados:object}[]}
 */
export function planejarPunicoes(gravados = {}, calculados = {}) {
  const ops = [];
  for (const [id, c] of Object.entries(calculados)) {
    const g = gravados[id];
    const dados = { ...escolher(c, CAMPOS_PUNICAO), status: "ativo", acao: "sincronizacao" };
    if (!g) { ops.push({ id, versao: 1, dados }); continue; }
    const mudou = g.status !== "ativo" || g.valorCentavos !== c.valorCentavos || g.motivo !== c.motivo
      || (g.origemPor ?? null) !== (c.origemPor ?? null);
    if (mudou) ops.push({ id, versao: (g.versao || 0) + 1, dados });
  }
  for (const [id, g] of Object.entries(gravados)) {
    if (calculados[id] || g.status !== "ativo") continue;
    ops.push({ id, versao: (g.versao || 0) + 1, dados: { ...escolher(g, CAMPOS_PUNICAO), status: "cancelado", acao: "sincronizacao" } });
  }
  return ops.sort((a, b) => (a.id < b.id ? -1 : 1));
}

/**
 * Bônus a regravar. Só mexe no que ainda acompanha o cálculo (previsto ou cancelado
 * automaticamente): cria previsto, atualiza valor, cancela quando deixa de valer e reabre quando
 * volta a valer. Confirmado, pago e ajustes manuais nunca mudam sozinhos (ver divergenciaBonus).
 */
export function planejarBonus(gravados = {}, calculados = {}) {
  const ops = [];
  const ids = new Set([...Object.keys(gravados), ...Object.keys(calculados)]);
  for (const id of [...ids].sort()) {
    const g = gravados[id];
    const c = calculados[id];
    if (!g) {
      ops.push({ id, versao: 1, dados: { ...escolher(c, CAMPOS_BONUS), status: "previsto", cancelamento: null, ajusteManual: false, justificativa: "", acao: "sincronizacao" } });
      continue;
    }
    const proximo = (dados) => ops.push({ id, versao: (g.versao || 0) + 1, dados });
    // Perdeu o direito (punição ou desligamento antes do pagamento): cai mesmo se já confirmado.
    if (!c && (g.status === "previsto" || g.status === "confirmado")) {
      proximo({ ...escolher(g, CAMPOS_BONUS), status: "cancelado", cancelamento: "automatico", ajusteManual: false, justificativa: "", acao: "sincronizacao" });
      continue;
    }
    if (bonusCongelado(g)) continue;
    if (c) {
      const mudou = g.status !== "previsto" || g.valorCentavos !== c.valorCentavos || g.baseCentavos !== c.baseCentavos
        || g.percentual !== c.percentual || (g.conceito ?? null) !== (c.conceito ?? null);
      if (mudou) proximo({ ...escolher(c, CAMPOS_BONUS), status: "previsto", cancelamento: null, ajusteManual: false, justificativa: "", acao: "sincronizacao" });
    } else if (g.status === "previsto") {
      proximo({ ...escolher(g, CAMPOS_BONUS), status: "cancelado", cancelamento: "automatico", ajusteManual: false, justificativa: "", acao: "sincronizacao" });
    }
  }
  return ops;
}

/**
 * Bônus congelado cujo valor não bate mais com o cálculo (ex.: punição lançada depois da
 * confirmação). O painel avisa; quem tem permissão decide corrigir, cancelar ou manter.
 * @returns {null|{motivo:"nao_previsto"|"valor", valorCalculado:number|null}}
 */
export function divergenciaBonus(registro, calculado) {
  if (!registro || registro.status === "cancelado" || !bonusCongelado(registro)) return null;
  if (!calculado) return { motivo: "nao_previsto", valorCalculado: null };
  if (calculado.valorCentavos !== registro.valorCentavos) return { motivo: "valor", valorCalculado: calculado.valorCentavos };
  return null;
}

/* ------------------------------------------------------------------ */
/* Painel                                                              */
/* ------------------------------------------------------------------ */

/**
 * Totais do painel, em centavos.
 *   saldo  = recolhido − o que já saiu para bônus (o pago, até o limite do recolhido)
 *   falta  = bônus pendentes (previsto + confirmado) − saldo, nunca abaixo de zero
 *   sobra  = saldo − bônus pendentes, nunca abaixo de zero
 *   aporte = o que já foi pago além do recolhido (veio da empresa)
 */
export function calcularTotaisSubfundo(punicoes = [], bonus = []) {
  const soma = (lista) => lista.reduce((s, r) => s + (Number.isInteger(r.valorCentavos) ? r.valorCentavos : 0), 0);
  const recolhido = soma(punicoes.filter((p) => p.status === "ativo"));
  const previsto = soma(bonus.filter((b) => b.status === "previsto"));
  const confirmado = soma(bonus.filter((b) => b.status === "confirmado"));
  const pago = soma(bonus.filter((b) => b.status === "pago"));
  const pendente = previsto + confirmado;
  const saiu = Math.min(pago, recolhido);
  const saldo = recolhido - saiu;
  return {
    recolhido, previsto, confirmado, pago, pendente, saiu, saldo,
    falta: Math.max(0, pendente - saldo),
    sobra: Math.max(0, saldo - pendente),
    aporte: Math.max(0, pago - recolhido)
  };
}

/**
 * O subfundo como ficaria depois de sincronizado, sem gravar nada. É o que o relatório de DP e RH
 * usa: eles leem o subfundo, mas só Admin e Presidente escrevem nele.
 */
export function projetarSubfundo(gravado, calcPunicoes, calcBonus) {
  const aplicar = (atual, operacoes) => {
    const saida = { ...atual };
    for (const { id, versao, dados } of operacoes) saida[id] = { ...saida[id], ...dados, versao };
    return saida;
  };
  return {
    ...gravado,
    punicoes: aplicar(gravado.punicoes, planejarPunicoes(gravado.punicoes, calcPunicoes)),
    bonus: aplicar(gravado.bonus, planejarBonus(gravado.bonus, calcBonus))
  };
}

/**
 * Bônus de cada pessoa, somados. Só entram os status pedidos (cancelado nunca entra).
 * Gestão (Admin/Presidente): previsto, confirmado e pago. Colaborador: só confirmado e pago
 * (decisão de 11/12/2026: o colaborador vê o bônus depois de confirmado).
 * @returns {Record<string, {totalCentavos:number, itens:object[]}>}
 */
export function somarBonusPorUid(bonus = [], status = ["previsto", "confirmado", "pago"]) {
  const aceitos = new Set(status.filter((s) => s !== "cancelado"));
  const saida = {};
  for (const b of bonus) {
    if (!b || !aceitos.has(b.status) || !Number.isInteger(b.valorCentavos)) continue;
    const alvo = (saida[b.uid] ||= { totalCentavos: 0, itens: [] });
    alvo.totalCentavos += b.valorCentavos;
    alvo.itens.push(b);
  }
  return saida;
}

/* ------------------------------------------------------------------ */
/* Permissões e ações manuais                                          */
/* ------------------------------------------------------------------ */

export function podeVerSubfundo(papel) {
  return PAPEIS_SUBFUNDO.includes(papel);
}

/** Só o Presidente define os percentuais (eles mudam o bônus do próprio Administrador). */
export function podeEditarPercentuais(papel) {
  return papel === "presidente";
}

/**
 * Ações que quem está logado pode fazer num bônus. O Administrador não mexe no próprio registro.
 * @param {object} registro bônus gravado
 * @param {string} papel papel efetivo de quem está logado
 * @param {string} uidLogado
 */
export function acoesPermitidas(registro, papel, uidLogado) {
  if (!registro || !podeVerSubfundo(papel)) return [];
  if (papel === "admin" && registro.uid === uidLogado) return [];
  switch (registro.status) {
    case "previsto": return ["confirmar", "corrigir", "cancelar"];
    case "confirmado": return ["pagar", "corrigir", "cancelar"];
    case "pago": return ["desfazer_pagamento"];
    // Cancelamento automático (punição ou desligamento) volta sozinho na sincronização se o
    // direito voltar; reabrir à mão daria bônus a quem perdeu. Só o manual pode ser reaberto.
    case "cancelado": return registro.cancelamento === "manual" ? ["reabrir"] : [];
    default: return [];
  }
}

/**
 * Próxima versão de um bônus depois de uma ação manual (sem versão nem autoria, que o serviço põe).
 * @param {object} registro bônus gravado
 * @param {string} acao uma de ACOES_BONUS
 * @param {{justificativa?:string, valorCentavos?:number, calculado?:object|null}} opcoes
 *   `valorCentavos`: novo valor em "corrigir"; `calculado`: valor atual do cálculo, usado em "reabrir"
 * @returns {{ok:true, dados:object}|{ok:false, erro:string}}
 */
export function aplicarAcaoBonus(registro, acao, { justificativa = "", valorCentavos, calculado = null } = {}) {
  const texto = String(justificativa || "").trim();
  if (!ACOES_BONUS.includes(acao)) return { ok: false, erro: "Ação desconhecida." };
  if (EXIGE_JUSTIFICATIVA.has(acao) && texto.length < JUSTIFICATIVA_MINIMA) {
    return { ok: false, erro: `Escreva uma justificativa com pelo menos ${JUSTIFICATIVA_MINIMA} caracteres.` };
  }
  if (texto.length > JUSTIFICATIVA_MAXIMA) return { ok: false, erro: `A justificativa pode ter até ${JUSTIFICATIVA_MAXIMA} caracteres.` };
  const de = (lista) => lista.includes(registro.status);
  const base = { ...escolher(registro, CAMPOS_BONUS), ajusteManual: registro.ajusteManual === true, justificativa: texto, acao };
  switch (acao) {
    case "confirmar":
      return de(["previsto"]) ? { ok: true, dados: { ...base, status: "confirmado" } } : { ok: false, erro: "Só um bônus previsto pode ser confirmado." };
    case "pagar":
      return de(["confirmado"]) ? { ok: true, dados: { ...base, status: "pago" } } : { ok: false, erro: "Só um bônus confirmado pode ser marcado como pago." };
    case "desfazer_pagamento":
      return de(["pago"]) ? { ok: true, dados: { ...base, status: "confirmado" } } : { ok: false, erro: "Só um bônus pago pode voltar a confirmado." };
    case "cancelar":
      return de(["previsto", "confirmado"]) ? { ok: true, dados: { ...base, status: "cancelado", cancelamento: "manual" } } : { ok: false, erro: "Este bônus não pode ser cancelado." };
    case "reabrir": {
      if (!de(["cancelado"])) return { ok: false, erro: "Só um bônus cancelado pode ser reaberto." };
      const valores = calculado ? escolher(calculado, ["conceito", "baseCentavos", "percentual", "valorCentavos"]) : {};
      return { ok: true, dados: { ...base, ...valores, status: "previsto", cancelamento: null, ajusteManual: false } };
    }
    case "corrigir": {
      if (!de(["previsto", "confirmado"])) return { ok: false, erro: "Só um bônus previsto ou confirmado pode ser corrigido." };
      if (!Number.isInteger(valorCentavos) || valorCentavos < 0) return { ok: false, erro: "Informe um valor válido, de zero para cima." };
      if (valorCentavos === registro.valorCentavos) return { ok: false, erro: "O valor informado é igual ao atual." };
      return { ok: true, dados: { ...base, valorCentavos, ajusteManual: true } };
    }
    default:
      return { ok: false, erro: "Ação desconhecida." };
  }
}

/** "1.234,56" ou "1234.56" → centavos inteiros; null se não for um valor em reais válido. */
export function lerValorEmReais(texto) {
  const limpo = String(texto ?? "").trim().replace(/^R\$\s*/i, "");
  if (!limpo) return null;
  const normalizado = limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo;
  if (!/^\d+(\.\d{1,2})?$/.test(normalizado)) return null;
  return Math.round(Number(normalizado) * 100);
}
