# Market Tracker

Plataforma de monitoramento e análise do mercado brasileiro. O Mercado é aberto. Favoritos e lançamentos ficam na conta do usuário, autenticada pelo Google.

## Desenvolvimento

Use Node 24 e execute `npm ci` e `npm run dev`. Sem credenciais, o Mercado abre em demonstração, com valores identificados como ilustrativos. Para conectar um ambiente Supabase, copie `.env.example` para `.env.local` e informe a URL e a chave publicável. As cores de ambos os temas ficam em `src/styles.css`.

```text
npm run test:unit -- --run
npm run test:e2e
npm run lint
npm run build
```

O Playwright precisa do Chromium, instalado com `npx playwright install chromium`. O teste SQL usa PostgreSQL via PGlite com dois usuários. Os testes de interface simulam a fronteira HTTP do Supabase e o teste OAuth real depende do ambiente publicado.

## Supabase e Vercel

Aplique as migrations versionadas em `supabase/migrations` usando a CLI ou pelo histórico do projeto. As tabelas públicas de mercado têm permissão de leitura. A carteira e os favoritos usam autorização pelo usuário do Supabase. Os lançamentos passam por uma transação que bloqueia a carteira durante a revalidação.

No Google Cloud, configure um cliente OAuth do tipo Web com o callback `https://<projeto>.supabase.co/auth/v1/callback`. Habilite o provedor Google em Authentication no Supabase e cadastre o ID e o segredo lá. Defina a URL do site e autorize o retorno `https://<site>.vercel.app/auth/callback`. Para desenvolvimento, autorize também a origem local usada. O segredo OAuth fica no provedor, e só as duas variáveis `VITE_` publicáveis vão para o frontend.

Importe o repositório GitHub pela Vercel como Vite, com `main` como produção. A integração publica os pushes automaticamente. A configuração do repositório inclui as rotas do Vue para links diretos.

## Fontes de dados

O widget oficial do TradingView mostra preços da B3 com atraso aproximado de 15 minutos em símbolos compatíveis. O catálogo inicial pode ser carregado com `scripts/bootstrap-catalog.sql` e cobre uma amostra de ações, units, FIIs, ETFs e BDRs.

O Mercado usa um conjunto fixo de ativos do Capital Agora para complementar cotações ausentes ou anteriores às do provedor. A consulta é feita pelo servidor, com cache compartilhado. Os valores desse provedor são fechamentos, com a data retornada pela fonte e sem uso de volume médio como volume do pregão. As cotações importadas do mesmo pregão têm prioridade. Se a consulta ao provedor falhar, o servidor mantém o fechamento confirmado de 27/11/2026, com a data original visível.

Para carregar fechamentos, use `node scripts/import-prices.mjs <arquivo.json>` no servidor com `SUPABASE_URL` e `SUPABASE_SECRET_KEY`. Cada arquivo representa um pregão completo da fonte habilitada. Envie source, session no formato AAAA-MM-DD e prices, um array com symbol, close, previous_close (null quando não comparável), volume e adjusted opcional. O RPC publica o lote em uma transação e mantém atualizado o histórico de datas. Use uma fonte que permita armazenamento e exibição pública. Agende essa ingestão após o fechamento somente após escolher e conectar a fonte. Os links de fundamentos apontam para a CVM.

Para atualizar os fundamentos, rode `node scripts/import-cvm.mjs dfp 2025`, `node scripts/import-cvm.mjs itr 2026` ou `node scripts/import-cvm.mjs fii 2026` com as mesmas variáveis de servidor. O vínculo vem do código CVM do emissor ou do CNPJ do fundo. O catálogo e os fechamentos podem ampliar a cobertura sem alterar dados históricos da carteira.

As posições usam preço médio ponderado por custo de compra, incluindo taxas. A carteira registra operações e proventos manuais e exibe separadamente ganhos em aberto e realizados.
