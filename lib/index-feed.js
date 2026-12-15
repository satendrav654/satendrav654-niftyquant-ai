const candleUrl='https://apiconnect.angelone.in/rest/secure/angelbroking/historical/v1/getCandleData';
const interval=300000;
const indiaOffset=19800000;
const tokenPattern=/^\d{1,15}$/;

function localDateTime(at){
  return new Date(at+indiaOffset).toISOString().slice(0,16).replace('T',' ');
}

function validBar(row){
  const [open,high,low,close,volume]=row;
  return [open,high,low,close].every(price=>Number.isFinite(price)&&price>0)
    &&high>=Math.max(open,close)&&low<=Math.min(open,close)
    &&Number.isFinite(volume)&&volume>=0;
}

export function normalizeIndexCandles(data,session,now){
  if(!Array.isArray(data)||!Number.isFinite(now)||!Number.isFinite(session?.startAt)
    ||!Number.isFinite(session?.endAt)||session.endAt<=session.startAt)return null;
  const limit=Math.min(now,session.endAt);
  const count=Math.floor((limit-session.startAt)/interval);
  if(count<1||count>100)return null;
  const indexed=new Map();
  for(const row of data){
    if(!Array.isArray(row)||row.length!==6||typeof row[0]!=='string'
      ||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00(?:\.0+)?(?:\+05:30|Z)$/.test(row[0]))continue;
    const time=Date.parse(row[0]);
    if(!Number.isFinite(time)||time<session.startAt||time+interval>limit
      ||(time-session.startAt)%interval!==0)continue;
    if(indexed.has(time)||!validBar(row.slice(1)))return null;
    const [,open,high,low,close,volume]=row;
    indexed.set(time,{time,open,high,low,close,volume});
  }
  const rows=[];
  for(let i=0;i<count;i++){
    const candle=indexed.get(session.startAt+i*interval);
    if(!candle)return null;
    rows.push(candle);
  }
  return rows;
}

function verifiedConfig({niftyToken,niftySymbol,niftyExpiry,bankToken},session){
  return typeof niftyToken==='string'&&tokenPattern.test(niftyToken)
    &&typeof bankToken==='string'&&tokenPattern.test(bankToken)
    &&/^NIFTY[A-Z0-9]{4,20}FUT$/.test(niftySymbol||'')
    &&/^\d{4}-\d{2}-\d{2}$/.test(niftyExpiry||'')
    &&!Number.isNaN(Date.parse(niftyExpiry))
    &&new Date(niftyExpiry).toISOString().slice(0,10)===niftyExpiry
    &&niftyExpiry>=localDateTime(session.startAt).slice(0,10);
}

async function fetchCandles(fetchImpl,headers,exchange,symboltoken,session,now){
  const response=await fetchImpl(candleUrl,{
    method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(5000),
    body:JSON.stringify({exchange,symboltoken,interval:'FIVE_MINUTE',
      fromdate:localDateTime(session.startAt),todate:localDateTime(Math.min(now,session.endAt))})
  });
  if(!response.ok)return null;
  const payload=await response.json();
  return payload.status===true?normalizeIndexCandles(payload.data,session,now):null;
}

export async function loadIndexContext({headers,session,niftyToken,niftySymbol,niftyExpiry,bankToken,fetchImpl=fetch,now=Date.now()}){
  const blank=(status,reason)=>({status,reason,asOf:null,nifty:null,bank:null});
  if(!session?.open||!Number.isFinite(now)||!Number.isFinite(session.startAt)
    ||!Number.isFinite(session.endAt)||now<session.startAt||now>=session.endAt)
    return blank('closed','REGULAR_SESSION_CLOSED');
  if(!verifiedConfig({niftyToken,niftySymbol,niftyExpiry,bankToken},session))
    return blank('unavailable','INDEX_FEED_NOT_CONFIGURED');
  if(now<session.startAt+interval)return blank('awaiting','FIRST_INDEX_CANDLE_IN_PROGRESS');
  const outcomes=await Promise.allSettled([
    fetchCandles(fetchImpl,headers,'NFO',niftyToken,session,now),
    fetchCandles(fetchImpl,headers,'NSE',bankToken,session,now)
  ]);
  const [niftyRows,bankRows]=outcomes.map(outcome=>outcome.status==='fulfilled'?outcome.value:null);
  const nifty=niftyRows?.length?{symbol:niftySymbol,candles:niftyRows,asOf:niftyRows.at(-1).time+interval}:null;
  const bank=bankRows?.length?{symbol:'BANKNIFTY',
    changePct:100*(bankRows.at(-1).close/bankRows[0].open-1),baseline:'SESSION_OPEN',
    last:bankRows.at(-1).close,asOf:bankRows.at(-1).time+interval}:null;
  const ready=Boolean(nifty&&bank&&niftyRows.some(candle=>candle.volume>0));
  return {status:ready?'verified':'awaiting',
    reason:ready?'VERIFIED_INDEX_CANDLES':nifty&&bank?'FUTURES_VOLUME_UNAVAILABLE':'INDEX_CANDLES_UNAVAILABLE',
    asOf:ready?Math.min(nifty.asOf,bank.asOf):null,nifty,bank};
}
