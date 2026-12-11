# Regras de negócio e motor de cálculo (Fase 3)

Atualizado em 11/12/2026. Fonte única: `frontend/js/calculo-shinatal.js`. Ele é consumido pelo fundo (`fundo-service.js`), pelo subfundo (`subfundo-calculo.js`), pelo painel e pelos scripts de manutenção (`backend/scripts/recalcular-regra-v2.mjs`). A home em React não calcula nada.

## Decisão da direção (11/12/2026)

**Todos os descontos incidem sobre a cota base, nunca um sobre o outro.**

Antes, as faltas descontavam sobre o que sobrava depois dos percentuais. Exemplo com cota base de R$ 1.000, advertência verbal (5%) e 3 faltas:

| | Desconto da verbal | Desconto das faltas | Total |
|---|---|---|---|
| Antes (cascata) | R$ 50 | R$ 95 (3/30 de R$ 950) | R$ 145 |
| Agora (sobre a base) | R$ 50 | R$ 100 (3/30 de R$ 1.000) | R$ 150 |

A soma dos descontos nunca passa da cota base, então a cota final fica entre zero e a base.

**Impacto nos valores:** muda a cota de quem tem faltas **e** algum outro redutor no mesmo ano. A diferença aparece na próxima publicação do fundo depois do deploy; os valores gravados hoje não mudam sozinhos.

## O que mudou

| Achado | Mudança | Onde |
|---|---|---|
| C2 | Faltas sobre a cota base, somadas aos percentuais e limitadas à base | `calculo-shinatal.js` (`apurarPunicoes`) |
| C1 | O painel não mostra mais "+2%" nem diz que a punição cancela o bônus da avaliação. Excelente e Bom aparecem como "gera bônus pago pelo subfundo, no percentual definido pelo Presidente". `TABELA_AVALIACAO.excelente` passou a 0 (o valor não era usado no cálculo). | `dashboard.js`, `calculo-shinatal.js` |
| C3 | Regulamento: bônus de boa conduta "sobre a cota base" (o código já fazia assim) | `regulamento.html`, Seção 10 |
| C5 | Regulamento: as faltas não entram no limite de dois redutores e sempre se aplicam | `regulamento.html`, Seção 16 |
| — | Textos de faltas no painel e na página de faltas dizem "cota base" | `dashboard.html`, `faltas.html` |

## Testes de regressão

Novo arquivo `backend/tests/calculo/regressao.test.mjs` (10 testes), incluído em `npm run test:calculo`:

1. faltas e redutor somam sobre a base (falharia com a regra antiga: 14,5% contra 15%)
2. três redutores: o do meio é descartado, as faltas continuam
3. só a advertência mais grave do ano conta; a do ano anterior é ignorada
4. 3ª suspensão: perda integral num único evento
5. atrasos: teto de 12%
6. faltas justificadas não descontam
7. 31 faltas zeram a cota sem deixá-la negativa
8. descontos acima de 100% param em zero
9. avaliação só conta validada pelo RH e do próprio ano
10. Excelente não aumenta a cota base

## Pendências

- **C4:** `calcularBonusExcelencia` ainda devolve 0,03 fixo como sinal de elegibilidade. O valor pago vem do percentual configurado, então não há erro de valor; trocar por um verdadeiro/falso fica para a limpeza de arquitetura (G8).
- **C6:** o crédito de R$ 150 em `gestao.js` deve importar `CREDITO_POR_CONTRATO`.
- **C7:** os scripts de manutenção têm um arredondamento próprio que difere do motor em casos como 1,005. Os scripts devem usar `arredondarCentavos`.
