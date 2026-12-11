# Acessibilidade (Fase 7)

Padrão: WCAG 2.2 AA, ABNT NBR 17225 e eMAG. Detalhes da metodologia em [docs/qualidade/ACESSIBILIDADE.md](../qualidade/ACESSIBILIDADE.md).

## Resultado em 11/12/2026

- **axe-core:** 43 estados auditados (páginas, modais, painéis, erros de formulário, celular e desktop), **0 violações**.
- **Lighthouse, acessibilidade:** 100 em todas as páginas medidas.
- **Verificações de teclado e foco** da suíte: todas passaram.

## O que foi corrigido

| Problema | Correção |
|---|---|
| A auditoria parava em Contratos: o seletor `#tab-btn-dados` não existia mais, porque as abas viraram um painel com seções. As páginas seguintes ficaram sem verificação. | Teste atualizado para a navegação por seções. A suíte volta a cobrir tudo. |
| Avaliação (visão do Presidente): abas com `aria-pressed` junto de `role="tab"` (atributo não permitido) e `<ol role="tabpanel">`, que deixava os itens da lista órfãos. | `aria-pressed` saiu das abas. O `tabpanel` virou um `div` em volta da lista. As abas ganharam o padrão WAI-ARIA completo: `aria-controls`, um só `tabindex="0"`, setas, Home e End. |
| Rótulos dos botões de confirmação entravam no HTML sem escape. | `escaparHTML` nos rótulos. |
| O teste de ordenação do diretório clicava por coordenada, e o cabeçalho fixo cobria o botão. | O teste clica no próprio elemento. O site já compensava o foco com `scroll-padding-top`. |

## Aviso informativo que continua

O Lighthouse aponta `label-content-name-mismatch` em dois links do cabeçalho logado:
- o logo, com `aria-label` "Shinatal, ir para o meu painel";
- o atalho do perfil, com "Meu perfil".

O nome acessível de cada um começa pelo texto visível, então a regra 2.5.3 é atendida. O aviso não reduz a nota (100). Ainda assim, vale alinhar os textos na próxima revisão do cabeçalho.
