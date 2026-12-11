# Shinatal — Diagnóstico inicial (Fase 1)

Data: 11/12/2026. Auditoria somente leitura: nenhum arquivo do sistema foi alterado e nenhum dado real foi tocado. Medições feitas na demo local (emuladores do Firebase, dados fictícios).

Severidade: **P0** crítico (segurança, perda ou corrupção de dados) · **P1** alto (falha funcional, autorização, instabilidade) · **P2** médio (desempenho, responsividade, acessibilidade, experiência) · **P3** baixo (refinamentos).

## Resumo

| Severidade | Quantidade | Destaques |
|---|---|---|
| P0 | 0 | Nenhuma falha crítica encontrada. |
| P1 | 8 | Exclusão de colaborador não atômica; trilha de auditoria apagável e opcional; fundo e cotas sem histórico; painel mostra regra de bônus revogada; desconto das faltas em cascata (decisão da direção); auditoria de acessibilidade quebrada; erros de ARIA na Avaliação. |
| P2 | 17 | CLS e LCP no celular, CSS pesado e breakpoints espalhados, erros engolidos, módulos grandes, documentação desatualizada. |
| P3 | 14 | Duplicações, tokens pouco usados, variantes de botão, aviso de compilação das regras. |

**O que já está bem feito e não será refeito:**
- Nenhum segredo versionado.
- `npm audit` com 0 vulnerabilidades (raiz e testes).
- TypeScript da home sem erros.
- CSP restrita, sem `unsafe-inline` em scripts, e HSTS.
- Regras do Firestore com esquema fechado (`hasOnly`) e offboarding como controle de acesso.
- Cálculo principal em centavos inteiros, com fonte única de verdade (`calculo-shinatal.js`) consumida pelo fundo, pelo subfundo e pelos scripts.
- Datas sem problema de fuso.
- Movimento reduzido coberto globalmente, com botão "Pausar animações".
- Testes atuais passando: 126 de cálculo e 302 de regras.

## Achados

### Segurança e integridade dos dados

| ID | Sev. | Achado | Evidência | Correção proposta |
|---|---|---|---|---|
| S1 | P1 | A trilha de auditoria pode ser apagada por Admin e Presidente, e gravar o log é opcional (depende do cliente). | `backend/firestore.rules:747-769` | Proibir o `delete` de `logs` (ou só depois de N meses). Nas escritas sensíveis, exigir na mesma transação o log correspondente via `existsAfter()`. |
| S2 | P1 | Fundo e cotas são gravados pelo cliente, sem histórico. DP, RH e Admin podem gravar um saldo plausível porém falso, e também apagar cotas. | `firestore.rules:651-712` | Subcoleção `versoes`, como já existe no subfundo. `delete` de cotas só para Admin e Presidente. |
| S3 | P1 | Excluir um colaborador não é atômico: o histórico é apagado antes do perfil, em chamadas separadas. Ciclos, respostas e devolutivas da avaliação não são apagados, o que deixa a exclusão da LGPD incompleta. | `frontend/js/gestao.js:716-724` | Lotes de escrita, com o perfil por último. Incluir as três coleções da avaliação. |
| S4 | P2 | DP e RH apagam `avaliacoes` de terceiros sem exigir log. | `firestore.rules:557` | Exigir o log via `existsAfter`, ou restringir a Admin e Presidente (decisão). |
| S5 | P2 | Os rótulos dos botões de confirmação entram sem escape no HTML. Não é explorável hoje. | `frontend/js/ui-utils.js:224-225` | Passar por `escaparHTML`. |
| S6 | P2 | A CSP permite `style-src 'unsafe-inline'`. | `vercel.json:33` | Avaliar junto com a limpeza do CSS (G6). |
| S7 | P2 | Cabeçalhos HTTP duplicados em `firebase.json` e `vercel.json`, que podem divergir. | `firebase.json:38-90` | Confirmar a hospedagem de produção e marcar a outra como legado. |
| S8 | P2 | Não há evidência de backup agendado do Firestore (export gerenciado ou PITR). | repositório | Conferir no console do Firebase e documentar a recuperação. |
| S9 | P3 | Pessoas desligadas ainda leem dados agregados (fundo, estatísticas, diretório). | `firestore.rules:710, 730, 791, 967` | Exigir `estaAtivo()`, por minimização (LGPD). |
| S10 | P3 | Aviso de compilação nas regras: o ternário mistura string e null. | `firestore.rules:922-927` | Devolver `''` e ajustar quem compara. |
| S11 | P3 | Falta uma política de retenção (logs, avaliações). | `docs/LGPD` | Documentar prazos. |

