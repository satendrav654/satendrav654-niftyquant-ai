const clock = new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false});
const money = new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const value = n => Number.isFinite(n) ? money.format(n) : '—';
const interval = 300000;
const marketStart = Date.UTC(2026,11,7,3,45);
const ist = 19800000;
const storageKey = 'niftyquant.paper-journal.v1';

export function openingRange(candles) {
  if(candles.length<3 || ((candles[0].time+ist)%86400000)/60000!==555) return null;
  const first=candles.slice(0,3);
  if(!first.every((row,i)=>row.time===first[0].time+i*interval)) return null;
  return {high:Math.max(...first.map(c=>c.high)),low:Math.min(...first.map(c=>c.low))};
}

export function replayCandles(stock) {
  let seed=2107;
  for(const char of stock.symbol)seed=(Math.imul(31,seed)+char.charCodeAt(0))>>>0;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const target=stock.price>0?stock.price:100;
  let close=stock.previousClose>0?stock.previousClose:target;
  const rows=Array.from({length:60},(_,i)=>{
    const open=close;
    close=open*(1+(random()-.47)*.004);
    const wick=open*(.0005+random()*.001);
    return {time:marketStart+i*interval,open,high:Math.max(open,close)+wick,low:Math.min(open,close)-wick,close,volume:500+Math.floor(random()*6000)};
  });
  const scale=target/rows.at(-1).close;
  return rows.map(c=>({...c,open:c.open*scale,high:c.high*scale,low:c.low*scale,close:c.close*scale}));
}

export function chartSeries(candles) {
  let sum=0,volume=0;
  return candles.map(c=>{
    sum+=(c.high+c.low+c.close)/3*c.volume;
    volume+=c.volume;
    return {...c,vwap:volume>0?sum/volume:null};
  });
}

const valid=c=>c&&['time','open','high','low','close','volume'].every(k=>Number.isFinite(c[k]))&&c.low>0&&c.volume>=0&&c.low<=Math.min(c.open,c.close)&&c.high>=Math.max(c.open,c.close);
const cell=(row,text)=>{const td=row.insertCell();td.textContent=text;return td;};

function createJournal(journal){
  journal.innerHTML='<div class="nq-chart-header"><p>Manual practice fills</p><button type="button" data-clear>Clear journal</button></div>'
    +'<form class="nq-journal-form"><label>Symbol<input name="symbol" maxlength="24" required placeholder="RELIANCE"></label><label>Side<select name="side"><option>LONG</option><option>SHORT</option></select></label><label>Entry (₹)<input name="entry" type="number" min="0.01" step="0.01" required></label><label>Qty<input name="qty" type="number" min="1" max="1000000" step="1" required value="1"></label><button type="submit">Add paper fill</button></form>'
    +'<output class="nq-journal-summary" data-note aria-live="polite"></output><div class="table-scroll" tabindex="0" aria-label="Paper fills"><table class="nq-journal-table"><thead><tr><th scope="col">Symbol</th><th scope="col">Side</th><th scope="col">Entry</th><th scope="col">Qty</th><th scope="col">Exit</th><th scope="col">P&amp;L</th></tr></thead><tbody></tbody></table></div>';
  const form=journal.querySelector('form'), body=journal.querySelector('tbody'), note=journal.querySelector('[data-note]'), clear=journal.querySelector('[data-clear]');
  let rows=[];
  try{
    const saved=JSON.parse(localStorage.getItem(storageKey)||'[]');
    if(Array.isArray(saved))rows=saved.filter(r=>r&&typeof r.symbol==='string'&&['LONG','SHORT'].includes(r.side)&&Number.isFinite(r.entry)&&r.entry>0&&Number.isInteger(r.qty)&&r.qty>0&&(r.exit===null||(Number.isFinite(r.exit)&&r.exit>0)));
  }catch{}
  function persist(message){
    note.textContent=message;
    try{localStorage.setItem(storageKey,JSON.stringify(rows));}
    catch{note.textContent=message+' This browser could not save the journal.';}
    render();
  }
  function render(){
    body.replaceChildren();
    clear.disabled=!rows.length;
    if(!rows.length){cell(body.insertRow(),'No paper fills yet.').colSpan=6;return;}
    for(const trade of rows){
      const row=body.insertRow();
      [trade.symbol,trade.side,value(trade.entry),trade.qty].forEach(item=>cell(row,item));
      const exit=cell(row,trade.exit===null?'':value(trade.exit));
      if(trade.exit===null){
        const close=document.createElement('form'), input=document.createElement('input'), button=document.createElement('button');
        input.type='number';input.min='0.01';input.step='0.01';input.required=true;input.placeholder='Exit ₹';
        input.setAttribute('aria-label','Exit price for '+trade.symbol);
        button.type='submit';button.textContent='Close fill';
        close.append(input,button);exit.append(close);
        close.addEventListener('submit',e=>{
          e.preventDefault();
          if(!Number.isFinite(input.valueAsNumber)||input.valueAsNumber<=0)return;
          trade.exit=input.valueAsNumber;
          persist('Paper fill closed.');
        });
      }
      const pnl=trade.exit===null?null:(trade.exit-trade.entry)*trade.qty*(trade.side==='SHORT'?-1:1);
      const pnlCell=cell(row,pnl===null?'Open':value(pnl));
      if(pnl!==null)pnlCell.className=pnl>=0?'positive':'negative';
    }
  }
  form.addEventListener('submit',e=>{
    e.preventDefault();
    const {symbol,side,entry,qty}=form.elements;
    const name=symbol.value.trim().toUpperCase();
    if(!/^[A-Z0-9&._ -]{1,24}$/.test(name)||!Number.isFinite(entry.valueAsNumber)||entry.valueAsNumber<=0||!Number.isInteger(qty.valueAsNumber)||qty.valueAsNumber<=0){
      note.textContent='Enter a valid symbol, entry and quantity.';return;
    }
    rows.unshift({symbol:name,side:side.value,entry:entry.valueAsNumber,qty:qty.valueAsNumber,exit:null});
    entry.value='';
    persist('Paper fill added.');
  });
  clear.addEventListener('click',()=>{
    if(rows.length&&confirm('Clear this device’s paper journal?')){rows=[];persist('Paper journal cleared.');}
  });
  render();
  return symbol=>{form.elements.symbol.value=symbol==='Market'?'':symbol;};
}

