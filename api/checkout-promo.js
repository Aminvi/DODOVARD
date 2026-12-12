const {createHash}=require('node:crypto');
const {productionStore,dates,failure}=require('../lib/promo-store');
const {verifiedCart,quote,prizes,money,bonus}=require('../promo-pricing');
const config=require('../order-config');
const menu=require('../menu');
const text=(value,max=512)=>typeof value==='string'?value.trim().slice(0,max):'';
function buildOrder(data,rows,prize,phone,now,alreadyPlaced) {
  const {name,address,date,sender,notes,area,mode,custom,map}=data;
  const pickup=mode==='pickup', selected=config.zones.find(z=>z.areas.includes(area));
  if (!['pickup','delivery'].includes(mode) || !text(name) || (!pickup && text(address).length<8) || (!alreadyPlaced && !config.allowedDate(date,now)) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw failure(422,'Check your contact details, address and order date.');
  const pending=!pickup && (custom===true || !selected);
  if (!pending && !text(sender)) throw failure(422,'Enter the sender’s name on your transfer.');
  const delivery={id:pickup?'pickup':pending?'L5':selected.id,rate:pickup?0:pending?null:selected.rate,quote:pending};
  const q=quote(prize,rows,delivery,menu), label=prizes.find(([id])=>id===prize)[1];
  const lines=rows.map(x=>x.q+' × '+x.n+' — '+money(x.p*x.q));
  if(q.gift) lines.push('1 × '+bonus+' — FREE (wheel prize)');
  const deliveryFee=pending?(q.waived?'Waived · confirm service availability':'Custom quote required'):money(q.waived?0:delivery.rate);
  const summary=label+(q.savings?' · saved '+money(q.savings):'')+(prize==='burger'&&!q.gift?' · fewer than two smash burgers':'')+(prize==='ship'&&pickup?' · pickup':'');
  const order={Name:text(name,100),Phone:phone,Fulfilment:pickup?'Pickup':'Delivery',Address:pickup?config.pickupNote:text(address),Area:pickup?'Pickup':text(area)||'Unlisted area',Zone:delivery.id,Date:new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Lagos',dateStyle:'full'}).format(new Date(date+'T12:00Z')),
    'Order items':lines.join('\n'),Subtotal:money(q.subtotal),Promotion:summary,'Delivery fee':deliveryFee,
    Total:pending?'Pending delivery confirmation · food '+money(q.foodTotal):money(q.total),
    'Sender name':text(sender,120)||'Awaiting delivery quote',Notes:[text(notes,800), 'Checkout wheel: '+summary].filter(Boolean).join('\n')};
  if (!pickup && map && Number.isFinite(map.lat) && Number.isFinite(map.lon)) order['Map location']=text(map.label)+' https://www.openstreetmap.org/?mlat='+map.lat+'&mlon='+map.lon;
  return order;
}
async function notify(reference,order) {
  const response=await fetch('https://www.abiryva.com/api/dodovard-order',{method:'POST',
    headers:{'Content-Type':'application/json',Origin:'https://dodovard.vercel.app'},body:JSON.stringify({reference,order}),signal:AbortSignal.timeout(15000)});
  const result=await response.json();
  return response.ok && result.success===true && result.messageId || null;
}
function handler(getStore=productionStore,send=notify,clock=()=>new Date()) {
  return async function(req,res) {
    res.setHeader('Cache-Control','no-store');
    try {
      if (req.method!=='POST') throw failure(405,'Use POST.');
      const origins=['https://dodovard.vercel.app',...['VERCEL_URL','VERCEL_BRANCH_URL','VERCEL_PROJECT_PRODUCTION_URL'].map(k=>'https://'+(process.env[k]||'unused.invalid'))];
      if(process.env.NODE_ENV==='development') origins.push('http://127.0.0.1:8765','http://localhost:8765');
      if (!origins.includes(req.headers.origin)) throw failure(403,'Open checkout on the Dodovard website.');
      if (!(req.headers['content-type']||'').startsWith('application/json')) throw failure(415,'Use JSON.');
      if (Number(req.headers['content-length'])>48000) throw failure(413,'This basket is too large.');
      let data;
      try {data=typeof req.body==='string'?JSON.parse(req.body):req.body;} catch {throw failure(400,'Invalid checkout request.');}
      if (!data || JSON.stringify(data).length>48000) throw failure(400,'Invalid checkout request.');
      const {action,checkout}=data;
      if(!['status','spin','place'].includes(action)) throw failure(400,'Invalid promotion action.');
      const store=await getStore(), now=clock(), guest=store.session(req.headers.cookie);
      if(guest.token) {
        const secure=req.headers.origin.startsWith('https:')?'; Secure':'';
        res.setHeader('Set-Cookie','dodo_guest='+guest.token+'; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000'+secure);
        if(action!=='status') throw failure(409,'Reopen checkout and allow site cookies to use the wheel.');
      }
      if(action==='status') return res.status(200).json(await store.today(guest.id,now));
      let rows;
      try {rows=verifiedCart(data.cart,menu,config.extraPepperPrice);} catch(error) {throw failure(422,error.message);}
      if(action==='spin') return res.status(200).json(await store.spin(guest.id,now));
      const phone=text(data.phone,60);
      if(phone.replace(/\D/g,'').length<7) throw failure(422,'Please enter your order phone number in checkout.');
      if(typeof checkout!=='string' || checkout.length!==36) throw failure(400,'Invalid checkout reference.');
      const record=await store.lookup(checkout,guest.id);
      if (!record || (!record.receipt && record.day!==dates(now).day)) throw failure(410,'Your checkout prize has expired. Reopen checkout before paying.');
      const order=buildOrder(data,rows,record.prize,phone,now,Boolean(record.receipt));
      const hash=createHash('sha256').update(JSON.stringify(order)).digest('hex');
      const receipt=await store.place(checkout,guest.id,dates(now).day,hash,order);
      const reference='DODO-'+checkout.toUpperCase();
      let messageId=receipt.messageId;
      if(receipt.fresh) {
        try {messageId=await send(reference,order); if(messageId) await store.mail(checkout,messageId);} catch { /* The saved order is also delivered through WhatsApp. */ }
      }
      return res.status(200).json({placed:true,reference,order,emailed:Boolean(messageId)});
    } catch(error) {
      if(!error.status) console.error('Checkout promotion service unavailable');
      return res.status(error.status||503).json({error:error.status?error.message:'The wheel is temporarily unavailable. Please try again.'});
    }
  };
}
module.exports=handler();
module.exports.handler=handler;
