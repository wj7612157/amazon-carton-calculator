const SITES = {
  na:{id:'na',label:'北美',dimMode:'side',maxSide:63.5,maxWeight:22.7,labelAt:22.7,mechAt:45.4,minDims:[15.2,10,2.5],minWeight:0.15,pallet:{l:120,w:100,maxH:180,maxWeight:680}},
  eu:{id:'eu',label:'欧洲',dimMode:'side',maxSide:63.5,maxWeight:23,labelAt:15,mechAt:45,minDims:[15.2,10,2.5],minWeight:0.15,pallet:{l:120,w:80,maxH:180,maxWeight:500}},
  uk:{id:'uk',label:'英国',dimMode:'side',maxSide:63.5,maxWeight:23,labelAt:15,mechAt:45,minDims:[15.2,10,2.5],minWeight:0.15,pallet:{l:120,w:100,maxH:180,maxWeight:1000}},
  jp:{id:'jp',label:'日本',dimMode:'combo',maxDims:[60,50,50],maxSum:200,maxWeight:40,labelAt:15,mechAt:30,minDims:[18.1,10,2.5],minWeight:0.15,pallet:{l:110,w:110,maxH:110,maxWeight:1000}},
  au:{id:'au',label:'澳洲',dimMode:'side',maxSide:63.5,maxWeight:22.6,labelAt:22.6,mechAt:45,minDims:[15.2,10,2.5],minWeight:0.15,pallet:{l:120,w:100,maxH:180,maxWeight:500}},
  me:{id:'me',label:'中东印新',dimMode:'side',maxSide:63.5,maxWeight:23,labelAt:15,mechAt:45,minDims:[15.2,10,2.5],minWeight:0.15,pallet:{l:120,w:100,maxH:180,maxWeight:500}}
};
const cfg={thickness:0.5,gsm:750,lwExtra:0,gap:0,hExtra:0,divisor:6000,goal:'max',palletH:15,allowSide:0};
const PERMS=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
const LU=v=>String(v)+'cm'; const WU=v=>String(v)+'kg';
const toInner=(o,t,lw,hx)=>[o[0]-2*t-lw,o[1]-2*t-lw,o[2]-2*t-hx];
function tare(outer,gsm){const[L,W,H]=outer;return 2*(L*W+L*H+W*H)/10000*gsm/1000;}

