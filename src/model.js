// ===== Modelo de simulação (passo de 10 min, dias-tipo por mês) =====
const MD=[31,28,31,30,31,30,31,31,30,31,30,31];
const ND=[17,47,75,105,135,162,198,228,258,288,318,344];
const ST=144, DT=24/ST, NC=16, RAD=Math.PI/180;

function betaQ(mu,nu,n){
  if(mu>=0.985) return Array(n).fill(Math.min(mu,1));
  const a=Math.max(mu*nu,0.05), b=Math.max((1-mu)*nu,0.05), N=800, cdf=new Float64Array(N);
  let s=0;
  for(let i=0;i<N;i++){const x=(i+.5)/N; s+=Math.exp((a-1)*Math.log(x)+(b-1)*Math.log(1-x)); cdf[i]=s;}
  const out=[]; let i=0;
  for(let j=0;j<n;j++){const q=(j+.5)/n*s; while(i<N-1&&cdf[i]<q)i++; out.push((i+.5)/N);}
  let lo=0.3,hi=4;
  for(let it=0;it<40;it++){const c=(lo+hi)/2; let m=0; for(const v of out)m+=Math.min(1,v*c); m/=n; if(m<mu)lo=c; else hi=c;}
  const c=(lo+hi)/2; return out.map(v=>Math.min(1,v*c));
}
function nrm(tilt,az){const b=tilt*RAD,g=az*RAD;return [Math.sin(b)*Math.sin(g),Math.sin(b)*Math.cos(g),Math.cos(b)];}

