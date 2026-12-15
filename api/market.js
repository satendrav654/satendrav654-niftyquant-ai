import {createHash, randomUUID, timingSafeEqual} from 'node:crypto';
import {loadIndexContext} from '../lib/index-feed.js';

const source = 'Angel One SmartAPI';
const quoteUrl = 'https://apiconnect.angelone.in/rest/secure/angelbroking/market/v1/quote';
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const ist = 19800000;
const locks = 'niftyquant:angel:quotes:v2';
const envNames = ['NQ_VIEW_TOKEN','NQ_UNIVERSE_JSON','ANGEL_API_KEY','ANGEL_JWT','ANGEL_LOCAL_IP','ANGEL_PUBLIC_IP','ANGEL_MAC'];

export function sessionAt(now) {
  const local = new Date(now + ist);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - ist;
  const startAt = midnight + 555 * 60000;
  const endAt = midnight + 930 * 60000;
  const weekday = local.getUTCDay();
  return {open:weekday>0&&weekday<6&&now>=startAt&&now<endAt,startAt,endAt};
}

export function exchangeTime(value) {
  const parts = /^(\d{2})-([A-Z][a-z]{2})-(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(value || '');
  if(!parts)return null;
  const [,day,name,year,hour,minute,second]=parts;
  const month=months.indexOf(name);
  if(month<0||+hour>23||+minute>59||+second>59)return null;
  const at=Date.UTC(+year,month,+day,+hour,+minute,+second);
  return new Date(at).getUTCDate()===+day?at-ist:null;
}

function universeFrom(config) {
  const rows=JSON.parse(config);
  if(!Array.isArray(rows)||!rows.length||rows.length>250)throw Error('Invalid universe');
  const seenTokens=new Set(),seenSymbols=new Set();
  return rows.map(row=>{
    const {token,symbol,name,sector,weight}=row;
    if(typeof token!=='string'||!/^\d{1,15}$/.test(token)||typeof symbol!=='string'||!/^[A-Z0-9&.-]{1,30}$/.test(symbol)
      ||typeof sector!=='string'||!sector.trim()||sector.length>60||seenTokens.has(token)||seenSymbols.has(symbol))throw Error('Invalid instrument');
    seenTokens.add(token);seenSymbols.add(symbol);
    return {token,symbol,name:typeof name==='string'?name.slice(0,80):symbol,sector,
      ...(Number.isFinite(weight)&&weight>0&&weight<=100?{weight}:{})};
  });
}

export function normalize(row,instruments,session,now) {
  if(!row||typeof row!=='object')return null;
  const entry=instruments.get(String(row.symbolToken));
  const asOf=exchangeTime(row.exchTradeTime),feedAt=exchangeTime(row.exchFeedTime);
  if(!entry||row.exchange!=='NSE'||row.tradingSymbol!==entry.symbol+'-EQ'||asOf===null||feedAt===null
    ||asOf<session.startAt||asOf>=session.endAt||asOf>now||feedAt<asOf||feedAt>now+3000
    ||!Number.isFinite(row.ltp)||row.ltp<=0||!Number.isFinite(row.close)||row.close<=0)return null;
  return {symbol:entry.symbol,price:row.ltp,previousClose:row.close,asOf,open:row.open,high:row.high,low:row.low,volume:row.tradeVolume};
}

function empty(reason,status='unavailable',session=null,universe=[]) {
  return {source,status,reason,session,asOf:null,universe,quotes:[],indexContext:null};
}

function authenticate(req,token) {
  const actual=Buffer.from(typeof req.headers.authorization==='string'?req.headers.authorization:'');
  const required=Buffer.from('Bearer '+token);
  return actual.length===required.length&&timingSafeEqual(actual,required);
}

async function redis(env,...args) {
  const endpoint=new URL(env.NQ_REDIS_REST_URL);
  if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password)throw Error('Invalid cache URL');
  const response=await fetch(endpoint,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(3000),
    headers:{authorization:'Bearer '+env.NQ_REDIS_REST_TOKEN,'content-type':'application/json'},body:JSON.stringify(args)
  });
  if(!response.ok)throw Error('Cache unavailable');
  const body=await response.json();
  if(body.error)throw Error('Cache unavailable');
  return body.result;
}