function fitCount(item,cap,gap){
  let best={count:0};
  for(const p of PERMS){
    const l=item[p[0]],w=item[p[1]],h=item[p[2]];
    const nx=Math.floor((cap[0]+gap)/(l+gap));
    const ny=Math.floor((cap[1]+gap)/(w+gap));
    const nz=Math.floor((cap[2]+gap)/(h+gap));
    if(nx<1||ny<1||nz<1)continue;
    const c=nx*ny*nz;
    if(c>best.count){
      const tri=[[cap[0],nx,l,0],[cap[1],ny,w,1],[cap[2],nz,h,2]].sort((A,B)=>B[0]-A[0]);
      best={count:c,dims:tri.map(t=>t[0]),layers:tri.map(t=>t[1]),faces:tri.map(t=>t[2]),axes:tri.map(t=>t[3])};
    }
  }
  return best;
}
function betterCand(a,b){
  if(a.boxes!==b.boxes)return a.boxes<b.boxes;
  const wa=a.boxes*a.gross, wb=b.boxes*b.gross;
  if(Math.abs(wa-wb)>0.02)return wa<wb;
  if(a.exact!==b.exact)return a.exact;
  return a.util>b.util+1e-9;
}
function checkSite(outer,gross,siteId){
  const s=SITES[siteId];
  const d=[...outer].sort((a,b)=>b-a);
  const errs=[],labels=[];
  if(s.dimMode==='side'){
    if(d[0]>s.maxSide+1e-6)errs.push('最长边超限');
  }else{
    const m=s.maxDims;
    if(d[0]>m[0]+1e-6)errs.push('最长边超');
    if(d[1]>m[1]+1e-6)errs.push('次长边超');
    if(d[2]>m[2]+1e-6)errs.push('最短边超');
    if(d[0]+d[1]+d[2]>s.maxSum+1e-6)errs.push('三边和超');
  }
  if(gross>s.maxWeight+1e-6)errs.push('毛重超');
  const md=[...s.minDims].sort((a,b)=>b-a);
  if(d[0]<md[0]-1e-6||d[1]<md[1]-1e-6||d[2]<md[2]-1e-6)errs.push('小于尺寸下限');
  if(gross<s.minWeight-1e-9)errs.push('低于重量下限');
  if(gross>=s.labelAt-1e-9)labels.push('Heavy');
  if(gross>=s.mechAt-1e-9)labels.push('Mech');
  return {ok:errs.length===0,errs,labels};
}
function calcCartonForSku(sku,carton){
  const t=cfg.thickness,gap=cfg.gap,lw=cfg.lwExtra,hx=cfg.hExtra;
  const innerRaw=toInner([carton.l,carton.w,carton.h],t,lw,hx);
  if(innerRaw.some(v=>v<=0))return{ok:false,reason:'箱体尺寸过小'};
  const fit=fitCount([sku.l,sku.w,sku.h],innerRaw,gap);
  if(fit.count<1)return{ok:false,reason:'装不下一件'};
  const outer=fit.dims.map((d,i)=>d+2*t+(fit.axes[i]===2?hx:lw));
  const gross=fit.count*sku.weight+tare(outer,cfg.gsm);
  return {ok:true,count:fit.count,outer,inner:fit.dims,layers:fit.layers,faces:fit.faces,
    gross,tare:tare(outer,cfg.gsm),vol:fit.dims[0]*fit.dims[1]*fit.dims[2],
    itemVol:fit.count*sku.l*sku.w*sku.h};
}
const OVERSIZE={maxLong:73.7,maxOther:63.5,maxWeight:30,hbLong:150,hbGirth:300};
for(const s of Object.values(SITES)) if(s.id!=='jp') s.oversize=OVERSIZE;

function oversizeRec(sku,siteId,qty){
  const s=SITES[siteId];
  const t=cfg.thickness,lw=cfg.lwExtra,hx=cfg.hExtra;
  const innerRaw=[sku.l,sku.w,sku.h];
  const outerRaw=[innerRaw[0]+2*t+lw,innerRaw[1]+2*t+lw,innerRaw[2]+2*t+hx];
  const ord=[0,1,2].sort((i,j)=>outerRaw[j]-outerRaw[i]);
  const outer=ord.map(i=>outerRaw[i]);
  const inner=ord.map(i=>innerRaw[i]);
  const gross=sku.weight+tare(outer,cfg.gsm);
  const girth=outer[0]+2*(outer[1]+outer[2]);
  const os=s.oversize;
  let tier,tierText;
  if(os&&outer[0]<=os.maxLong+1e-6&&outer[1]<=os.maxOther+1e-6&&gross<=os.maxWeight+1e-6){
    tier='single';tierText='单件大件例外';
  }else if(os&&outer[0]<=os.hbLong+1e-6&&girth<=os.hbGirth+1e-6){
    tier='hb';tierText='重型大件（需注册 H&B）';
  }else{
    tier='over';tierText='超规，标准 FBA 仓不接收';
  }
  return {n:1,boxes:qty,outer,inner,layers:[1,1,1],faces:inner,gross,tare:tare(outer,cfg.gsm),
    util:1,exact:true,lastBox:1,tier,tierText,girth,oversize:true};
}