// geometria + céu claro (Meinel) para o dia médio do mês
function sunMonth(p,m){
  const n=ND[m], d=23.45*Math.sin(RAD*360*(284+n)/365)*RAD, phi=p.lat*RAD;
  const E0=1367*(1+0.033*Math.cos(RAD*360*n/365));
  const B=RAD*360*(n-81)/364, eot=9.87*Math.sin(2*B)-7.53*Math.cos(B)-1.5*Math.sin(B);
  const nA=nrm(p.tilt,p.az), nB=nrm(p.tiltB,p.azB), g=[];
  for(let i=0;i<ST;i++){
    const t=(i+.5)*DT, ts=t+(p.lon-15*p.tz)/15+eot/60, w=(ts-12)*15*RAD;
    const cz=Math.sin(phi)*Math.sin(d)+Math.cos(phi)*Math.cos(d)*Math.cos(w);
    if(cz<=0.02){g.push(null);continue;}
    const E=-Math.cos(d)*Math.sin(w), N=Math.cos(phi)*Math.sin(d)-Math.sin(phi)*Math.cos(d)*Math.cos(w);
    const zd=Math.acos(cz)/RAD, am=1/(cz+0.50572*Math.pow(96.07995-zd,-1.6364));
    const dni=E0*Math.pow(0.7,Math.pow(am,0.678)), dhi=0.1*dni, ghi=dni*cz+dhi;
    g.push({cz,ghi,dhi,ctA:E*nA[0]+N*nA[1]+cz*nA[2],ctB:E*nB[0]+N*nB[1]+cz*nB[2]});
  }
  return g;
}
// irradiância no plano para céu com índice relativo k (1 = céu claro)
function poa(k,s,ct,tilt,alb){
  const kd0=s.dhi/s.ghi, kd=kd0+(1-kd0)*Math.min(1,Math.max(0,(1-k)/0.75));
  const G=k*s.ghi, D=kd*G, dn=(G-D)/s.cz, cb=Math.cos(tilt*RAD);
  return dn*Math.max(ct,0)+D*(1+cb)/2+G*alb*(1-cb)/2;
}
// dias-tipo: NC classes de índice diário; cada uma em 2 estados (aberto k=1 / encoberto)
function classes(Kb,p){
  const ks=betaQ(Kb,p.nu,NC), out=[];
  for(const k of ks){const kl=k*(1-p.mI), f=kl<1?(k-kl)/(1-kl):1; out.push([[1,f/NC],[kl,(1-f)/NC]]);}
  return out;
}
function prep(p){
  const pdc=new Float32Array(12*NC*2*ST), w=new Float64Array(12*NC*2), info=[];
  for(let m=0;m<12;m++){
    const g=sunMonth(p,m), Ta=p.temp[m], H=p.hsp[m];
    const meanDay=Kb=>{let t=0; for(const cl of classes(Kb,p))for(const [k,wt] of cl)for(const s of g){if(!s)continue; t+=wt*(p.dtype==='poa'?poa(k,s,s.ctA,p.tilt,p.alb):k*s.ghi)*DT/1000;} return t;};
    let lo=0.02,hi=1, capped=false;
    if(meanDay(1)<H){capped=true; lo=hi=1;}
    else for(let it=0;it<26;it++){const c=(lo+hi)/2; if(meanDay(c)<H)lo=c; else hi=c;}
    const Kb=(lo+hi)/2, cls=classes(Kb,p);
    let gh=0,pa=0,hcs=0; for(const s of g)if(s)hcs+=s.ghi*DT/1000;
    cls.forEach((cl,j)=>cl.forEach(([k,wt],st)=>{
      const idx=(m*NC+j)*2+st; w[idx]=wt;
      for(let i=0;i<ST;i++){
        const s=g[i]; if(!s)continue;
        const ga=poa(k,s,s.ctA,p.tilt,p.alb), gb=p.fB>0?poa(k,s,s.ctB,p.tiltB,p.alb):0;
        const fa=ga/1000*(1+p.gam*(Ta+(p.noct-20)/800*ga-25)), fb=gb/1000*(1+p.gam*(Ta+(p.noct-20)/800*gb-25));
        pdc[idx*ST+i]=(1-p.lossDC)*((1-p.fB)*fa+p.fB*fb);
        gh+=wt*k*s.ghi*DT/1000; pa+=wt*ga*DT/1000;
      }
    }));
    info.push({Kb,capped,ghi:gh,poa:pa,hcs});
  }
  return {pdc,w,info};
}
// carga do modo Média: curva do perfil (formato) + 12 consumos mensais (kWh).
// Devolve a curva de dia útil em kW (escala da média dos meses) e o multiplicador por mês
// que faz cada mês somar o consumo informado. wd = dias úteis/mês, we = fim de semana (fração do útil).
function loadMonthly(shape,kwh,wd,we){
  const sh=shape.reduce((a,b)=>a+Math.max(0,b),0), q=kwh.map(v=>Math.max(0,+v||0)), mean=q.reduce((a,b)=>a+b,0)/12;
  const eq=MD.map(d=>{const w=Math.min(Math.max(0,wd),d);return (w+(d-w)*Math.max(0,we))*sh;}); // kWh do mês com curva de 1 kW
  const ann=eq.reduce((a,b)=>a+b,0), k=ann>0?mean*12/ann:0, load=shape.map(x=>Math.max(0,x)*k);
  const sz=eq.map((e,m)=>e*k>0?q[m]/(e*k):0);
  return {load,sz};
}
function loadsFor(p,m){
  const Lw=new Float64Array(ST), Le=new Float64Array(ST);
  for(let i=0;i<ST;i++){const L=p.load[Math.floor(i*DT)]*p.sz[m]; Lw[i]=L; Le[i]=L*p.we;}
  return [Lw,Le];
}
// c = {kwpOn, acOn, kwpZ, acZ}
function simulate(p,P,c){
  const eta=p.eta, la=1-p.lossAC, mg=1-p.margin, zgFirst=p.prio==='zg', months=[];
  const T={dc:0,clip:0,curt:0,gen:0,self:0,inj:0,zg:0,cons:0,imp:0,cred:0,sur:0,val:0};
  for(let m=0;m<12;m++){
    const days=MD[m], wd=Math.min(p.wd,days), we=days-wd, [Lw,Le]=loadsFor(p,m);
    let cons=0; for(let i=0;i<ST;i++)cons+=(wd*Lw[i]+we*Le[i])*DT;
    const a={dc:0,clip:0,curt:0,gen:0,self:0,inj:0,zg:0,cons};
    for(let idx=m*NC*2;idx<(m+1)*NC*2;idx++){
      const wt=P.w[idx], base=idx*ST; if(wt<=0)continue;
      for(let i=0;i<ST;i++){
        const p1=P.pdc[base+i]; if(p1<=0)continue;
        const kd=wt*days*DT, dcOn=p1*c.kwpOn*eta, acOn=Math.min(dcOn,c.acOn), on=acOn*la;
        a.dc+=p1*(c.kwpOn+c.kwpZ)*kd; a.clip+=(dcOn-acOn)*kd;
        let zav=0;
        if(c.kwpZ>0){const dz=p1*c.kwpZ*eta, az=Math.min(dz,c.acZ); a.clip+=(dz-az)*kd; zav=az*la;}
        for(let t=0;t<2;t++){
          const nd=t?we:wd; if(!nd)continue;
          const L=t?Le[i]:Lw[i]; let zu,sOn;
          if(zgFirst){zu=Math.min(zav,L*mg); sOn=Math.min(on,L-zu);}
          else{sOn=Math.min(on,L); zu=Math.min(zav,(L-sOn)*mg);}
          const k=wt*nd*DT;
          a.self+=(sOn+zu)*k; a.inj+=(on-sOn)*k; a.zg+=zu*k; a.curt+=(zav-zu)*k; a.gen+=(on+zu)*k;
        }
      }
    }
    a.imp=a.cons-a.self; a.cred=p.limit?Math.min(a.inj,a.imp):a.inj; a.sur=a.inj-a.cred;
    a.val=a.self*p.va+a.cred*p.vi;
    months.push(a); for(const k in T)T[k]+=a[k];
  }
  return {months,T};
}
// curva de potência de um dia (média do mês ou dia de céu claro), dia útil
function daySeries(p,P,c,m,mode){
  const eta=p.eta, la=1-p.lossAC, mg=1-p.margin, [Lw]=loadsFor(p,m);
  const R={on:new Float64Array(ST),zu:new Float64Array(ST),loss:new Float64Array(ST),load:Lw};
  const list=mode==='clear'?[[(m*NC+NC-1)*2,1]]:Array.from({length:NC*2},(_,q)=>[m*NC*2+q,P.w[m*NC*2+q]]);
  for(const [idx,wt] of list){
    for(let i=0;i<ST;i++){
      const p1=P.pdc[idx*ST+i]; if(p1<=0)continue;
      const dcOn=p1*c.kwpOn*eta, acOn=Math.min(dcOn,c.acOn), on=acOn*la; let loss=(dcOn-acOn)*la, zav=0;
      if(c.kwpZ>0){const dz=p1*c.kwpZ*eta, az=Math.min(dz,c.acZ); loss+=(dz-az)*la; zav=az*la;}
      const L=Lw[i]; let zu;
      if(p.prio==='zg')zu=Math.min(zav,L*mg); else zu=Math.min(zav,Math.max(0,L-Math.min(on,L))*mg);
      R.on[i]+=on*wt; R.zu[i]+=zu*wt; R.loss[i]+=(loss+zav-zu)*wt;
    }
  }
  return R;
}
