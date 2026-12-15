import {analyzeMarket,evaluateSetup} from './market.js';
import {replay} from './replay.js';
import {chartSeries,createDetails,openingRange,replayCandles} from './details.js';

const $=id=>document.getElementById(id);
const decimal=new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const time=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const price=value=>Number.isFinite(value)?decimal.format(value):'—';
const pct=(value,sign=false)=>Number.isFinite(value)?(sign&&value>0?'+':'')+price(value)+'%':'—';
const points=value=>Number.isFinite(value)?(value>0?'+':'')+price(value)+' pp':'—';
const tone=value=>value>0?'positive':value<0?'negative':'neutral';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const asClock=value=>Number.isFinite(value)?time.format(value)+' IST':'—';
const pageSize=9;
const replayData=replay();
const replayFuture={symbol:'NIFTY Futures',name:'NIFTY futures',price:25754.3,previousClose:25920.25};
const replayBenchmarks={status:'replay',nifty:{symbol:replayFuture.symbol,candles:replayCandles(replayFuture)},bank:{symbol:'BANKNIFTY',changePct:-.77}};
const detail=createDetails({chart:$('stock-chart'),journal:$('paper-journal')});
const setup=document.createElement('div');
setup.className='setup';
$('stock-chart').append(setup);
let view='replay';
let page=0;
let sortDesc=true;
let allSectors=false;
let selected='RELIANCE';
let showIndex=false;
let timer;
let request;
let viewerKey='';
let state=analyzeMarket({...replayData,now:replayData.asOf,mode:'demo'});
let feed={status:'demo'};

function box(label,value,note,icon,color='neutral'){
  return '<article class="stat"><div class="stat-label"><span class="stat-icon '+color+'" aria-hidden="true">'+icon+'</span>'+label+'</div><div class="stat-value '+color+'">'+value+'</div><div class="stat-note">'+note+'</div></article>';
}

