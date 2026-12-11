# Relatório de QA (Fase 9)

Data: 11/12/2026. Nenhum teste usou dados reais: todos rodam em emuladores do Firebase com contas e dados fictícios.

| Suíte | Comando | Resultado |
|---|---|---|
| Motor de cálculo (unitários e regressão) | `npm run test:calculo` | **136/136** |
| Regras do Firestore (segurança, permissões, concorrência de versões) | `npm --prefix backend/tests/rules test` | **311/311** |
| Acessibilidade, teclado, responsividade e Lighthouse | `cd backend/tests/a11y && npm test` | **0 violações em 43 estados**; todas as verificações de teclado passaram |
| CLS e rolagem horizontal em 10 larguras | `backend/tests/a11y/medir-cls.mjs` | CLS < 0,1 nas 5 páginas logadas; nenhuma rolagem horizontal |
| Tipos (home em React) | `npm run build` (inclui `tsc`) | sem erros |
| Dependências | `npm audit` | 0 vulnerabilidades |

## Cobertura por área

- **Cálculo:** contagem de meses, contratos, fundo, rateio, subfundo, avaliação, migração, planilha de controle e redutores. Os redutores incluem faltas sobre a base, limite de dois, advertências por ano, 3ª suspensão, teto de atrasos, faltas justificadas e limite em zero.
- **Permissões:** cada coleção, por papel (colaborador, DP, RH, Admin, Presidente), com conta desligada e e-mail não verificado. Também:
  - exclusão de colaborador com log obrigatório;
  - log imutável;
  - histórico de versões com duas publicações concorrentes;
  - virada de ano da avaliação.
- **Interface:** cadastro, login, aceite de termos, modais, painéis, filtros, busca e ordenação do diretório, navegação por teclado, foco e Esc.

## Lacunas

- **Fluxos de ponta a ponta com gravação** (lançar falta, publicar o fundo, excluir colaborador pela interface) não têm teste automatizado de interface. As regras e o cálculo de cada passo têm. O projeto usa Puppeteer (`backend/tests/a11y`), e um teste de ponta a ponta sobre a demo é o próximo passo natural.
- **Exportações** (PDF dos dados LGPD, relatórios) só são testadas manualmente.
- **Medições de TBT** do perfil e da gestão precisam ser repetidas (ver [PERFORMANCE.md](PERFORMANCE.md)).
