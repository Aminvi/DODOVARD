const wheelEl=id=>document.getElementById(id);
const promoStorage='dodovard.daily-wheel.v2';
const promoEvent='dodovard.daily-wheel.change';
const wheelLabels=['50% off','₦2,000\noff','10% off','Better luck\nnext time','Buy 2 smash\nplantain burgers\nget one free','Free\ndelivery','15% off','FREE TURKEY'];
let spinning=false, checking=false, wheelTurns=0, promoConfirmed=false, checked=false;
const dismissedKey='dodovard.daily-wheel.dismissed';
let dismissedDay='';
try {dismissedDay=localStorage.getItem(dismissedKey)||'';} catch {}
let resultTimer;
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
     (state.state!=='available' && !DodovardPromo.prizeLabel(state.prize))) throw Error('Invalid daily spin.');
  promo={day:state.day,id:state.checkout||'',prize:state.prize||'',used:state.state==='used'};
  promoConfirmed=state.state==='awarded';checked=true;rememberPromoCart();
  updateCheckoutTotal();
}
function dailyResultText() {
  if(!promoConfirmed && !promo.used) return '';
  const prize=DodovardPromo.prizes.find(([id])=>id===promo.prize);
  if(!prize || ['luck','again'].includes(promo.prize)) return 'You’ve spun today. Try again tomorrow.';
  return prize[1] + (promo.used?' · Used today':' · Applies at checkout today');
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
async function pointTo(prize,animate) {
  const angle=DodovardPromo.prizes.findIndex(([key])=>key===prize)*45;
  const disc=wheelEl('wheelDisc');
  const target=(360-angle)%360;
  wheelTurns=animate?(Math.floor(wheelTurns/360)+5)*360+target:target;
  disc.style.transitionDuration=animate?'':'0s';
  disc.style.transform='rotate('+wheelTurns+'deg)';
  if(animate) await Promise.allSettled(disc.getAnimations().map(animation=>animation.finished));
}
function wheelCopy(result) {
  const titles={half:'You won 50% off!',cash:'You won ₦2,000 off!',ten:'You won 10% off!',fifteen:'You won 15% off!',ship:'Free delivery!',burger:'A burger on us!',turkey:'You won free turkey!',luck:'Better luck next time',again:'Try again tomorrow'};
  const subtitles={turkey:'One portion of Grilled Turkey will be added to your order for free.',burger:'Buy two smash plantain burgers and we’ll add a regular smash plantain burger free.',ship:'Choose delivery at checkout to use your prize.',luck:'There’s no discount on this spin. Come back tomorrow for another spin.',again:'This spin is complete. Your next spin opens tomorrow.'};
  wheelEl('wheelTitle').textContent=result?titles[result]:'Congratulations!';
  wheelEl('wheelIntro').textContent=result?(subtitles[result]||'Your discount is ready. You’ll see your savings at checkout.'):'Spin for a prize before you choose your meal.';
  wheelEl('wheelSpin').textContent=result?'Browse the menu →':'Spin the wheel ↗';
}
async function promoRequest(data) {
  const response=await fetch('/api/checkout-promo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(32000)});
  const result=await response.json();
  if(!response.ok) throw Object.assign(Error(result.error||'Please try again.'),{status:response.status});
  return result;
}
function openWheel() {
  clearTimeout(resultTimer);
  const dialog=wheelEl('promoWheel');
  wheelCopy(promoConfirmed?promo.prize:'');wheelEl('wheelStatus').textContent='';
  pointTo(promoConfirmed?promo.prize:DodovardPromo.prizes[0][0],false);
  if(!dialog.open) dialog.showModal();
}
function closeWheel() {
  clearTimeout(resultTimer);
  if(wheelEl('promoWheel').open) wheelEl('promoWheel').close();
  wheelEl('wheelConfetti').replaceChildren();
}
function dismissWheel() {
  if(spinning) return;
  dismissedDay=Dodovard.clock().today;
  try {localStorage.setItem(dismissedKey,dismissedDay);} catch {}
  closeWheel();
}
async function syncDailyPromotion(offer=false) {
  if(checking || spinning) return;
  checking=true;
  try {
    const check=()=>promoRequest({action:'status'});
    const state=navigator.locks?await navigator.locks.request('dodovard-daily-session',check):await check();
    acceptDailyState(state);
    if(state.state!=='available') {closeWheel();return;}
    if(offer && dismissedDay!==state.day && !document.hidden &&
       !wheelEl('checkoutModal').classList.contains('show') &&
       !document.querySelector('dialog[open], .cart-drawer.show')) {
      openWheel();
      wheelEl('wheelSpin').focus({preventScroll:true});
    }
  } catch {
    checked=false;
    if(!promoConfirmed) updateCheckoutTotal();
    if(wheelEl('promoWheel').open) wheelEl('wheelStatus').textContent='Couldn’t check your spin. Please try again.';
  } finally {checking=false;}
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
let wheelAudio;
function startWheelAudio() {
  if (!wheelEl('wheelSound').checked) return;
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (Context && !wheelAudio) wheelAudio = new Context();
    wheelAudio?.resume().catch(() => {});
  } catch { /* Audio is optional. */ }
}
function playWheelNotes(notes, spacing) {
  if (!wheelEl('wheelSound').checked || wheelAudio?.state !== 'running') return;
  notes.forEach((frequency, i) => {
    const tone = wheelAudio.createOscillator();
    const volume = wheelAudio.createGain();
    const start = wheelAudio.currentTime + i * spacing;
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.0001, start);
    volume.gain.exponentialRampToValueAtTime(0.06, start + 0.009);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.36);
    tone.connect(volume).connect(wheelAudio.destination);
    tone.start(start);
    tone.stop(start + 0.37);
    tone.onended = () => { tone.disconnect(); volume.disconnect(); };
  });
}
async function spinWheel() {
  if(spinning || checking) return;
  if(promoConfirmed || promo.used) {closeWheel();document.getElementById('menu')?.scrollIntoView();return;}
  startWheelAudio();
  if(!checked) {await syncDailyPromotion();if(!checked || promoConfirmed || promo.used) return;}
  spinning=true;rememberPromoCart();
  const button=wheelEl('wheelSpin');
  button.disabled=true;wheelEl('wheelClose').disabled=true;
  wheelEl('wheelStatus').textContent='Spinning…';
  try {
    const state=await promoRequest({action:'spin'});
    if(state.state==='used') {acceptDailyState(state);closeWheel();return;}
    if(state.state!=='awarded') throw Error('Invalid wheel result.');
    const motion=state.fresh && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(state.fresh) playWheelNotes([784,988,1175],0.1);
    await pointTo(state.prize,motion);
    if(state.day!==Dodovard.clock().today) {checked=false;wheelEl('wheelStatus').textContent='A new day has started. Tap for today’s spin.';return;}
    acceptDailyState(state);announceChange();
    wheelCopy(state.prize);wheelEl('wheelStatus').textContent='';
    if(state.fresh && !['luck','again'].includes(state.prize)) {celebrate();playWheelNotes([784,988,1175,1568],0.16);}
    resultTimer=setTimeout(closeWheel,4200);
  } catch(error) {
    checked=false;wheelEl('wheelStatus').textContent=error.status?error.message:'Couldn’t confirm that spin. Tap to recover today’s result.';
  } finally {spinning=false;button.disabled=false;wheelEl('wheelClose').disabled=false;}
}
function renderPromoTotal(delivery) {
  const summary=wheelEl('dailyResult');
  const result=dailyResultText();
  summary.hidden=!result;
  if(summary.textContent!==result) summary.textContent=result;
  const original=wheelEl('promoOriginal'), benefit=wheelEl('promoBenefit'),add=wheelEl('promoAddBurgers');
  original.hidden=true;benefit.hidden=true;add.hidden=true;
  wheelEl('promoRestore').hidden=true;
  if(promo.used) {
    benefit.hidden=false;benefit.textContent=result;
    return;
  }
  if(!promoConfirmed) {
    if(promo.prize) {
      wheelEl('checkoutTotal').textContent='Verifying discount…';
      wheelEl('amountLabel').textContent='Checking your saved prize before payment';
      wheelEl('promoRestore').hidden=false;
      document.querySelector('.payment-details').hidden=true;
    }
    return;
  }
  const prize=promo.prize, label=DodovardPromo.prizeLabel(prize);
  const q=DodovardPromo.quote(prize,cart,delivery,items);
  benefit.hidden=false;
  const missing=Math.max(0,2-q.burgerCount);
  let explanation=label;
  if(prize==='turkey') explanation='1 × Grilled Turkey · FREE with your order';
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
}
async function submitPromoOrder(data) {
  const status=wheelEl('orderStatus'),button=wheelEl('submitOrderButton');
  if(!promoConfirmed) {await syncDailyPromotion();status.textContent='Review your updated total before placing your order.';return;}
  checkoutState.busy=true;button.disabled=true;status.textContent='Placing your order…';
  try {
    const receipt=await promoRequest({...data,action:'place',checkout:promo.id,cart});
    if(!receipt.placed) throw Error('Your order was not confirmed. Please retry.');
    const message='Hello Dodovard! Here is my order request.\nOrder reference: '+receipt.reference+'\n\n'+Object.entries(receipt.order).map(([k,v])=>k+': '+v).join('\n');
    promo.used=true;promoConfirmed=false;cart=[];renderCart();updateCheckoutTotal();announceChange();
    closeCheckout();
    alert(receipt.emailed?'Your order was emailed with your wheel result. Tap Send in WhatsApp to confirm.':'Your order was saved. Tap Send in WhatsApp to share it with Dodovard.');
    window.location.assign('https://wa.me/2349131101569?text='+encodeURIComponent(message));
  } catch(error) {
    status.textContent=error.status?error.message:'We couldn’t confirm your order. Retry here using the same checkout.';
    if(error.status===410 || error.status===409) await syncDailyPromotion();
  } finally {checkoutState.busy=false;button.disabled=false;}
}
window.addEventListener('storage',event=>{
  if(event.key!==promoEvent || !event.newValue || checkoutState.busy) return;
  const change=JSON.parse(event.newValue);
  if(change.used && change.id===promo.id) {
    promo.used=true;promoConfirmed=false;
    cart=[];renderCart();closeWheel();closeCheckout();updateCheckoutTotal();
  } else void syncDailyPromotion();
});
function expireOpenPromo() {
  if(checkoutState.busy || spinning || checking || promo.day===Dodovard.clock().today) return;
  promo=freshPromo();promoConfirmed=false;checked=false;rememberPromoCart();updateCheckoutTotal();
  if(!document.hidden) void syncDailyPromotion(true);
}
setInterval(expireOpenPromo,1000);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden) return;
  if(promo.day!==Dodovard.clock().today) expireOpenPromo();
  else if(!checked) void syncDailyPromotion(true);
});
window.addEventListener('DOMContentLoaded',()=>{if(!document.hidden) void syncDailyPromotion(true);},{once:true});
window.addEventListener('pageshow',event=>{if(event.persisted) void syncDailyPromotion(true);});
drawWheel();renderCart();
wheelEl('promoRestore').addEventListener('click',()=>syncDailyPromotion());
wheelEl('wheelSpin').addEventListener('click',spinWheel);
wheelEl('wheelClose').addEventListener('click',dismissWheel);
wheelEl('promoWheel').addEventListener('cancel',event=>{event.preventDefault();dismissWheel();});
wheelEl('promoAddBurgers').addEventListener('click',()=>{
  const meal=items.find(m=>m.n===DodovardPromo.bonus), q=2-cart.reduce((n,x)=>n+(x.c==='burgers'?x.q:0),0);
  if(q>0) putInCart(meal.n,meal.p,q,meal.c);
  updateCheckoutTotal();
});
