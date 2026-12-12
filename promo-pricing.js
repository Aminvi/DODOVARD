/* Shared by checkout and its server endpoint. All amounts are in whole naira. */
const DodovardPromo = (() => {
  const prizes = [
    ['half','50% off'], ['cash','₦2,000 off'], ['ten','10% off'], ['luck','Better luck next time'],
    ['burger','Buy 2 smash burgers, get 1 free'], ['ship','Free delivery'], ['fifteen','15% off'], ['again','Try again']
  ];
  const bonus = 'Regular Smash Plantain Burger';
  const money = value => '₦' + value.toLocaleString('en-NG');
  function phoneKey(value) {
    const digits = String(value).trim().replace(/[\s()+-]/g,'');
    if (/^0[789]\d{9}$/.test(digits)) return '234' + digits.slice(1);
    if (/^234[789]\d{9}$/.test(digits)) return digits;
    if (/^[789]\d{9}$/.test(digits)) return '234'+digits;
    return '';
  }
  function verifiedCart(lines,menu,pepperPrice) {
    if (!Array.isArray(lines) || !lines.length || lines.length > 200) throw Error('Check your basket.');
    const get = name => menu.find(x=>x.n===name);
    const integer = (n,max) => Number.isInteger(n) && n>0 && n<=max;
    const rows = lines.map(line=>{
      const {base,extras}=line.recipe || {}, meal=get(base);
      if (!meal || !integer(line.q,9999) || !Array.isArray(extras) || extras.length>80) throw Error('Check your basket quantities.');
      let p=meal.p;
      const charges=[];
      for (const {name,qty} of extras) {
        const extra=get(name);
        const pepper=['Extra pepper','Extra pepper (egg seasoning)'].includes(name);
        if ((!extra && !pepper) || !integer(qty,20)) throw Error('Check your meal options.');
        const free=meal.c==='pancakes' && ['Maple syrup','Strawberry syrup'].includes(name);
        const cost=qty*(free?0:pepper?pepperPrice:extra.p);
        charges.push(qty+' × '+name+' (+'+money(cost)+')'); p+=cost;
      }
      const prefix=base+' — ';
      if (line.n!==base && !(typeof line.n==='string' && line.n.startsWith(prefix))) throw Error('Check your meal name.');
      const notes=line.n===base?[]:line.n.slice(prefix.length).split('; ').filter(Boolean);
      const included=meal.c==='boats'?menu.filter(x=>x.c==='sauces' && /^(FK’s|Stunna’s)/.test(x.n)).map(x=>x.n):meal.c==='loaded'?['Loaded Fries Sauce']:meal.c==='fries'?['Ketchup']:[];
      const allowed=['Regular pepper','No added pepper','Extra pepper','Egg','Sausage','Egg seasoning: Regular pepper','Egg seasoning: Extra pepper','Egg seasoning: No added pepper','No dipping sauce (₦0)','No syrup (₦0)',...included.map(n=>'Included sauce: '+n+' (₦0)')];
      for (const note of notes) {
        const i=charges.indexOf(note);
        if (i>=0) charges.splice(i,1);
        else if (!allowed.includes(note)) throw Error('Check your meal options.');
      }
      if (charges.length || line.p!==p) throw Error('Your basket price has changed. Please update your order.');
      return {n:line.n,p,q:line.q,c:meal.c,recipe:line.recipe};
    });
    if (!rows.some(x=>['boats','burgers','loaded','pancakes'].includes(x.c))) throw Error('Add a plantain meal first.');
    return rows;
  }
  function quote(prize,cart,delivery,menu) {
    const subtotal=cart.reduce((sum,x)=>sum+x.p*x.q,0);
    const burgerCount=cart.reduce((sum,x)=>sum+(x.c==='burgers'?x.q:0),0);
    const gift=prize==='burger' && burgerCount>=2 ? menu.find(x=>x.n===bonus).p : 0;
    const percent={half:50,ten:10,fifteen:15}[prize]||0;
    const foodSaving=prize==='cash'?Math.min(2000,subtotal):Math.round(subtotal*percent/100);
    const fee=delivery.rate, waived=prize==='ship' && delivery.id!=='pickup';
    const deliverySaving=waived?(fee||0):0;
    const pending=delivery.quote;
    return {subtotal, gift, burgerCount, foodSaving, deliverySaving, waived,
      savings:gift+foodSaving+deliverySaving,
      original:pending?null:subtotal+gift+fee, total:pending?null:subtotal-foodSaving+(waived?0:fee),
      foodTotal:subtotal-foodSaving};
  }
  return {prizes,bonus,money,phoneKey,verifiedCart,quote};
})();
if(typeof module!=='undefined') module.exports=DodovardPromo;
