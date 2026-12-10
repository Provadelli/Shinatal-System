// Shinatal — os três formulários da Avaliação de desempenho (esquema de 12/2026, revisado em
// 10/12/2026: a autoavaliação deixou de ter perguntas próprias e passou a usar as mesmas 6
// perguntas do formulário do gestor — Liderança ou Liderado, conforme a pessoa avaliada —, para dar
// um comparativo direto entre a visão do gestor e a da própria pessoa).
//
// Cada formulário tem 6 perguntas. As de nota usam a escala de 0 a 5 com as carinhas; a 6ª do
// Colega é de texto e não entra na média (Liderança e Liderado são só notas). O texto abaixo é o
// padrão: Presidente e Admin editam cada pergunta na tela (configuracoes/avaliacaoDesempenho.modelos),
// e cada avaliação enviada guarda o texto que a pessoa viu.
//
// A forma (6 perguntas, quantas são de nota) é conferida também em backend/firestore.rules
// (modelosValidos, notasDoPapel): qualquer mudança aqui precisa ser repetida lá.

/** Quem avalia, no ciclo de cada pessoa. Os nomes internos `fixo` e `escolhido` vêm do esquema anterior. */
export const PAPEIS = ["fixo", "escolhido", "auto"];

export const ROTULOS_PAPEL = { fixo: "Gestor", escolhido: "Colega escolhido", auto: "Autoavaliação" };

/** Formulários configuráveis. A autoavaliação não tem formulário próprio: usa o de "lideranca" ou
 *  "liderado", conforme modeloDoPapel() abaixo. */
export const MODELOS = ["lideranca", "liderado", "colega"];

export const ROTULOS_MODELO = {
  lideranca: "Liderança",
  liderado: "Liderado",
  colega: "Colega"
};

export const DESCRICAO_MODELO = {
  lideranca: "O gestor avalia um líder; a mesma avaliação é a autoavaliação de quem é líder",
  liderado: "O gestor avalia alguém da equipe; a mesma avaliação é a autoavaliação de quem não é líder",
  colega: "O colega escolhido avalia quem o escolheu"
};

export const TOTAL_PERGUNTAS = 6;

/** Quantas das 6 perguntas são de nota (as primeiras); as demais são de texto. */
export const NOTAS_POR_MODELO = { lideranca: 6, liderado: 6, colega: 5 };

/** A resposta escrita (parecer do gestor ou 6ª pergunta) só não pode ficar vazia; sem mínimo de caracteres. */
export const TEXTO_MINIMO = 1;
export const TEXTO_MAXIMO = 2000;
export const PERGUNTA_MAXIMA = 400;

export const PERGUNTAS_PADRAO = {
  lideranca: [
    "Iniciativa e capacidade de resolução: Demonstra iniciativa, autonomia e capacidade de identificar e solucionar dificuldades no trabalho, buscando alternativas sem depender constantemente de orientações superiores?",
    "Equilíbrio emocional e postura profissional: Mantém o equilíbrio emocional, a postura profissional e a clareza na tomada de decisões, mesmo diante de situações de pressão, conflitos ou desafios?",
    "Liderança e habilidade com a autoridade: Consegue orientar, delegar atividades, transmitir instruções e corrigir falhas com clareza, respeito e segurança, mantendo um bom relacionamento com a equipe?",
    "Comunicação e capacidade de persuasão: Apresenta facilidade de comunicação, sabe expor suas ideias com objetividade e consegue influenciar positivamente a equipe na busca pelos objetivos da empresa?",
    "Qualidade e preparo técnico: Demonstra domínio dos conhecimentos necessários para exercer suas funções, executando suas atividades com qualidade, eficiência e atenção aos detalhes?",
    "Organização, planejamento e empenho: Planeja e organiza suas atividades de maneira eficiente, demonstra comprometimento com os resultados e busca constantemente aperfeiçoar seu desempenho e assumir novas responsabilidades?"
  ],
  liderado: [
    "Trabalho em equipe e relacionamento: Demonstra disposição para colaborar com os colegas, compartilhar informações e contribuir para o bom funcionamento da equipe?",
    "Assiduidade, pontualidade e confiabilidade: Cumpre seus horários, mantém uma frequência adequada e demonstra responsabilidade e compromisso com as obrigações do cargo?",
    "Iniciativa e empenho profissional: Demonstra iniciativa na resolução de dificuldades, busca soluções para as demandas do trabalho e apresenta interesse em aperfeiçoar seu desempenho?",
    "Produtividade e agilidade: Executa suas atividades com agilidade e eficiência, mantendo a qualidade das entregas e cumprindo os prazos estabelecidos?",
    "Organização e conhecimento técnico: Demonstra domínio dos conhecimentos necessários para exercer suas funções e organiza suas tarefas de maneira planejada e eficiente?",
    "Comunicação e atendimento ao cliente: Comunica-se de forma clara, cordial e profissional com clientes internos e externos, demonstrando capacidade de compreender solicitações e oferecer soluções adequadas?"
  ],
  colega: [
    "O colega demonstra comprometimento, responsabilidade e dedicação no desenvolvimento de suas atividades?",
    "O colega mantém uma boa organização e contribui para o andamento das atividades do setor?",
    "O colega demonstra respeito, educação e profissionalismo no relacionamento com os demais integrantes da equipe?",
    "O colega apresenta disponibilidade para colaborar, compartilhar informações e apoiar os demais quando necessário?",
    "O colega demonstra uma comunicação clara e contribui para um ambiente de trabalho positivo e produtivo?",
    "Na sua percepção, qual é o principal ponto forte desse colega e em qual aspecto ele poderia melhorar?"
  ]
};

/** O formulário que cada papel preenche no ciclo. A autoavaliação ("auto") usa o mesmo formulário
 *  do gestor ("fixo") para a mesma pessoa — Liderança ou Liderado, conforme ela é líder ou não —,
 *  para dar um comparativo direto entre as duas visões (decisão de 10/12/2026). */
export function modeloDoPapel(papel, ciclo) {
  if (papel === "escolhido") return "colega";
  return ciclo?.modeloGestor === "lideranca" ? "lideranca" : "liderado";
}

/** Perguntas em uso: as da configuração quando válidas; senão, as padrão. */
export function perguntasDoModelo(config, modelo) {
  const lista = config?.modelos?.[modelo];
  return Array.isArray(lista) && lista.length === TOTAL_PERGUNTAS && lista.every((p) => typeof p === "string" && p.trim().length >= 3)
    ? lista
    : PERGUNTAS_PADRAO[modelo];
}

/** "Título: pergunta" vira { titulo, texto }; sem dois-pontos no começo, só texto. */
export function partesDaPergunta(pergunta) {
  const m = /^([^:?]{3,70}):\s+(.+)$/.exec(String(pergunta || ""));
  return m ? { titulo: m[1], texto: m[2] } : { titulo: null, texto: String(pergunta || "") };
}

/** A pergunta de índice `i` do modelo é de texto (não entra na média)? */
export function ehPerguntaDeTexto(modelo, i) {
  return i >= NOTAS_POR_MODELO[modelo];
}