### Regras de negócio e cálculo

| ID | Sev. | Achado | Evidência | Correção proposta |
|---|---|---|---|---|
| C1 | P1 | O painel do colaborador mostra a regra revogada: "Excelente, +2% da cota" e "o bônus não vale por causa de punição". | `frontend/js/dashboard.js:138-151`; `calculo-shinatal.js:831` | Ler o percentual de `configuracoes/bonusSubfundo`, sem citar punição, e deixar `TABELA_AVALIACAO.excelente = 0`. |
| C2 | P1 (**decisão da direção**) | Faltas descontam em cascata, sobre o que sobrou depois dos outros redutores, e não sobre a cota base. Exemplo: base de R$ 1.000, verbal de 5% e 3 faltas: hoje o desconto é R$ 145; sobre a base seria R$ 150. O regulamento ("cota ÷ 30 × faltas") é ambíguo. | `calculo-shinatal.js:880, 925-927`; `regulamento.html:143` | A direção escolhe a regra. Depois, fixar em teste e deixar o texto do regulamento explícito. Nada será mudado sem essa decisão. |
| C3 | P2 | O regulamento diz que o bônus de boa conduta é "+3% sobre a cota **final**"; o código usa a cota base. Hoje dão o mesmo valor. | `regulamento.html:158`; `subfundo-calculo.js:147-149` | Ajustar o texto para "cota base". |
| C4 | P2 | `calcularBonusExcelencia` devolve 0.03 fixo, enquanto o valor pago vem de um percentual configurável. | `calculo-shinatal.js:846`; `subfundo-calculo.js:31,151` | Trocar por `elegivelBonusConduta()`, que devolve verdadeiro ou falso. |
| C5 | P2 | As faltas ficam fora do limite de "dois redutores", e o regulamento não diz isso. | `calculo-shinatal.js:921`; `regulamento.html:188` | Explicitar no regulamento. |
| C6 | P3 | Crédito de R$ 150 escrito direto no código, em vez de usar a constante. | `gestao.js:819` | Importar `CREDITO_POR_CONTRATO`. |
| C7 | P3 | Três funções de arredondamento. A dos scripts arredonda 1,005 para 1, e o motor para 1,01. | `backend/scripts/lib/recalculo.mjs:9`, `planilha.mjs:19` | Usar `arredondarCentavos` do motor. |
| C8 | P2 | Faltam testes de regressão: faltas com redutor, três redutores, advertências entre anos, 3ª suspensão, teto dos atrasos, faltas justificadas e mais de 30, avaliação sem `validadoRH`, elegibilidade de boa conduta, texto do painel, arredondamento. | `backend/tests/calculo` | Escrever os 10 testes listados em `REGRAS_DE_NEGOCIO.md`. |

### Código e arquitetura

