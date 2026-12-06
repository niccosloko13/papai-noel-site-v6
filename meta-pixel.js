(()=>{
 "use strict";
 const consentKey="natal_meta_marketing_consent_v1";
 const id="1480811660860317";
 let loaded=false,bar=null;
 const pendingEvents=[],pendingPaidOrders=[];
 const accepted=()=>{try{return localStorage.getItem(consentKey)==="yes"}catch{return false}};
 function save(value){try{localStorage.setItem(consentKey,value)}catch{}}
 function eventData(data={}){
  const product=window.STORE_DATA?.products?.find(p=>p.id===(data.product_id||"basic"));
  const unitPrice=Number(product?.price)||124.00;
  const quantity=Math.max(1,Math.min(10,Math.floor(Number(data.quantity)||1)));
  const supplied=Number(data.value);
  const value=Number.isFinite(supplied)&&supplied>0?supplied:unitPrice*quantity;
  return {content_ids:[data.product_id||"basic"],content_type:"product",currency:"BRL",value:Number(value.toFixed(2)),num_items:quantity};
 }
 function sendPurchase(order={}){
  if(!accepted()||!loaded||typeof window.fbq!=="function")return false;
  const value=Number(order.value);
  if(!order.order_id||!Number.isFinite(value)||value<=0)return false;
  const dedupeKey="natal_meta_purchase_"+String(order.order_id);
  try{if(localStorage.getItem(dedupeKey)==="yes")return true}catch{}
  window.fbq("track","Purchase",{content_ids:[order.product_id||"basic"],content_type:"product",currency:"BRL",value:Number(value.toFixed(2)),order_id:String(order.order_id)},{eventID:String(order.order_id)});
  try{localStorage.setItem(dedupeKey,"yes")}catch{}
  return true;
 }
 function dispatch(name,data={}){
  if(!accepted()||!loaded||typeof window.fbq!=="function")return;
  const payload=eventData(data);
  if(name==="view_product")window.fbq("track","ViewContent",payload);
  if(name==="add_to_cart")window.fbq("track","AddToCart",payload);
  if(name==="begin_checkout")window.fbq("track","InitiateCheckout",payload);
 }
 function send(name,data={}){
  if(!accepted())return;
  if(!loaded){pendingEvents.push({name,data});return}
  dispatch(name,data);
 }
 function hookAnalytics(){
  const analytics=window.natalAnalytics;
  if(!analytics||analytics.__metaPixelWrapped||typeof analytics.track!=="function")return;
  const original=analytics.track;
  analytics.track=function(name,data){original(name,data);send(name,data||{})};
  analytics.__metaPixelWrapped=true;
 }
 hookAnalytics();
 window.natalMarketing=window.natalMarketing||{};
 window.natalMarketing.trackPaidOrder=order=>{
  if(!accepted()||!order||!order.order_id||!Number.isFinite(Number(order.value))||Number(order.value)<=0)return false;
  const clean={order_id:String(order.order_id),value:Number(order.value),product_id:order.product_id||"basic"};
  if(loaded)return sendPurchase(clean);
  if(!pendingPaidOrders.some(item=>item.order_id===clean.order_id))pendingPaidOrders.push(clean);
  return true;
 };
 function setupPixel(){
  if(!id||loaded||!accepted())return;
  loaded=true;
  // Meta Pixel carrega somente após consentimento explícito.
  !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
  n.callMethod.apply(n,arguments):n.queue.push(arguments)};
  if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version="2.0";n.queue=[];
  t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];
  s.parentNode.insertBefore(t,s)}(window,document,"script","https://connect.facebook.net/en_US/fbevents.js");
  window.fbq("init",id);
  window.fbq("track","PageView");
  if(location.pathname==="/"||location.pathname==="/index.html")window.fbq("track","ViewContent",eventData({product_id:"basic"}));
  pendingEvents.splice(0).forEach(event=>dispatch(event.name,event.data));
  pendingPaidOrders.splice(0).forEach(sendPurchase);
  const queued=window.natalPaidOrderQueue;
  if(Array.isArray(queued))queued.splice(0).forEach(sendPurchase);
 }
 function makeBar(){
  if(bar||!document.body)return;
  bar=document.createElement("aside");
  bar.setAttribute("role","dialog");
  bar.setAttribute("aria-label","Preferências de privacidade");
  bar.className="privacy-consent";
  const title=document.createElement("strong");
  title.textContent="Podemos medir a eficácia dos anúncios?";
  const message=document.createElement("p");
  message.append("Se você aceitar, usaremos o Pixel e a API de Conversões da Meta para medir visitas e compras confirmadas. Recusar não impede a compra. ");
  const privacy=document.createElement("a");
  privacy.href="/privacidade.html";
  privacy.textContent="Privacidade";
  message.append(privacy,".");
  const actions=document.createElement("div");
  actions.className="privacy-consent-actions";
  const reject=document.createElement("button");
  reject.type="button";
  reject.dataset.consent="no";
  reject.textContent="Recusar";
  const accept=document.createElement("button");
  accept.type="button";
  accept.dataset.consent="yes";
  accept.textContent="Aceitar";
  actions.append(reject,accept);
  bar.append(title,message,actions);
  bar.querySelectorAll("[data-consent]").forEach(button=>button.addEventListener("click",()=>{
   save(button.dataset.consent);
   bar.remove();
   bar=null;
   if(accepted())setupPixel();
  }));
  document.body.appendChild(bar);
 }
 function init(){
  hookAnalytics();
  if(accepted())setupPixel();
  else{let prior="";try{prior=localStorage.getItem(consentKey)||""}catch{};if(!prior)makeBar()}
 }
 window.natalMarketingPreferences=()=>{try{localStorage.removeItem(consentKey)}catch{};location.reload()};
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();