function recommendForSku(sku,siteId){
  const s=SITES[siteId];
  const t=cfg.thickness,gap=cfg.gap,lw=cfg.lwExtra,hx=cfg.hExtra;
  const item=[sku.l,sku.w,sku.h];
  const qty=Math.max(1,Math.floor(sku.qty||0));
  const sd=[...item].sort((a,b)=>b-a);
  const stdSizeOk=s.dimMode==='side'
    ? sd[0]<=s.maxSide+1e-9
    : (sd[0]<=s.maxDims[0]+1e-9&&sd[1]<=s.maxDims[1]+1e-9&&sd[2]<=s.maxDims[2]+1e-9&&(item[0]+item[1]+item[2])<=s.maxSum+1e-9);
  if(!stdSizeOk||sku.weight>s.maxWeight+1e-9)return oversizeRec(sku,siteId,qty);

  let wLimit=s.maxWeight;
  if(cfg.goal==='nolabel')wLimit=Math.min(s.maxWeight,s.labelAt-0.01);
  const capDim=s.dimMode==='side'?s.maxSide:s.maxDims[0];
  const capMax=wLimit/Math.max(sku.weight,1e-6);
  let best=null; const seen=new Set();
  for(const p of PERMS){
    const l=item[p[0]],w=item[p[1]],h=item[p[2]];
    const aMax=Math.floor((capDim+gap)/(l+gap));
    const bMax=Math.floor((capDim+gap)/(w+gap));
    const cMax=Math.floor((capDim+gap)/(h+gap));
    if(aMax<1||bMax<1||cMax<1)continue;
    for(let a=1;a<=aMax;a++)for(let b=1;b<=bMax;b++)for(let c=1;c<=cMax;c++){
      const cap=a*b*c;
      if(cap>capMax)break;
      const raw=[a*l+(a-1)*gap,b*w+(b-1)*gap,c*h+(c-1)*gap];
      const ord=[0,1,2].sort((i,j)=>raw[j]-raw[i]);
      const dims=ord.map(i=>raw[i]);
      const key=dims.map(v=>Math.round(v*100)).join(',');
      if(seen.has(key))continue;
      seen.add(key);
      const outer=dims.map((d,i)=>d+2*t+(i===2?hx:lw));
      const gross=cap*sku.weight+tare(outer,cfg.gsm);
      if(gross>wLimit+1e-6)continue;
      if(!checkSite(outer,gross,siteId).ok)continue;
      const boxes=Math.ceil(qty/cap);
      const util=(cap*sku.l*sku.w*sku.h)/(dims[0]*dims[1]*dims[2]);
      const cand={n:cap,outer,inner:dims,layers:ord.map(i=>[a,b,c][i]),faces:ord.map(i=>[l,w,h][i]),
        gross,boxes,util,tare:tare(outer,cfg.gsm),exact:qty%cap===0,lastBox:qty%cap||cap};
      if(!best||betterCand(cand,best))best=cand;
    }
  }
  return best;
}

let pass=0,fail=0;
function eq(name,got,want,tol=0.001){
  const ok=typeof want==='number'?Math.abs(got-want)<=tol:JSON.stringify(got)===JSON.stringify(want);
  if(ok){pass++;console.log(`  ok  ${name}`);}else{fail++;console.log(`  FAIL ${name}  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`);}
}
const D=a=>a.map(v=>Math.round(v*10)/10).join('×');

console.log('\n[1] 正向装箱 20×15×8 / 箱 60×40×40 / 5mm / 高度附加0');
{
  const r=calcCartonForSku({l:20,w:15,h:8,weight:0.35},{l:60,w:40,h:40});
  eq('内尺寸 59×39×39', r.inner, [59,39,39]);
  eq('装 16 件', r.count, 16);
  eq('毛重 6.56kg', +r.gross.toFixed(3), 6.56);
  eq('件数=格数', r.layers[0]*r.layers[1]*r.layers[2], r.count);
}

