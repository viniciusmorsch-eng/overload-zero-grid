// Testes do motor de cálculo (src/model.js), sem navegador.
// Uso: node tests/model.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const code = readFileSync(new URL('../src/model.js', import.meta.url), 'utf8');
const ctx = vm.createContext({ Math, Float32Array, Float64Array, Array, Number });
vm.runInContext(code + '\nthis.M={prep,simulate,daySeries,loadMonthly,MD,ST,DT,NC};', ctx);
const { prep, simulate, daySeries, loadMonthly } = ctx.M;

// Exemplo padrão da calculadora (Jaraguá do Sul/SC, indústria 1 turno, pico 60 kW)
const shape = [.12,.12,.12,.12,.12,.12,.3,1,1,1,1,.75,.9,1,1,1,1,.45,.15,.12,.12,.12,.12,.12];
const base = {
  lat: -26.48, lon: -49.07, tz: -3, tilt: 10, az: 0, fB: 0, tiltB: 10, azB: 0, alb: .2, dtype: 'ghi',
  hsp: [5.22,5.05,4.48,3.82,3.17,2.80,2.88,3.56,3.55,4.10,5.05,5.40], temp: [28,28,27,24,21,19,18,20,21,23,25,27],
  nu: 4, mI: .5, gam: -.0034, noct: 44, lossDC: .06, eta: .975, lossAC: .01,
  load: shape.map(x => x * 60), sz: Array(12).fill(1), wd: 22, we: .25,
  prio: 'zg', margin: .03, va: .85, vi: .68, limit: false,
};
let ok = 0;
const t = (nome, fn) => { fn(); ok++; console.log('ok -', nome); };

const P = prep(base);
const K = 246 * .61;
const A = simulate(base, P, { kwpOn: K, acOn: 75, kwpZ: 0, acZ: 0 });
const B = simulate(base, P, { kwpOn: 164 * .61, acOn: 75, kwpZ: 82 * .61, acZ: 50 });
const L = simulate(base, P, { kwpOn: K, acOn: 1e6, kwpZ: 0, acZ: 0 });

t('irradiação calibrada bate com a informada (GHI)', () => {
  P.info.forEach((m, i) => assert.ok(Math.abs(m.ghi - base.hsp[i]) < 0.02, `mês ${i + 1}: ${m.ghi} × ${base.hsp[i]}`));
});
t('produtividade sem limite de inversor entre 1.150 e 1.500 kWh/kWp', () => {
  const y = L.T.gen / K; assert.ok(y > 1150 && y < 1500, String(y));
});
t('overload de 100% gera clipping entre 8% e 25% da energia CC', () => {
  const c = A.T.clip / A.T.dc; assert.ok(c > .08 && c < .25, String(c));
});
t('balanço fecha: CC = aproveitada + clipping + sem carga + conversão', () => {
  for (const R of [A, B]) {
    const conv = R.T.dc - R.T.gen - R.T.clip - R.T.curt;
    assert.ok(conv >= 0 && conv / R.T.dc < .05, String(conv / R.T.dc));
  }
});
t('cenário de exemplo: on-grid + zero grid aproveita mais que só on-grid', () => {
  assert.ok(B.T.gen > A.T.gen);
  assert.equal(Math.round(B.T.gen - A.T.gen), 22950);
});
t('zero grid nunca passa da carga (prioridade zero grid)', () => {
  assert.ok(B.T.zg <= B.T.cons + 1e-6);
});
t('prioridade on-grid primeiro aproveita menos zero grid que zero grid primeiro', () => {
  const B2 = simulate({ ...base, prio: 'on' }, P, { kwpOn: 164 * .61, acOn: 75, kwpZ: 82 * .61, acZ: 50 });
  assert.ok(B2.T.zg < B.T.zg);
});
t('sem carga o zero grid não aproveita nada', () => {
  const p0 = { ...base, load: Array(24).fill(0) };
  const R = simulate(p0, prep(p0), { kwpOn: 100, acOn: 75, kwpZ: 50, acZ: 50 });
  assert.equal(R.T.zg, 0); assert.ok(R.T.curt > 0);
});
t('valores extremos não geram NaN', () => {
  for (const c of [{ kwpOn: 0, acOn: 0, kwpZ: 0, acZ: 0 }, { kwpOn: 1e-3, acOn: 75, kwpZ: 1e-3, acZ: 50 }, { kwpOn: 1e5, acOn: 1, kwpZ: 1e5, acZ: 1 }]) {
    const R = simulate(base, P, c); for (const v of Object.values(R.T)) assert.ok(Number.isFinite(v), JSON.stringify(c));
  }
});
t('curva do dia de céu limpo respeita o limite CA do inversor', () => {
  const d = daySeries(base, P, { kwpOn: K, acOn: 75, kwpZ: 0, acZ: 0 }, 0, 'clear');
  assert.ok(Math.max(...d.on) <= 75 * (1 - base.lossAC) + 1e-9);
});
t('modo Média com 12 consumos: cada mês soma o consumo informado', () => {
  const kwh = [9000, 8500, 9800, 9200, 8800, 8000, 7900, 8600, 8900, 9400, 9100, 9600];
  const C = loadMonthly(shape, kwh, 22, .25);
  const R = simulate({ ...base, load: C.load, sz: C.sz }, P, { kwpOn: K, acOn: 75, kwpZ: 0, acZ: 0 });
  R.months.forEach((m, i) => assert.ok(Math.abs(m.cons - kwh[i]) < 1e-6 * kwh[i], `mês ${i + 1}: ${m.cons} × ${kwh[i]}`));
});
t('modo Média: 12 consumos iguais somam o total do ano; tudo zero não quebra', () => {
  const C = loadMonthly(shape, Array(12).fill(1500), 22, .25);
  C.sz.forEach((v, i) => assert.ok(Math.abs(v - 1) < .1, `mês ${i + 1}: ${v}`));
  const R = simulate({ ...base, load: C.load, sz: C.sz }, P, { kwpOn: K, acOn: 75, kwpZ: 0, acZ: 0 });
  assert.ok(Math.abs(R.T.cons - 18000) < 1e-6);
  const Z = loadMonthly(shape, Array(12).fill(0), 22, .25);
  assert.ok([...Z.load, ...Z.sz].every(v => v === 0));
});
console.log(`\n${ok} testes do modelo passaram`);
