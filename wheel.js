const wheelEl=id=>document.getElementById(id);
const promoStorage='dodovard.checkout-wheel.v1';
const wheelLabels=['50% off','₦2,000\noff','10% off','Better luck\nnext time','Buy 2,\nget 1 free','Free\ndelivery','15% off','Try again'];
let spinning=false, wheelTurns=0, promoConfirmed=false;
function freshPromo() {return {id:crypto.randomUUID(),day:Dodovard.clock().today,phone:'',prize:'',attempted:false};}
function loadPromo() {
  try {
    const saved=JSON.parse(localStorage.getItem(promoStorage));
    if(saved?.day===Dodovard.clock().today && saved.id) {
      if(saved.cart?.length) cart=DodovardPromo.verifiedCart(saved.cart,items,Dodovard.extraPepperPrice);
      return saved;
    }
  } catch { /* Storage may be unavailable in a private session. */ }
  return freshPromo();
}
let promo=loadPromo();
function rememberPromoCart() {
  if(!promo.attempted) return;
  try {localStorage.setItem(promoStorage,JSON.stringify({...promo,cart}));} catch {}
}
function forgetPromo() {
  try {if(JSON.parse(localStorage.getItem(promoStorage))?.id===promo.id) localStorage.removeItem(promoStorage);} catch {}
  promo=freshPromo();promoConfirmed=false;
}
function drawWheel() {
  const disc=wheelEl('wheelDisc');
  wheelLabels.forEach((label,i)=>{
    const angle=i*45,rad=angle*Math.PI/180, node=document.createElement('span');
    node.className='wheel-label';node.textContent=label;
    node.style.left=(50+33.5*Math.sin(rad))+'%';node.style.top=(50-33.5*Math.cos(rad))+'%';
    node.style.transform='translate(-50%,-50%) rotate('+(angle<=180?angle-90:angle-270)+'deg)';
    disc.append(node);
  });
}
function pointTo(prize,animate) {
  const angle=DodovardPromo.prizes.findIndex(([key])=>key===prize)*45;
  const disc=wheelEl('wheelDisc');
  const target=(360-angle)%360;
  wheelTurns=animate?(Math.floor(wheelTurns/360)+5)*360+target:target;
  disc.style.transitionDuration=animate?'':'0s';
  disc.style.transform='rotate('+wheelTurns+'deg)';
}
function wheelCopy(result) {
  const titles={half:'You won 50% off!',cash:'You won ₦2,000 off!',ten:'You won 10% off!',fifteen:'You won 15% off!',ship:'Free delivery!',burger:'A burger on us!',luck:'Better luck next time',again:'Try again next order'};
  const subtitles={burger:'Buy two smash burgers in this order and we’ll add a regular smash burger free.',ship:'Choose delivery at checkout to use your prize.',luck:'There’s no discount on this spin. Your next order gets a fresh chance.',again:'This spin is complete. Place this order to unlock your next spin.'};
  wheelEl('wheelTitle').textContent=result?titles[result]:'Congratulations!';
  wheelEl('wheelIntro').textContent=result?(subtitles[result]||'Your discount is ready. You’ll see your savings at checkout.'):'You’ve unlocked a spin. See what’s on the menu for this order.';
  for(const id of ['wheelPhone','wheelPhoneLabel']) wheelEl(id).hidden=Boolean(result);
  wheelEl('wheelSpin').textContent=result?'Continue to checkout →':'Spin the wheel ↗';
}
async function promoRequest(data) {
  const response=await fetch('/api/checkout-promo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(32000)});
  const result=await response.json();
  if(!response.ok) throw Object.assign(Error(result.error||'Please try again.'),{status:response.status});
  return result;
}
function openWheel() {
  const dialog=wheelEl('promoWheel'),result=promoConfirmed?promo.prize:'';
  wheelCopy(result);wheelEl('wheelStatus').textContent='';
  wheelEl('wheelPhone').value=promo.phone||wheelEl('customerPhone').value;
  if(result) pointTo(result,false);
  if(!dialog.open) dialog.showModal();
}
function promoCheckoutOpened() {
  if(promo.day!==Dodovard.clock().today) {forgetPromo();wheelEl('customerPhone').readOnly=false;updateCheckoutTotal();}
  openWheel();
  if(promo.attempted && !promoConfirmed) spinWheel(false);
}
async function spinWheel(animate=true) {
  if(spinning) return;
  if(promoConfirmed) {wheelEl('promoWheel').close();return;}
  const phone=DodovardPromo.phoneKey(wheelEl('wheelPhone').value);
  if(!phone) {wheelEl('wheelStatus').textContent='Enter your Nigerian mobile number to spin.';wheelEl('wheelPhone').focus();return;}
  promo.phone=phone;promo.attempted=true;rememberPromoCart();
  spinning=true;
  const button=wheelEl('wheelSpin');
  button.disabled=true;wheelEl('wheelPhone').disabled=true;wheelEl('wheelClose').disabled=true;
  wheelEl('wheelStatus').textContent='Checking your spin…';
  try {
    const {prize}=await promoRequest({action:'spin',checkout:promo.id,phone,cart});
    if(!DodovardPromo.prizes.some(([key])=>key===prize)) throw Error('Please try again.');
    const motion=animate && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    pointTo(prize,motion);wheelEl('wheelStatus').textContent='Spinning…';
    if(motion) await new Promise(resolve=>setTimeout(resolve,3300));
    promo.prize=prize;promoConfirmed=true;rememberPromoCart();
    wheelEl('customerPhone').value=phone;wheelEl('customerPhone').readOnly=true;
    wheelCopy(prize);wheelEl('wheelStatus').textContent='';updateCheckoutTotal();
  } catch(error) {
    wheelEl('wheelStatus').textContent=error.status?error.message:'Couldn’t reach the wheel. Try again with the same number.';
    if(error.status===410 || (error.status===409 && error.message.includes('already been placed'))) {forgetPromo();wheelEl('customerPhone').readOnly=false;}
  } finally {spinning=false;button.disabled=false;wheelEl('wheelPhone').disabled=false;wheelEl('wheelClose').disabled=false;}
}
function renderPromoTotal(delivery) {
  const q=DodovardPromo.quote(promo.prize,cart,delivery,items);
  const original=wheelEl('promoOriginal'), benefit=wheelEl('promoBenefit'),add=wheelEl('promoAddBurgers');
  original.hidden=true;benefit.hidden=true;add.hidden=true;
  if(!promoConfirmed) {
    wheelEl('promoInvite').textContent='Spin the Dodovard wheel ↗';
    if(promo.prize) {
      wheelEl('checkoutTotal').textContent='Confirm your spin';
      wheelEl('amountLabel').textContent='Reopen the wheel to restore your prize';
      document.querySelector('.payment-details').hidden=true;
    }
    return;
  }
  const prize=promo.prize, label=DodovardPromo.prizes.find(([key])=>key===prize)[1];
  benefit.hidden=false;
  const missing=Math.max(0,2-q.burgerCount);
  let explanation=label;
  if(prize==='burger') explanation=q.gift?'1 free Regular Smash Plantain Burger added.':'Add '+missing+' more smash burger'+(missing===1?'':'s')+' to get your free burger.';
  if(prize==='ship') explanation=delivery.id==='pickup'?'Free delivery won. Select delivery to use it.':delivery.quote?'Delivery fee waived. We’ll confirm availability for your address.':'Delivery fee waived.';
  if(['again','luck'].includes(prize)) explanation='No discount this time. Your next order gets a new spin.';
  benefit.textContent=explanation+(q.savings?' · You save '+naira(q.savings):'');
  if(prize==='burger' && missing) {add.hidden=false;add.textContent='Add '+missing+' regular smash burger'+(missing===1?'':'s')+' · '+naira(missing*items.find(m=>m.n===DodovardPromo.bonus).p);}
  const previous=delivery.quote?q.subtotal+q.gift:q.original, current=delivery.quote?q.foodTotal:q.total;
  original.hidden=previous===current;original.textContent=naira(previous);
  wheelEl('checkoutTotal').textContent=naira(current);
  wheelEl('amountLabel').textContent=delivery.quote?'Food total · delivery confirmation pending':'Amount to pay';
  if(q.waived) {
    wheelEl('deliveryRate').textContent=delivery.quote?'Custom area · delivery fee waived. Please confirm availability.':delivery.id+' · ₦0 with your prize';
    wheelEl('checkoutBreakdown').textContent='Meals & add-ons: '+naira(q.subtotal)+' · Delivery: ₦0 with your prize';
  }
  wheelEl('promoInvite').textContent='View your spin · '+label;
}
async function submitPromoOrder(data) {
  const status=wheelEl('orderStatus'),button=wheelEl('submitOrderButton');
  if(!promoConfirmed) {openWheel();status.textContent='Confirm your saved spin before placing this order.';return;}
  checkoutState.busy=true;button.disabled=true;status.textContent='Placing your order…';
  try {
    const receipt=await promoRequest({...data,action:'place',checkout:promo.id,phone:promo.phone,cart});
    if(!receipt.placed) throw Error('Your order was not confirmed. Please retry.');
    const message='Hello Dodovard! Here is my order request.\nOrder reference: '+receipt.reference+'\n\n'+Object.entries(receipt.order).map(([k,v])=>k+': '+v).join('\n');
    forgetPromo();cart=[];renderCart();wheelEl('customerPhone').readOnly=false;
    wheelEl('promoInvite').textContent='Spin the Dodovard wheel ↗';closeCheckout();
    alert(receipt.emailed?'Your order was emailed with your wheel result. Tap Send in WhatsApp to confirm.':'Your order was saved. Tap Send in WhatsApp to share it with Dodovard.');
    window.location.assign('https://wa.me/2349131101569?text='+encodeURIComponent(message));
  } catch(error) {
    status.textContent=error.status?error.message:'We couldn’t confirm your order. Retry here using the same checkout.';
    if(error.status===410) {forgetPromo();wheelEl('customerPhone').readOnly=false;promoCheckoutOpened();updateCheckoutTotal();}
  } finally {checkoutState.busy=false;button.disabled=false;}
}
window.addEventListener('storage',event=>{
  if(event.key!==promoStorage || !event.oldValue || event.newValue || checkoutState.busy) return;
  let previous;
  try {previous=JSON.parse(event.oldValue);} catch {return;}
  if(previous.id!==promo.id) return;
  promo=freshPromo();promoConfirmed=false;cart=[];renderCart();
  wheelEl('customerPhone').readOnly=false;
  if(wheelEl('promoWheel').open) wheelEl('promoWheel').close();
  closeCheckout();updateCheckoutTotal();
});
function expireOpenPromo() {
  if (!checkoutState.busy && !spinning && promo.day!==Dodovard.clock().today) {
    forgetPromo();wheelEl('customerPhone').readOnly=false;updateCheckoutTotal();
    if (wheelEl('checkoutModal').classList.contains('show')) openWheel();
  }
}
setInterval(expireOpenPromo,15000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden) expireOpenPromo();});
drawWheel();renderCart();
wheelEl('promoInvite').addEventListener('click',openWheel);
wheelEl('wheelSpin').addEventListener('click',()=>spinWheel());
wheelEl('wheelPhone').addEventListener('keydown',event=>{if(event.key==='Enter') spinWheel();});
wheelEl('wheelClose').addEventListener('click',()=>wheelEl('promoWheel').close());
wheelEl('promoWheel').addEventListener('cancel',event=>{if(spinning) event.preventDefault();});
wheelEl('promoAddBurgers').addEventListener('click',()=>{
  const meal=items.find(m=>m.n===DodovardPromo.bonus), q=2-cart.reduce((n,x)=>n+(x.c==='burgers'?x.q:0),0);
  if(q>0) putInCart(meal.n,meal.p,q,meal.c);
  updateCheckoutTotal();
});
