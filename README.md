# Olho Vivo Gaurama

Os gastos da Prefeitura de Gaurama/RS (IBGE 4308706) em linguagem simples, no celular.
Funciona como um extrato bancário: quanto foi gasto, com quem, o que foi comprado sem licitação,
e avisos automáticos com números oficiais para conferir.

> Os dados em `ingest/fixtures/data` são **de exemplo**: empresas, CNPJs (com dígito verificador
> propositalmente inválido) e valores são fictícios, mas o **formato** é idêntico ao das fontes reais.

## Rodar agora

```bash
npm install
npm run mock        # fixtures → pipeline completo → public/dados/
npm run dev         # http://localhost:3000
npm run build       # site estático em out/ (GitHub Pages, Vercel ou Netlify)
npm run test:sql    # aplica o schema num Postgres embutido e testa carga, busca e permissões
npm run preview     # prévia de arquivo único em preview-dist/ (sem Next)
```

Requer Node 20 ou mais novo.

## Dados oficiais em uso (conferidos em 14/12/2026)

| Fonte | Situação |
|---|---|
| API sys523 da Prefeitura (`sistema.gaurama.rs.gov.br:8181`) | **Em uso.** Entidades: 1 = Município, 2 = Câmara (o app usa só a 1). Limite de 1 chamada por minuto. Em 2026: 8.451 empenhos do Município. |
| O que a API **não** traz | Data do empenho, nome do credor, secretaria, liquidação e pagamento. |
| Datas | **Estimadas** pela numeração dos empenhos (sequencial no tempo), usando como âncoras ~1.000 empenhos ligados às suas licitações (mesmo valor e texto parecido) e as datas escritas nas diárias. Validação cruzada a cada atualização: 9 em cada 10 datas testadas ficam a até ~6 dias da real. O app mostra "aproximado" em tudo que depende disso. |
| Nomes das empresas | Cadastro de CNPJ (BrasilAPI), com cache em `ingest/cache/cnpj.json`. |
| TCE-RS (dados.tce.rs.gov.br) | **Não alcançável** dos servidores do GitHub nem deste ambiente. Opcional: com `TCE_EMPENHOS_CSV_URL`, o app passa a ter datas exatas, secretarias e andamento do pagamento. |
| Limites de dispensa 2026 | R$ 65.492,11 (compras e serviços) e R$ 130.984,20 (obras e engenharia), Decreto 12.807/2025. |
| População | 5.665 habitantes (IBGE, Censo 2022). |

**Privacidade.** CPF sempre mascarado. Descrições que citam pacientes pelo nome ("levar a paciente FULANA para consulta")
são publicadas com "(nome omitido)": é dado de saúde de pessoa comum (`ocultarPacientes`, em `ingest/normalize.ts`).

A branch `coleta` guarda um workflow de diagnóstico que baixa os dados brutos (com CPF mascarado) para conferência.

## Estrutura

```
olho-vivo-gaurama/
├── app/                    Next.js (App Router): layout e as 4 rotas /, /gastos, /empresas, /radar
├── components/             Telas e componentes (independentes do Next; a prévia usa os mesmos)
│   ├── screens/            Resumo, Gastos, Empresas, Radar
│   ├── Gasto.tsx           Linha do extrato, detalhe, WhatsApp e documento oficial
│   ├── Detalhes.tsx        Gaveta com pilha (empresa → gasto → empresa…)
│   ├── Sheet.tsx           Bottom sheet acessível (Esc, arrastar, foco)
│   └── labels.ts           Tradução cidadã dos termos contábeis
├── lib/types.ts            Formato do dataset que o frontend lê
├── ingest/                 Sincronização (Node/TypeScript)
│   ├── sources/            sys523 (API), TCE-RS (CSV), BrasilAPI (CNPJ), portal (diárias, contratos)
│   ├── normalize.ts        Limpeza de texto: caixa alta, prefixos, acentos, CPF mascarado
│   ├── categorize.ts       Obras, Saúde, Educação, Eventos, Combustível, Diárias, Salários, Outros
│   ├── rules.ts            Regras de alerta (linguagem neutra)
│   ├── merge.ts            Junta as fontes
│   ├── load.ts             Upsert idempotente no Supabase
│   ├── export.ts           Gera public/dados/
│   ├── run.ts              Sincronização real
│   ├── build-mock.ts       Mesmo pipeline sobre os fixtures
│   └── fixtures/           Gerador e dados de exemplo no formato das fontes
├── supabase/migrations/    Schema completo
├── scripts/                Teste do SQL e build da prévia
└── .github/workflows/      Publicação no GitHub Pages + sincronização diária
```