function brokerHeaders(env){
  return {Authorization:'Bearer '+env.ANGEL_JWT.replace(/^Bearer\s+/i,''),'X-PrivateKey':env.ANGEL_API_KEY,
    'X-ClientLocalIP':env.ANGEL_LOCAL_IP,'X-ClientPublicIP':env.ANGEL_PUBLIC_IP,'X-MACAddress':env.ANGEL_MAC,
    'X-UserType':'USER','X-SourceID':'WEB','Content-Type':'application/json',Accept:'application/json'};
}

async function loadQuotes(headers,rows,session) {
  const instruments=new Map(rows.map(row=>[row.token,row]));
  const quotes=new Map();
  for(let i=0;i<rows.length;i+=50){
    if(i)await new Promise(resolve=>setTimeout(resolve,1100));
    const response=await fetch(quoteUrl,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(4500),
      headers,
      body:JSON.stringify({mode:'FULL',exchangeTokens:{NSE:rows.slice(i,i+50).map(row=>row.token)}})
    });
    if(!response.ok)break;
    const payload=await response.json();
    if(payload.status!==true||!Array.isArray(payload.data?.fetched))break;
    for(const row of payload.data.fetched){
      const quote=normalize(row,instruments,session,Date.now());
      if(quote&&(quotes.get(quote.symbol)?.asOf??0)<quote.asOf)quotes.set(quote.symbol,quote);
    }
  }
  return [...quotes.values()];
}

export function report(quotes,universe,session,now) {
  if(now>=session.endAt)return empty('REGULAR_SESSION_CLOSED','closed',{...session,open:false},universe);
  const fresh=quotes.filter(quote=>quote.asOf>=now-90000&&quote.asOf<=now);
  if(!fresh.length)return {...empty('NO_FRESH_QUOTES','unavailable',{...session,open:null},universe),quotes};
  const full=universe.length>=200&&fresh.length>=Math.ceil(universe.length*.9);
  return {source,status:full?'live':'partial',reason:full?'VERIFIED_QUOTES':'LIMITED_COVERAGE',session,universe,quotes,asOf:Math.max(...fresh.map(q=>q.asOf))};
}

function redisStore(env){
  return {
    async get(key){const cached=await redis(env,'GET',key);return cached?JSON.parse(cached):null;},
    async put(key,value,ttl){await redis(env,'SET',key,JSON.stringify(value),'PX',ttl);},
    async take(key,lease,ttl){return Boolean(await redis(env,'SET',key,lease,'NX','PX',ttl));},
    async drop(key,lease){await redis(env,'EVAL',"if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end return 0",1,key,lease);}
  };
}

export function createLocalQuoteStore(){
  const data=new Map();
  function get(key){
    const record=data.get(key);
    if(!record||record.expires<=Date.now()){data.delete(key);return null;}
    return record.value;
  }
  function put(key,value,ttl){
    const now=Date.now();
    for(const [item,record] of data)if(record.expires<=now)data.delete(item);
    data.set(key,{value,expires:now+ttl});
  }
  return {get,put,take(key,lease,ttl){if(get(key)!==null)return false;put(key,lease,ttl);return true;},
    drop(key,lease){if(get(key)===lease)data.delete(key);}};
}

function withIndex(snapshot,universe,session,now){
  const base=report(snapshot.quotes,universe,session,now);
  const indexContext=base.status==='closed'?null:snapshot.indexContext;
  const expected=Math.floor((Math.min(now,session.endAt)-session.startAt)/300000)*300000+session.startAt;
  if(indexContext?.status==='verified'&&indexContext.asOf!==expected){
    return {...base,indexContext:{...indexContext,status:'stale',reason:'WAITING_FOR_LATEST_INDEX_CANDLE'}};
  }
  return {...base,indexContext};
}

