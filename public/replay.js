const stocks = {
  'Banking':'HDFCBANK ICICIBANK SBIN AXISBANK KOTAKBANK INDUSINDBK BANKBARODA PNB CANBK IDFCFIRSTB AUBANK FEDERALBNK UNIONBANK BANDHANBNK INDIANB IOB YESBANK BANKINDIA',
  'Capital Markets':'BSE NSE-REPLAY CDSL CAMS KFINTECH MCX ANGELONE IIFL MOTILALOFS 360ONE NUVAMA HDFCAMC NAM-INDIA',
  'Pharma':'SUNPHARMA CIPLA DRREDDY DIVISLAB LUPIN AUROPHARMA GLENMARK ABBOTINDIA ALKEM BIOCON ZYDUSLIFE TORNTPHARM LAURUSLABS SYNGENE',
  'Capital Goods':'LT SIEMENS ABB CGPOWER CUMMINSIND BHEL KEI POLYCAB THERMAX SUPREMEIND ASTRAL VOLTAS BLUESTARCO',
  'Defence':'HAL BEL BDL COCHINSHIP MAZDOCK GRSE SOLARINDS DATAPATTNS',
  'Auto':'MARUTI M&M TATAMOTORS BAJAJ-AUTO EICHERMOT HEROMOTOCO TVSMOTOR ASHOKLEY BHARATFORG BOSCHLTD EXIDEIND BALKRISIND MOTHERSON SONACOMS TIINDIA APOLLOTYRE MRF',
  'Power':'NTPC POWERGRID TATAPOWER JSWENERGY NHPC SJVN TORNTPOWER ADANIPOWER CESC IEX SUZLON INOXWIND KPI-GREEN',
  'Metal':'TATASTEEL JSWSTEEL HINDALCO VEDL NMDC SAIL JINDALSTEL NALCO HINDZINC NATIONALUM JSL WELCORP',
  'Realty':'DLF GODREJPROP OBEROIRLTY PRESTIGE PHOENIXLTD LODHA BRIGADE SOBHA NBCC',
  'IT':'TCS INFY HCLTECH WIPRO TECHM LTIM COFORGE PERSISTENT MPHASIS LTTS OFSS KPITTECH TATAELXSI SONATSOFTW CYIENT',
  'Cement':'ULTRACEMCO GRASIM AMBUJACEM ACC DALBHARAT SHREECEM RAMCOCEM JKLCEMENT NUVOCO',
  'Oil & Gas':'RELIANCE ONGC IOC BPCL HINDPETRO GAIL OIL PETRONET IGL MGL GUJGASLTD',
  'FMCG':'ITC HINDUNILVR NESTLEIND BRITANNIA DABUR MARICO GODREJCP TATACONSUM COLPAL EMAMILTD UBL MCDOWELL-N VBL PATANJALI',
  'Consumer & Retail':'TITAN TRENT DMART JUBLFOOD PAGEIND NYKAA ABFRL BATAIND KALYANKJIL MANYAVAR DIXON AMBER HAVELLS CROMPTON',
  'Finance':'BAJFINANCE BAJAJFINSV HDFCLIFE SBILIFE ICICIPRULI LIC HDFCLIFE-REPLAY CHOLAFIN SHRIRAMFIN MUTHOOTFIN MANAPPURAM LICHSGFIN PFC RECLTD IRFC SBICARD POONAWALLA ABCAPITAL',
  'Infrastructure':'ADANIPORTS ADANIENT GMRINFRA CONCOR IRCTC RVNL IRCON RITES DELHIVERY INDIGO BLUEDART',
  'Healthcare':'APOLLOHOSP MAXHEALTH FORTIS LALPATHLAB METROPOLIS KIMS MEDANTA NH',
  'Telecom':'BHARTIARTL INDUSTOWER TATACOMM IDEA HFCL TEJASNET',
  'Chemicals':'PIDILITIND UPL SRF DEEPAKNTRT PIIND NAVINFLUOR AARTIIND ATUL GNFC TATACHEM COROMANDEL CHAMBLFERT',
  'Digital':'ETERNAL SWIGGY PAYTM POLICYBZR NAUKRI MAPMYIND INDIAMART ZAGGLE',
  'Consumer Services':'INDHOTEL LEMONTREE EIHOTEL CHALET PVRINOX ZEEL SAREGAMA SUNTV NETWORK18'
};
const named = {RELIANCE:['Reliance Industries',1488.2,8.8],HDFCBANK:['HDFC Bank',1014.5,12.4],ICICIBANK:['ICICI Bank',1402.9,8.5],INFY:['Infosys',1586.4,4.4],TCS:['Tata Consultancy Services',3428.8,4.1],BHARTIARTL:['Bharti Airtel',1749.4,4.0],SBIN:['State Bank of India',872.55,3.1],LT:['Larsen & Toubro',3862.8,3.7],ITC:['ITC',423.65,3.1],KOTAKBANK:['Kotak Mahindra Bank',2057.75,2.6],MARUTI:['Maruti Suzuki',14320,2.1],SUNPHARMA:['Sun Pharma',1825.6,2.2],BSE:['BSE',2751.3,0],HAL:['Hindustan Aeronautics',4169,0],TATASTEEL:['Tata Steel',164.35,0],DLF:['DLF',821.55,0],ULTRACEMCO:['UltraTech Cement',12261.8,1.2],BAJFINANCE:['Bajaj Finance',1002.75,2.8],AXISBANK:['Axis Bank',1247.6,2.9],EICHERMOT:['Eicher Motors',5877.2,0],ADANIPORTS:['Adani Ports',1415.8,1.2],TITAN:['Titan Company',3906.55,1.4],NTPC:['NTPC',345.8,1.6],JSWSTEEL:['JSW Steel',1097,0],COFORGE:['Coforge',1740.8,0],SRF:['SRF',2658.25,0],GLENMARK:['Glenmark Pharma',2015.8,0]};
const drift = {'Capital Markets':.76,Pharma:.57,'Capital Goods':.31,Defence:.18,Auto:-.38,Power:-.61,Metal:-.99,Realty:-1.27,IT:-1.34,Cement:-2.19,Banking:-.89,'Oil & Gas':-.54,FMCG:-.32,'Consumer & Retail':-.52,Finance:-.71,Infrastructure:-.52,Healthcare:-.31,Telecom:-.42,Chemicals:-.79,Digital:-.8,'Consumer Services':-.9};