| ID | Sev. | Achado | Evidência | Correção proposta |
|---|---|---|---|---|
| A1 | P2 | A exportação de dados da LGPD omite seções que falharam, sem avisar. | `frontend/js/perfil.js:164-170` | Registrar as falhas no JSON e avisar com toast. |
| A2 | P2 | Uma falha de leitura aparece como "avaliação ainda não enviada". | `frontend/js/avaliacao-service.js:177` | Distinguir erro de documento inexistente. |
| A3 | P2 | Módulos grandes que misturam dados, renderização e eventos: `contratos.js` 1588 linhas, `calculo-shinatal.js` 1196, `paginas/avaliacao.js` 1157, `gestao.js` 1000. | — | Extrair serviços de dados aos poucos (sem refatoração em massa). |
| A4 | P2 | O README fala em "resposta ao Presidente" e em "ok final das avaliações", que não existem mais. Diz "79 testes", contra 126 hoje. Não explica que as regras são publicadas à parte. | `README.md:71, 151, 179` | Revisão completa do README (Fase 11). |
| A5 | P2 | `docs/ARQUITETURA.md` não cobre a Avaliação nem o Subfundo. | — | Acrescentar coleções e fluxos. |
| A6 | P3 | `abrirModal`/`fecharModal` em 3 páginas; `carregarRegistrosDoColaborador` e `buscarPorUid` copiados em 2 páginas; `registrarLog` reimplementado em `gestao.js`. | `contratos.js:1563`, `gestao.js:666, 975`, `dashboard.js:65`, `perfil.js:69` | Mover para `ui-utils.js` e para serviços compartilhados. |
| A7 | P3 | Dois wrappers locais com o mesmo nome de `recalcularEPublicarFundo`, com comportamentos diferentes (`soSeMudou`). | `contratos.js:82`, `gestao.js:117` | Renomear e padronizar. |
| A8 | P3 | Comentário aponta um caminho errado do script de exclusão. | `gestao.js:696` | Corrigir para `backend/scripts/excluir-usuario.js`. |
| A9 | P3 | Listeners repetidos em `/avaliacao`: o cabeçalho e a página abrem os mesmos. | `cabecalho-sistema.js:81`, `paginas/avaliacao.js:89,100` | Reaproveitar o callback de pendências. |

### Interface, acessibilidade, responsividade e performance

Medições: Lighthouse local, simulação padrão.

| Página | Celular | Desktop |
|---|---|---|
| home | 84 (LCP 3,5 s) | 99 |
| login / recuperar senha | 96 | 100 |
| cadastro | 95 | 100 |
| privacidade / termos | 92 / 90 | 100 |
| painel do colaborador | 81 (CLS 0,308) | não medido |
| meu perfil | 81 (CLS 0,262) | não medido |

Acessibilidade e boas práticas: 100 nas páginas públicas. As páginas logadas depois de Contratos **não foram medidas**, porque a auditoria automática quebrou (ver U1).

| ID | Sev. | Achado | Evidência | Correção proposta |
|---|---|---|---|---|
| U1 | P1 | A auditoria automática de acessibilidade e responsividade para em Contratos (o seletor `#tab-btn-dados` não existe mais). Desde então, as páginas seguintes não são verificadas. | `backend/tests/a11y/auditar.mjs:731` | Atualizar o seletor e rodar a suíte completa. |
| U2 | P1 | axe reprova a Avaliação vista pelo Presidente: abas com `aria-pressed` e `<ol role="tabpanel">`, que deixa os itens órfãos. | `paginas/avaliacao.js` ~1085; `avaliacao.html` ~186 | Tirar `aria-pressed` das abas e envolver o `<ol>` num `div role="tabpanel"`. |
| U3 | P2 | CLS no celular: painel 0,308 e perfil 0,262 (meta 0,1). | Lighthouse | Reservar altura para skeletons e cartões assíncronos. |
| U4 | P2 | LCP da home no celular: 3,5 s (meta 2,5 s). | Lighthouse | Pôster leve e prioritário antes do vídeo; conferir o preload. |
| U5 | P2 | SEO entre 58 e 66 na demo (pode ser só o `noindex` da demo). | Lighthouse | Conferir em produção. |
| U6 | P2 | 14 breakpoints diferentes no CSS, desalinhados do Tailwind. | `frontend/css/styles.css` | Tokens de breakpoint alinhados a 640/768/1024/1280. |
| U7 | P2 | `styles.css` com 193 KB, bloqueando a renderização em todas as páginas. | — | Separar por área e remover regras mortas. |
| U8 | P2 | Responsividade em 320, 360, 375, 390, 430, 768, 1024, 1280, 1440 e 1920 px não foi medida nas páginas logadas. | — | Medir depois de U1 (Fase 6). |
| U9 | P3 | 80 cores hexadecimais literais (o dourado `#C9A048` aparece 16 vezes, apesar de existir `--shinatal-gold`), 12 raios e 57 sombras diferentes. | `styles.css` | Escalas em tokens e troca dos literais. |
| U10 | P3 | 21 variantes de botão com papéis sobrepostos. | `styles.css` | Consolidar em 4 a 5 variantes com modificadores. |
| U11 | P3 | Não existe documentação do design system. | `docs/` | Criar `docs/design/DESIGN_SYSTEM.md`. |
| U12 | P3 | 32 `!important` no CSS e 97 utilitários `!` do Tailwind. | — | Resolver na origem ao mexer em cada componente. |
| U13 | P3 | O fio aurora do aviso da Avaliação roda sem parar enquanto houver pendência. | `styles.css:3042` | Rodar uma vez só, na entrada. |

