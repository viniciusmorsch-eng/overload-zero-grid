// Gera index.html juntando src/template.html com o motor de cálculo src/model.js.
// Uso: node scripts/build.mjs   (ou: npm run build)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tpl = readFileSync(join(root, 'src/template.html'), 'utf8');
const model = readFileSync(join(root, 'src/model.js'), 'utf8');
if (!tpl.includes('/*MODEL*/')) throw new Error('src/template.html sem o marcador /*MODEL*/');
writeFileSync(join(root, 'index.html'), tpl.replace('/*MODEL*/', () => model));
console.log('index.html gerado');