function random(label) {
  let n=2166136261;
  for (const char of label) n=Math.imul(n^char.charCodeAt(0),16777619);
  return (n>>>0)/4294967296;
}

export function replay() {
  const asOf=Date.UTC(2026,11,7,8,45);
  const ordered=Object.entries(stocks).flatMap(([sector,symbols])=>symbols.split(' ').map(symbol=>({symbol,sector})));
  const eligible=ordered.filter(item=>!item.symbol.endsWith('-REPLAY') && item.symbol!=='NALCO').slice(0,212);
  const ranked=eligible.map(item=>({symbol:item.symbol,score:drift[item.sector]+(random(item.symbol+'move')-.5)*1.8}))
    .sort((a,b)=>b.score-a.score);
  const rising=new Set(ranked.slice(0,40).map(row=>row.symbol));
  const scores=new Map(ranked.map(row=>[row.symbol,row.score]));
  const round=value=>Math.round(value*100)/100;
  const universe=[];
  const quotes=[];
  for (const item of eligible) {
    const [name,previousClose,weight]=named[item.symbol] ?? [item.symbol,round(80+Math.pow(random(item.symbol+'price'),2)*2100),0];
    const delta=scores.get(item.symbol);
    const change=rising.has(item.symbol)?Math.max(.08,delta):Math.min(-.05,delta);
    universe.push({...item,name,weight});
    quotes.push({symbol:item.symbol,previousClose,price:round(previousClose*(1+change/100)),asOf});
  }
  return {universe,quotes,asOf};
}
