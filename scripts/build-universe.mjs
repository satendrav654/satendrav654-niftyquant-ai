import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const months='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
const ticker=/^[A-Z0-9&.-]{1,30}$/;
const tokenPattern=/^[1-9]\d{0,14}$/;
const object=row=>row&&typeof row==='object'&&!Array.isArray(row);

function isDate(date){
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
  const parsed=new Date(date+'T00:00:00Z');
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===date;
}

function expiryDate(value){
  const match=/^(\d{2})([A-Z]{3})(\d{4})$/.exec(typeof value==='string'?value.trim().toUpperCase():'');
  if(!match)return null;
  const month=months.indexOf(match[2]);
  if(month<0)return null;
  const date=match[3]+'-'+String(month+1).padStart(2,'0')+'-'+match[1];
  return isDate(date)?date:null;
}

function exactText(value,limit){
  return typeof value==='string'&&value.trim().length>0&&value.trim().length<=limit&&!/[\u0000-\u001f\u007f]/.test(value);
}

export function buildUniverse(master,metadata,sessionDate){
  if(!isDate(sessionDate))throw Error('Session date must be a valid YYYY-MM-DD in IST.');
  if(!Array.isArray(master)||!master.length)throw Error('Instrument master must be a nonempty array.');
  if(!Array.isArray(metadata))throw Error('Sector metadata must be an array of symbol records.');
  const sectors=new Map();
  for(const row of metadata){
    if(!object(row)||typeof row.symbol!=='string'||!ticker.test(row.symbol)
      ||!exactText(row.sector,60)||(row.name!==undefined&&!exactText(row.name,80)))throw Error('Invalid sector record.');
    if(sectors.has(row.symbol))throw Error('Duplicate sector record for '+row.symbol+'.');
    if(row.weight!==undefined&&(!Number.isFinite(row.weight)||row.weight<0||row.weight>100))throw Error('Invalid weight for '+row.symbol+'.');
    const entry={sector:row.sector.trim(),name:row.name?.trim()??row.symbol};
    if(row.weight!==undefined)entry.weight=row.weight;
    sectors.set(row.symbol,entry);
  }
  const active=new Set();
  for(const row of master){
    if(!object(row))throw Error('Malformed instrument master row.');
    if(row.exch_seg!=='NFO'||row.instrumenttype!=='FUTSTK')continue;
    const expiry=expiryDate(row.expiry);
    if(!expiry)throw Error('Invalid FUTSTK expiry.');
    if(expiry<sessionDate)continue;
    if(typeof row.name!=='string'||!ticker.test(row.name))throw Error('Invalid FUTSTK underlying.');
    active.add(row.name);
  }
  if(!active.size)throw Error('No active NFO stock futures for '+sessionDate+' IST.');
  const ownedTokens=new Map();
  const cashTokens=new Map();
  for(const row of master){
    if(row.exch_seg!=='NSE'||typeof row.symbol!=='string'||!row.symbol.endsWith('-EQ'))continue;
    const symbol=row.symbol.slice(0,-3),token=row.token;
    if(!ticker.test(symbol))continue;
    if(typeof token!=='string'||!tokenPattern.test(token)){
      if(active.has(symbol))throw Error('Invalid NSE cash token for '+symbol+'.');
      continue;
    }
    if(!ownedTokens.has(token))ownedTokens.set(token,new Set());
    ownedTokens.get(token).add(symbol);
    if(!active.has(symbol))continue;
    if(!cashTokens.has(symbol))cashTokens.set(symbol,new Set());
    cashTokens.get(symbol).add(token);
  }
  const rows=[],missingCash=[],missingSector=[];
  for(const symbol of [...active].sort()){
    const tokens=cashTokens.get(symbol);
    if(!tokens){missingCash.push(symbol);continue;}
    if(tokens.size!==1)throw Error('Multiple NSE cash tokens for '+symbol+'.');
    const [token]=tokens;
    if(ownedTokens.get(token).size!==1)throw Error('NSE cash token is shared by multiple listed symbols.');
    const details=sectors.get(symbol);
    if(!details){missingSector.push(symbol);continue;}
    rows.push({token,symbol,...details});
  }
  if(rows.length>250)throw Error('The quote adapter supports up to 250 configured instruments.');
  return {rows,active:active.size,missingCash,missingSector};
}

async function readJson(path){
  return JSON.parse((await readFile(path,'utf8')).replace(/^\uFEFF/,''));
}

async function main(args){
  if(args.length!==3)throw Error('Usage: node scripts/build-universe.mjs YYYY-MM-DD OpenAPIScripMaster.json sectors.json');
  const [date,masterPath,sectorPath]=args;
  const [master,sectors]=await Promise.all([readJson(masterPath),readJson(sectorPath)]);
  const {rows,active,missingCash,missingSector}=buildUniverse(master,sectors,date);
  console.error(date+' IST | '+active+' active | '+rows.length+' matched | '+(active-rows.length)+' excluded');
  if(missingCash.length)console.error('Missing NSE -EQ listing: '+missingCash.join(', '));
  if(missingSector.length)console.error('Missing sector metadata: '+missingSector.join(', '));
  if(!rows.length)throw Error('No verified stocks matched the NSE cash master and sector metadata.');
  if(rows.length<200)console.error('Below the live dashboard minimum of 200 configured stocks.');
  process.stdout.write(JSON.stringify(rows)+'\n');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  main(process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=1;});
}