console.log('\n[2] 高度附加量 1cm（7.5mm 纸板）');
{
  cfg.thickness=0.75; cfg.gsm=950; cfg.hExtra=1;
  const r=calcCartonForSku({l:20,w:15,h:8,weight:0.35},{l:60,w:40,h:40});
  eq('内高 = 40-1.5-1 = 37.5', r.inner[2], 37.5);
  eq('内长 = 60-1.5 = 58.5', r.inner[0], 58.5);
  eq('外高还原为 40', r.outer[2], 40);
  eq('长方向不扣附加量', r.outer[0], 60);
  const r0=calcCartonForSku({l:20,w:15,h:8,weight:0.35},{l:60,w:40,h:40});
  cfg.hExtra=0;
  const r1=calcCartonForSku({l:20,w:15,h:8,weight:0.35},{l:60,w:40,h:40});
  eq('加 1cm 附加量后内高少 1cm', r1.inner[2]-r0.inner[2], 1);
  cfg.thickness=0.5; cfg.gsm=750; cfg.hExtra=0;
}

console.log('\n[3] ★核心：每箱件数必须等于三视图格数');
{
  cfg.thickness=0.75; cfg.gsm=950; cfg.hExtra=1; cfg.gap=2;
  const sku={l:44.5,w:12,h:13,weight:2.8,qty:100};
  for(const site of ['na','eu','jp','au']){
    const rec=recommendForSku(sku,site);
    if(!rec){console.log(`  FAIL ${site} 无解`);fail++;continue;}
    const cells=rec.layers[0]*rec.layers[1]*rec.layers[2];
    console.log(`  ${site.padEnd(3)} ${D(rec.outer)} 每箱${rec.n}件 格数${rec.layers.join('×')}=${cells} 共${rec.boxes}箱 毛${rec.gross.toFixed(2)}`);
    eq(`${site} 件数=格数`, cells, rec.n);
    eq(`${site} 合规`, checkSite(rec.outer,rec.gross,site).ok, true);
  }
  cfg.gap=0;
}

console.log('\n[4] 截图案例：44.5×12×13 / 2.8kg / 100 件 / gap2 / 7.5mm');
{
  cfg.gap=2; cfg.thickness=0.75; cfg.gsm=950; cfg.hExtra=1;
  const rec=recommendForSku({l:44.5,w:12,h:13,weight:2.8,qty:100},'na');
  console.log(`  北美 ${D(rec.outer)} 每箱${rec.n}件 共${rec.boxes}箱 末箱${rec.lastBox}件 毛${rec.gross.toFixed(2)}kg`);
  eq('每箱件数=格数', rec.layers[0]*rec.layers[1]*rec.layers[2], rec.n);
  eq('末箱件数正确', rec.lastBox, 100%rec.n||rec.n);
  eq('箱数覆盖全部', (rec.boxes-1)*rec.n < 100 && rec.boxes*rec.n >= 100, true);
  eq('毛重≤23', rec.gross<=23+1e-6, true);
  cfg.gap=0; cfg.thickness=0.5; cfg.gsm=750; cfg.hExtra=0;
}

console.log('\n[5] 全站容量一致性（多 SKU 扫描）');
{
  const cases=[
    {l:20,w:15,h:8,weight:0.35,qty:500},
    {l:8,w:6,h:3,weight:0.08,qty:1000},
    {l:40,w:30,h:25,weight:3,qty:100},
    {l:30,w:20,h:10,weight:1.2,qty:333},
    {l:12,w:12,h:12,weight:0.6,qty:250}
  ];
  let bad=0, tested=0;
  for(const sku of cases){
    for(const site of Object.keys(SITES)){
      const rec=recommendForSku(sku,site);
      if(!rec) continue;
      tested++;
      const cells=rec.layers[0]*rec.layers[1]*rec.layers[2];
      if(cells!==rec.n){ bad++; console.log(`  不一致 ${site} ${sku.l}×${sku.w}×${sku.h}: n=${rec.n} cells=${cells}`); }
      if(!checkSite(rec.outer,rec.gross,site).ok){ bad++; console.log(`  违规 ${site} ${sku.l}×${sku.w}×${sku.h}`); }
      const desc=rec.outer.every((v,i)=>i===0||rec.outer[i-1]>=v-1e-9);
      if(!desc){ bad++; console.log(`  未排序 ${site}`); }
    }
  }
  console.log(`  扫了 ${tested} 组，异常 ${bad} 组`);
  eq('全部一致', bad, 0);
}