async function forwardMarket(req,res,env){
  if(!env.NQ_VIEW_TOKEN)return res.status(200).json(empty('BROKER_NOT_CONFIGURED'));
  if(!authenticate(req,env.NQ_VIEW_TOKEN))return res.status(401).json(empty('VIEW_AUTH_REQUIRED'));
  try{
    const origin=new URL(env.NQ_RUNTIME_URL);
    if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash
      ||origin.hostname===env.VERCEL_URL||origin.host===req.headers.host)throw Error('Invalid runtime origin');
    const endpoint=new URL('/api/market',origin);
    const upstream=await fetch(endpoint,{
      method:'GET',redirect:'error',signal:AbortSignal.timeout(48000),
      headers:{Authorization:'Bearer '+env.NQ_VIEW_TOKEN,Accept:'application/json'}
    });
    if(!upstream.ok)throw Error('Runtime unavailable');
    const snapshot=await upstream.json();
    if(snapshot?.source!==source||!['live','partial','closed','unavailable'].includes(snapshot.status)
      ||!Array.isArray(snapshot.universe)||!Array.isArray(snapshot.quotes)
      ||snapshot.universe.length>250||snapshot.quotes.length>250)throw Error('Invalid runtime snapshot');
    return res.status(200).json(snapshot);
  }catch{
    return res.status(200).json(empty('QUOTES_UNAVAILABLE'));
  }
}

export function createMarketHandler({localStore,env=process.env}={}){
  return async function market(req,res){
    res.setHeader('Cache-Control','private, no-store');
    if(req.method!=='GET'){
      res.setHeader('Allow','GET');
      return res.status(405).json(empty('METHOD_NOT_ALLOWED'));
    }
    if(!localStore&&env.NQ_RUNTIME_URL)return forwardMarket(req,res,env);
    if(!envNames.every(name=>env[name])||(!localStore&&(!env.NQ_REDIS_REST_URL||!env.NQ_REDIS_REST_TOKEN))){
      return res.status(200).json(empty('BROKER_NOT_CONFIGURED'));
    }
    if(!authenticate(req,env.NQ_VIEW_TOKEN))return res.status(401).json(empty('VIEW_AUTH_REQUIRED'));
    const session=sessionAt(Date.now());
    if(!session.open)return res.status(200).json(empty('REGULAR_SESSION_CLOSED','closed',session));
    const cache=localStore??redisStore(env);
    let universe=[];
    try{
      const rows=universeFrom(env.NQ_UNIVERSE_JSON);
      universe=rows.map(({token,...instrument})=>instrument);
      const indexConfig={niftyToken:env.NQ_NIFTY_FUT_TOKEN,niftySymbol:env.NQ_NIFTY_FUT_SYMBOL,
        niftyExpiry:env.NQ_NIFTY_FUT_EXPIRY,bankToken:env.NQ_BANKNIFTY_TOKEN};
      const identity=JSON.stringify([env.NQ_UNIVERSE_JSON,indexConfig]);
      const digest=createHash('sha256').update(identity).digest('hex').slice(0,16);
      const key=locks+':'+session.startAt+':'+digest;
      const cached=await cache.get(key);
      if(cached)return res.status(200).json(withIndex(cached,universe,session,Date.now()));
      const lease=randomUUID();
      const lock=locks+':lock';
      if(!await cache.take(lock,lease,70000)){
        return res.status(200).json(empty('QUOTE_REFRESH_IN_PROGRESS','unavailable',null,universe));
      }
      let snapshot;
      try{
        const queued=await cache.get(key);
        if(queued)return res.status(200).json(withIndex(queued,universe,session,Date.now()));
        const headers=brokerHeaders(env);
        const quotes=await loadQuotes(headers,rows,session);
        const usable=quotes.some(q=>q.asOf>=Date.now()-90000);
        const indexContext=usable?await loadIndexContext({headers,session,...indexConfig}):null;
        snapshot={quotes,indexContext};
        await cache.put(key,snapshot,35000);
      }finally{
        await new Promise(resolve=>setTimeout(resolve,1100));
        await Promise.resolve().then(()=>cache.drop(lock,lease)).catch(()=>{});
      }
      return res.status(200).json(withIndex(snapshot,universe,session,Date.now()));
    }catch{
      return res.status(200).json(empty('QUOTES_UNAVAILABLE','unavailable',null,universe));
    }
  };
}
export default createMarketHandler();
