# Design system do Shinatal

Fonte da verdade: as variáveis em `:root` de [frontend/css/styles.css](../../frontend/css/styles.css) e o tema em [tailwind.config.js](../../tailwind.config.js). Este documento descreve o que existe hoje e como usar. Ele não propõe uma identidade nova.

## Identidade

Paleta "neve e grafite", na regra 60-30-10:
- **60%, neve:** os fundos.
- **30%, grafite:** o texto e as áreas escuras.
- **10%, Natal:** as cores natalinas, só em detalhes.
  - vermelho para a ação principal;
  - pinheiro para ícones e números;
  - dourado para fios e brilhos.

Verde e vinho escuros, herdados da Shine Rio, aparecem em painéis de destaque.

## Cores

| Token | Valor | Uso |
|---|---|---|
| `--shinatal-bg` | `#F7F6F2` | fundo das páginas |
| `--shinatal-surface` | `#FFFFFF` | cartões e painéis |
| `--shinatal-borda` | `#E4E1D8` | bordas de cartão e divisórias |
| `--shinatal-borda-campo` | `#8E918A` | borda de campo de formulário (contraste 3:1) |
| `--shinatal-ink` | `#141614` | texto principal |
| `--shinatal-ink-muted` | `#5E615C` | texto secundário (contraste AA sobre o fundo) |
| `--shinatal-grafite` | `#101412` | áreas escuras (hero, rodapé) |
| `--shinatal-primary` | `#0E3B2E` | verde escuro da marca |
| `--natal-vermelho` | `#B3262F` | ação principal e perigo |
| `--natal-pinheiro` | `#1E5B43` | ícones, números positivos |
| `--shinatal-gold` | `#C9A048` | fios, brilhos e destaques. **Não use como cor de texto sobre fundo claro**: o contraste não basta. |
| `--shinatal-ouro-texto` | `#7A5C22` | dourado para texto (contraste AA) |
| `--shinatal-gold-soft` | `#E8D9AE` | dourado claro sobre fundo escuro |
| `--shinatal-red` / `--shinatal-vinho-*` | `#6E2430` e variações | painéis vinho (subfundo, avisos fortes) |

Regra: uma cor que já tem token entra como `var(--token)`, nunca como hexadecimal solto. Em 11/12/2026 os literais com o mesmo valor de um token foram trocados por `var()` (14 ocorrências, sem mudança visual). Ainda há cerca de 70 hexadecimais sem token, quase todos tons intermediários de gradiente (por exemplo, o `#F0CF7A` do brilho dourado). Eles ganham token quando forem reaproveitados.

## Tipografia

| Família | Papel |
|---|---|
| Space Grotesk (`font-display`) | títulos e números grandes |
| Inter (`font-body`) | texto corrido, formulários, tabelas |
| Fraunces (`font-serif`) | só frases de destaque da página inicial |
| JetBrains Mono (`font-mono`) | valores e códigos curtos (CNPJ, datas técnicas) |

As fontes são servidas localmente (`frontend/css/fontes.css`), sem chamar o Google Fonts.

## Forma, sombra e movimento

| Token | Valor | Uso |
|---|---|---|
| `--raio-controle` | `0.625rem` | botões, campos, selos |
| `--raio-painel` | `0.875rem` | cartões, modais, painéis |
| `--sombra-painel` | sombra suave em duas camadas | cartões em repouso |
| `--sombra-destaque` | sombra média | cartão ativo, modal, menu aberto |
| `--transicao` | `160ms cubic-bezier(0.2, 0, 0, 1)` | estados de hover e foco |

Ainda há raios (12 valores) e sombras (57) escritos à mão no CSS. Ao mexer num componente, troque pelo token mais próximo.

**Movimento:**
- `prefers-reduced-motion` e o botão "Pausar animações" (`html.movimento-pausado`) anulam todas as animações e transições.
- Hover anima uma vez, nunca em laço. Um laço de cor no hover foi testado e recusado.
- Animações contínuas ficam restritas a elementos decorativos: a faixa de fotos, a aurora do rodapé e o skeleton de carregamento.

## Breakpoints

Escala oficial, alinhada ao Tailwind:

| Nome | Largura | Uso |
|---|---|---|
| `sm` | 640px | celular grande |
| `md` | 768px | tablet: o menu inferior (dock) dá lugar ao superior |
| `lg` | 1024px | notebook: layouts em duas colunas |
| `xl` | 1280px | desktop |

Em media queries do CSS, use `max-width: 639px`, `767px` e `1023px`, ou `min-width` com os mesmos valores. Ainda existem pontos fora da escala (359, 379, 399, 479, 539, 600, 900, 959, 1199px), quase todos ajustes finos de um componente só. Ao mexer no componente, leve-o para o ponto oficial mais próximo e confira de novo a 320px.

## Componentes

**Botões**, por papel (use estes antes de criar uma variante):

| Classe | Papel |
|---|---|
| `btn-primario` | ação principal da tela (uma por contexto) |
| `btn-contorno` | ação secundária; modificadores `--compacto`, `--verde` e `--vinho` |
| `btn-fantasma` | ação terciária, "Cancelar" |
| `btn-perigo` | ação destrutiva, sempre com confirmação (`confirmarAcao`) |
| `btn-icone` | botão só com ícone, sempre com `aria-label` |
| `btn-pilula` | chamadas da página inicial e do cabeçalho; modificadores `--solido`, `--vidro` e `--compacto` |

Existem outras variantes de uso único (`btn-vidro`, `btn-texto`, `btn-lapis`, `btn-remover`, `btn-compacto`). Ao tocar numa tela que as use, prefira migrar para as seis acima.

**Outros componentes:**
- **Cartões:** `cartao`; `cartao zona-risco` para ações irreversíveis, como a virada de ano da avaliação.
- **Selos:** `badge-sucesso`, `badge-perigo`, `badge-neutro`.
- **Abas e segmentado:** `segmentado` com `segmentado-opcao`. Se for aba, use `role="tablist"`/`tab`, `aria-selected` e navegação por setas; se for filtro, `aria-pressed`. Nunca as duas coisas no mesmo botão.
- **Modais e painéis laterais:** `role="dialog"`, `aria-modal`, título em `aria-labelledby`, Esc fecha e o foco volta a quem abriu.
- **Confirmação:** sempre `confirmarAcao()` de `ui-utils.js`. Para ações perigosas, `perigo: true` e duas etapas quando apagam dados em massa.
- **Feedback:** `mostrarToast(mensagem, "sucesso" | "erro" | "info")`. Os textos dizem o que aconteceu e, no erro, o que fazer.
- **Estados vazios e de erro:** `itemEstadoVazio(icone, título, dica)`.

**Ícones:** a fonte Material Symbols tem um subconjunto próprio, com só os ícones usados. Para um ícone novo, rode `npm run icones`. O build falha se faltar algum.

## Acessibilidade (piso, não meta)

- WCAG 2.2 AA, ABNT NBR 17225 e eMAG.
- Foco visível e não coberto pelo cabeçalho fixo (`scroll-padding-top`).
- A auditoria em `backend/tests/a11y` roda axe em 43 estados e o Lighthouse.