console.log('\n[6] 末箱允许不满（不再强求整除）');
{
  const rec=recommendForSku({l:20,w:15,h:8,weight:0.35,qty:500},'na');
  eq('箱数能覆盖总数', rec.boxes*rec.n>=500, true);
  eq('去掉一箱就不够', (rec.boxes-1)*rec.n<500, true);
}

console.log('\n[7] 单位换算');
{
  const IN=2.54, LB=0.45359237;
  eq('63.5cm = 25in', +(63.5/IN).toFixed(4), 25);
  eq('23kg ≈ 50.71lb', +(23/LB).toFixed(2), 50.71);
  eq('25in = 63.5cm', +(25*IN).toFixed(2), 63.5);
  eq('50lb ≈ 22.68kg', +(50*LB).toFixed(2), 22.68);
}

console.log('\n[8] 站点边长差异');
eq('北美 62 合规', checkSite([62,50,50],10,'na').ok, true);
eq('日本 62 超 60', checkSite([62,50,50],10,'jp').ok, false);
eq('日本 60×48×48 合规', checkSite([60,48,48],10,'jp').ok, true);
eq('北美 63.5 恰好合规', checkSite([63.5,50,50],10,'na').ok, true);
eq('北美 63.6 超限', checkSite([63.6,50,50],10,'na').ok, false);

console.log('\n[9] 重量与贴标');
eq('北美 22.9 超限（超 50 lb）', checkSite([50,40,30],22.9,'na').ok, false);
eq('北美 22.5 合规', checkSite([50,40,30],22.5,'na').ok, true);
eq('北美 15kg 不再贴标', checkSite([50,40,30],15,'na').labels.length, 0);
eq('北美超 50 lb 需 Team Lift', checkSite([50,40,30],22.9,'na').labels.length>=1, true);
eq('欧洲 15kg 才贴标', checkSite([50,40,30],15,'eu').labels.length>=1, true);
eq('欧洲 14.9 不贴标', checkSite([50,40,30],14.9,'eu').labels.length, 0);
eq('澳洲 22.7 超限', checkSite([50,40,30],22.7,'au').ok, false);
eq('日本 40.1 超限', checkSite([50,40,30],40.1,'jp').ok, false);
eq('日本 15kg 贴标', checkSite([50,40,30],15,'jp').labels.length>=1, true);

console.log('\n[10] 内盒超限三级分支');
{
  cfg.thickness=0.75; cfg.gsm=950; cfg.lwExtra=0.5; cfg.hExtra=1;
  const r1=recommendForSku({l:70,w:50,h:40,weight:6,qty:50},'na');
  eq('70×50×40 → 单件大件', r1 && r1.tier, 'single');
  eq('单件大件 每箱1件', r1.n, 1);
  eq('外箱 72×52×42.5', r1.outer.map(v=>+v.toFixed(1)), [72,52,42.5]);
  eq('日本无例外 → 超规', recommendForSku({l:70,w:50,h:40,weight:6,qty:50},'jp').tier, 'over');

  const r2=recommendForSku({l:100,w:50,h:40,weight:6,qty:20},'na');
  eq('100×50×40 → 重型大件', r2.tier, 'hb');
  eq('H&B 仍给外箱', r2.outer.length, 3);

  const r3=recommendForSku({l:90,w:60,h:60,weight:35,qty:20},'na');
  eq('90×60×60/35kg → 超规', r3.tier, 'over');
  eq('超规仍返回结果（不 null）', !!r3, true);

  cfg.thickness=0.5; cfg.gsm=750; cfg.lwExtra=0; cfg.hExtra=0;
}

