# Overload × Zero Grid — instruções para o Claude Code

Calculadora web de **estudo de geração fotovoltaica** da Solturi (Vinicius Morsch, Analista Técnico).
Compara duas configurações de sistema, cada uma com seus próprios módulos e inversores:

- **A · Só on-grid**: sistema próprio (inversores e módulos informados no bloco A), normalmente com
  overload alto (ex.: 100%), o que gera clipping no verão.
- **B · On-grid + zero grid**: o on-grid com overload menor (ex.: 30–50%) e o restante dos módulos
  num inversor **zero grid** (anti-injeção), que só gera o que a carga consome na hora.

A pergunta que a ferramenta responde: vale a pena tirar módulos do on-grid e colocar num zero grid?
Ela mostra energia aproveitada, clipping, energia do zero grid perdida por falta de carga, valor em
R$, payback do custo adicional e a melhor divisão (varredura em kWp).

Público: engenheiros e representantes da Solturi. Toda a interface, textos, commits e PDF em
**português do Brasil**, com números no formato brasileiro (1.234,5).

## Onde está publicado

- Repositório: `github.com/viniciusmorsch-eng/overload-zero-grid` (público).
- Site: **https://viniciusmorsch-eng.github.io/overload-zero-grid/** — GitHub Pages servindo a raiz
  da branch `main`. **Todo push na `main` publica em ~1 minuto.** Não há ambiente de teste: rode os
  testes antes de dar push.
- Existe também uma cópia como artifact no Claude.ai (feita antes da mudança para o Claude Code); ela
  não é atualizada pelo repositório. O site do GitHub Pages é a versão oficial.

## Estrutura

```
index.html          ← GERADO. Não edite à mão: é o que o GitHub Pages serve.
src/template.html   ← interface: CSS, HTML e todo o JavaScript da página (marcador /*MODEL*/)
src/model.js        ← motor de cálculo puro (sem DOM), testável no Node
scripts/build.mjs   ← junta template + model em index.html  (npm run build)
build.py            ← mesma coisa em Python, para quem não tem Node
tests/model.test.mjs← testes do motor (node puro)
tests/ui.test.mjs   ← testes da página no Chromium (Playwright): erros, travamento, larguras, PDF
```

A página é um único HTML autocontido, sem framework e sem build de bundler. O único recurso externo
são as fontes do Google e, só no clique de "Salvar PDF", jsPDF 2.5.1 + jspdf-autotable 3.8.2 vindos
do jsDelivr.

## Fluxo de trabalho

1. Edite `src/template.html` e/ou `src/model.js`.
2. `npm run build` (ou `python build.py`) para regenerar `index.html`.
3. `npm test` — build + testes do modelo + testes de interface.
   Primeira vez na máquina: `npm install` e `npx playwright install chromium`
   (ou defina `CHROME_PATH` apontando para um Chrome/Edge instalado).
4. Commit com mensagem em português simples, dizendo o que muda para quem usa
   (ex.: "Curva do dia ganha a opção Média anual"), e push na `main`.
5. Depois do push, confira o site publicado (cache: abra com `?v=<algo>` no fim do endereço).

Sempre commite `index.html` junto com as mudanças em `src/`.

## Motor de cálculo (src/model.js)

- Passo de 10 min (`ST=144` por dia). Cada mês é um dia médio (`ND`) com **16 tipos de dia**
  (`NC`), cujos índices de céu claro seguem uma distribuição Beta com média calibrada por bisseção
  para bater com a irradiação mensal informada (GHI horizontal ou no plano dos módulos).
- Cada tipo de dia tem **dois estados**: céu aberto (k=1) e encoberto, misturados pelo parâmetro
  "Intermitência de nuvens" (`mI`). Isso existe para não subestimar o clipping: com média suave, os
  picos de sol entre nuvens somem.
- Céu limpo por Meinel; transposição com direta + difusa isotrópica + albedo; difusa cresce quando o
  céu fecha; temperatura de célula por NOCT; até duas orientações (`fB` = fração na orientação 2).
