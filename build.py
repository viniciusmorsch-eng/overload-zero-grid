# Gera index.html juntando src/template.html com o motor de cálculo src/model.js
t=open('src/template.html',encoding='utf-8').read().replace('background:url(#hatch);','')
m=open('src/model.js',encoding='utf-8').read()
open('index.html','w',encoding='utf-8').write(t.replace('/*MODEL*/',m))
