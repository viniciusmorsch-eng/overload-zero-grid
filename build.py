# Alternativa ao "node scripts/build.mjs" para quem não tem Node.
# Gera index.html juntando src/template.html com o motor de cálculo src/model.js.
t = open('src/template.html', encoding='utf-8').read()
m = open('src/model.js', encoding='utf-8').read()
assert '/*MODEL*/' in t, 'src/template.html sem o marcador /*MODEL*/'
open('index.html', 'w', encoding='utf-8', newline='\n').write(t.replace('/*MODEL*/', m))
print('index.html gerado')
