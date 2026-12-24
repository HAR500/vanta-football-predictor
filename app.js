const $ = id => document.getElementById(id);
$("year").textContent = new Date().getFullYear();
function poisson(k, lambda){return Math.exp(-lambda)*Math.pow(lambda,k)/factorial(k)}
function factorial(n){let x=1;for(let i=2;i<=n;i++)x*=i;return x}
function pct(x){return (x*100).toFixed(1)+"%"}
$("calculate").addEventListener("click",()=>{
  const h=Number($("homeXg").value),a=Number($("awayXg").value);
  $("error").textContent="";
  if(!Number.isFinite(h)||!Number.isFinite(a)||h<0.05||a<0.05||h>6||a>6){$("error").textContent="أدخل قيمًا بين 0.05 و6 لكل فريق.";return}
  const max=10;let home=0,draw=0,away=0,over=0,btts=0,best={p:0,h:0,a:0};
  const hp=Array.from({length:max+1},(_,i)=>poisson(i,h));
  const ap=Array.from({length:max+1},(_,i)=>poisson(i,a));
  for(let i=0;i<=max;i++)for(let j=0;j<=max;j++){
    const p=hp[i]*ap[j];if(i>j)home+=p;else if(i===j)draw+=p;else away+=p;
    if(i+j>=3)over+=p;if(i>0&&j>0)btts+=p;if(p>best.p)best={p,h:i,a:j};
  }
  $("homeLabel").textContent=$("homeName").value||"صاحب الأرض";
  $("awayLabel").textContent=$("awayName").value||"الضيف";
  $("pHome").textContent=pct(home);$("pDraw").textContent=pct(draw);$("pAway").textContent=pct(away);
  $("over25").textContent=pct(over);$("under25").textContent=pct(1-over);$("bttsYes").textContent=pct(btts);
  $("scoreline").textContent=best.h+" - "+best.a;
  const top=Math.max(home,draw,away,over,1-over,btts);
  $("threshold").textContent=top>=.90?"يوجد سوق يتجاوز 90% حسابيًا؛ لا يعني ذلك أن النموذج معاير أو موثوق بهذه الدرجة.":"لا يوجد اختيار يبلغ عتبة 90% في الأسواق المعروضة. لا يتم ترشيح توقع مؤهل.";
  $("results").classList.remove("hidden");
});
$("langBtn").addEventListener("click",()=>{alert("واجهة اللغة الإنجليزية قيد الإعداد في إصدار لاحق. / English UI is planned for a future release.")});