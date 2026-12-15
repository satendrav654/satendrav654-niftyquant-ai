export function analyzeMarket({universe = [], quotes = [], now = Date.now(), session, mode = 'unverified', maxAgeMs = 90000, minCoverage = .9, minUniverse = 1} = {}) {
  const sessionKnown = Number.isFinite(session?.startAt) && Number.isFinite(session?.endAt) && session.startAt < session.endAt;
  const marketOpen = sessionKnown && session.open === true && now >= session.startAt && now < session.endAt;
  const symbolOf = row => typeof row?.symbol === 'string' ? row.symbol.trim().toUpperCase() : '';
  const positive = value => Number.isFinite(value) && value > 0;
  const latest = new Map();
  for (const quote of quotes) {
    const symbol = symbolOf(quote);
    if (!symbol || !positive(quote.price) || !positive(quote.previousClose) || !Number.isFinite(quote.asOf) || quote.asOf > now) continue;
    if (!latest.has(symbol) || quote.asOf > latest.get(symbol).asOf) latest.set(symbol, quote);
  }
  const rows = [];
  const bySector = new Map();
  const seen = new Set();
  const index = {netPctPoints:null,totalWeight:0,freshWeight:0,weightedCoverage:0,contributions:[]};
  const breadth = {advances:0,declines:0,flat:0,bullishPct:null,bearishPct:null,flatPct:null,sentiment:'Unavailable'};
  const coverage = {expected:0,fresh:0,stale:0,missing:0,ratio:0};
  let asOf = null;
  for (const instrument of universe) {
    const symbol = symbolOf(instrument);
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    const sector = typeof instrument.sector === 'string' && instrument.sector.trim() ? instrument.sector.trim() : 'Unclassified';
    const weight = positive(instrument.weight) && instrument.weight <= 100 ? instrument.weight : 0;
    const group = bySector.get(sector) ?? {sector,expected:0,covered:0,total:0,advances:0,declines:0,flat:0};
    bySector.set(sector, group);
    group.expected++;
    coverage.expected++;
    index.totalWeight += weight;
    const quote = latest.get(symbol);
    const inSession = mode === 'demo' || (sessionKnown && quote?.asOf >= session.startAt && quote.asOf < session.endAt);
    const status = !quote ? 'missing' : inSession && now - quote.asOf <= maxAgeMs ? 'fresh' : 'stale';
    const changePct = quote ? 100 * (quote.price - quote.previousClose) / quote.previousClose : null;
    rows.push({symbol,name:instrument.name || symbol,sector,weight,price:quote?.price ?? null,previousClose:quote?.previousClose ?? null,asOf:quote?.asOf ?? null,changePct,status});
    coverage[status]++;
    if (status !== 'fresh') continue;
    asOf = Math.max(asOf ?? 0, quote.asOf);
    const side = changePct > 0 ? 'advances' : changePct < 0 ? 'declines' : 'flat';
    breadth[side]++;
    group[side]++;
    group.covered++;
    group.total += changePct;
    if (weight) {
      index.freshWeight += weight;
      const pctPoints = weight * changePct / 100;
      index.netPctPoints = (index.netPctPoints ?? 0) + pctPoints;
      index.contributions.push({symbol,weight,changePct,pctPoints});
    }
  }
  index.contributions.sort((a,b) => Math.abs(b.pctPoints) - Math.abs(a.pctPoints) || a.symbol.localeCompare(b.symbol));
  if (index.totalWeight) index.weightedCoverage = index.freshWeight / index.totalWeight;
  if (coverage.expected) coverage.ratio = coverage.fresh / coverage.expected;
  if (coverage.fresh) {
    breadth.bullishPct = 100 * breadth.advances / coverage.fresh;
    breadth.bearishPct = 100 * breadth.declines / coverage.fresh;
    breadth.flatPct = 100 * breadth.flat / coverage.fresh;
    breadth.sentiment = breadth.bullishPct >= 75 ? 'Strongly bullish' : breadth.bearishPct >= 75 ? 'Strongly bearish'
      : breadth.bullishPct >= 55 ? 'Bullish' : breadth.bearishPct >= 55 ? 'Bearish' : 'Mixed';
  }
  const sectors = [...bySector.values()].map(({total,...group}) => ({...group,changePct: group.covered ? total/group.covered : null}))
    .sort((a,b) => (b.changePct ?? -Infinity) - (a.changePct ?? -Infinity) || a.sector.localeCompare(b.sector));
  const sufficient = coverage.expected >= minUniverse && coverage.fresh > 0 && coverage.ratio >= minCoverage;
  const status = mode === 'demo' ? 'DEMO' : mode !== 'live' || !sessionKnown ? 'UNVERIFIED'
    : !marketOpen ? 'MARKET_CLOSED' : sufficient ? 'LIVE' : 'INSUFFICIENT_COVERAGE';
  return {mode,status,ready:status === 'LIVE',asOf,coverage,breadth,rows,sectors,index};
}

export function evaluateSetup(candles, openingRange, breadth, banking, bankIndexChange = null) {
  const bankDown=banking<0&&(bankIndexChange===null||bankIndexChange<0);
  const bankUp=banking>0&&(bankIndexChange===null||bankIndexChange>0);
  const direction=breadth?.bearishPct>=55&&bankDown?'PE':breadth?.bullishPct>=55&&bankUp?'CE':null;
  const latest=candles.at(-1);
  const result={side:null,direction,sweep:false,shift:false,retest:false,vwap:false};
  if(!direction||!openingRange||candles.length<7||!latest)return result;
  const put=direction==='PE';
  const edge=put?openingRange.low:openingRange.high;
  const sweptEdge=put?openingRange.high:openingRange.low;
  const crosses=(price,threshold)=>put?price<threshold:price>threshold;
  const sweepAt=candles.findIndex((bar,i)=>i>=3&&i<candles.length-2
    &&(put?bar.high>sweptEdge&&bar.close<sweptEdge:bar.low<sweptEdge&&bar.close>sweptEdge));
  result.sweep=sweepAt>=0;
  result.vwap=Number.isFinite(latest.vwap)&&latest.volume>0&&crosses(latest.close,latest.vwap);
  if(!result.sweep)return result;
  const breakAt=candles.findIndex((bar,i)=>{
    if(i<=sweepAt||i>=candles.length-1||!crosses(bar.close,edge)||crosses(candles[i-1].close,edge))return false;
    const recent=candles.slice(i-3,i);
    const threshold=put?Math.min(...recent.map(row=>row.low)):Math.max(...recent.map(row=>row.high));
    return crosses(bar.close,threshold);
  });
  result.shift=breakAt>=0;
  result.retest=result.shift&&candles.length-1-breakAt<=4&&crosses(latest.close,edge)
    &&(put?latest.high>=edge*.9994:latest.low<=edge*1.0006);
  if(result.retest&&result.vwap)result.side=direction;
  return result;
}
