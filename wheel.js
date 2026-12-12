const wheelEl=id=>document.getElementById(id);
const promoStorage='dodovard.daily-wheel.v2';
const promoEvent='dodovard.daily-wheel.change';
const wheelLabels=['50% off','₦2,000\noff','10% off','Better luck\nnext time','Buy 2,\nget 1 free','Free\ndelivery','15% off','Try again'];
let spinning=false, checking=false, wheelTurns=0, promoConfirmed=false, checked=false;
let returnToCheckoutTimer;
function freshPromo(day=Dodovard.clock().today) { return {id:'',day,prize:'',used:false}; }
function loadPromo() {
  try {
    const saved=JSON.parse(localStorage.getItem(promoStorage));
    if(saved?.cart?.length) cart=DodovardPromo.verifiedCart(saved.cart,items,Dodovard.extraPepperPrice);
    if(saved?.day===Dodovard.clock().today) return {...freshPromo(),id:saved.id,prize:saved.prize,used:saved.used};
  } catch { /* Checkout also works without local basket storage. */ }
  return freshPromo();
}
let promo=loadPromo();
function rememberPromoCart() {
  try {localStorage.setItem(promoStorage,JSON.stringify({...promo,cart}));} catch {}
}
function announceChange() {
  try {localStorage.setItem(promoEvent,JSON.stringify({id:promo.id,used:promo.used,nonce:crypto.randomUUID()}));} catch {}
}
function acceptDailyState(state) {
  if(!['available','awarded','used'].includes(state.state) ||
     (state.state==='awarded' && !DodovardPromo.prizes.some(([id])=>id===state.prize))) throw Error('Invalid daily spin.');
  promo={day:state.day,id:state.checkout||'',prize:state.state==='awarded'?state.prize:'',used:state.state==='used'};
  promoConfirmed=Boolean(promo.prize);checked=true;rememberPromoCart();
  updateCheckoutTotal();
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
  const titles={half:'You won 50% off!',cash:'You won ₦2,000 off!',ten:'You won 10% off!',fifteen:'You won 15% off!',ship:'Free delivery!',burger:'A burger on us!',luck:'Better luck next time',again:'Try again tomorrow'};
  const subtitles={burger:'Buy two smash burgers in this order and we’ll add a regular smash burger free.',ship:'Choose delivery at checkout to use your prize.',luck:'There’s no discount on this spin. Come back tomorrow for another spin.',again:'This spin is complete. Your next spin opens tomorrow.'};
  wheelEl('wheelTitle').textContent=result?titles[result]:'Congratulations!';
  wheelEl('wheelIntro').textContent=result?(subtitles[result]||'Your discount is ready. You’ll see your savings at checkout.'):'You’ve unlocked a spin. See what’s on the menu for this order.';
  wheelEl('wheelSpin').textContent=result?'Continue to checkout →':'Spin the wheel ↗';
}
async function promoRequest(data) {
  const response=await fetch('/api/checkout-promo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(32000)});
  const result=await response.json();
  if(!response.ok) throw Object.assign(Error(result.error||'Please try again.'),{status:response.status});
  return result;
}
function openWheel() {
  clearTimeout(returnToCheckoutTimer);
  const dialog=wheelEl('promoWheel');
  wheelCopy(promoConfirmed?promo.prize:'');wheelEl('wheelStatus').textContent='';
  pointTo(promoConfirmed?promo.prize:DodovardPromo.prizes[0][0],false);
  if(!dialog.open) dialog.showModal();
}
function closeWheel() {
  clearTimeout(returnToCheckoutTimer);
  if(wheelEl('promoWheel').open) wheelEl('promoWheel').close();
  wheelEl('wheelConfetti').replaceChildren();
}
async function promoCheckoutOpened(viewPrize=false) {
  if(checking || spinning) return;
  if(promo.day!==Dodovard.clock().today) {promo=freshPromo();promoConfirmed=false;checked=false;updateCheckoutTotal();}
  const shouldShow=viewPrize || (!promo.used && !promo.prize);
  if(shouldShow) openWheel();
  checking=true;
  wheelEl('wheelSpin').disabled=true;wheelEl('wheelStatus').textContent='Checking today’s spin…';
  try {
    // Serialize first-time cookie setup across tabs before either tab can draw.
    const check=()=>promoRequest({action:'status'});
    const state=navigator.locks?await navigator.locks.request('dodovard-daily-session',check):await check();
    acceptDailyState(state);
    if(!wheelEl('checkoutModal').classList.contains('show')) return;
    if(promo.used || (promoConfirmed && !viewPrize)) {closeWheel();return;}
    if(shouldShow && !wheelEl('promoWheel').open) return;
    openWheel();
  } catch {
    checked=false;promoConfirmed=false;updateCheckoutTotal();
    wheelEl('wheelStatus').textContent='Couldn’t check the wheel. Tap to retry.';
  } finally {
    checking=false;wheelEl('wheelSpin').disabled=false;
    if(wheelEl('promoWheel').open) wheelEl('wheelSpin').focus({preventScroll:true});
  }
}
function celebrate() {
  const layer=wheelEl('wheelConfetti');
  layer.replaceChildren();
  if(matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const palette=['#ffcf17','#fff','#181710','#e4a700'];
  for(let i=0;i<42;i++) {
    const piece=document.createElement('i');
    piece.style.left=Math.random()*100+'%';
    piece.style.background=palette[i%palette.length];
    piece.style.animationDelay=Math.random()*.38+'s';
    piece.style.setProperty('--drift',Math.round(Math.random()*110-55)+'px');
    piece.style.setProperty('--twist',Math.round(Math.random()*700-350)+'deg');
    layer.append(piece);
  }
  setTimeout(()=>layer.replaceChildren(),2050);
}
async function spinWheel() {
  if(spinning || checking) return;
  if(promoConfirmed || promo.used) {closeWheel();return;}
  if(!checked) {await promoCheckoutOpened();if(!checked || promoConfirmed || promo.used) return;}
  spinning=true;rememberPromoCart();
  const button=wheelEl('wheelSpin');
  button.disabled=true;wheelEl('wheelClose').disabled=true;
  wheelEl('wheelStatus').textContent='Spinning…';
  try {
    const state=await promoRequest({action:'spin',cart});
    if(state.state==='used') {acceptDailyState(state);closeWheel();return;}
    if(state.state!=='awarded') throw Error('Invalid wheel result.');
    const motion=state.fresh && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    pointTo(state.prize,motion);
    if(motion) await new Promise(resolve=>setTimeout(resolve,3300));
    if(state.day!==Dodovard.clock().today) {checked=false;wheelEl('wheelStatus').textContent='A new day has started. Tap for today’s spin.';return;}
    acceptDailyState(state);announceChange();
    wheelCopy(state.prize);wheelEl('wheelStatus').textContent='';
    if(state.fresh && !['luck','again'].includes(state.prize)) celebrate();
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      returnToCheckoutTimer=setTimeout(()=>{
        if(!wheelEl('promoWheel').open) return;
        closeWheel();
        wheelEl('checkoutTotal').focus();
      },2800);
    }
  } catch(error) {
    checked=false;wheelEl('wheelStatus').textContent=error.status?error.message:'Couldn’t confirm that spin. Tap to recover today’s result.';
  } finally {spinning=false;button.disabled=false;wheelEl('wheelClose').disabled=false;}
}
function renderPromoTotal(delivery) {
  const q=DodovardPromo.quote(promo.prize,cart,delivery,items);
  const original=wheelEl('promoOriginal'), benefit=wheelEl('promoBenefit'),add=wheelEl('promoAddBurgers');
  original.hidden=true;benefit.hidden=true;add.hidden=true;
  wheelEl('promoInvite').hidden=promo.used;
  if(promo.used) {
    benefit.hidden=false;benefit.textContent='Today’s spin has been used. Come back tomorrow.';
    return;
  }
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
  if(['again','luck'].includes(prize)) explanation='No discount this time. Your next spin is tomorrow.';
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
  if(!promoConfirmed) {void promoCheckoutOpened(true);status.textContent='Confirm your saved spin before placing this order.';return;}
  checkoutState.busy=true;button.disabled=true;status.textContent='Placing your order…';
  try {
    const receipt=await promoRequest({...data,action:'place',checkout:promo.id,cart});
    if(!receipt.placed) throw Error('Your order was not confirmed. Please retry.');
    const message='Hello Dodovard! Here is my order request.\nOrder reference: '+receipt.reference+'\n\n'+Object.entries(receipt.order).map(([k,v])=>k+': '+v).join('\n');
    promo={...promo,used:true,prize:''};promoConfirmed=false;cart=[];renderCart();announceChange();
    wheelEl('promoInvite').textContent='Spin the Dodovard wheel ↗';closeCheckout();
    alert(receipt.emailed?'Your order was emailed with your wheel result. Tap Send in WhatsApp to confirm.':'Your order was saved. Tap Send in WhatsApp to share it with Dodovard.');
    window.location.assign('https://wa.me/2349131101569?text='+encodeURIComponent(message));
  } catch(error) {
    status.textContent=error.status?error.message:'We couldn’t confirm your order. Retry here using the same checkout.';
    if(error.status===410 || error.status===409) await promoCheckoutOpened();
  } finally {checkoutState.busy=false;button.disabled=false;}
}
window.addEventListener('storage',event=>{
  if(event.key!==promoEvent || !event.newValue || checkoutState.busy) return;
  const change=JSON.parse(event.newValue);
  if(change.used && change.id===promo.id) {
    promo={...promo,used:true,prize:''};promoConfirmed=false;
    cart=[];renderCart();closeWheel();closeCheckout();updateCheckoutTotal();
  } else if(wheelEl('checkoutModal').classList.contains('show')) void promoCheckoutOpened();
});
function expireOpenPromo() {
  if(checkoutState.busy || spinning || checking || promo.day===Dodovard.clock().today) return;
  promo=freshPromo();promoConfirmed=false;checked=false;rememberPromoCart();updateCheckoutTotal();
  if(wheelEl('checkoutModal').classList.contains('show')) void promoCheckoutOpened();
}
setInterval(expireOpenPromo,1000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden) expireOpenPromo();});
drawWheel();renderCart();
wheelEl('promoInvite').addEventListener('click',()=>promoCheckoutOpened(true));
wheelEl('wheelSpin').addEventListener('click',spinWheel);
wheelEl('wheelClose').addEventListener('click',closeWheel);
wheelEl('promoWheel').addEventListener('cancel',event=>{if(spinning) event.preventDefault();});
wheelEl('promoAddBurgers').addEventListener('click',()=>{
  const meal=items.find(m=>m.n===DodovardPromo.bonus), q=2-cart.reduce((n,x)=>n+(x.c==='burgers'?x.q:0),0);
  if(q>0) putInCart(meal.n,meal.p,q,meal.c);
  updateCheckoutTotal();
});