export function createDetails({chart,journal}){
  const setSymbol=createJournal(journal);
  chart.innerHTML='<div class="nq-chart-header"><div><h2 data-symbol>Stock chart</h2><p data-mode></p></div></div>'
    +'<div class="nq-chart-controls" aria-label="Chart range"><button data-count="12" aria-pressed="false" type="button">1h</button><button data-count="36" aria-pressed="false" type="button">3h</button><button data-count="0" type="button" aria-pressed="true">Session</button></div>'
    +'<div class="nq-chart-frame"><canvas tabindex="0" aria-label="Five-minute chart. Use left and right arrow keys to inspect candles." style="height:285px"></canvas><p class="nq-chart-empty" role="status" hidden>Verified five-minute candles are unavailable.</p></div>'
    +'<div class="nq-chart-readout"><span class="nq-vwap">VWAP</span><span class="nq-or">15-minute range</span><output data-readout></output></div>';
  const get=selector=>chart.querySelector(selector);
  const canvas=get('canvas'), ctx=canvas.getContext('2d'), empty=get('.nq-chart-empty'), readout=get('[data-readout]');
  let data=[], count=0, focus=-1, axis, range, current;
  function draw(){
    canvas.hidden=!data.length;
    empty.hidden=Boolean(data.length);
    if(!data.length){axis=null;readout.textContent='';return;}
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(window.devicePixelRatio||1,2);
    if(!ctx||w<105||!h)return;
    canvas.width=w*dpr;canvas.height=h*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);
    const rows=count?data.slice(-count):data;
    const left=9,right=w-64,top=15,bottom=h-28,span=(right-left)/rows.length;
    const low=Math.min(...rows.map(c=>Math.min(c.low,c.vwap??c.low)),range?.low??Infinity);
    const high=Math.max(...rows.map(c=>Math.max(c.high,c.vwap??c.high)),range?.high??-Infinity);
    const pad=(high-low||high*.002)*.1;
    const x=i=>left+(i+.5)*span, y=p=>top+(high+pad-p)/(high-low+2*pad)*(bottom-top);
    axis={left,span,rows};
    const line=(x1,y1,x2,y2,color)=>{
      ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
    };
    ctx.font='11px system-ui';ctx.fillStyle='#a0adbb';
    for(let i=0;i<5;i++){
      const p=high+pad-(high-low+2*pad)*i/4;
      line(left,y(p),right,y(p),'#25343e');ctx.fillText(value(p),right+5,y(p)+4);
    }
    const steps=Math.min(5,rows.length);
    for(let i=0;i<steps;i++){
      const idx=Math.round((rows.length-1)*i/Math.max(1,steps-1));
      ctx.fillText(clock.format(rows[idx].time),Math.max(left,Math.min(x(idx)-13,right-31)),h-7);
    }
    if(range){
      ctx.fillStyle='rgba(230,172,89,.08)';ctx.fillRect(left,y(range.high),right-left,y(range.low)-y(range.high));
      ctx.setLineDash([4,4]);
      for(const p of [range.high,range.low])line(left,y(p),right,y(p),'#d9a757');
      ctx.setLineDash([]);
    }
    for(const [i,c] of rows.entries()){
      const color=c.close>=c.open?'#42d6ad':'#ff7585',width=Math.min(10,Math.max(1,span*.6));
      line(x(i),y(c.high),x(i),y(c.low),color);
      ctx.fillStyle=color;ctx.fillRect(x(i)-width/2,Math.min(y(c.open),y(c.close)),width,Math.max(1,Math.abs(y(c.open)-y(c.close))));
    }
    ctx.beginPath();
    rows.forEach((c,i)=>{
      if(c.vwap!==null){if(rows[i-1]?.vwap!=null)ctx.lineTo(x(i),y(c.vwap));else ctx.moveTo(x(i),y(c.vwap));}
    });
    ctx.strokeStyle='#9ab9fd';ctx.stroke();
    if(focus>=0&&focus<rows.length){
      const c=rows[focus];line(x(focus),top,x(focus),bottom,'#b6c2ce');
      readout.textContent=clock.format(c.time)+' IST · O '+value(c.open)+' · H '+value(c.high)+' · L '+value(c.low)+' · C '+value(c.close);
    }else{
      readout.textContent='Close '+value(rows.at(-1).close)+' · VWAP '+value(rows.at(-1).vwap);
    }
  }
  get('.nq-chart-controls').addEventListener('click',e=>{
    const button=e.target.closest('button[data-count]');
    if(!button)return;
    count=Number(button.dataset.count);focus=-1;
    chart.querySelectorAll('button[data-count]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
    draw();
  });
  canvas.addEventListener('pointermove',event=>{
    if(!axis)return;
    const next=Math.min(axis.rows.length-1,Math.max(0,Math.floor((event.clientX-canvas.getBoundingClientRect().left-axis.left)/axis.span)));
    if(next!==focus){focus=next;draw();}
  });
  canvas.addEventListener('pointerleave',()=>{focus=-1;draw();});
  canvas.addEventListener('keydown',e=>{
    if(!axis||!['ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();
    const last=axis.rows.length-1;
    focus=Math.min(last,Math.max(0,focus<0?last:focus+(e.key==='ArrowLeft'?-1:1)));
    draw();
  });
  if(typeof ResizeObserver==='function')new ResizeObserver(draw).observe(get('.nq-chart-frame'));
  else addEventListener('resize',draw);
  return {show(stock,{mode='replay',candles=[]}={}){
    if(stock.symbol!==current){current=stock.symbol;focus=-1;setSymbol(stock.symbol);}
    get('[data-symbol]').textContent=stock.symbol+' · 5m';
    get('[data-mode]').textContent=mode==='replay'?'Simulated candles':'Completed exchange candles';
    const history=mode==='replay'&&!candles.length?replayCandles(stock):candles.filter(valid).sort((a,b)=>a.time-b.time);
    const lastDay=Math.floor((history.at(-1)?.time+ist)/86400000);
    const byTime=new Map(history.filter(c=>Math.floor((c.time+ist)/86400000)===lastDay).map(c=>[c.time,c]));
    data=chartSeries([...byTime.values()]);range=openingRange(data);draw();
    const latest=data.at(-1)??null;
    return {hasCandles:Boolean(latest),openingRange:range,latest,vwap:latest?.vwap??null,candles:data};
  }};
}
