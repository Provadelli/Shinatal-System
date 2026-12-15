# Documentação do Shinatal

Toda a documentação do projeto, organizada por assunto. Comece pela [arquitetura](ARQUITETURA.md) se você é novo no código.

```text
docs/
├── README.md              Este índice
├── ARQUITETURA.md         Visão técnica com diagramas
├── guias/                 Como instalar, configurar e publicar
├── regras/                Regulamento e regras de cálculo (fonte de verdade do negócio)
├── qualidade/             Acessibilidade e auditoria de qualidade
├── conformidade/          LGPD e tratamento de dados pessoais
├── seguranca/             Auditorias de segurança
├── auditoria/             Relatórios da auditoria pré-produção de 12/2026
├── design/                Design system do portal
├── planos/                Planos de funcionalidades (avaliação de desempenho)
└── imagens/               Imagens usadas na documentação
```

## Arquitetura

| Documento | Conteúdo |
|---|---|
| [ARQUITETURA.md](ARQUITETURA.md) | Contexto, camadas, modelo de dados, motor de cálculo, fluxos, segurança, deploy, testes e decisões |

## Guias

| Documento | Conteúdo |
|---|---|
| [guias/SETUP.md](guias/SETUP.md) | Firebase, regras, contas especiais, Turnstile, App Check e publicação |
| [guias/REQUIREMENTS.md](guias/REQUIREMENTS.md) | Pré-requisitos de ambiente para o portal e os scripts |

## Regras de negócio

| Documento | Conteúdo |
|---|---|
| [regras/Regulamento_Interno_Shinatal.pdf](regras/Regulamento_Interno_Shinatal.pdf) | Regulamento interno do programa: a fonte de verdade das regras de premiação. Gerado por `scripts/gerar-regulamento-pdf.mjs`, onde o texto é editado |
| [regras/Regras_de_Calculo_Shinatal.pdf](regras/Regras_de_Calculo_Shinatal.pdf) | Régua de meses v2 e cálculo dos contratos, com exemplos |

## Auditoria e design

| Documento | Conteúdo |
|---|---|
| [auditoria/RELATORIO_FINAL_SHINATAL.md](auditoria/RELATORIO_FINAL_SHINATAL.md) | Resultado da auditoria pré-produção e o que foi corrigido |
| [auditoria/REGRAS_DE_NEGOCIO.md](auditoria/REGRAS_DE_NEGOCIO.md) | Conferência das regras de negócio contra o código |
| [auditoria/SEGURANCA_E_INTEGRIDADE.md](auditoria/SEGURANCA_E_INTEGRIDADE.md) | Segurança, integridade dos dados e a situação do backup |
| [auditoria/CHECKLIST_PRODUCAO.md](auditoria/CHECKLIST_PRODUCAO.md) | Itens para conferir antes de publicar |
| [design/DESIGN_SYSTEM.md](design/DESIGN_SYSTEM.md) | Cores, tipografia e componentes do portal |
| [planos/avaliacao-desempenho/PLANO.md](planos/avaliacao-desempenho/PLANO.md) | Plano da avaliação de desempenho |

## Qualidade

| Documento | Conteúdo |
|---|---|
| [qualidade/ACESSIBILIDADE.md](qualidade/ACESSIBILIDADE.md) | Critérios WCAG 2.2 AA, ABNT NBR 17225 e eMAG atendidos, e como auditar |

## Conformidade

| Documento | Conteúdo |
|---|---|
| [conformidade/LGPD.md](conformidade/LGPD.md) | Dados tratados, bases legais, retenção e atendimento ao titular |

## Segurança

| Documento | Conteúdo |
|---|---|
| [../SECURITY.md](../SECURITY.md) | Política de segurança, o que nunca versionar e como reportar |
| [seguranca/auditoria-firestore-2026-09.md](seguranca/auditoria-firestore-2026-09.md) | Auditoria das regras do Firestore e do Firebase Auth, com plano de remediação |

## Convenções

- Documentos em português, em Markdown, com diagramas em [Mermaid](https://mermaid.js.org/) (o GitHub mostra direto).
- Nada de senha, chave, token, e-mail de conta privilegiada ou dado pessoal real na documentação. Exemplos usam dados fictícios.
- Material interno (prompts, rascunhos, anotações) fica em `.privado/`, que está fora do Git.
