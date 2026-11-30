# Overload × Zero Grid

Calculadora de estudo de geração fotovoltaica que compara:

- **Só on-grid** com overload alto (ex.: 100%), que perde energia em clipping no verão;
- **On-grid com overload menor + sistema zero grid** com o restante dos módulos, que só gera o que a
  carga consome na hora.

Mostra energia aproveitada, clipping, zero grid sem carga, valor em R$, payback do custo adicional,
curva de potência do dia, ganho mês a mês, a melhor divisão de módulos e gera um relatório em PDF.

**Site:** https://viniciusmorsch-eng.github.io/overload-zero-grid/

## Desenvolvimento

```bash
npm install
npx playwright install chromium   # só na primeira vez
npm run build                     # gera index.html a partir de src/
npm test                          # build + testes do modelo e da página
```

Edite `src/template.html` (interface) e `src/model.js` (cálculo); `index.html` é gerado.
Push na `main` publica no GitHub Pages. Detalhes em [CLAUDE.md](CLAUDE.md).

Valores de exemplo (irradiação de Jaraguá do Sul/SC, tarifas, custo) são aproximados. Estudo
comparativo: confirme a geração final no PVsyst/PV*SOL.
