import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {createLocalQuoteStore,createMarketHandler} from './api/market.js';

const market=createMarketHandler({localStore:createLocalQuoteStore()});

const files=new Map([
  ['/',['index.html','text/html; charset=utf-8']],
  ['/style.css',['style.css','text/css; charset=utf-8']],
  ['/mark.svg',['mark.svg','image/svg+xml']],
  ...['app','details','market','replay'].map(name=>['/'+name+'.js',[name+'.js','text/javascript; charset=utf-8']])
]);
const policy="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; frame-src https://ssltvc.investing.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const server=http.createServer(async(req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname;
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',policy);
  if(pathname==='/api/market'){
    const adapter={
      setHeader:(...args)=>res.setHeader(...args),
      status(code){res.statusCode=code;return this;},
      json(value){res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(value));}
    };
    try{await market(req,adapter);}
    catch{if(!res.headersSent)adapter.status(500).json({status:'unavailable',reason:'QUOTES_UNAVAILABLE'});}
    return;
  }
  const entry=files.get(pathname);
  if(!entry){res.writeHead(404).end('Not found');return;}
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405,{Allow:'GET, HEAD'}).end();return;}
  try{
    const asset=await readFile(new URL('./public/'+entry[0],import.meta.url));
    res.writeHead(200,{'Content-Type':entry[1],'Content-Length':asset.length});
    res.end(req.method==='HEAD'?undefined:asset);
  }catch{res.writeHead(500).end('Unable to load asset');}
});
const port=Number(process.env.PORT||3000);
server.listen(port,'127.0.0.1',()=>console.log('NiftyQuant at http://127.0.0.1:'+port));
