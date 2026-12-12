const {randomInt,randomUUID,createHmac,timingSafeEqual}=require('node:crypto');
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
  const digest=value=>createHmac('sha256',secret).update(value).digest('hex');
  // Retain the existing table and quota history. New rows store the guest hash in its identity column.
  const owner=visitor=>digest('guest:'+visitor);
  function session(cookieHeader='') {
    const token=cookieHeader.split(';').map(x=>x.trim()).find(x=>x.startsWith('dodo_guest='))?.slice(11);
    if(token && /^[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(token)) {
      const [id,signature]=token.split('.');
      if(timingSafeEqual(Buffer.from(signature),Buffer.from(digest('session:'+id)))) return {id};
    }
    const id=randomUUID();
    return {id,token:id+'.'+digest('session:'+id)};
  }
  async function lookup(checkout,visitor) {
    const [row]=await run('SELECT * FROM checkout_spin WHERE checkout=? AND phone=?',[checkout,owner(visitor)]);
    return row;
  }
  async function today(visitor,now) {
    const {day}=dates(now);
    const [row]=await run('SELECT checkout,prize,receipt FROM checkout_spin WHERE active=?',[day+owner(visitor)]);
    if(!row) return {day,state:'available'};
    if(row.receipt) return {day,state:'used',checkout:row.checkout};
    return {day,state:'awarded',checkout:row.checkout,prize:row.prize};
  }
  async function spin(visitor,now=new Date()) {
    const {day,week}=dates(now), key=owner(visitor), chance=randomInt(100);
    const common=chance<30?'cash':chance<60?'ten':chance<90?'fifteen':chance<95?'luck':'again';
    // One atomic write allocates the global slot and both unique checkout/customer locks.
    const inserted=await run(`WITH next AS (SELECT coalesce(max(seq),0)+1 AS n FROM checkout_spin),
      draw AS (SELECT n,CASE WHEN (n-1)%30=0 THEN ? ELSE (SELECT plan FROM checkout_spin WHERE seq=n-1) END AS deck FROM next)
      INSERT OR IGNORE INTO checkout_spin(seq,checkout,phone,day,week,active,plan,prize)
      SELECT n,?,?,?,?,?,deck,CASE substr(deck,(n-1)%30+1,1)
        WHEN 'b' THEN 'burger' WHEN 'd' THEN 'ship'
        ELSE CASE WHEN EXISTS(SELECT 1 FROM checkout_spin WHERE week=? AND prize='half') THEN ? ELSE 'half' END END
      FROM draw RETURNING seq`,[schedule(),randomUUID(),key,day,week,day+key,week,common]);
    return {...await today(visitor,now),fresh:inserted.length===1};
  }
  async function place(checkout,visitor,day,hash,order) {
    const rows=await run('UPDATE checkout_spin SET receipt=?,order_json=? WHERE checkout=? AND phone=? AND day=? AND receipt IS NULL RETURNING seq',[hash,JSON.stringify(order),checkout,owner(visitor),day]);
    if(rows.length) return {fresh:true};
    const row=await lookup(checkout,visitor);
    if(!row || row.receipt!==hash) throw failure(409,'This checkout changed or expired. Review your order.');
    return {fresh:false,messageId:row.message_id};
  }
  return {session,today,lookup,spin,place,mail:(id,message)=>run('UPDATE checkout_spin SET message_id=? WHERE checkout=?',[message,id])};
}
async function productionStore() {
  if(!ready) ready=remote(schema).catch(error=>{ready=null;throw error;});
  await ready;
  return createStore(remote,process.env.PROMO_CUSTOMER_KEY);
}
module.exports={schema,dates,createStore,productionStore,failure};
