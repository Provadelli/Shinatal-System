// Shinatal — os quatro formulários da Avaliação de desempenho (novo esquema, 12/2026).
//
// Cada formulário tem 6 perguntas. As de nota usam a escala de 0 a 5 com as carinhas; a 6ª da
// Autoavaliação e a 6ª do Colega são de texto e não entram na média. O texto abaixo é o padrão:
// Presidente e Admin editam cada pergunta na tela (configuracoes/avaliacaoDesempenho.modelos),
// e cada avaliação enviada guarda o texto que a pessoa viu.
//
// A forma (6 perguntas, quantas são de nota) é conferida também em backend/firestore.rules
// (modelosValidos, notasDoPapel): qualquer mudança aqui precisa ser repetida lá.

/** Quem avalia, no ciclo de cada pessoa. Os nomes internos `fixo` e `escolhido` vêm do esquema anterior. */
export const PAPEIS = ["fixo", "escolhido", "auto"];

export const ROTULOS_PAPEL = { fixo: "Gestor", escolhido: "Colega escolhido", auto: "Autoavaliação" };

export const MODELOS = ["lideranca", "liderado", "auto", "colega"];

export const ROTULOS_MODELO = {
  lideranca: "Liderança",
  liderado: "Liderado",
  auto: "Autoavaliação",
  colega: "Colega"
};

export const DESCRICAO_MODELO = {
  lideranca: "O gestor avalia um líder",
  liderado: "O gestor avalia alguém da equipe",
  auto: "Cada pessoa avalia a si mesma",
  colega: "O colega escolhido avalia quem o escolheu"
};

export const TOTAL_PERGUNTAS = 6;

/** Quantas das 6 perguntas são de nota (as primeiras); as demais são de texto. */
export const NOTAS_POR_MODELO = { lideranca: 6, liderado: 6, auto: 5, colega: 5 };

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
  auto: [
    "Como você avalia seu comprometimento e responsabilidade no cumprimento das suas atividades profissionais?",
    "Você considera que consegue organizar suas demandas e cumprir prazos de maneira eficiente?",
    "Como você avalia seu conhecimento e desempenho nas atividades relacionadas à sua função?",
    "Você demonstra iniciativa e autonomia para resolver situações e propor melhorias no ambiente de trabalho?",
    "Como você avalia sua comunicação, relacionamento interpessoal e colaboração com os colegas e gestores?",
    "Quais habilidades você considera que precisa desenvolver ou melhorar para alcançar melhores resultados profissionais?"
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

/** O formulário que cada papel preenche no ciclo (o do gestor depende de o avaliado ser líder). */
export function modeloDoPapel(papel, ciclo) {
  if (papel === "auto") return "auto";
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
