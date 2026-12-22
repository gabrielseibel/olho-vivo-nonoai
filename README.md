# Olho Vivo Nonoai

Os gastos da Prefeitura de Nonoai/RS (IBGE 4312708) em linguagem simples, no celular.
Funciona como um extrato bancário: quanto foi gasto, com quem, o que foi comprado sem licitação,
e avisos automáticos com números oficiais para conferir. Mesmo projeto do Olho Vivo Nonoai,
com a coleta adaptada ao portal da transparência de Nonoai (sistema Sinsoft).

Site: https://gabrielseibel.github.io/olho-vivo-nonoai/ (em teste, feito com dados públicos; não é canal oficial da prefeitura).

## Rodar agora

```bash
npm install
pip install beautifulsoup4
python3 scripts/coletar_sinsoft.py --ano 2026   # portal → ingest/cache/sinsoft/2026/
npm run ingest -- --ano 2026                    # cache → public/dados/2026/ (o site)
npm run dev                                     # http://localhost:3000
npm run build                                   # site estático em out/
```

Requer Node 20 ou mais novo e Python 3.

## Dados oficiais (portal Sinsoft, conferido em 14/12/2026)

Portal: https://sistema.sinsoft.com.br/portal.nonoai-rs/ (ASP.NET com grades DevExpress). O coletor
(`scripts/coletar_sinsoft.py`) entra pela página inicial, escolhe o ano no cabeçalho ("PERÍODO") e usa os
botões de exportar (TXT/CSV) de cada grade; detalhes vêm por postback com a linha focada, e as grades com
várias páginas são paginadas por postback.

| Fonte no portal | O que vem |
|---|---|
| Despesa por departamento → ficha de cada departamento | **Cada empenho, liquidação e pagamento** do ano, com secretaria, rubrica (tipo de despesa), programa/atividade, credor, data e valores. Em 2026: 44.638 lançamentos, 13.381 empenhos, R$ 102.211.229,11 (bate com o total do portal). |
| Licitações | Licitações e dispensas do ano, itens homologados, vencedores (com CNPJ) e os empenhos de cada uma. |
| Contratos e aditivos | Com CNPJ do contratado: é daqui (e das licitações) que sai o CNPJ dos credores, pelo nome. |
| Despesas por favorecido | Lista de credores do ano, com código. |
| Diárias | Cargo, datas, destino, motivo e valor (o nome do servidor não é guardado). |
| Informações dos servidores | Folha publicada em PDF (o coletor baixa os arquivos; a leitura do PDF para a aba Salários ainda falta). |
| API de dados abertos (`solucoes.sinsoft.com.br`) | Pagamentos por empenho. Usada nos anos anteriores, em que as páginas de despesa do portal dão erro: aí o site mostra valores e datas de liquidação, sem secretaria nem descrição. |

**Comparação com o ano anterior.** 2024 e 2025 só têm a API, que soma cada despesa na data da liquidação; 2026 soma os
empenhos (inclusive o que ainda não foi entregue). Para não misturar os critérios, o selo, o gráfico mensal e as páginas
de mês de 2026 comparam só o valor **liquidado**, pela API nos dois anos e até o mesmo dia (`compararEntregue`).

O portal **não** traz o CNPJ do credor nem uma descrição do empenho (o histórico é o nome do credor). O site
descreve cada gasto pelo objeto da licitação ligada ou, sem ela, pelo tipo de despesa e o programa/atividade.
Credor sem CNPJ conhecido e sem sinal de empresa no nome aparece como "Pessoa física".

**Privacidade.** CPF sempre mascarado. Nomes de pacientes em motivos de diária e objetos viram "(nome omitido)".

**Atualização.** O workflow "Publicar no GitHub Pages" roda de hora em hora até a coleta do dia dar certo
(o portal às vezes sai do ar) e só publica quando há os lançamentos completos do ano corrente.

## Estrutura

```
olho-vivo-nonoai/
├── app/                    Next.js (App Router): layout e as 4 rotas /, /gastos, /empresas, /radar
├── components/             Telas e componentes (independentes do Next; a prévia usa os mesmos)
│   ├── screens/            Resumo, Gastos, Empresas, Radar
│   ├── Gasto.tsx           Linha do extrato, detalhe, WhatsApp e documento oficial
│   ├── Detalhes.tsx        Gaveta com pilha (empresa → gasto → empresa…)
│   ├── Sheet.tsx           Bottom sheet acessível (Esc, arrastar, foco)
│   └── labels.ts           Tradução cidadã dos termos contábeis
├── lib/types.ts            Formato do dataset que o frontend lê
├── ingest/                 Sincronização (Node/TypeScript)
│   ├── sources/            sinsoft.ts (portal de Nonoai), BrasilAPI (CNPJ); sys523/TCE-RS ficaram do projeto de Gaurama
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

1. Crie um repositório (ex.: `olho-vivo-nonoai`) e envie o conteúdo desta pasta para a branch `main`.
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

1. Confirmar entidades e parâmetros na página de dados públicos de Nonoai.
2. Confirmar o layout do CSV do TCE-RS e ajustar `ALIASES`.
3. Exportar diárias e contratos/aditivos (portal ou LicitaCon) e apontar `DIARIAS_CSV` e `CONTRATOS_JSON`.
4. Publicar o site e definir `NEXT_PUBLIC_SITE_URL` para o link de compartilhamento no WhatsApp.

## Salários dos servidores

> Seção herdada do Olho Vivo Gaurama (portal sys523). Em Nonoai a folha sai em PDF e ainda não é lida.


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

> Seção herdada do Olho Vivo Gaurama (portal sys523). Em Nonoai a folha sai em PDF e ainda não é lida.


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
NEXT_PUBLIC_BASE_PATH=/olho-vivo-nonoai npm run build && npm run test:e2e   # celular, ponta a ponta (Playwright)
```
