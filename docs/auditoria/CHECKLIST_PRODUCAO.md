# Checklist de produção (Fase 10)

Estado em 11/12/2026. ✅ verificado no repositório · ⚠️ pendente · 🔍 conferir no console (não dá para ver do repositório)

## Build e deploy

- ✅ `npm run build` gera `dist/`: cabeçalho e rodapé, Tailwind, checagem de tipos e ícones. O build falha se faltar um ícone.
- ✅ A Vercel publica `dist/` a cada push no `main` (`vercel.json`).
- ✅ As regras do Firestore são publicadas à parte: `npx firebase deploy --only firestore:rules --project shinetal-cda20`. Quando uma mudança depende das duas, publique as duas juntas.
- ✅ **Rollback do site:** pelo painel da Vercel ("Promote" num deploy anterior) ou com `git revert` e push.
- ✅ **Rollback das regras:** fazer checkout da versão anterior de `backend/firestore.rules` e publicar de novo. O console do Firebase também guarda o histórico de versões das regras.
- ⚠️ `firebase.json` também define cabeçalhos de hosting, mas a produção é a Vercel. Esses cabeçalhos são legado e podem divergir; vale removê-los ou marcá-los como tal.

## Segurança

- ✅ Nenhum segredo versionado. `firebase-config.local.json`, conta de serviço e `.env*` estão no `.gitignore`.
- ✅ Cabeçalhos HTTP (`vercel.json`):
  - CSP sem `unsafe-inline` em scripts, com `object-src 'none'` e `frame-ancestors 'none'`;
  - HSTS com preload, `nosniff`, `X-Frame-Options: DENY`, COOP, Permissions-Policy e `noindex`.
- ✅ Cache: `/assets/*` imutável por 1 ano (nomes com hash); `/css` e `/js` por 5 minutos com revalidação.
- ✅ App Check com reCAPTCHA Enterprise no cliente.
- 🔍 App Check em modo **enforce** no Firestore e no Auth (console do Firebase).
- 🔍 Domínios autorizados no Firebase Auth: só o domínio de produção.
- ⚠️ CSP ainda com `style-src 'unsafe-inline'`. Depende da limpeza do CSS.
- ✅ `npm audit`: 0 vulnerabilidades.

## Dados

- ⚠️ **Backup: não existe.** Procedimento em [SEGURANCA_E_INTEGRIDADE.md](SEGURANCA_E_INTEGRIDADE.md#backup): PITR, export diário e um teste de restauração. **É o item mais importante desta lista.**
- ✅ Log de atividade imutável. Histórico de versões em fundo, cotas e subfundo.
- ✅ Exclusão de colaborador atômica e com log.
- ⚠️ Política de retenção (logs, avaliações) ainda não documentada (LGPD, minimização).

## Monitoramento

- 🔍 Alertas de uso e de cobrança do Firebase (leituras e escritas fora do padrão).
- ⚠️ Não há coleta de erros do navegador (os erros vão só para o `console`). Uma opção sem dependência nova: gravar falhas críticas numa coleção própria com limite de taxa. A outra é adotar um serviço de monitoramento, o que é uma decisão sua.
- ✅ Página de Atividade (Admin e Presidente) com as últimas 100 ações.

## Antes de cada publicação

1. `npm run test:calculo`
2. `npm --prefix backend/tests/rules test`
3. `cd backend/tests/a11y && npm test`
4. `npm run build`
5. Se mudou `firestore.rules`: publicar as regras junto com o push.
6. Depois do deploy: abrir o painel, a gestão e a avaliação em produção e conferir o console do navegador.
