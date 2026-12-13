'use strict';
const SkimanCalculator=(()=>{
 const copy=x=>JSON.parse(JSON.stringify(x));
 const kinds={experience:'等级经验',profit:'收益成本',custom:'自定义公式'};
 const fields={experience:[['start','起始等级'],['target','目标等级'],['current','当前级内经验'],['query','查看某一级 L（可选）'],['reward','每次行动经验（可选）'],['minutes','每次行动分钟（可选）']],profit:[['quantity','产量'],['price','单价'],['sold','售出比例（0至1）'],['material','材料总成本'],['fixed','其他总成本'],['hours','耗时小时（可选）']],custom:[['start','扫描起点 x'],['end','扫描终点 x'],['step','扫描步长']]};
 const samples={experience:{values:{start:'1',target:'10',current:'0',reward:'250',minutes:'3'},formula:'base * L^2',variables:'base = 100',unit:'经验'},profit:{values:{quantity:'10',price:'50',sold:'0.8',material:'200',fixed:'50',hours:'2'},formula:'',variables:'',unit:'示例金币'},custom:{values:{start:'1',end:'20',step:'1'},formula:'base * x^2 if x <= 10 else base * 100 + 500 * (x - 10)',variables:'base = 100',unit:'示例数值'}};
 function mount({root,data,scope,onChange}){
  let model=copy(data),generation=0,timer=null,results=[],advancedOpen=false;
  const q=selector=>root.querySelector(selector),all=selector=>[...root.querySelectorAll(selector)];
  const active=()=>model.scenarios.find(s=>s.id===model.activeId);
  function changed(){onChange(copy(model));generation++;clearTimeout(timer);q('#calcResults').textContent='参数已改变，正在计算…';timer=setTimeout(calculate,280);}
  function render(){
   generation++;clearTimeout(timer);const s=active();
   root.innerHTML=`<div class="calculator-editor"><div class="toolbar"><select id="calcScenario" aria-label="当前计算方案">${model.scenarios.map(s=>`<option value="${esc(s.id)}" ${s.id===model.activeId?'selected':''}>${esc(s.name)}</option>`).join('')}</select><button id="calcDuplicate">复制方案</button><button id="calcNew">新方案</button><button id="calcDelete" ${model.scenarios.length===1?'disabled':''}>删除方案</button><button id="calcSample">填入演示参数</button><button id="calcRun" class="primary">重新计算</button></div><p class="muted">参数可留空，随时保存草稿。</p><div class="calc-inputs"><label>方案名称<input id="calcName" maxlength="120" value="${esc(s.name)}"></label><label>模板<select id="calcKind">${Object.entries(kinds).map(([k,v])=>`<option value="${k}" ${s.kind===k?'selected':''}>${v}</option>`).join('')}</select></label>${fields[s.kind].map(([key,label])=>`<label>${label}<input data-calc-value="${key}" inputmode="decimal" value="${esc(s.values[key]||'')}" placeholder="待填写"></label>`).join('')}${s.kind!=='experience'?`<label>${s.kind==='profit'?'统一计价货币':'结果单位（自行声明）'}<input id="calcUnit" maxlength="80" value="${esc(s.unit)}"></label>`:''}${s.kind==='experience'?`<label>每级经验取整<select id="calcRounding">${[['ceil','向上取整'],['floor','向下取整'],['round','四舍五入']].map(([k,v])=>`<option value="${k}" ${k===s.rounding?'selected':''}>${v}</option>`).join('')}</select></label>`:''}</div><section id="calcResults" aria-live="polite">正在计算…</section><details id="calcAdvanced" ${advancedOpen||s.kind==='custom'?'open':''}><summary>规则、来源与高级参数</summary>${s.kind!=='profit'?`<label class="calc-wide">${s.kind==='experience'?'L级升到L+1级所需经验':'输出公式（扫描变量 x）'}<input id="calcFormula" maxlength="512" value="${esc(s.formula)}" placeholder="${s.kind==='experience'?'base * L^2':'base * x'}"></label><label class="calc-wide">变量（每行 name = 数值或公式，按行依次计算）<textarea id="calcVariables" rows="3" maxlength="2048" placeholder="base = 100">${esc(s.variables)}</textarea></label><details><summary>公式写法与范围</summary><p>支持 + − * / ^、min / max / abs / ceil / floor / round；幂指数为-12至12，可用1.5等小数；小数次幂的底数不能为负。分段示例：100 * L if L &lt; 10 else 200 * L。变量只能引用前面已定义的变量；单次扫描最多500点。自定义公式不自动推导单位。</p></details>`:''}<label class="calc-wide">规则来源 / 适用版本<textarea id="calcSource" rows="2" maxlength="2048" placeholder="记录设定文档、版本或试算用途">${esc(s.source)}</textarea></label></details></div>`;
   q('#calcAdvanced').ontoggle=e=>advancedOpen=e.target.open;
   q('#calcScenario').onchange=e=>{model.activeId=e.target.value;onChange(copy(model));render();};
   q('#calcKind').onchange=e=>{s.kind=e.target.value;onChange(copy(model));render();};
   for(const [id,key]of [['calcName','name'],['calcFormula','formula'],['calcVariables','variables'],['calcUnit','unit'],['calcSource','source'],['calcRounding','rounding']])if(q('#'+id))q('#'+id).oninput=e=>{s[key]=e.target.value;if(key==='name')q('#calcScenario').selectedOptions[0].textContent=s.name;changed();};
   all('[data-calc-value]').forEach(el=>el.oninput=()=>{s.values[el.dataset.calcValue]=el.value;changed();});
   function add(duplicate){if(model.scenarios.length>=12)return toast('每份计算器最多12个方案');const n=duplicate?copy(s):{name:'新方案',kind:s.kind,values:{},formula:'',variables:'',unit:'',source:'',rounding:'ceil'};n.id=crypto.randomUUID();if(duplicate)n.name=s.name+' 副本';model.scenarios.push(n);model.activeId=n.id;onChange(copy(model));render();}
   q('#calcDuplicate').onclick=()=>add(true);q('#calcNew').onclick=()=>add(false);
   q('#calcDelete').onclick=()=>{if(model.scenarios.length<=1||!confirm('删除当前方案？保存后的旧版本可在文件历史中查看。'))return;model.scenarios=model.scenarios.filter(x=>x!==s);model.activeId=model.scenarios[0].id;onChange(copy(model));render();};
   q('#calcSample').onclick=()=>{if((s.formula||Object.values(s.values).some(Boolean))&&!confirm('用演示参数替换当前方案的输入？可先复制方案保留原值。'))return;Object.assign(s,copy(samples[s.kind]),{source:'内置演示参数，仅用于验算，不是工程正式设定。'});onChange(copy(model));render();};
   q('#calcRun').onclick=()=>{clearTimeout(timer);calculate();};calculate();
  }
  async function calculate(){
   const ticket=++generation;
   try{const response=await api('/api/w/calculate',{...scope,data:copy(model)});if(ticket!==generation||!root.isConnected)return;results=response.results;show();}
   catch(e){if(ticket===generation&&root.isConnected)q('#calcResults').textContent='计算失败：'+e.message;}
  }
  function show(){
   const s=active(),r=results.find(x=>x.id===s.id);if(!r)return;
   const comparison=results.map(x=>`<tr><td>${esc(x.name)}<small>${esc(kinds[x.kind])}</small></td><td>${esc(x.unit||'—')}</td><td>${x.error?esc(x.error):Object.entries(x.metrics).map(([k,v])=>`${esc(k)}：${esc(v)}`).join('<br>')}</td></tr>`).join('');
   const lq=r.levelQuery;
   const levelBlock=lq?`<section class="calc-level"><div class="calc-level-head"><strong>第 ${esc(lq.level)} 级</strong><small>${lq.inRange==='1'?'在本次计算范围内':'超出本次范围，以下按公式估算'}</small></div><div class="calc-metrics"><div><small>本级升级所需</small><strong>${esc(lq.need)} ${esc(r.unit)}</strong></div><div><small>从起始级累计</small><strong>${esc(lq.cumulative)}</strong></div><div><small>占全程</small><strong>${esc(lq.share)}%</strong></div></div></section>`:'';
   const chartHead=r.series?`<div class="calc-chart-head"><span>曲线</span><select id="calcChartMode" aria-label="图表指标"><option value="need">本级升级经验</option><option value="total">累计经验</option><option value="both">两者对比</option></select><small>悬停数据点查看等级与数值</small></div>`:'';
   q('#calcResults').innerHTML=`${r.error?`<p class="calc-error" role="alert">待完善：${esc(r.error)}</p>`:`<div class="calc-metrics">${Object.entries(r.metrics).map(([k,v])=>`<div><small>${esc(k)}</small><strong>${esc(v)}</strong></div>`).join('')}</div><p class="muted">${esc(r.assumptions)}</p>${levelBlock}${chartHead}<div class="calc-chart" id="calcChart">${chart(r)}</div><details><summary>计算明细（${r.rows.length}行）</summary><div class="catalog-table calc-detail"><table><thead><tr>${r.columns.map(c=>`<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${r.rows.map(row=>`<tr>${row.map(c=>`<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`}<details ${results.length>1?'open':''}><summary>方案对比</summary><p class="muted">结果按模板、单位和规则分组。</p><div class="catalog-table"><table><thead><tr><th>方案</th><th>单位</th><th>结果 / 待完善原因</th></tr></thead><tbody>${comparison}</tbody></table></div></details>`;
   const mode=q('#calcChartMode');if(mode)mode.onchange=()=>{q('#calcChart').innerHTML=chart(r,mode.value);};
  }
  function chart(r,mode='need'){
   if(!r.rows.length)return '<p class="muted">起始等级已达到目标等级，无需升级。</p>';
   let series=(r.series||[]).map(s=>({key:s.key,label:s.label,points:s.points.map(([x,y])=>[String(x),Number(y)])}));
   if(!series.length){const pts=r.rows.map((row,i)=>[row[0],Number(row.at(-1))]);series=[{key:'value',label:r.yLabel,points:pts}];}
   const chosen=!r.series?series:(mode==='both'?series:series.filter(s=>s.key===mode));
   if(!chosen.length)return '<p class="muted">暂无曲线数据。</p>';
   const all=chosen.flatMap(s=>s.points.map(p=>p[1]));
   const highRaw=Math.max(...all),high=highRaw<=0?1:highRaw*1.08;
   const W=640,H=270,left=64,right=18,top=30,bottom=52,plotW=W-left-right,plotH=H-top-bottom;
   const maxPoints=Math.max(...chosen.map(s=>s.points.length));
   const xAt=(i,n)=>n<=1?left+plotW/2:left+(i/(n-1))*plotW;
   const yAt=v=>top+plotH-(v/high)*plotH;
   const tick=[0,0.25,0.5,0.75,1].map(k=>`<line x1="${left}" x2="${W-right}" y1="${yAt(high*k)}" y2="${yAt(high*k)}" stroke="currentColor" stroke-opacity=".12"/><text x="${left-8}" y="${yAt(high*k)+4}" text-anchor="end" font-size="10">${fmtTick(high*k)}</text>`).join('');
   const colors=['var(--accent)','#f0a44b'];
   const lines=chosen.map((s,si)=>{
     const pts=s.points.map((p,i)=>`${xAt(i,s.points.length).toFixed(1)},${yAt(p[1]).toFixed(1)}`).join(' ');
     const dots=s.points.length<=60?s.points.map((p,i)=>`<circle cx="${xAt(i,s.points.length).toFixed(1)}" cy="${yAt(p[1]).toFixed(1)}" r="3" fill="${colors[si%colors.length]}"><title>${esc(s.label)} · ${esc(p[0])}级：${esc(p[1])}</title></circle>`).join(''):'';
     return `<polyline points="${pts}" fill="none" stroke="${colors[si%colors.length]}" stroke-width="2.5"/>${dots}`;
   }).join('');
   const first=chosen[0],last=chosen[0];
   const labelAt=i=>first.points[i][0];
   const xTicks=[0,Math.floor((maxPoints-1)/4),Math.floor((maxPoints-1)/2),Math.floor((maxPoints-1)*3/4),maxPoints-1].filter((v,i,a)=>v>=0&&a.indexOf(v)===i).map(i=>`<text x="${xAt(i,maxPoints)}" y="${H-bottom+18}" text-anchor="middle" font-size="10">${esc(labelAt(i))}</text>`).join('');
   const legend=chosen.length>1?chosen.map((s,i)=>`<g><rect x="${left+i*120}" y="8" width="10" height="10" fill="${colors[i%colors.length]}"/><text x="${left+i*120+15}" y="17" font-size="11">${esc(s.label)}</text></g>`).join(''):'';
   return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(r.yLabel)}曲线"><title>${esc(r.yLabel)}曲线；悬停数据点查看数值</title>${tick}<line x1="${left}" x2="${left}" y1="${top}" y2="${H-bottom}" stroke="currentColor" stroke-opacity=".5"/><line x1="${left}" x2="${W-right}" y1="${H-bottom}" y2="${H-bottom}" stroke="currentColor" stroke-opacity=".5"/>${lines}${xTicks}${legend}<text x="${left}" y="${H-8}" font-size="10">${esc(r.xLabel)}</text><text x="${W-right}" y="${H-8}" text-anchor="end" font-size="10">${esc(r.yLabel)}</text></svg>`;
  }
  function fmtTick(v){if(v>=10000)return (v/10000).toFixed(v>=100000?0:1)+'万';return Number(v.toFixed(1)).toLocaleString('zh-CN');}
  render();
  return {destroy(){clearTimeout(timer);generation++;}};
 }
 return {mount};
})();
