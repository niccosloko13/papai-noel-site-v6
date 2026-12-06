const {db,init}=require("./_db");
const crypto=require("node:crypto");

const DEFAULT_PIXEL_ID="1480811660860317";
const DEFAULT_API_VERSION="v25.0";
const PAID_STATUSES=new Set(["Pago","Produção","Enviado","Concluído"]);

const clean=(value,max=500)=>typeof value==="string"?value.trim().slice(0,max):"";
function normalizeText(value){
 return String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9\s]/g," ").replace(/\s+/g," ").trim();
}
function sha256(value){return crypto.createHash("sha256").update(String(value)).digest("hex")}
function normalizePhone(value){
 const digits=String(value||"").replace(/\D/g,"");
 if(/^55\d{10,11}$/.test(digits))return digits;
 if(/^\d{10,11}$/.test(digits))return "55"+digits;
 return "";
}
function validCookie(value){return /^[A-Za-z0-9._-]{1,200}$/.test(value)}
function buildPurchaseEvent(order,orderId,paidAt){
 const value=Number(order.total);
 if(!Number.isFinite(value)||value<=0)throw new Error("META_INVALID_PURCHASE_VALUE");
 const names=normalizeText(order.customerName).split(" ").filter(Boolean);
 const user_data={};
 const phone=normalizePhone(order.phone);
 if(phone)user_data.ph=[sha256(phone)];
 if(names[0])user_data.fn=[sha256(names[0])];
 if(names.length>1)user_data.ln=[sha256(names.slice(1).join(" "))];
 const city=normalizeText(order.city);
 const state=normalizeText(order.state);
 const cep=String(order.cep||"").replace(/\D/g,"");
 if(city)user_data.ct=[sha256(city)];
 if(state)user_data.st=[sha256(state)];
 if(cep)user_data.zp=[sha256(cep)];
 user_data.country=[sha256("br")];
 const fbp=clean(order.fbp,200),fbc=clean(order.fbc,200);
 if(validCookie(fbp))user_data.fbp=fbp;
 if(validCookie(fbc))user_data.fbc=fbc;
 const userAgent=clean(order.clientUserAgent,500);
 if(userAgent)user_data.client_user_agent=userAgent;
 const paidMs=Date.parse(paidAt||order.paidAt||order.createdAt||"");
 const eventTime=Number.isFinite(paidMs)?Math.floor(paidMs/1000):Math.floor(Date.now()/1000);
 const quantity=Math.max(1,Math.min(10,Math.floor((Array.isArray(order.items)?order.items.reduce((sum,item)=>sum+Number(item.qty||0),0):0)||1)));
 return {
  event_name:"Purchase",
  event_time:eventTime,
  event_id:String(orderId),
  action_source:"website",
  event_source_url:"https://papainoelpassouaqui.com.br/pedido-processando.html",
  user_data,
  custom_data:{
   currency:"BRL",
   value:Number(value.toFixed(2)),
   content_ids:["basic"],
   content_type:"product",
   num_items:quantity,
   order_id:String(orderId)
  }
 };
}
async function ensureTable(){
 await init();
 await db().query(
  "CREATE TABLE IF NOT EXISTS natal_meta_purchase_events ("+
  "order_id text PRIMARY KEY REFERENCES natal_orders(id) ON DELETE CASCADE,"+
  "event_id text NOT NULL UNIQUE,"+
  "status text NOT NULL DEFAULT 'pending',"+
  "attempts integer NOT NULL DEFAULT 0,"+
  "next_attempt_at timestamptz NOT NULL DEFAULT now(),"+
  "sent_at timestamptz,"+
  "last_http_status integer,"+
  "last_error_code text NOT NULL DEFAULT '',"+
  "created_at timestamptz NOT NULL DEFAULT now(),"+
  "updated_at timestamptz NOT NULL DEFAULT now())"
 );
 await db().query("CREATE INDEX IF NOT EXISTS natal_meta_purchase_due_idx ON natal_meta_purchase_events(status,next_attempt_at)");
}
async function setEventState(orderId,status,delaySeconds=0,httpStatus=null,errorCode=""){
 await db().query(
  "UPDATE natal_meta_purchase_events SET status=$2,"+
  "next_attempt_at=CASE WHEN $3::integer>0 THEN now()+($3::integer*interval '1 second') ELSE now() END,"+
  "last_http_status=$4,last_error_code=$5,updated_at=now() "+
  "WHERE order_id=$1 AND status<>'sent'",
  [orderId,status,delaySeconds,httpStatus,String(errorCode||"").slice(0,80)]
 );
}
async function sendPurchaseEvent(orderId){
 await ensureTable();
 const result=await db().query("SELECT id,status,data,created_at,updated_at FROM natal_orders WHERE id=$1",[orderId]);
 if(!result.rowCount)return {status:"order_not_found"};
 const record=result.rows[0],order=record.data||{};
 if(!PAID_STATUSES.has(record.status)||!order.paidAt){
  await setEventState(orderId,"skipped_status",0,null,"ORDER_NOT_CONFIRMED_PAID");
  return {status:"skipped_status"};
 }
 if(order.marketingConsent!==true){
  await setEventState(orderId,"skipped_consent",0,null,"NO_MARKETING_CONSENT");
  return {status:"skipped_consent"};
 }
 const token=clean(process.env.META_CAPI_ACCESS_TOKEN,4096);
 if(!token){
  await setEventState(orderId,"waiting_config",0,null,"META_CAPI_ACCESS_TOKEN_MISSING");
  return {status:"waiting_config"};
 }
 const pixelId=process.env.META_PIXEL_ID||DEFAULT_PIXEL_ID;
 if(!/^\d{7,25}$/.test(pixelId)){
  await setEventState(orderId,"failed",0,null,"META_PIXEL_ID_INVALID");
  return {status:"failed"};
 }
 const apiVersion=process.env.META_CAPI_API_VERSION||DEFAULT_API_VERSION;
 if(!/^v\d+\.\d+$/.test(apiVersion)){
  await setEventState(orderId,"failed",0,null,"META_CAPI_API_VERSION_INVALID");
  return {status:"failed"};
 }
 const locked=await db().query(
  "UPDATE natal_meta_purchase_events SET status='sending',attempts=attempts+1,updated_at=now() "+
  "WHERE order_id=$1 AND status IN ('pending','waiting_config','retry') AND next_attempt_at<=now() "+
  "RETURNING attempts",
  [orderId]
 );
 if(!locked.rowCount)return {status:"not_due"};
 const attempts=Number(locked.rows[0].attempts)||1;
 try{
  const event=buildPurchaseEvent(order,orderId,order.paidAt);
  if(Date.now()/1000-event.event_time>7*86400){
   await setEventState(orderId,"failed",0,null,"EVENT_TOO_OLD_FOR_META");
   return {status:"failed"};
  }
  const form=new URLSearchParams();
  form.set("access_token",token);
  form.set("data",JSON.stringify([event]));
  const testCode=clean(process.env.META_CAPI_TEST_EVENT_CODE,80);
  if(testCode)form.set("test_event_code",testCode);
  const response=await fetch("https://graph.facebook.com/"+apiVersion+"/"+pixelId+"/events",{
   method:"POST",
   headers:{"content-type":"application/x-www-form-urlencoded"},
   body:form.toString(),
   signal:AbortSignal.timeout(10000)
  });
  const body=await response.json().catch(()=>({}));
  if(response.ok&&Number(body.events_received)>=1){
   await db().query(
    "UPDATE natal_meta_purchase_events SET status='sent',sent_at=now(),last_http_status=$2,last_error_code='',updated_at=now() "+
    "WHERE order_id=$1 AND status='sending'",
    [orderId,response.status]
   );
   return {status:"sent",eventsReceived:Number(body.events_received)};
  }
  const code=body?.error?.code?String(body.error.code):"META_HTTP_"+response.status;
  const configError=response.status===401||response.status===403;
  const retryable=response.status===408||response.status===429||response.status>=500;
  const delay=configError?86400:Math.min(86400,60*Math.pow(2,Math.min(attempts-1,10)));
  await db().query(
   "UPDATE natal_meta_purchase_events SET status=$2,"+
   "attempts=CASE WHEN $6::boolean THEN GREATEST(0,attempts-1) ELSE attempts END,"+
   "next_attempt_at=CASE WHEN $6::boolean THEN now() ELSE now()+($3::integer*interval '1 second') END,"+
   "last_http_status=$4,last_error_code=$5,updated_at=now() WHERE order_id=$1 AND status='sending'",
   [orderId,configError?"waiting_config":retryable?"retry":"failed",retryable||configError?delay:0,response.status,code.slice(0,80),configError]
  );
  return {status:configError?"waiting_config":retryable?"retry":"failed",httpStatus:response.status};
 }catch(error){
  const delay=Math.min(86400,60*Math.pow(2,Math.min(attempts-1,10)));
  await db().query(
   "UPDATE natal_meta_purchase_events SET status='retry',next_attempt_at=now()+($2::integer*interval '1 second'),"+
   "last_error_code=$3,updated_at=now() WHERE order_id=$1 AND status='sending'",
   [orderId,delay,String(error?.name||"NETWORK_ERROR").slice(0,80)]
  );
  return {status:"retry"};
 }
}
async function enqueuePurchaseEvent(orderId){
 await ensureTable();
 const result=await db().query("SELECT status,data FROM natal_orders WHERE id=$1",[orderId]);
 if(!result.rowCount)return {status:"order_not_found"};
 const order=result.rows[0].data||{};
 const initialStatus=order.marketingConsent===true?"pending":"skipped_consent";
 await db().query(
  "INSERT INTO natal_meta_purchase_events(order_id,event_id,status) VALUES($1,$1,$2) ON CONFLICT(order_id) DO NOTHING",
  [orderId,initialStatus]
 );
 if(initialStatus==="skipped_consent")return {status:"skipped_consent"};
 return sendPurchaseEvent(orderId);
}
async function processPendingPurchaseEvents(limit=20){
 await ensureTable();
 const batchSize=Math.max(1,Math.min(50,Math.floor(Number(limit)||20)));
 const due=await db().query(
  "SELECT order_id FROM natal_meta_purchase_events "+
  "WHERE status IN ('pending','waiting_config','retry') AND next_attempt_at<=now() "+
  "AND (status='waiting_config' OR attempts<10) "+
  "ORDER BY created_at ASC LIMIT $1",
  [batchSize]
 );
 const results=[];
 for(const row of due.rows)results.push({orderId:row.order_id,...await sendPurchaseEvent(row.order_id)});
 return {processed:results.length,results};
}
async function revokePurchaseConsentForSession(sessionId){
 await ensureTable();
 const patch={marketingConsent:false,marketingConsentRevokedAt:new Date().toISOString()};
 const changed=await db().query(
  "UPDATE natal_orders SET data=data||$2::jsonb,updated_at=now() "+
  "WHERE data->>'sessionId'=$1 AND data->>'marketingConsent'='true' RETURNING id",
  [sessionId,JSON.stringify(patch)]
 );
 await db().query(
  "UPDATE natal_meta_purchase_events SET status='skipped_consent',last_error_code='CONSENT_REVOKED',updated_at=now() "+
  "WHERE order_id IN (SELECT id FROM natal_orders WHERE data->>'sessionId'=$1) "+
  "AND status IN ('pending','waiting_config','retry','sending')",
  [sessionId]
 );
 return {revokedOrders:changed.rowCount};
}
module.exports={
 enqueuePurchaseEvent,
 processPendingPurchaseEvents,
 revokePurchaseConsentForSession,
 buildPurchaseEvent,
 normalizePhone,
 sha256
};
