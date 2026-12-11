# Responsividade (Fase 6)

Medido em 11/12/2026 na demo local (emuladores, dados fictícios) com `backend/tests/a11y/medir-cls.mjs`. O script abre cada página logada em 10 larguras e compara a largura do documento com a da janela.

## Rolagem horizontal

| Página | 320 | 360 | 375 | 390 | 430 | 768 | 1024 | 1280 | 1440 | 1920 |
|---|---|---|---|---|---|---|---|---|---|---|
| Painel do colaborador | ok | ok | ok | ok | ok | ok | ok | ok | ok | ok |
| Meu perfil | ok | ok | ok | ok | ok | ok | ok | ok | ok | ok |
| Contratos | ok | ok | ok | ok | ok | ok | ok | ok | ok | ok |
| Gestão | ok | ok | ok | ok | ok | ok | ok | ok | ok | ok |
| Avaliação | ok | ok | ok | ok | ok | ok | ok | ok | ok | ok |

"ok" quer dizer que não há rolagem horizontal na página. Tabelas largas (visão por semestre, diretório) rolam dentro do próprio contêiner, que é acessível pelo teclado (`tabindex="0"`, `role="region"`). A auditoria em `backend/tests/a11y` também verifica 320, 768 e 1366 px nas páginas públicas.

## O que mudou

- **Cabeçalho fixo:** o espaço reservado antes do JavaScript medir o cabeçalho era de 48px no celular, mas o cabeçalho tem 57px em todas as larguras. A página inteira pulava 9px ao carregar. O valor provisório agora é 57px (`styles.css`, `.pt-header-fixo` e afins).
- **Blocos que carregam depois:** a visão por semestre (Contratos) e os números do fundo (Gestão) ganharam altura mínima reservada por faixa de largura.

## Como repetir

Com a demo no ar (`DEMO=1 npx firebase emulators:exec --project demo-shinatal --only auth,firestore "node backend/tests/a11y/auditar.mjs"`, depois de `npm run build`):

```bash
cd backend/tests/a11y
MSYS_NO_PATHCONV=1 node medir-cls.mjs /dashboard,/perfil ana@shinerio.com
MSYS_NO_PATHCONV=1 node medir-cls.mjs /contratos,/gestao,/avaliacao
```

`MSYS_NO_PATHCONV=1` só é necessário no Git Bash do Windows: sem ele, o shell troca `/dashboard` por um caminho de pasta.

## Limites

- A medição é automática (largura do documento). Não substitui olhar cada tela; a revisão visual em aparelho real continua recomendada antes de grandes mudanças de layout.
- Os breakpoints fora da escala oficial estão listados em [DESIGN_SYSTEM.md](../design/DESIGN_SYSTEM.md#breakpoints) e migram quando cada componente for mexido.