function renderOverview(){
  const {breadth:b,coverage:c,sectors,index}=state;
  const demo=view==='replay';
  const ready=state.ready&&feed.status==='live';
  const status=demo?'Replay':ready?'Live quotes':feed.status==='closed'?'Market closed':feed.status==='partial'?'Partial feed':'Feed unavailable';
  $('status').className='status '+(demo?'replay':ready?'live':'offline');
  $('status').lastElementChild.textContent=status;
  $('session-label').textContent=demo?'Simulated session · 7 Dec 2026 · '+asClock(state.asOf):Number.isFinite(state.asOf)?'Latest verified quote · '+asClock(state.asOf):'Angel One SmartAPI · '+status;
  $('footer-source').textContent=demo?'Simulated prices and paper fills':'Angel One SmartAPI · Read-only market data';
  const reasons={
    BROKER_NOT_CONFIGURED:'SmartAPI feed is awaiting private runtime setup.',
    VIEW_AUTH_REQUIRED:'Use the viewer key issued for this feed.',
    REGULAR_SESSION_CLOSED:'Regular NSE cash session is closed.',
    NO_FRESH_QUOTES:'No recent exchange quotes are available.',
    LIMITED_COVERAGE:'Quote coverage is below the live setup threshold.',
    QUOTE_REFRESH_IN_PROGRESS:'The provider snapshot is refreshing.',
    QUOTES_UNAVAILABLE:'The provider feed could not be verified.',
    LOADING:'Checking the latest provider snapshot.',
    NETWORK:'The market API did not respond.'
  };
  $('feed-note').hidden=demo||ready;
  $('feed-note').textContent=reasons[feed.reason]||'Verified live data is unavailable.';
  $('connect').hidden=demo||feed.reason!=='VIEW_AUTH_REQUIRED';
  $('stats').innerHTML=box('Stocks covered',c.expected?c.fresh+' / '+c.expected:'—',demo?'Simulated equity universe':'Fresh quotes / tracked stocks','▦')
    +box('Advancing',c.fresh?b.advances:'—',c.fresh?pct(b.bullishPct)+' of covered stocks':'Awaiting fresh quotes','↗','positive')
    +box('Declining',c.fresh?b.declines:'—',c.fresh?pct(b.bearishPct)+' of covered stocks':'Awaiting fresh quotes','↘','negative')
    +box('Unchanged',c.fresh?b.flat:'—',c.fresh?pct(b.flatPct)+' of covered stocks':'Awaiting fresh quotes','→','neutral');
  const dominant=b.bearishPct>b.bullishPct?b.bearishPct:b.bullishPct;
  const direction=b.bearishPct>b.bullishPct?'negative':b.bullishPct>b.bearishPct?'positive':'neutral';
  $('sentiment').textContent=b.sentiment;
  $('sentiment').className='pill '+direction;
  const legend=(label,num,percent,color)=>'<div class="legend-row"><span><i class="'+color+'"></i>'+label+'</span><b>'+num+'</b><em>'+pct(percent)+'</em></div>';
  const bear=b.bearishPct??0,bull=b.bullishPct??0,flat=b.flatPct??0;
  $('breadth').innerHTML='<div class="breadth-content"><div class="donut '+(c.fresh?'':'empty')+'" style="--bear:'+bear+'%;--both:'+(bear+bull)+'%" aria-hidden="true"><div><strong class="'+direction+'">'+(c.fresh?pct(dominant):'—')+'</strong><small>'+ (c.fresh?(direction==='negative'?'Declining':direction==='positive'?'Advancing':'Even split'):'No data')+'</small></div></div><div>'
    +legend('Advancing',c.fresh?b.advances:'—',b.bullishPct,'positive')+legend('Declining',c.fresh?b.declines:'—',b.bearishPct,'negative')+legend('Unchanged',c.fresh?b.flat:'—',b.flatPct,'neutral')
    +'<div class="distribution" aria-hidden="true"><i class="positive" style="--width:'+bull+'%"></i><i class="negative" style="--width:'+bear+'%"></i><i class="neutral" style="--width:'+flat+'%"></i></div></div></div>';
  $('coverage').textContent=c.expected?c.fresh+' fresh · '+c.stale+' stale · '+c.missing+' missing':'Awaiting universe';
  const available=sectors.filter(row=>Number.isFinite(row.changePct));
  const balance=allSectors||available.length<=7?available:[...available.slice(0,4),...available.slice(-3)];
  const maxDelta=Math.max(1,...available.map(row=>Math.abs(row.changePct)));
  $('sectors').innerHTML=balance.map(row=>{
    const color=tone(row.changePct), width=50*Math.abs(row.changePct)/maxDelta;
    return '<button type="button" class="sector-row" data-sector="'+escape(row.sector)+'" title="'+escape(row.sector+' · '+row.covered+'/'+row.expected+' covered')+'"><span>'+escape(row.sector)+'</span><span class="bar" aria-hidden="true"><i class="'+color+'" style="--width:'+width+'%"></i></span><b class="'+color+'">'+pct(row.changePct,true)+'</b></button>';
  }).join('')||'<p class="empty-copy">Sector strength appears after fresh stock quotes arrive.</p>';
  $('sector-toggle').hidden=available.length<=7;
  $('sector-toggle').setAttribute('aria-expanded',String(allSectors));
  $('sector-toggle').firstChild.nodeValue=allSectors?'Top and bottom ':'All sectors ';
  $('weight-explanation').textContent=demo?'Illustrative weights · Contribution in percentage points':index.totalWeight?'Using configured constituent weights · '+Math.round(index.weightedCoverage*100)+'% weight coverage':'Constituent weights and fresh quotes are required';
  $('weight-total').className='headline-number '+tone(index.netPctPoints);
  $('weight-total').textContent=points(index.netPctPoints);
  $('contributions').innerHTML=index.contributions.slice(0,5).map(row=>'<div class="contribution"><span>'+escape(row.symbol)+'</span><b class="'+tone(row.pctPoints)+'">'+points(row.pctPoints)+'</b></div>').join('')||'<p class="empty-copy">No verified weighted contributions.</p>';
}