## Decisões tomadas em 11/12/2026

1. **C2:** descontos sempre sobre a cota base, sem cascata. Implementado ([REGRAS_DE_NEGOCIO.md](REGRAS_DE_NEGOCIO.md)).
2. **S1/S2:** log imutável e histórico de versões do fundo e das cotas. Implementado ([SEGURANCA_E_INTEGRIDADE.md](SEGURANCA_E_INTEGRIDADE.md)).
3. **S4:** apagar avaliação de terceiros só Admin e Presidente. Implementado.
4. **S8:** não há backup. Procedimento proposto em [SEGURANCA_E_INTEGRIDADE.md](SEGURANCA_E_INTEGRIDADE.md#backup); depende do console do Firebase.

## Decisões que dependiam de você ou da direção (texto original)

1. **C2: desconto das faltas.** Mantém a cascata (R$ 145 no exemplo) ou passa a calcular sobre a cota base (R$ 150)? Isso muda valores pagos; nada será alterado sem a decisão.
2. **S1 e S2: trilha de auditoria e histórico do fundo.** Endurecer as regras de produção (log obrigatório e não apagável; versões do fundo e das cotas). Precisa de autorização para publicar as regras.
3. **S4: quem pode apagar `avaliacoes` de terceiros.** Manter DP e RH, exigindo log, ou restringir a Admin e Presidente?
4. **S7 e S8: hospedagem e backup.** Qual hospedagem serve a produção (Vercel ou Firebase Hosting)? Existe backup agendado do Firestore? Isso só dá para conferir no console.

## Plano de correção priorizado

Cada grupo termina com testes passando e documentação atualizada. Nada é publicado sem sua autorização.

| Grupo | Conteúdo | Risco | Precisa de autorização? |
|---|---|---|---|
| **G1. Rede de proteção** | U1 (destravar a auditoria automática) e C8 (testes de regressão do cálculo, fixando o comportamento atual). | Baixo | Não |
| **G2. Correções funcionais** | C1 (painel com a regra atual), S3 (exclusão atômica e completa), A1, A2, S5, U2. | Baixo/médio | Só para publicar |
| **G3. Segurança das regras** | S1, S2, S4, S9, S10, com testes no emulador. | Médio | Sim: decisões 2 e 3 e publicação das regras |
| **G4. Regras de negócio** | C2 (após a decisão), C3, C4, C5, C6, C7 e o texto do regulamento. | Médio | Sim: decisão 1 |
| **G5. Documentação** | README completo (Fase 11), `ARQUITETURA.md` (A5), `SEGURANCA_E_INTEGRIDADE.md`, `REGRAS_DE_NEGOCIO.md`, retenção (S11), backup (S8). | Baixo | Não |
| **G6. Design system e CSS** | U11 (documentar os tokens existentes), U9, U10, U6, U12, U7 e, se viável, S6. A identidade visual é mantida; a mudança é de consistência, não de aparência. | Médio | Revisão visual sua antes de publicar |
| **G7. Performance e responsividade** | U3, U4, U5, U8, medidos antes e depois (`PERFORMANCE.md`, `RESPONSIVIDADE.md`). | Médio | Só para publicar |
| **G8. Arquitetura** | A3, A6, A7, A8, A9: extrações graduais, cobertas pelos testes de G1. | Médio | Não |
| **G9. Homologação** | Build, todas as suítes, axe, Lighthouse, `CHECKLIST_PRODUCAO.md` e `RELATORIO_FINAL_SHINATAL.md`. | — | Publicação final |

Ordem recomendada: G1 → G2 → G5 (parcial) → G3/G4 (conforme as decisões) → G6 → G7 → G8 → G9. O G1 vem primeiro porque transforma o comportamento atual em testes: qualquer mudança depois disso que altere um resultado aparece na hora.