## Arquitetura

```
 API sys523 (1 chamada/min) ─┐
 TCE-RS (CSV diário)        ─┼─► ingest/run.ts ─► Supabase (histórico, busca, API)
 BrasilAPI (CNPJ, cache)    ─┤        │
 Diárias/contratos (export) ─┘        └─► public/dados/ ─► site estático no celular
```

O site lê um **snapshot diário** (`dataset.json`, ~60 KB compactado) em vez de consultar o banco a cada visita.
Abre rápido no 4G, custa zero para hospedar e continua no ar mesmo se o servidor da prefeitura cair.
O Supabase guarda o histórico, serve a busca em todos os anos (`buscar_gastos`) e pode alimentar outros usos.

### Banco (Supabase)

- Tabelas: `empenhos`, `licitacoes` + `licitacao_itens`, `fornecedores`, `contratos` + `aditivos`, `diarias`,
  `alertas_auditoria`, `parametros`, `sync_runs`.
- Busca em português sem acento (`pt_unaccent` + `pg_trgm`): "combustivel" acha "combustíveis", "asfal" acha "asfalto".
- Views materializadas para os cards: `mv_resumo_anual`, `mv_gasto_mensal`, `mv_gasto_categoria`,
  `mv_ranking_fornecedores`, `mv_precos_unitarios`, atualizadas por `atualizar_paineis()` ao fim da ingestão.
- RLS ligado em tudo. O público lê; só a ingestão escreve. **CPF completo e JSON bruto nunca são públicos**:
  o papel `anon` não tem acesso às colunas `cpf_cnpj` e `raw` (testado em `npm run test:sql`).

Para aplicar: cole `supabase/migrations/0001_schema.sql` no SQL Editor do projeto, ou use `supabase db push`.

## Publicar no GitHub Pages

O workflow `.github/workflows/pages.yml` faz tudo: instala, gera o site com o endereço certo
(`https://SEU-USUARIO.github.io/NOME-DO-REPO/`) e publica. Roda a cada push na `main`, todo dia às 6h17 e quando você mandar.

1. Crie um repositório (ex.: `olho-vivo-gaurama`) e envie o conteúdo desta pasta para a branch `main`.
2. No repositório: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Abra a aba **Actions** e espere o "Publicar no GitHub Pages" ficar verde. O link aparece no próprio job.

Pronto: o site já funciona com os dados de exemplo (com o aviso amarelo no topo).

### Dados oficiais

A sincronização já vem ligada: roda todo dia às 6h17, no disparo manual e em pushes com `[sincronizar]` na mensagem.
Opcional, em **Settings → Secrets and variables → Actions**: `TCE_EMPENHOS_CSV_URL` (variável) para datas exatas e pagamentos,
`DATABASE_URL` (secret) para gravar no Supabase e `SINCRONIZAR = false` para desligar. Se ela falhar (servidor da prefeitura fora do ar,
TCE sem arquivo do dia), o site é publicado com o último snapshot bom: ele nunca fica vazio.
O snapshot novo é salvo de volta em `public/dados/`, então o histórico fica no próprio repositório.

Domínio próprio: configure em Settings → Pages → Custom domain; o workflow ajusta o endereço sozinho.

## Conectar os dados reais

```bash
cp .env.example .env      # preencha DATABASE_URL, TCE_EMPENHOS_CSV_URL, SYS523_ENTIDADES
npm run ingest -- --ano 2026
npm run build
```

A sincronização leva uns 3 minutos por causa do limite de 1 chamada por minuto da API.
No GitHub Pages isso já está automatizado (seção acima). Se o servidor da prefeitura recusar conexões vindas
dos servidores do GitHub, rode o mesmo comando numa máquina ou VPS no Brasil (ou num fluxo do n8n) e faça push
do `public/dados/`: o push republica o site.

## Avisos automáticos (Radar)