- `prep(p)` gera, por mês/tipo/estado/passo, a potência CC por kWp (`pdc`) e os pesos (`w`).
- `simulate(p, P, c)` com `c = {kwpOn, acOn, kwpZ, acZ}`:
  - on-grid: `min(CC·η, acOn)`; o excedente é **clipping**.
  - zero grid: idem no próprio inversor e, além disso, limitado à carga do instante × (1 − margem).
    Prioridade `zg`: o zero grid atende a carga primeiro (TC no circuito da carga). Prioridade `on`:
    o on-grid atende primeiro e o zero grid cobre só o que faltar (TC no ponto de conexão).
    O que o zero grid deixa de gerar é `curt` ("zero grid sem carga").
  - Valor: autoconsumo × tarifa cheia + injeção × crédito (opção de limitar créditos ao consumo).
  - Devolve meses e totais: `dc, clip, curt, gen, self, inj, zg, cons, imp, cred, sur, val`.
- `daySeries` gera a curva de um dia (dia de céu limpo ou dia médio), sempre com carga de dia útil.

Os testes do modelo travam o resultado do exemplo padrão em **+22.950 kWh/ano** (B − A). Se uma
mudança proposital no modelo alterar esse número, atualize o teste e diga isso no commit.

## Interface (src/template.html)

- Estado em `S`, salvo no `localStorage` com a chave **`ovzg1`**, **só depois** de um cálculo
  concluído (`run()` → `render()` → `save()`). Abrir o site com `#reset` apaga o estado salvo.
- Sistemas: `S.a` (cenário A), `S.on` e `S.zg` (cenário B), cada um `{inv:[kW,...], mod:[[quantidade, Wp], ...]}`,
  desenhados por `drawSys()` com botões de adicionar/remover linha. A e B são independentes (podem ter
  quantidades de módulos e inversores diferentes). Migrações no carregamento — mantenha-as: formato antigo
  (`wp, n, nz, invA, invB, invZ...`) e estado sem `S.a` (A vira a soma dos módulos do on-grid + zero grid,
  nos inversores do on-grid, que era a regra antiga).
- Cenários: `cfgA()` = sistema `S.a`; `cfgB(kz)` = `kz` kWp no zero grid, o resto dos kWp do B no
  on-grid. A varredura (`sw`) varia `kz` de 0 ao total do B em 40 passos + o valor atual.
- Carga: modo **Média** (consumo mensal kWh distribuído pelo perfil escolhido — grupo B, sem
  demanda; com `S.cm12` marcado usa os 12 consumos de `S.cmm` via `loadMonthly()` do modelo) ou **Detalhada** (24 valores em kW + sazonalidade mensal). Ver `carga()`.
- Resultados: comparativo final lado a lado (`cmpData()`), barras de destino da energia, curva do
  dia (mês ou média anual, céu limpo ou dia médio), ganho mês a mês, varredura e balanço mensal.
- Helpers: `num()` lê campos com vírgula decimal; `fmt()`, `sgn()`, `fE()` formatam em pt-BR;
  `ovS()/ovT()` mostram overload (ou "DC/CA 0,81" quando abaixo de 1).
- Tema claro/escuro por `light-dark()` e `data-theme` na raiz; precisa ler bem nos dois.
- Gráficos SVG desenhados no tamanho real com `ResizeObserver`.

## Armadilhas já encontradas (não repetir)

- **Laço infinito nos eixos**: quando todos os valores de um gráfico são quase iguais (ex.: módulo de
  5 Wp digitado no meio de "550"), passo de escala minúsculo + `v += passo` nunca termina. Use sempre
  `nice()` + `ticks()` (com limite de marcas), nunca `for(v=lo; v<=hi; v+=st)`.
- Salvar o estado antes de calcular fazia a página travar de novo a cada recarga. Salve depois.
- Rótulos longos com `white-space:nowrap` quebram o layout no celular. Teste em 390 px.
- O PDF usa as fontes padrão do jsPDF (WinAnsi): caracteres fora do Latin-1 (−, ≈, ², aspas curvas)
  passam pelo `T()` antes de ir para o documento.
- O visualizador de artifacts do Claude.ai bloqueia downloads; o PDF funciona no GitHub Pages.

## Testes

`npm test` precisa terminar com "12 testes do modelo passaram" e "8 testes de interface passaram".
Capturas (desktop e celular) e o PDF gerado ficam em `test-output/` (ignorado pelo git) — olhe as
capturas quando mudar layout.

## Ideias combinadas e ainda não feitas

- Grupo B: considerar o custo de disponibilidade (30/50/100 kWh conforme a ligação) na valoração dos
  créditos quando "créditos só valem até o consumo" estiver marcado.
