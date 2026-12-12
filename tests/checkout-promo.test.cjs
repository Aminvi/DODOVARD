const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {randomUUID}=require('node:crypto');
const {createStore,schema,dates}=require('../lib/promo-store');
const {phoneKey,quote,verifiedCart}=require('../promo-pricing');
const {handler}=require('../api/checkout-promo');
const menu=require('../menu');
const burger=menu.find(x=>x.n==='Regular Smash Plantain Burger');
const basket=[{...burger,q:2,recipe:{base:burger.n,extras:[]}}];
const now=new Date('2026-12-12T11:00:00Z');
function setup() {
  const db=new DatabaseSync(':memory:');db.exec(schema);
  const store=createStore((sql,args)=>db.prepare(sql).all(...args),'test-key');
  return {store,db};
}
test('one award per checkout and normalized phone-day, including concurrent requests',async()=>{
  const {store,db}=setup(), phone=phoneKey('0801 234 5678'),id=randomUUID();
  assert.equal(phone,phoneKey('+234 (801) 234-5678'));
  assert.equal(phone,phoneKey('8012345678'));
  const results=await Promise.all(Array.from({length:9},()=>store.spin(id,phone,now)));
  assert.equal(new Set(results).size,1);
  await assert.rejects(()=>store.spin(randomUUID(),phone,now),{status:409});
  await assert.rejects(()=>store.spin(id,'2348100000001',now),{status:409});
  assert.equal(db.prepare('SELECT count(*) n FROM checkout_spin').get().n,1);
  await store.place(id,phone,dates(now).day,'first',{Total:'₦100'});
  assert.equal((await store.place(id,phone,dates(now).day,'first',{})).fresh,false);
  await assert.rejects(()=>store.place(id,phone,dates(now).day,'different',{}),{status:409});
  await assert.rejects(()=>store.spin(id,phone,now),{status:409});
  assert.ok(await store.spin(randomUUID(),phone,now));
});
test('unsubmitted spin expires at Lagos midnight and weekly bounds follow Monday WAT',async()=>{
  const {store}=setup(),id=randomUUID(),phone='2348100000000';
  const before=new Date('2026-12-13T22:59:59Z'),after=new Date('2026-12-13T23:00:00Z');
  assert.equal(dates(before).week,'2026-12-07');assert.equal(dates(after).week,'2026-12-14');
  await store.spin(id,phone,before);
  await assert.rejects(()=>store.spin(id,phone,after),{status:410});
  await assert.rejects(()=>store.place(id,phone,dates(after).day,'old',{}),{status:409});
  assert.ok(await store.spin(randomUUID(),phone,after));
});
test('each complete cohort gets exactly one burger per ten, free delivery per fifteen, and one weekly half price',async()=>{
  const {store}=setup(), results=[];
  for(let i=0;i<120;i++) results.push(await store.spin(randomUUID(),'customer-'+i,i<60?now:new Date(+now+7*86400000)));
  for(let i=0;i<120;i+=10) assert.equal(results.slice(i,i+10).filter(p=>p==='burger').length,1);
  for(let i=0;i<120;i+=15) assert.equal(results.slice(i,i+15).filter(p=>p==='ship').length,1);
  for(let i=0;i<120;i+=60) assert.equal(results.slice(i,i+60).filter(p=>p==='half').length,1);
});
test('all eight outcomes price ordinary, quoted and pickup orders correctly',()=>{
  const delivery={id:'L0',rate:3500,quote:false};
  const totals={half:11000,cash:16500,ten:17000,luck:18500,burger:18500,ship:15000,fifteen:16250,again:18500};
  for(const [id,total] of Object.entries(totals)) assert.equal(quote(id,basket,delivery,menu).total,total);
  assert.equal(quote('burger',basket,delivery,menu).original,26000);
  assert.equal(quote('burger',[{...basket[0],q:1}],delivery,menu).gift,0);
  assert.equal(quote('ship',basket,{id:'L5',rate:null,quote:true},menu).total,null);
  assert.equal(quote('ship',basket,{id:'pickup',rate:0,quote:false},menu).savings,0);
  assert.equal(quote('cash',[{p:800,q:1}],delivery,menu).total,3500);
});
test('catalog validates prices, included sauces, Nigerian phone formats and paid meal extras',()=>{
  const row={...basket[0],n:burger.n+' — 2 × Extra Cheese (+₦3,600); Regular pepper',p:11100,recipe:{base:burger.n,extras:[{name:'Extra Cheese',qty:2}]}};
  assert.equal(verifiedCart([row],menu,1250)[0].p,11100);
  assert.throws(()=>verifiedCart([{...row,p:9}],menu,1250));
  assert.throws(()=>verifiedCart([{...row,n:burger.n+' — 1 × FREE burger'}],menu,1250));
  assert.equal(phoneKey('abc'), '');
});
test('placement returns the stored price and same order for mail, WhatsApp and retries',async()=>{
  const {store,db}=setup(),sent=[],id=randomUUID();
  const api=handler(async()=>store,async(reference,order)=>{sent.push({reference,order});return 'mail-1';},()=>now);
  async function call(body) {
    const res={setHeader(){},status(status){this.code=status;return this;},json(value){this.value=value;}};
    await api({method:'POST',headers:{origin:'https://dodovard.vercel.app','content-type':'application/json'},body},res);
    return res;
  }
  const body={checkout:id,phone:'08012345678',cart:basket};
  const spin=await call({...body,action:'spin'});assert.equal(spin.code,200);
  const data={...body,action:'place',name:'Test',sender:'Test',date:'2026-12-12',mode:'delivery',area:'Ikeja',address:'Example Street, Ikeja',Total:'₦1',prize:'half'};
  const bad=await call({...data,cart:[{...basket[0],p:1}]});assert.equal(bad.code,422);
  const order=await call(data);assert.equal(order.code,200);
  assert.deepEqual(sent[0].order,order.value.order);
  assert.deepEqual(JSON.parse(db.prepare('SELECT order_json FROM checkout_spin').get().order_json),order.value.order);
  assert.equal(order.value.order.Total,'₦'+quote(spin.value.prize,basket,{id:'L0',rate:3500},menu).total.toLocaleString('en-NG'));
  assert.deepEqual((await call(data)).value,order.value);assert.equal(sent.length,1);
  assert.equal((await call({...data,name:'Changed'})).code,409);
});