| Regra | Quando aparece | Nível |
|---|---|---|
| Várias compras seguidas | 3+ dispensas da mesma empresa e área em 30 dias, cada uma abaixo do limite, somando acima dele | Vale conferir |
| Aditivo de valor | Acréscimos acima de 25% do contrato (50% em reforma), ou 2+ aditivos de valor | Vale conferir / Para saber |
| Empresa aberta há pouco tempo | CNPJ aberto até 180 dias antes da primeira venda | Para saber |
| Preço por unidade acima do usual | Item comparável 20% acima da mediana das compras do município | Para saber |
| Compra sem licitação de valor alto | Dispensa/inexigibilidade que soma mais que o limite de dispensa | Para saber |
| Um fornecedor concentra os gastos | Uma empresa com 60%+ de uma área (área com R$ 100 mil+) | Para saber |

Os limiares ficam em `ingest/config.ts` (`REGRAS`). Todo aviso descreve um fato com números e o empenho de
origem, explica por que pode ter justificativa legal e **nunca** usa palavras como fraude, desvio ou
superfaturamento.

## Privacidade (LGPD)

- CPF de pessoa física aparece sempre mascarado (`***.456.789-**`), no site e na view pública.
- Nomes de servidores em diárias são informação pública (Lei de Acesso à Informação), mas os dados de exemplo
  usam só cargo e um número.

## Próximos passos sugeridos

1. Confirmar entidades e parâmetros na página de dados públicos de Gaurama.
2. Confirmar o layout do CSV do TCE-RS e ajustar `ALIASES`.
3. Exportar diárias e contratos/aditivos (portal ou LicitaCon) e apontar `DIARIAS_CSV` e `CONTRATOS_JSON`.
4. Publicar o site e definir `NEXT_PUBLIC_SITE_URL` para o link de compartilhamento no WhatsApp.

## Salários dos servidores

A guia **Salários** vem da página "Relação de Servidores/Remunerações" do Portal da Transparência
(`scripts/servidores.py`, rodado pelo GitHub Actions antes do `ingest`). Mostra o salário **bruto** do mês mais
recente, a função, o setor, o vínculo (concursado, contrato temporário, cargo em comissão, agente político) e
as funções gratificadas (FG). Por privacidade, a coleta não lê descontos, junta em "outros" parcelas que revelam
vida pessoal (salário-maternidade, abono de aniversário) e não lista por nome aposentados, pensionistas,
estagiários e menores aprendizes (só os totais).

## Fotos ilustrativas dos itens

Cada item comprado cai num tipo de produto (`ingest/fotos-categorias.json`, regras sobre a descrição). Cada tipo tem
uma foto de licença livre do Wikimedia Commons escolhida à mão (`public/fotos/`, créditos em
`ingest/fotos-escolhidas.json`, gravados por `scripts/escolher_fotos.py`). O site avisa que a foto é do tipo de
produto, não do item comprado, e mostra autor e licença. Serviços e itens sem tipo ficam sem foto.

## Câmara de Vereadores

A mesma página do portal tem o campo "Entidade": o coletor (`scripts/servidores.py`) lê a folha da Prefeitura
e a da Câmara Municipal de Vereadores. Na guia Salários, um seletor alterna entre as duas.

## Aviso de site em teste

Todas as telas e gavetas mostram no rodapé a faixa "Em teste: em desenvolvimento, com dados públicos.
Não é site oficial." (`components/MarcaDagua.tsx`). O texto compartilhado no WhatsApp leva o mesmo aviso.

## Desempenho no celular

- Cada página já sai da compilação desenhada, com a fatia de dados que ela mostra embutida no HTML
  (`app/dados-iniciais.ts`): a primeira tela aparece antes do JavaScript.
- Os dados ficam em `public/dados/`: `resumo.json` (pequeno), `extrato.json` (todos os gastos e empresas,
  baixado só quando alguma tela precisa), `compras.json` (itens, ao abrir um gasto) e `pessoal.json` (salários).
- Listas longas mostram 40 a 50 linhas por vez ("Mostrar mais") e o navegador só desenha o que está na tela.
- Fonte própria só com o alfabeto latino, CSS dentro do HTML, botão Voltar do celular fecha as gavetas
  e o site pode ser instalado na tela inicial (manifest e ícones).

## Testes

```bash
npm test                 # testes de unidade (rodam também no GitHub Actions antes de publicar)
npm run test:sql         # banco de dados (PGlite)
NEXT_PUBLIC_BASE_PATH=/olho-vivo-gaurama npm run build && npm run test:e2e   # celular, ponta a ponta (Playwright)
```
