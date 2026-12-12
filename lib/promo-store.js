const {randomInt,createHmac}=require('node:crypto');
const {clock}=require('../order-config');
const schema=`CREATE TABLE IF NOT EXISTS checkout_spin (
  seq INTEGER PRIMARY KEY, checkout TEXT NOT NULL UNIQUE, phone TEXT NOT NULL, day TEXT NOT NULL,
  week TEXT NOT NULL, plan TEXT NOT NULL, prize TEXT NOT NULL, active TEXT UNIQUE,
  receipt TEXT, order_json TEXT, message_id TEXT
)`;
let ready;
async function remote(sql,args=[]) {
  const endpoint=process.env.TURSO_DATABASE_URL?.replace(/^libsql:/,'https:');
  if (!endpoint?.startsWith('https://') || !process.env.TURSO_AUTH_TOKEN) throw Error('Promotion database unavailable');
  const stmt={sql,args:args.map(value=>({type:'text',value:String(value)}))};
  const response=await fetch(new URL('/v2/pipeline',endpoint),{
    method:'POST',headers:{Authorization:'Bearer '+process.env.TURSO_AUTH_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify({requests:[{type:'execute',stmt},{type:'close'}]}),signal:AbortSignal.timeout(8000)
  });
  if(!response.ok) throw Error('Promotion database unavailable');
  const {results}=await response.json(), result=results?.[0]?.response?.result;
  if(!result) throw Error('Promotion database operation failed');
  return result.rows.map(row=>Object.fromEntries(row.map((v,i)=>[result.cols[i].name,v.value??null])));
}
function schedule() {
  const plan=Array(30).fill('.');
  for (let start=0;start<30;start+=10) plan[start+randomInt(10)]='b';
  for (let start=0;start<30;start+=15) {
    const slots=Array.from({length:15},(_,i)=>start+i).filter(i=>plan[i]==='.');
    plan[slots[randomInt(slots.length)]]='d';
  }
  return plan.join('');
}
function dates(now) {
  const day=clock(now).today, monday=new Date(day+'T12:00Z');
  monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
  return {day,week:monday.toISOString().slice(0,10)};
}
function failure(status,message) {return Object.assign(new Error(message),{status});}
function createStore(run,secret) {
  if(!secret) throw Error('Promotion customer key missing');
  const owner=phone=>createHmac('sha256',secret).update(phone).digest('hex');
  async function lookup(checkout,phone) {
    const [row]=await run('SELECT * FROM checkout_spin WHERE checkout=? AND phone=?',[checkout,owner(phone)]);
    return row;
  }
  async function spin(checkout,phone,now=new Date()) {
    const {day,week}=dates(now), key=owner(phone), chance=randomInt(100);
    const common=chance<30?'cash':chance<60?'ten':chance<90?'fifteen':chance<95?'luck':'again';
    // One atomic write allocates the global slot and both unique checkout/customer locks.
    await run(`WITH next AS (SELECT coalesce(max(seq),0)+1 AS n FROM checkout_spin),
      draw AS (SELECT n,CASE WHEN (n-1)%30=0 THEN ? ELSE (SELECT plan FROM checkout_spin WHERE seq=n-1) END AS deck FROM next)
      INSERT OR IGNORE INTO checkout_spin(seq,checkout,phone,day,week,active,plan,prize)
      SELECT n,?,?,?,?,?,deck,CASE substr(deck,(n-1)%30+1,1)
        WHEN 'b' THEN 'burger' WHEN 'd' THEN 'ship'
        ELSE CASE WHEN EXISTS(SELECT 1 FROM checkout_spin WHERE week=? AND prize='half') THEN ? ELSE 'half' END END
      FROM draw`,[schedule(),checkout,key,day,week,day+key,week,common]);
    const row=await lookup(checkout,phone);
    if(!row) throw failure(409,'An order already has this spin. Finish that checkout before spinning again today.');
    if(row.receipt) throw failure(409,'This order has already been placed. Start a new order to spin.');
    if(row.day!==day) throw failure(410,'This checkout prize has expired. Start a new checkout.');
    return row.prize;
  }
  async function place(checkout,phone,day,hash,order) {
    const rows=await run('UPDATE checkout_spin SET receipt=?,order_json=?,active=NULL WHERE checkout=? AND phone=? AND day=? AND receipt IS NULL RETURNING seq',[hash,JSON.stringify(order),checkout,owner(phone),day]);
    if(rows.length) return {fresh:true};
    const row=await lookup(checkout,phone);
    if(!row || row.receipt!==hash) throw failure(409,'This checkout changed or expired. Review your order.');
    return {fresh:false,messageId:row.message_id};
  }
  return {lookup,spin,place,mail:(id,message)=>run('UPDATE checkout_spin SET message_id=? WHERE checkout=?',[message,id])};
}
async function productionStore() {
  if(!ready) ready=remote(schema).catch(error=>{ready=null;throw error;});
  await ready;
  return createStore(remote,process.env.PROMO_CUSTOMER_KEY);
}
module.exports={schema,dates,createStore,productionStore,failure};