function indexMetrics(){
  const demo=view==='replay';
  const context=demo?replayBenchmarks:feed.indexContext;
  const candles=chartSeries(context?.nifty?.candles??[]);
  const latest=candles.at(-1);
  const range=openingRange(candles);
  const banking=state.sectors.find(item=>item.sector==='Banking');
  const bank=Number.isFinite(context?.bank?.changePct)?context.bank.changePct:null;
  const session=feed.session;
  const now=Date.now();
  const lastComplete=session?session.startAt+Math.floor((Math.min(now,session.endAt)-session.startAt)/300000)*300000-300000:null;
  const verified=state.ready&&feed.status==='live'&&context?.status==='verified'&&Number.isFinite(bank)&&latest?.time===lastComplete&&context.asOf===lastComplete+300000;
  const result=(demo||verified)&&latest?evaluateSetup(candles,range,state.breadth,banking?.changePct,bank):null;
  return {context,candles,latest,range,bank,verified,result};
}

function renderIndex(){
  const {context,candles,latest,range,bank,verified,result}=indexMetrics();
  const demo=view==='replay';
  $('index-source').textContent=demo?'Simulated index candles':'Angel One · Completed five-minute candles';
  $('index-decision').className='pill '+(result?.side==='PE'?'negative':result?.side==='CE'?'positive':'neutral');
  $('index-decision').textContent=result?.side?(demo?'SIMULATED ':'')+result.side+' WATCH':'NO TRADE';
  const metric=(label,shown)=>'<div class="index-metric"><span>'+label+'</span><b>'+shown+'</b></div>';
  $('index-summary').innerHTML=metric('NIFTY futures close',price(latest?.close))
    +metric('Session VWAP',price(latest?.vwap))
    +metric('15-minute opening range',range?price(range.low)+'–'+price(range.high):'—')
    +metric('BANKNIFTY vs session open',pct(bank,true));
  $('index-checks').innerHTML=[['Breadth + banking',result?.direction],['Liquidity sweep',result?.sweep],['Range break + MSS',result?.shift],['Retest',result?.retest],['VWAP',result?.vwap]]
    .map(([label,ok])=>'<li class="'+(ok?'positive':'neutral')+'">'+(ok?'✓ ':'○ ')+label+'</li>').join('');
  $('index-note').textContent=demo||verified?(latest?'Last completed candle · '+asClock(latest.time+300000):'Awaiting completed candles'):
    state.ready?(context?.reason==='INDEX_FEED_NOT_CONFIGURED'?'Index instruments need configuration':'Awaiting current NIFTY and BANKNIFTY candles'):'Awaiting verified market coverage';
  $('index-chart').disabled=!candles.length;
}

function renderScanner(){
  const oldSector=$('sector-filter').value;
  $('sector-filter').innerHTML='<option value="">All sectors</option>'+state.sectors.map(row=>'<option>'+escape(row.sector)+'</option>').join('');
  $('sector-filter').value=state.sectors.some(row=>row.sector===oldSector)?oldSector:'';
  const q=$('search').value.trim().toLowerCase(), sector=$('sector-filter').value, direction=$('direction').value;
  const results=state.rows.filter(row=> {
    if (sector && row.sector!==sector) return false;
    if (q && ![row.symbol,row.name,row.sector].some(field=>String(field).toLowerCase().includes(q))) return false;
    return !direction || (row.status==='fresh' && ((direction==='up'&&row.changePct>0)||(direction==='down'&&row.changePct<0)||(direction==='flat'&&row.changePct===0)));
  }).sort((a,b)=> {
    if(a.status!=='fresh'&&b.status==='fresh') return 1;
    if(b.status!=='fresh'&&a.status==='fresh') return -1;
    return (sortDesc?(b.changePct??0)-(a.changePct??0):(a.changePct??0)-(b.changePct??0))||a.symbol.localeCompare(b.symbol);
  });
  const offset=Math.min(page,Math.max(0,Math.ceil(results.length/pageSize)-1));
  page=offset;
  const start=page*pageSize;
  $('universe-label').textContent=state.rows.length?state.rows.length+' instruments':'No quote universe';
  $('stocks').innerHTML=results.slice(start,start+pageSize).map(row=>{
    const value=row.status==='fresh'?row.changePct:null;
    return '<tr class="'+(selected===row.symbol?'selected':'')+'"><td><button type="button" class="symbol" data-stock="'+escape(row.symbol)+'" aria-pressed="'+String(selected===row.symbol)+'"><b>'+escape(row.symbol)+'</b><small>'+escape(row.name===row.symbol?row.sector:row.name)+'</small></button></td><td>'+escape(row.sector)+'</td><td>'+price(row.status==='fresh'?row.price:null)+'</td><td class="'+tone(value)+'">'+(row.status==='fresh'?pct(value,true):row.status==='stale'?'Stale':'Missing')+'</td></tr>';
  }).join('')||'<tr><td colspan="4" class="empty-table">'+(state.rows.length?'No stocks match these filters.':'Waiting for the provider universe.')+'</td></tr>';
  $('rows-label').textContent=results.length?(start+1)+'–'+Math.min(start+pageSize,results.length)+' of '+results.length:'0 stocks';
  $('prev').disabled=page===0;
  $('next').disabled=start+pageSize>=results.length;
  $('sort').textContent=sortDesc?'Change ↓':'Change ↑';
}

