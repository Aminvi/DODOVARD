const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {randomUUID}=require('node:crypto');
const {createStore,schema,dates}=require('../lib/promo-store');
const {quote,verifiedCart}=require('../promo-pricing');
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
test('daily spin survives concurrent requests, retries and placing an order',async()=>{
  const {store,db}=setup(), guest='guest-A';
  assert.equal((await store.today(guest,now)).state,'available');
  const results=await Promise.all(Array.from({length:9},()=>store.spin(guest,now)));
  assert.equal(new Set(results.map(x=>x.checkout)).size,1);
  assert.equal(results.filter(x=>x.fresh).length,1);
  const {checkout:id,prize}=results[0];
  assert.equal((await store.today(guest,now)).prize,prize);
  assert.equal(await store.lookup(id,'different guest'),undefined);
  await store.place(id,guest,dates(now).day,'first',{Total:'₦100'});
  assert.equal((await store.place(id,guest,dates(now).day,'first',{})).fresh,false);
  await assert.rejects(()=>store.place(id,guest,dates(now).day,'different',{}),{status:409});
  assert.deepEqual(await store.spin(guest,now),{day:dates(now).day,state:'used',checkout:id,prize,fresh:false});
  assert.equal(db.prepare('SELECT count(*) n FROM checkout_spin').get().n,1);
});
test('an unclaimed result expires at Lagos midnight and is replaced by exactly one new result',async()=>{
  const {store}=setup(),guest='guest-B';
  const before=new Date('2026-12-13T22:59:59Z'),after=new Date('2026-12-13T23:00:00Z');
  assert.equal(dates(before).week,'2026-12-07');assert.equal(dates(after).week,'2026-12-14');
  const old=await store.spin(guest,before);
  await assert.rejects(()=>store.place(old.checkout,guest,dates(after).day,'old',{}),{status:409});
  assert.equal((await store.today(guest,after)).state,'available');
  const next=await store.spin(guest,after);
  assert.notEqual(old.checkout,next.checkout);
  assert.deepEqual(await store.spin(guest,after),{...next,fresh:false});
});
test('session cookie is signed, recoverable and independent of contact details',()=>{
  const {store}=setup(),first=store.session();
  assert.deepEqual(store.session('other=yes; dodo_guest='+first.token),{id:first.id});
  assert.notEqual(store.session('dodo_guest='+first.token.replace(/^./,first.token[0]==='0'?'a':'0')).id,first.id);
});
test('each complete cohort gets exactly one burger per ten, free delivery per fifteen, and one weekly half price',async()=>{
  const {store}=setup(), results=[];
  for(let i=0;i<120;i++) results.push((await store.spin('customer-'+i,i<60?now:new Date(+now+7*86400000))).prize);
  for(let i=0;i<120;i+=10) assert.equal(results.slice(i,i+10).filter(p=>p==='burger').length,1);
  for(let i=0;i<120;i+=15) assert.equal(results.slice(i,i+15).filter(p=>p==='ship').length,1);
  for(let i=0;i<120;i+=60) assert.equal(results.slice(i,i+60).filter(p=>p==='half').length,1);
});
test('all eight outcomes price ordinary, quoted and pickup orders correctly',()=>{
  const delivery={id:'L0',rate:3500,quote:false};
  const totals={half:11000,cash:16500,ten:17000,luck:18500,burger:18500,ship:15000,fifteen:16250,turkey:18500};
  for(const [id,total] of Object.entries(totals)) assert.equal(quote(id,basket,delivery,menu).total,total);
  const turkey = quote('turkey', basket, delivery, menu);
  assert.equal(turkey.giftName, 'Grilled Turkey');
  assert.equal(turkey.savings, 6000);
  assert.equal(turkey.original, turkey.total + 6000);
  assert.equal(quote('again', basket, delivery, menu).gift, 0);
  assert.equal(quote('burger',basket,delivery,menu).original,26000);
  assert.equal(quote('burger',[{...basket[0],q:1}],delivery,menu).gift,0);
  assert.equal(quote('ship',basket,{id:'L5',rate:null,quote:true},menu).total,null);
  assert.equal(quote('ship',basket,{id:'pickup',rate:0,quote:false},menu).savings,0);
  assert.equal(quote('cash',[{p:800,q:1}],delivery,menu).total,3500);
});
test('catalog validates prices, included sauces and paid meal extras',()=>{
  const row={...basket[0],n:burger.n+' — 2 × Extra Cheese (+₦3,600); Regular pepper',p:11100,recipe:{base:burger.n,extras:[{name:'Extra Cheese',qty:2}]}};
  assert.equal(verifiedCart([row],menu,1250)[0].p,11100);
  assert.throws(()=>verifiedCart([{...row,p:9}],menu,1250));
  assert.throws(()=>verifiedCart([{...row,n:burger.n+' — 1 × FREE burger'}],menu,1250));
});
test('placement returns the stored price and same order for mail, WhatsApp and retries',async()=>{
  const {store,db}=setup(),sent=[],id=randomUUID();
  const api=handler(async()=>store,async(reference,order)=>{sent.push({reference,order});return 'mail-1';},()=>now);
  let cookie='';
  async function call(body) {
    const res={setHeader(k,v){if(k==='Set-Cookie') cookie=v.split(';')[0];},status(status){this.code=status;return this;},json(value){this.value=value;}};
    await api({method:'POST',headers:{cookie,origin:'https://dodovard.vercel.app','content-type':'application/json'},body},res);
    return res;
  }
  assert.equal((await call({action:'status'})).value.state,'available');
  const body={cart:basket};
  const spin=await call({action:'spin'});assert.equal(spin.code,200);
  const data={...body,checkout:spin.value.checkout,phone:'+234 801 234 5678',action:'place',name:'Test',sender:'Test',date:'2026-12-12',mode:'delivery',area:'Ikeja',address:'Example Street, Ikeja',Total:'₦1',prize:'half'};
  const bad=await call({...data,cart:[{...basket[0],p:1}]});assert.equal(bad.code,422);
  const order=await call(data);assert.equal(order.code,200);
  assert.deepEqual(sent[0].order,order.value.order);
  assert.deepEqual(JSON.parse(db.prepare('SELECT order_json FROM checkout_spin').get().order_json),order.value.order);
  assert.equal(order.value.order.Total,'₦'+quote(spin.value.prize,basket,{id:'L0',rate:3500},menu).total.toLocaleString('en-NG'));
  assert.equal((await call({action:'spin'})).value.state,'used');
  assert.equal((await call({action:'status'})).value.state,'used');
  assert.equal(order.value.order.Phone,data.phone);
  assert.deepEqual((await call(data)).value,order.value);assert.equal(sent.length,1);
  assert.equal((await call({...data,name:'Changed'})).code,409);
});
