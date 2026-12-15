<div align="center">

<img src="frontend/assets/logoshinatal-cropped.webp" alt="Shinatal" width="220" />

### O programa de premiação de fim de ano da Shine Rio

Portal onde cada colaborador acompanha o Fundo Shinatal e a própria cota, e onde a gestão registra contratos, faltas, advertências e avaliações com regras auditáveis.

[![Produção](https://img.shields.io/badge/produção-shinatal.shinerio.com-8B1E2D?style=flat-square)](https://shinatal.shinerio.com)
![Vercel](https://img.shields.io/badge/deploy-Vercel-000000?style=flat-square&logo=vercel)
![Firebase](https://img.shields.io/badge/Firebase-Auth%20%2B%20Firestore-FFCA28?style=flat-square&logo=firebase&logoColor=black)
![React](https://img.shields.io/badge/React-TypeScript-3178C6?style=flat-square&logo=react&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![WCAG](https://img.shields.io/badge/WCAG-2.2%20AA-2E7D32?style=flat-square)
![Testes do cálculo](https://img.shields.io/badge/testes%20do%20cálculo-138%20passando-2E7D32?style=flat-square)
![Testes das regras](https://img.shields.io/badge/testes%20das%20regras-312%20passando-2E7D32?style=flat-square)
![Uso interno](https://img.shields.io/badge/licença-uso%20interno-555555?style=flat-square)

[Produção](https://shinatal.shinerio.com) · [Arquitetura](docs/ARQUITETURA.md) · [Regulamento](docs/regras/Regulamento_Interno_Shinatal.pdf) · [Regras de cálculo](docs/regras/Regras_de_Calculo_Shinatal.pdf) · [Setup](docs/guias/SETUP.md) · [Documentação](docs/README.md)

<br/>

<img src="docs/imagens/home.webp" alt="Página inicial do Shinatal: foto aérea do Rio de Janeiro com a mensagem de boas-vindas e os botões de login e cadastro" width="860" />

</div>

---

## Sumário

- [Visão geral](#visão-geral)
- [Como a cota é calculada](#como-a-cota-é-calculada)
- [Funcionalidades](#funcionalidades)
- [Telas do portal](#telas-do-portal)
- [Papéis de usuário](#papéis-de-usuário)
- [Arquitetura em 1 minuto](#arquitetura-em-1-minuto)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Stack](#stack)
- [Começando](#começando)
- [Scripts](#scripts)
- [Publicação](#publicação)
- [Qualidade](#qualidade)
- [Segurança](#segurança)
- [Autor](#autor)
- [Documentação](#documentação)

---

## Visão geral

Todo contrato que a Shine Rio fecha com uma empresa cliente alimenta o Fundo Shinatal: cada funcionário alocado gera um crédito anual, lançado na ativação. No fim do exercício, o fundo é dividido entre os colaboradores elegíveis, na proporção do tempo trabalhado e da jornada de cada um. Faltas, atrasos, advertências e a avaliação de desempenho reduzem a cota, e o que sai dela abastece o subfundo, que paga os bônus. As regras completas estão no [Regulamento Interno](docs/regras/Regulamento_Interno_Shinatal.pdf).

```mermaid
flowchart LR
  contrato["Contrato com<br/>empresa cliente"] --> funcionario["Crédito por<br/>funcionário alocado"]
  funcionario --> fundo[("Fundo Shinatal<br/>do exercício")]
  saida["Saídas e encerramentos<br/>(régua de meses)"] -. "estornos" .-> fundo
  fundo --> cota["Cota base de cada colaborador<br/>tempo × jornada"]
  cota --> descontos["Descontos sobre a cota base:<br/>faltas, atrasos, advertências, avaliação"]
  descontos --> final["Cota final"]
  descontos -- "o que foi descontado" --> subfundo[("Subfundo<br/>dos bônus")]
  subfundo --> bonus["Bônus de boa conduta<br/>e de avaliação"]
  final --> premio(["Premiação de Natal"])
  bonus --> premio
```

Todo valor é recalculado a partir das datas. Nada em reais fica gravado por contrato, então a tela, o banco e os relatórios mostram sempre o mesmo número.

## Como a cota é calculada

O motor de cálculo (`frontend/js/calculo-shinatal.js`) segue o regulamento seção por seção, e cada função cita a seção que implementa. Trabalha com centavos inteiros na divisão, para que a soma das cotas feche exatamente com o saldo do fundo.

1. **Cota base.** O saldo do fundo é dividido entre os elegíveis, proporcionalmente aos avos trabalhados e à jornada contratual.
2. **Descontos.** Faltas injustificadas, pontos de atraso, advertências e suspensões, e avaliação Regular ou Insatisfatória. Todos incidem sobre a cota base e são somados, nunca aplicados um sobre o outro. Entre os percentuais entram no máximo dois (o maior e o menor); o desconto das faltas fica fora desse limite.
3. **Subfundo.** O valor descontado não volta para os colegas. Vai para o subfundo, que paga os bônus. Quando o saldo não cobre os bônus, a empresa completa a diferença; a sobra fica para o exercício seguinte.
4. **Bônus.** Boa conduta (ano sem ocorrências) e avaliação Excelente ou Bom, nos percentuais que o Presidente define. O colaborador vê no painel só o bônus confirmado ou pago.
5. **Fechamento.** Descontos e bônus valem até a data do fechamento geral, definida pela diretoria. Nenhum lançamento do subfundo é apagado: o cancelamento é sempre uma nova entrada.

### Exemplo ilustrativo

> Todos os valores e percentuais desta tabela são **fictícios**, inventados só para mostrar a mecânica. Não correspondem ao fundo, às cotas nem às regras reais do programa, que ficam no regulamento.

Suponha um fundo de R$ 10.000,00 dividido entre 4 colaboradores com o mesmo tempo e a mesma jornada, um desconto de 10% para quem tem uma ocorrência e um bônus de 4% de boa conduta, também fictícios. Todos os percentuais incidem sobre a cota base.

| Colaborador | Cota base | Desconto | Cota final | Bônus | Total |
|---|---|---|---|---|---|
| A, sem ocorrências | R$ 2.500,00 | R$ 0,00 | R$ 2.500,00 | R$ 100,00 | R$ 2.600,00 |
| B, com uma ocorrência | R$ 2.500,00 | R$ 250,00 | R$ 2.250,00 | R$ 0,00 | R$ 2.250,00 |
| C, sem ocorrências | R$ 2.500,00 | R$ 0,00 | R$ 2.500,00 | R$ 100,00 | R$ 2.600,00 |
| D, sem ocorrências | R$ 2.500,00 | R$ 0,00 | R$ 2.500,00 | R$ 100,00 | R$ 2.600,00 |
| Soma | R$ 10.000,00 | R$ 250,00 | R$ 9.750,00 | R$ 300,00 | R$ 10.050,00 |

Os R$ 250,00 descontados de B vão para o subfundo, que tem de pagar R$ 300,00 em bônus. A empresa completa os R$ 50,00 que faltam. B perde o direito ao bônus de boa conduta por ter tido uma ocorrência.

## Funcionalidades

<table>
<tr>
<td width="50%" valign="top">

**Para o colaborador**

- Painel com o Fundo Shinatal do ano e a cota estimada, somada aos bônus já confirmados
- Simulador do impacto de faltas, atrasos e advertências
- Perfil com histórico, cota com bônus e download dos próprios dados (LGPD)
- Avaliação de desempenho com três avaliadores (gestor fixo, colega escolhido e autoavaliação), nota fechada automaticamente e devolutiva ao gestor
- Regulamento sempre à mão

</td>
<td width="50%" valign="top">

**Para a gestão**

- Contratos empresariais com CNPJ validado na Receita
- Entradas, saídas e pausas por funcionário, com a régua de meses v2
- Visão global por semestre, igual à planilha de controle
- Lançamento de faltas, atrasos e advertências
- Subfundo dos bônus, com confirmação e pagamento de cada bônus e histórico de versões
- Fila de aprovação do Presidente e log de atividade que ninguém apaga
- Cota com bônus e total de cada pessoa (Admin e Presidente)
- Relatório em PDF timbrado para a contabilidade (Admin e Presidente), com fundo, subfundo, descontos e bônus de cada colaborador explicados

</td>
</tr>
</table>

## Telas do portal

| Página | Para quem | O que faz |
|---|---|---|
| `/` | Público | Página inicial em React, com o fundo do ano e como o programa funciona |
| `/login`, `/cadastro`, `/recuperar-senha` | Público | Acesso. O cadastro passa pelo Turnstile e valida o e-mail |
| `/dashboard` | Colaborador | Painel com a cota estimada, o desempenho e o simulador |
| `/faltas`, `/advertencias` | Colaborador | Histórico das próprias ocorrências |
| `/gestao` | DP, RH, Admin, Presidente | Painel de gestão, diretório de colaboradores e lançamentos |
| `/contratos` | Admin, Presidente | Contratos empresariais, funcionários alocados e régua de meses |
| `/subfundo` | Admin, Presidente | Recolhimento, bônus a pagar e ações de cada bônus |
| `/atividade` | Admin, Presidente | Log de ações, somente leitura |
| `/solicitacoes` | Presidente | Fila de aprovação dos pedidos dos demais gestores |
| `/avaliacao` | Todos | Avaliação de desempenho e devolutiva |
| `/perfil` | Todos | Dados, histórico e cota com bônus |
| `/regulamento` | Todos | Resumo das regras do programa |

## Papéis de usuário

| Papel | Acesso |
|---|---|
| Presidente | Acesso total. Único que grava contratos direto, aprova as solicitações dos demais gestores, define os percentuais de bônus e edita as perguntas e o ciclo da avaliação. Não participa da divisão do fundo. |
| Admin | Gestão completa; contratos passam pela aprovação do Presidente. Edita as perguntas da avaliação, abre ou fecha o ciclo, exclui colaborador, vê o subfundo e baixa o PDF da contabilidade. Lê o log de atividade. |
| DP | Lança falta, atraso e advertência. Vê a gestão sem as colunas de bônus. |
| RH | Ativa e encerra contrato (vai para aprovação). Vê a gestão sem as colunas de bônus. |
| Colaborador | Vê o próprio perfil, a cota estimada com os bônus confirmados, o fundo, os contratos e o simulador. |

## Arquitetura em 1 minuto

Sem servidor próprio: o navegador fala direto com o Firebase, protegido por regras de segurança, App Check e um Worker da Cloudflare no cadastro. Todos os números saem de um único motor de cálculo puro, compartilhado pelas telas, pelos scripts e pelos testes.

```mermaid
flowchart LR
  user(["Usuários"]) --> site["Portal<br/>Vercel"]
  site --> auth["Firebase Auth"]
  site --> fs[("Firestore<br/>+ Rules")]
  site -. "App Check" .-> fs
  site -- "cadastro" --> worker["Cloudflare Worker<br/>Turnstile"]
  worker --> auth
  motor["Motor de cálculo<br/>calculo-shinatal.js"] --- site
  scripts["Scripts Admin SDK<br/>simular, aplicar, reverter"] --> fs
  motor --- scripts
```

A arquitetura completa, com o modelo de dados, os fluxos, a segurança e as decisões técnicas, está em [docs/ARQUITETURA.md](docs/ARQUITETURA.md).

## Estrutura do repositório

```text
shinatal/
├── app/                    Página inicial (React, TypeScript e Vite)
│   └── src/                Seções, componentes de interface e animações
├── frontend/               Portal (HTML, Tailwind e módulos ES, sem framework)
│   ├── *.html              Uma página por tela
│   ├── js/                 Motor de cálculo, serviços do Firestore e telas
│   │   └── paginas/        Scripts das páginas menores
│   ├── css/                Tailwind compilado e estilos do sistema
│   └── assets/             Logo, fotos, vídeo do topo, fontes e papel timbrado
├── backend/
│   ├── firestore.rules     Regras de segurança (publicadas à parte do site)
│   ├── cloudflare-worker/  Verificação do Turnstile no cadastro
│   ├── scripts/            Manutenção de dados com Admin SDK (simular, aplicar, reverter)
│   └── tests/
│       ├── calculo/        Testes do motor de cálculo
│       ├── rules/          Testes das regras no emulador
│       └── a11y/           Auditoria de acessibilidade e a demonstração local
├── scripts/                Ferramentas de build: layout, ícones, imagens e o gerador do regulamento
├── design/                 Referências visuais da identidade
├── docs/                   Documentação, regulamento e relatórios de auditoria
├── firebase.json           Firestore e emuladores
└── vercel.json             Cabeçalhos de segurança, cache e redirecionamentos
```

## Stack

| Camada | Tecnologia |
|---|---|
| Página inicial | React 18, TypeScript, Vite, framer-motion |
| Portal | HTML, Tailwind CSS, módulos ES (sem framework) |
| Autenticação e dados | Firebase Authentication e Cloud Firestore (plano Spark) |
| Proteção | Firestore Security Rules, App Check (reCAPTCHA Enterprise), Cloudflare Turnstile, CSP estrita |
| Relatórios em PDF | jsPDF, carregado só quando a pessoa pede o arquivo |
| Hospedagem | Vercel (deploy a cada push na `main`) |
| Testes | `node:test`, emuladores do Firebase, axe-core, Lighthouse |

## Começando

Pré-requisitos: Node.js 20.11 ou superior (o `test:calculo` usa `--disable-warning`) e um projeto Firebase configurado. O [guia de setup](docs/guias/SETUP.md) e os [requisitos](docs/guias/REQUIREMENTS.md) explicam o passo a passo.

```bash
npm ci              # instala as dependências e compila o Tailwind
npm run dev         # servidor de desenvolvimento com recarga automática
npm run build       # gera dist/ exatamente como vai para produção
npm run preview     # serve o dist/ localmente
```

A configuração real do Firebase fica em `firebase-config.local.json`, fora do Git, e é embutida no build por `npm run config:firebase`.

Para ver o portal com dados fictícios, sem tocar produção, suba a demonstração local (compile antes com `npm run build`):

```bash
DEMO=1 npx firebase emulators:exec --project demo-shinatal --only auth,firestore "node backend/tests/a11y/auditar.mjs"
```

Ela cria contas fictícias para cada papel e serve o portal em `http://127.0.0.1:5055`. Os e-mails e a senha de teste estão em `backend/tests/a11y/auditar.mjs` e só valem nos emuladores.

## Scripts

| Comando | O que faz |
|---|---|
| `npm run build` | Cabeçalho e rodapé, checagem de ícones, Tailwind, checagem de tipos e build do Vite |
| `npm run test:calculo` | Testes do motor de cálculo, do subfundo, do relatório e da planilha de controle |
| `npm run layout` | Aplica `scripts/partials/` (cabeçalho e rodapé) em todas as páginas |
| `npm run build:css` | Compila `frontend/css/tailwind.css` |
| `npm run icones` | Regera a fonte de ícones; rode ao usar um ícone novo |
| `npm run optimize:images` | Gera as versões WebP responsivas das fotos |
| `npm run optimize:video` | Gera os vídeos do topo |
| `npm run config:firebase` | Embute a configuração do Firebase em `firebase-init.js` |
| `node scripts/gerar-regulamento-pdf.mjs` | Gera `docs/regras/Regulamento_Interno_Shinatal.pdf` no papel timbrado |

O texto do regulamento fica no próprio `scripts/gerar-regulamento-pdf.mjs`. Para mudar uma regra, edite lá, rode o comando e mantenha o resumo de `frontend/regulamento.html` coerente.

Manutenção de dados (em `backend/scripts`, com a conta de serviço local): `recalcular-regra-v2.mjs` e `importar-planilha-controle.mjs`, sempre no ciclo `--simular`, `--aplicar` e, se preciso, `--reverter`. Veja a [seção 8 da arquitetura](docs/ARQUITETURA.md#8-manutenção-de-dados).

Testes que usam o emulador (nunca tocam produção):

```bash
npm --prefix backend/tests/rules test   # regras do Firestore
cd backend/tests/a11y && npm test       # axe, Lighthouse e responsividade na demo local
```

## Publicação

O site é publicado pela Vercel a partir do `main`. As regras do Firestore não vão junto: depois de mudar `backend/firestore.rules` e passar nos testes, publique à parte.

```bash
npx firebase deploy --only firestore:rules --project <id-do-projeto-firebase>
```

Publique as regras e o site juntos quando um depender do outro. O histórico de versões do fundo e a leitura do subfundo pelos colaboradores, por exemplo, exigem os dois.

## Qualidade

| Área | Como é garantida |
|---|---|
| Cálculo | 138 testes: régua de meses, contratos, fundo, rateio, subfundo, relatório para a contabilidade, avaliação, migração, cada linha da planilha de controle e regressão dos redutores |
| Regras do Firestore | 312 testes no emulador, incluindo quem lê e quem grava cada coleção |
| Auditoria | Relatórios de 12/2026 em [docs/auditoria/](docs/auditoria/RELATORIO_FINAL_SHINATAL.md); design system em [docs/design/DESIGN_SYSTEM.md](docs/design/DESIGN_SYSTEM.md) |
| Segurança | Testes das regras no emulador e auditorias em [docs/seguranca/](docs/seguranca/) |
| Acessibilidade | WCAG 2.2 AA, ABNT NBR 17225 e eMAG; axe-core sem violações e Lighthouse 100 ([detalhes](docs/qualidade/ACESSIBILIDADE.md)) |
| Responsividade | Testada de 320 a 1920 px, sem rolagem horizontal |
| Desempenho | Fontes locais, ícones sob medida, JavaScript dividido, vídeo adiado e assets com cache de 1 ano |

Antes de publicar, rode a auditoria completa (usa os emuladores e nunca toca produção):

```bash
cd backend/tests/a11y && npm install && npm test
```

### Skills do Claude Code usadas no projeto

Instaladas globalmente (`npx skills add <repositório> --skill <nome> -g -a claude-code`), fora do repositório. Servem de apoio técnico e não substituem os testes nem a revisão do código. Conferidas em 11/12/2026: `SKILL.md` lido, scripts revisados, nada executado na instalação.

| Skill | Repositório | Para quê | Observações da revisão |
|---|---|---|---|
| `frontend-design` | anthropics/skills | Direção visual e interfaces | Só instruções, sem scripts. |
| `vercel-react-best-practices` | vercel-labs/agent-skills | Boas práticas e desempenho em React (a home em `app/`) | Só instruções e regras, sem scripts. O nome `react-best-practices` não existe no repositório. |
| `accessibility-engineering` | addyosmani/agent-skills | Auditoria WCAG 2.2 AA | `scripts/audit-a11y.sh` roda `@axe-core/cli@4.13.0` e `pa11y@9.1.1` via `npx` (baixa na hora, versões fixas). Usar só contra a demo local. |
| `performance-optimization` | addyosmani/agent-skills | Desempenho e Core Web Vitals | Só instruções. Cita `npx bundlesize` sem versão fixa e `@lhci/cli`; fixar a versão antes de usar. |
| `webapp-testing` | anthropics/skills | Testes de interface com Playwright | Scripts em Python (`with_server.py` sobe servidores com `shell=True`). Precisa de Python e Playwright, que não estão instalados nesta máquina. O projeto já testa a interface com Puppeteer em `backend/tests/a11y`. |

## Segurança

Nenhuma credencial, senha ou dado pessoal real fica no repositório. Leia a [política de segurança](SECURITY.md) antes de contribuir: ela lista o que nunca versionar e como reportar uma vulnerabilidade.

## Autor

<table>
<tr>
<td align="center" width="160">
<a href="https://github.com/Provadelli"><img src="https://github.com/Provadelli.png" width="96" alt="Pedro Provadelli" /></a><br/>
<b>Pedro Provadelli</b><br/>
<sub><a href="https://github.com/Provadelli">@Provadelli</a></sub>
</td>
<td>

**Concepção, arquitetura e desenvolvimento.**

Responsável pelo desenho do sistema, pelo motor de cálculo do Fundo Shinatal, pelas regras de segurança do Firestore, pela página inicial e pelo portal. Créditos completos em [AUTHORS.md](AUTHORS.md).

</td>
</tr>
</table>

## Documentação

| Documento | Conteúdo |
|---|---|
| [docs/README.md](docs/README.md) | Índice de toda a documentação |
| [docs/ARQUITETURA.md](docs/ARQUITETURA.md) | Arquitetura com diagramas |
| [docs/guias/SETUP.md](docs/guias/SETUP.md) | Configuração do Firebase, Turnstile, App Check e publicação |
| [docs/regras/](docs/regras/) | Regulamento interno e regras de cálculo |
| [docs/conformidade/LGPD.md](docs/conformidade/LGPD.md) | Tratamento de dados pessoais |
| [SECURITY.md](SECURITY.md) | Política de segurança |

---

<div align="center">
<sub>Concebido, arquitetado e desenvolvido por <a href="https://github.com/Provadelli">Pedro Provadelli</a></sub><br/>
<sub>© 2026 Shine Rio Group · Software de uso interno · Feito com cuidado no Rio de Janeiro</sub>
</div>