function renderDetail(){
  const row=state.rows.find(item=>item.symbol===selected);
  const index=showIndex?indexMetrics():null;
  const indexSymbol=index?.context?.nifty?.symbol??'NIFTY futures';
  const chartStock=showIndex?{...replayFuture,symbol:indexSymbol}:row||{symbol:'Market'};
  const metrics=detail.show(chartStock,{mode:view,candles:index?.candles??[]});
  const breadth=state.breadth;
  const banking=state.sectors.find(item=>item.sector==='Banking');
  const bias=breadth.bearishPct>=55&&banking?.changePct<0?'Bearish context':breadth.bullishPct>=55&&banking?.changePct>0?'Bullish context':'Mixed context';
  setup.replaceChildren();
  const title=document.createElement('strong'), text=document.createElement('p');
  const pattern=view==='replay'&&metrics?.hasCandles
    ? evaluateSetup(metrics.candles,metrics.openingRange,breadth,banking?.changePct) : null;
  title.textContent=showIndex?'NIFTY futures · Completed candles':pattern?.side?'SIMULATED '+pattern.side+' SETUP':'NO TRADE';
  text.textContent=showIndex?'The market setup panel combines this chart with breadth and BANKNIFTY direction.':view==='replay'&&metrics?.hasCandles
    ? bias+' · VWAP '+price(metrics.vwap)+' · Opening range '+(metrics.openingRange?price(metrics.openingRange.low)+'–'+price(metrics.openingRange.high):'unavailable')+'.'
    : 'Waiting for verified index candles, VWAP, sweep and retest confirmation.';
  setup.append(title,text);
  if(pattern&&!showIndex){
    const checks=document.createElement('ul');
    checks.className='setup-checks';
    for(const [label,ok] of [['Breadth + banking',pattern.direction],['Liquidity sweep',pattern.sweep],['Range break + MSS',pattern.shift],['Retest',pattern.retest],['VWAP',pattern.vwap]]){
      const item=document.createElement('li');
      item.className=ok?'positive':'neutral';
      item.textContent=(ok?'✓ ':'○ ')+label;
      checks.append(item);
    }
    setup.append(checks);
  }
}
function render(){renderOverview();renderIndex();renderScanner();renderDetail();}