console.log('\n[11] 贴标控制模式（按各站贴标线）');
{
  cfg.goal='nolabel';
  const sku={l:20,w:15,h:8,weight:0.35,qty:500};
  const eu=recommendForSku(sku,'eu');
  if(eu){ console.log(`  欧洲 每箱${eu.n} 毛${eu.gross.toFixed(2)}kg`); eq('欧洲毛重<15', eu.gross<15, true); }
  else { console.log('  FAIL 欧洲无解'); fail++; }
  const na=recommendForSku(sku,'na');
  if(na){ console.log(`  北美 每箱${na.n} 毛${na.gross.toFixed(2)}kg`); eq('北美毛重≤22.7', na.gross<=22.7+1e-6, true); }
  else { console.log('  FAIL 北美无解'); fail++; }
  eq('北美比欧洲装得多', na.n>eu.n, true);
  cfg.goal='max';
}

console.log('\n[12] 托盘');
{
  const o=[60,40,40],g=6.5,ph=15,maxH=180;
  let best=null;
  for(const hi of [2]){
    const hs=[0,1].filter(x=>x!==hi);
    const bl=o[hs[0]],bw=o[hs[1]],bh=o[hi];
    for(const swap of [false,true]){
      const l=swap?bw:bl,w=swap?bl:bw;
      const nl=Math.floor(120/l),nw=Math.floor(100/w);
      if(nl<1||nw<1)continue;
      const layers=Math.floor((maxH-ph)/bh);
      if(layers<1)continue;
      const total=nl*nw*layers;
      if(!best||total>best.total)best={nl,nw,layers,total,totalW:total*g};
    }
  }
  eq('每层 4 箱', best.nl*best.nw, 4);
  eq('每托 16 箱', best.total, 16);
}

console.log('\n[14] 长宽附加量 5mm + 高度附加量 10mm');
{
  cfg.thickness=0.75; cfg.gsm=950; cfg.lwExtra=0.5; cfg.hExtra=1;
  const r=calcCartonForSku({l:20,w:15,h:8,weight:0.35},{l:60,w:40,h:40});
  eq('内长 = 60-1.5-0.5', +r.inner[0].toFixed(2), 58);
  eq('内宽 = 40-1.5-0.5', +r.inner[1].toFixed(2), 38);
  eq('内高 = 40-1.5-1', +r.inner[2].toFixed(2), 37.5);
  eq('外尺寸还原 60×40×40', r.outer.map(v=>+v.toFixed(2)), [60,40,40]);
  cfg.lwExtra=0; cfg.thickness=0.5; cfg.gsm=750; cfg.hExtra=0;
}

console.log('\n[15] 网格步长（10 格必须画全）');
{
  const gridSteps=(n,span)=>{
    if(n<=1)return [];
    const cell=span/n;
    if(cell>=3)return Array.from({length:n-1},(_,i)=>(i+1)/n);
    const k=Math.max(2,Math.round(3/cell));
    const out=[]; for(let i=k;i<n;i+=k)out.push(i/n);
    return out;
  };
  eq('10 格画 9 条线', gridSteps(10,96).length, 9);
  eq('18 格画 17 条线', gridSteps(18,96).length, 17);
  eq('30 格画 29 条线', gridSteps(30,96).length, 29);
  eq('过密(60格)才采样', gridSteps(60,96).length < 59, true);
}

