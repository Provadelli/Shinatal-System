# Performance (Fase 8)

Lighthouse local (`backend/tests/a11y`, `npm test`), na simulação padrão: celular com 4G lenta e CPU 4x mais lenta, e desktop sem limite. Os números são da demo local, servida sem CDN; em produção (Vercel, com compressão na borda) tendem a ser iguais ou melhores. As medidas variam de uma rodada para outra, principalmente o TBT.

## Antes e depois (celular)

| Página | Antes (11/12, manhã) | Depois (11/12, noite) | Principal mudança |
|---|---|---|---|
| Home | 84 (LCP 3,5 s) | 85 (LCP 3,9 s) | — (o LCP da home continua acima da meta) |
| Login | 96 | 96 | — |
| Cadastro | 95 | 95 | — |
| Privacidade / termos | 92 / 90 | 92 / 91 | — |
| Painel do colaborador | 81 (CLS 0,308) | **95 (CLS 0,028)** | cabeçalho reservado com a altura certa |
| Meu perfil | 81 (CLS 0,262) | 58 (CLS 0,025, **TBT 12,1 s**) | CLS resolvido; TBT anômalo, ver abaixo |
| Painel de gestão | 82 (CLS 0,096) | 72 (CLS 0, TBT 956 ms) | CLS zerado; TBT subiu nesta rodada |
| Contratos | 55 (CLS 0,501) | **89 (CLS 0)** | cabeçalho e tabela por semestre com espaço reservado |

No desktop, todas as páginas públicas ficaram entre 99 e 100 nas duas rodadas.

### O que foi feito

1. **Cabeçalho fixo:** o espaço provisório era de 48px no celular, mas o cabeçalho mede 57px. A página inteira pulava 9px quando o JavaScript corrigia. Esse era o maior deslocamento em todas as páginas logadas.
2. **Altura mínima** para a visão por semestre (Contratos) e para os números do fundo (Gestão), medida por faixa de largura.

### O que continua fora da meta

- **Meu perfil, TBT de 12 s nesta rodada.** Antes da mudança, o perfil marcava 81 com o CLS como único problema. Nenhuma alteração desta rodada roda na carga do perfil (a única mudança em `perfil.js` é no clique de exportar). Suspeita principal: disputa de processador na máquina durante a medição. **Precisa ser medido de novo** antes de concluir qualquer coisa.
- **Gestão, TBT de 956 ms.** Mesma ressalva. O painel de gestão calcula a cota de todos os colaboradores no navegador; se o número se repetir, a otimização é memorizar o cálculo por pessoa.
- **LCP da home no celular, 3,5 a 3,9 s** (meta 2,5 s). O elemento LCP é o hero com vídeo. A correção proposta é um pôster leve com `fetchpriority="high"` antes do vídeo. Isso mexe na primeira impressão do site e fica para a sua revisão visual.
- **SEO entre 58 e 66.** É esperado: as páginas têm `noindex` de propósito (sistema interno) e a demo não tem `robots.txt` de produção.
- **`styles.css` com 193 KB, bloqueando a renderização.** Dividir por área exige mexer em todas as páginas. É a próxima otimização estrutural, com revisão visual.

## Pesos

| Recurso | Tamanho |
|---|---|
| `styles.css` | 193 KB (sem compressão) |
| `tailwind.css` | 32 KB |
| Maior JS do build | 64 KB gzip |
| jsPDF | 366 KB, carregado só ao gerar o PDF |
| Vídeos do hero | 702 KB e 440 KB, adiados |
