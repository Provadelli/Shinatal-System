// Tabela oficial da Avaliação de desempenho (novo esquema, 09/12/2026): cada avaliado tem um
// GESTOR (internamente "fixo"), que preenche o formulário de Liderança quando o avaliado é líder
// e o de Liderado nos demais casos. Além dele, o avaliado escolhe um colega e faz a autoavaliação.
//
// A tabela é por nome, como foi definida pela direção. backend/scripts/avaliadores-fixos.mjs
// resolve cada nome para o uid do cadastro (usuarios/{uid}) e grava o resultado em
// configuracoes/avaliadoresFixos ({ pares, modelos }), que as regras do Firestore usam para
// conferir o gestor e o formulário de cada ciclo.
// Para mudar a tabela: edite aqui, rode o script em --simular, confira e rode em --aplicar.
//
// `emailAvaliado` e `emailAvaliador` são opcionais: preencha só se um nome for ambíguo (duas
// pessoas com o mesmo nome), por exemplo { avaliado: "Ana Julia", emailAvaliado: "...", ... }.
export const TABELA_AVALIADORES_FIXOS = [
  { avaliado: "Dayane", avaliador: "Eduardo", lider: true },
  { avaliado: "Marcelo", avaliador: "Eduardo", lider: true },
  { avaliado: "Erickson", avaliador: "Eduardo", lider: true },
  { avaliado: "Guido", avaliador: "Eduardo", lider: true },
  { avaliado: "Nathalia", avaliador: "Eduardo" },
  { avaliado: "Juliana", avaliador: "Eduardo" },
  { avaliado: "Pedro", avaliador: "Eduardo" },
  { avaliado: "Danilo", avaliador: "Dayane" },
  { avaliado: "Ana Julia", avaliador: "Dayane" },
  { avaliado: "Kleber", avaliador: "Erickson" },
  { avaliado: "David", avaliador: "Marcelo" },
  { avaliado: "Maria Eduarda", avaliador: "Marcelo" }
];

/** Minúsculas, sem acento e com espaços simples: "Ana Júlia " → "ana julia". */
export function normalizarNome(nome) {
  return String(nome || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Pessoas cujo nome começa pelas palavras de `nome` ("Pedro Lucas" casa com "Pedro Lucas
 * Souza", mas não com "Pedro Henrique"). Só cadastros ativos.
 */
export function candidatosPorNome(nome, usuarios) {
  const alvo = normalizarNome(nome).split(" ");
  return usuarios.filter((u) => {
    if ((u.status || "ativo") !== "ativo" || u.motivoPerdaIntegral) return false;
    const partes = normalizarNome(u.nome).split(" ");
    return alvo.every((p, i) => partes[i] === p);
  });
}

/**
 * Resolve a tabela para `{ pares: { uidAvaliado: uidGestor }, modelos: { uidAvaliado: "lideranca"|"liderado" } }`. Nunca adivinha:
 * - nome com mais de um cadastro, e-mail errado ou linha inválida → `erros` (o script não grava);
 * - nome ainda sem cadastro ativo (pessoa sem conta ou com cadastro pendente) → `semCadastro`:
 *   a linha fica de fora e a pessoa entra quando o script for rodado de novo depois do cadastro.
 * @param {{avaliado:string, avaliador:string, lider?:boolean, emailAvaliado?:string, emailAvaliador?:string}[]} tabela
 * @param {{uid:string, nome:string, email?:string, role?:string, status?:string}[]} usuarios
 */
export function resolverTabela(tabela, usuarios) {
  const erros = [];
  const semCadastro = [];
  const linhas = [];
  const resolver = (nome, email) => {
    if (email) {
      const porEmail = usuarios.filter((u) => normalizarNome(u.email) === normalizarNome(email));
      return porEmail.length === 1 ? porEmail[0] : (erros.push(`"${nome}": e-mail informado não encontrado`), null);
    }
    const lista = candidatosPorNome(nome, usuarios);
    if (lista.length === 1) return lista[0];
    if (lista.length === 0) semCadastro.push(nome);
    else erros.push(`"${nome}": ${lista.length} cadastros (${lista.map((u) => u.nome).join(", ")}) — informe o e-mail na tabela`);
    return null;
  };

  const pares = {};
  const modelos = {};
  for (const linha of tabela) {
    const avaliado = resolver(linha.avaliado, linha.emailAvaliado);
    const avaliador = resolver(linha.avaliador, linha.emailAvaliador);
    if (!avaliado || !avaliador) continue;
    if (avaliado.uid === avaliador.uid) { erros.push(`"${linha.avaliado}" não pode avaliar a si mesmo`); continue; }
    if (avaliado.role === "presidente") { erros.push(`"${linha.avaliado}" é o Presidente e não é avaliado`); continue; }
    if (pares[avaliado.uid]) { erros.push(`"${linha.avaliado}" aparece duas vezes na tabela`); continue; }
    pares[avaliado.uid] = avaliador.uid;
    modelos[avaliado.uid] = linha.lider ? "lideranca" : "liderado";
    linhas.push({ avaliado: avaliado.nome, avaliador: avaliador.nome, papelAvaliador: avaliador.role || "colaborador", modelo: modelos[avaliado.uid] });
  }
  return { pares, modelos, linhas, erros, semCadastro: [...new Set(semCadastro)] };
}