console.log('\n[16] 费用估算（美国 FBA 2026 非旺季低价档 + 头程）');
{
  const US_FBA={
    smallStd:[[2,2.43],[4,2.49],[6,2.56],[8,2.66],[10,2.77],[12,2.82],[14,2.92],[16,2.95]],
    largeStd:[[4,2.91],[8,3.13],[12,3.38],[16,3.78],[20,4.22],[24,4.60],[28,4.75],[32,5.00],[36,5.10],[40,5.28],[44,5.44],[48,5.85]],
    extraLarge:[{max:50,base:25.56,perLb:0.38,from:1},{max:70,base:36.55,perLb:0.75,from:51},
      {max:150,base:50.55,perLb:0.75,from:71},{max:Infinity,base:194.18,perLb:0.19,from:151}]
  };
  const usSizeTier=(sku)=>{
    const d=[sku.l,sku.w,sku.h].sort((a,b)=>b-a);
    const i1=d[0]/2.54,i2=d[1]/2.54,i3=d[2]/2.54;
    const lb=sku.weight/0.45359237;
    if(lb<=1&&i1<=15&&i2<=12&&i3<=0.75)return 'small';
    if(lb<=20&&i1<=18&&i2<=14&&i3<=8)return 'large';
    if(lb<=50&&i1<=37&&i2<=28&&i3<=20)return 'smallOversize';
    if(lb<=50&&i1<=59&&i2<=33&&i3<=33)return 'largeOversize';
    return 'extraLarge';
  };
  const usFbaFee=(sku)=>{
    const t=usSizeTier(sku);
    const d=[sku.l,sku.w,sku.h].sort((a,b)=>b-a);
    const i1=d[0]/2.54,i2=d[1]/2.54,i3=d[2]/2.54;
    const lb=sku.weight/0.45359237,oz=lb*16;
    const chargeLb=Math.max(lb,(i1*i2*i3)/139);
    if(t==='small'){for(const[m,f]of US_FBA.smallStd)if(oz<=m+1e-9)return {tier:t,fee:f,chargeLb};return {tier:t,fee:2.95,chargeLb};}
    if(t==='large'){
      if(oz<=48){for(const[m,f]of US_FBA.largeStd)if(oz<=m+1e-9)return {tier:t,fee:f,chargeLb};}
      const extra=Math.max(0,Math.ceil((chargeLb*16-48)/4));
      return {tier:t,fee:6.15+extra*0.08,chargeLb};
    }
    if(t==='smallOversize')return {tier:t,fee:6.78+Math.max(0,chargeLb-1)*0.38,chargeLb};
    if(t==='largeOversize')return {tier:t,fee:8.58+Math.max(0,chargeLb-1)*0.38,chargeLb};
    for(const r of US_FBA.extraLarge)if(chargeLb<=r.max+1e-9)return {tier:t,fee:r.base+Math.max(0,chargeLb-r.from)*r.perLb,chargeLb};
    return null;
  };
  const freightPerBox=(outer,gross,mode,rate)=>{
    const f={sea:{unit:'kg',divisor:6000},seaLCL:{unit:'cbm'},air:{unit:'kg',divisor:6000},express:{unit:'kg',divisor:5000}}[mode];
    const vol=outer[0]*outer[1]*outer[2];
    if(f.unit==='cbm')return (vol/1e6)*rate;
    return Math.max(gross,vol/f.divisor)*rate;
  };

  const a=usFbaFee({l:20,w:15,h:8,weight:0.35});
  eq('20×15×8/0.35kg → 大号标准', a.tier, 'large');
  eq('12-16oz 档 $3.78', a.fee, 3.78);

  const b=usFbaFee({l:30,w:25,h:15,weight:1.2});
  eq('30×25×15/1.2kg → 大号标准', b.tier, 'large');
  eq('~42oz（2.5–2.75lb 档）$5.44', b.fee, 5.44);

  const c=usFbaFee({l:70,w:50,h:40,weight:6});
  eq('70×50×40/6kg → 小号大件', c.tier, 'smallOversize');
  eq('小号大件 $29.76', +c.fee.toFixed(2), 29.76);

  eq('海派 72×52×42.5 毛7.71 → ¥312.9', +freightPerBox([72,52,42.5],7.71,'sea',11.8).toFixed(1), 312.9);
  eq('海卡 同箱 → ¥190.9', +freightPerBox([72,52,42.5],7.71,'seaLCL',1200).toFixed(1), 190.9);
}

console.log('\n[13] 性能');
{
  const t0=Date.now();
  recommendForSku({l:8,w:6,h:3,weight:0.08,qty:1000},'na');
  recommendForSku({l:44.5,w:12,h:13,weight:2.8,qty:100},'na');
  const dt=Date.now()-t0;
  console.log(`  ${dt}ms`);
  eq('两次 < 400ms', dt<400, true);
}

console.log('\n===== pass='+pass+' fail='+fail+' =====');
process.exit(fail?1:0);