async function refresh(){
  if(view!=='live') return;
  request?.abort();
  const active=new AbortController();
  const deadline=setTimeout(()=>active.abort(),55000);
  request=active;
  try{
    const response=await fetch('/api/market',{cache:'no-store',signal:active.signal,headers:viewerKey?{Authorization:'Bearer '+viewerKey}:{}});
    const data=await response.json();
    if(view!=='live'||request!==active)return;
    feed=data;
    state=analyzeMarket({universe:data.universe??[],quotes:data.quotes??[],session:data.session,mode:['live','partial','closed'].includes(data.status)?'live':'unverified',minUniverse:200});
    if(!state.rows.some(row=>row.symbol===selected)) selected=state.rows[0]?.symbol??'';
  }catch{
    if(view!=='live'||request!==active)return;
    feed={status:'unavailable',reason:'NETWORK'};
    state=analyzeMarket();
  }finally{clearTimeout(deadline);}
  render();
  clearTimeout(timer);
  if(view==='live'&&!['BROKER_NOT_CONFIGURED','VIEW_AUTH_REQUIRED'].includes(feed.reason)){
    timer=setTimeout(refresh,45000);
  }
}

function choose(mode){
  if(view===mode)return;
  clearTimeout(timer);
  request?.abort();
  view=mode;
  const url=new URL(location.href);
  const chart=$('public-index-chart');
  $('public-market').hidden=mode!=='live';
  if(mode==='live'){
    url.searchParams.set('mode','live');
    chart.src=chart.dataset.src;
  }else{
    url.searchParams.delete('mode');
    chart.removeAttribute('src');
  }
  history.replaceState(history.state,'',url);
  showIndex=false;
  page=0;
  allSectors=false;
  $('search').value=$('sector-filter').value=$('direction').value='';
  $('replay-mode').setAttribute('aria-pressed',String(mode==='replay'));
  $('live-mode').setAttribute('aria-pressed',String(mode==='live'));
  if(mode==='replay'){
    viewerKey='';
    selected='RELIANCE';
    state=analyzeMarket({...replayData,now:replayData.asOf,mode:'demo'});
    feed={status:'demo'};
    render();
    return;
  }
  state=analyzeMarket();
  feed={status:'unavailable',reason:'LOADING'};
  selected='';
  render();
  refresh();
}

$('replay-mode').addEventListener('click',()=>choose('replay'));
$('live-mode').addEventListener('click',()=>choose('live'));
$('connect').addEventListener('submit',event=>{
  event.preventDefault();
  viewerKey=$('viewer-key').value;
  $('viewer-key').value='';
  refresh();
});
$('sector-toggle').addEventListener('click',()=>{allSectors=!allSectors;renderOverview();});
$('sectors').addEventListener('click',event=>{
  const button=event.target.closest('button[data-sector]');
  if(!button)return;
  $('search').value=$('direction').value='';
  $('sector-filter').value=button.dataset.sector;
  page=0;
  renderScanner();
  location.hash='scanner';
});
for(const id of ['search','sector-filter','direction'])$(id).addEventListener(id==='search'?'input':'change',()=>{page=0;renderScanner();});
$('index-chart').addEventListener('click',()=>{
  showIndex=true;
  renderDetail();
  $('stock-chart').scrollIntoView({block:'nearest'});
});
$('sort').addEventListener('click',()=>{sortDesc=!sortDesc;page=0;renderScanner();});
$('prev').addEventListener('click',()=>{page--;renderScanner();});
$('next').addEventListener('click',()=>{page++;renderScanner();});
$('stocks').addEventListener('click',event=>{
  const button=event.target.closest('button[data-stock]');
  if(!button)return;
  showIndex=false;
  selected=button.dataset.stock;
  renderScanner();
  renderDetail();
  if(matchMedia('(max-width:780px)').matches)$('stock-chart').scrollIntoView({block:'nearest'});
  else [...$('stocks').querySelectorAll('button')].find(node=>node.dataset.stock===selected)?.focus({preventScroll:true});
});
function markSection(){
  const route=location.hash||'#overview';
  for(const link of document.querySelectorAll('.topinner nav a')){
    const current=link.getAttribute('href')===route;
    link.classList.toggle('active',current);
    if(current)link.setAttribute('aria-current','location');
    else link.removeAttribute('aria-current');
  }
}
addEventListener('hashchange',markSection);
markSection();
if(new URLSearchParams(location.search).get('mode')==='live')choose('live');
else render();
