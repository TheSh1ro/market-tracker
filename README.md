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

O Playwright precisa do Chromium, instalado com `npx playwright install chromium`. Os testes SQL usam PostgreSQL via PGlite e verificam o isolamento entre contas. Os testes de interface simulam a fronteira HTTP do Supabase e o teste OAuth real depende do ambiente publicado.

## Supabase e Vercel

Aplique as migrations versionadas em `supabase/migrations` usando a CLI ou pelo histórico do projeto. As tabelas públicas de mercado têm permissão de leitura. A carteira e os favoritos usam autorização pelo usuário do Supabase. Os lançamentos passam por uma transação que bloqueia a carteira durante a revalidação.

No Google Cloud, configure um cliente OAuth do tipo Web com o callback `https://<projeto>.supabase.co/auth/v1/callback`. Habilite o provedor Google em Authentication no Supabase e cadastre o ID e o segredo lá. Defina a URL do site e autorize o retorno `https://<site>.vercel.app/auth/callback`. Para desenvolvimento, autorize também a origem local usada. O segredo OAuth fica no provedor, e só as duas variáveis `VITE_` publicáveis vão para o frontend.

Importe o repositório GitHub pela Vercel como Vite, com `main` como produção. A integração publica os pushes automaticamente. A configuração do repositório inclui as rotas do Vue para links diretos.

## Fontes de dados

O widget oficial do TradingView mostra preços da B3 com atraso aproximado de 15 minutos em símbolos compatíveis. O catálogo inicial pode ser carregado com `scripts/bootstrap-catalog.sql` e cobre uma amostra de ações, units, FIIs, ETFs e BDRs.

O Mercado também disponibiliza nove fechamentos confirmados da B3 via Capital Agora. A data original aparece na tela. A Vercel recebe HTTP 403 do provedor, por isso a atualização desse conjunto é manual. Rode `node scripts/refresh-capital-agora.ts` em um ambiente aceito pelo provedor, revise as datas e envie a atualização ao GitHub. Os dados importados para o Supabase têm prioridade no mesmo pregão.

Para carregar fechamentos, use `node scripts/import-prices.mjs <arquivo.json>` no servidor com `SUPABASE_URL` e `SUPABASE_SECRET_KEY`. Cada arquivo representa um pregão completo da fonte habilitada. Envie source, session no formato AAAA-MM-DD e prices, um array com symbol, close, previous_close (null quando não comparável), volume e adjusted opcional. O RPC publica o lote em uma transação e mantém atualizado o histórico de datas. Use uma fonte que permita armazenamento e exibição pública. Agende essa ingestão após o fechamento somente após escolher e conectar a fonte. Os links de fundamentos apontam para a CVM.

Para atualizar os fundamentos, rode `node scripts/import-cvm.mjs dfp 2025`, `node scripts/import-cvm.mjs itr 2026` ou `node scripts/import-cvm.mjs fii 2026` com as mesmas variáveis de servidor. O vínculo vem do código CVM do emissor ou do CNPJ do fundo. O catálogo e os fechamentos podem ampliar a cobertura sem alterar dados históricos da carteira.

As posições usam preço médio ponderado por custo de compra, incluindo taxas. A carteira registra operações e proventos manuais e exibe separadamente ganhos em aberto e realizados.


### Sincronização do mercado B3

A migration `sync_b3_catalog` permite publicar um catálogo completo por data e fechamentos COTAHIST até D-1. A importação identifica cada ativo por ISIN, preserva seu ID ao renomear um ticker confirmado e arquiva ativos que deixam de constar do catálogo. Uma colisão entre ticker e ISIN interrompe a carga inteira para revisão. Ativos importados antes dessa sincronização só começam a ser arquivados depois que o catálogo os confirma ao menos uma vez.

O importador aceita o CSV final `InstrumentsConsolidated` da B3 ou um catálogo JSON já normalizado de uma fonte autorizada. O CSV usa as categorias do mercado à vista para ações, units, BDRs, ETFs de ações e de índices estrangeiros, FIIs, FIAGROs e outros fundos. Fundos sem identificação suficiente ficam como “Outros fundos”. Para completar a cobertura, inclusive ETFs de renda fixa e classificação setorial, a fonte normalizada pode fornecer `{ session, listings: [{ symbol, isin, kind, name, sector?, cvm_id? }] }`. Use o código CVM para companhias e CNPJ formatado para fundos. Isso permite vincular os importadores de fundamentos onde houver correspondência confirmada.

Os arquivos COTAHIST podem ser ZIP ou TXT. A importação valida o rodapé, filtra o mercado à vista e publica cada pregão em uma transação. O ativo sem negociação mantém a última data disponível. Os fechamentos são brutos. A variação é omitida quando muda o código de distribuição ou há evento corporativo incompatível. Forneça os arquivos anuais de um período para carregar dados de histórico; o gráfico consulta os 252 fechamentos mais recentes.

```text
node scripts/sync-b3.mjs --dry-run cadastro.csv cotacoes.zip
node scripts/sync-b3.mjs cadastro.csv COTAHIST_A2025.ZIP COTAHIST_A2026.ZIP
```

A rotina gratuita usa o catálogo paginado da brapi (nome, classe e setor) e os arquivos COTAHIST da B3 para preços, datas e volume financeiro. A lista da brapi não é usada como fonte dos fechamentos. A ausência de um ticker na brapi não desativa um instrumento. Divergências de ticker/ISIN são registradas e ficam fora da carga de preços até revisão.

```text
node scripts/sync-free-market.mjs --dry-run
node scripts/sync-free-market.mjs --history
```

O GitHub Actions usa a variável `SUPABASE_URL` e o segredo `SUPABASE_SECRET_KEY`. Roda de segunda a sábado às 7h17 de Brasília, reprocessa pregões recentes e rejeita fontes desatualizadas. A execução manual com `history` importa cerca de um ano. Ativos sem negócios identificados continuam disponíveis no catálogo com a ficha sem fechamento.

### Interface e gráficos

Os logos são carregados por ticker pelo CDN público `icons.brapi.dev`, documentado no campo `logourl` da [brapi](https://brapi.dev/docs/acoes). Não exige chave na interface; a cobertura depende do provedor. Imagens ausentes usam a sigla do ativo. O catálogo atual e as fontes de cotações não trazem logos.

A linha inteira abre a ficha, e a estrela bloqueia a propagação do clique.

Na carteira, registre a primeira compra ou informe um saldo existente. Os grupos de posições mostram o subtotal cotado e o peso sobre o valor coberto. “Ver posição” abre os saldos e os lançamentos do ativo, e “Ver no mercado” abre a ficha pública. A seção Lançamentos pagina no servidor por ativo, tipo e período. Os totais de Proventos abrem essa seção com os filtros correspondentes.

A Evolução patrimonial mostra até 12 meses completos por período. O custo reflete as operações registradas até o fim de cada mês. O valor de mercado usa os fechamentos disponíveis até a mesma data e indica quantas posições tiveram cotação, inclusive quando foi necessário usar um fechamento anterior ao mês.

O gráfico de fechamentos permite arrastar entre dois pontos para calcular `(preço final / preço inicial - 1) × 100`, inclusive em sentido inverso. Enter marca o início, as setas navegam e Esc limpa a comparação. A série disponível continua limitada ao histórico importado; sem esse histórico, a ficha abre o intradiário do TradingView, que tem a ferramenta Medir na barra lateral. Os testes de interface usam dados e respostas simulados, sem gravar na carteira real.
