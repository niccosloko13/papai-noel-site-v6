const test=require("node:test");
const assert=require("node:assert/strict");
const {buildPurchaseEvent,normalizePhone,sha256}=require("../api/_meta-capi");
test("normalizes Brazilian phone numbers with country code",()=>{
 assert.equal(normalizePhone("(11) 99999-9999"),"5511999999999");
 assert.equal(normalizePhone("+55 11 99999-9999"),"5511999999999");
 assert.equal(normalizePhone("123"),"");
});
test("builds a confirmed Purchase event with the same stable order ID",()=>{
 const id="NATAL-ABCDEF123456";
 const event=buildPurchaseEvent({
  customerName:"João da Silva",
  phone:"(11) 99999-9999",
  city:"Praia Grande",
  state:"SP",
  cep:"11700000",
  total:248,
  items:[{id:"basic",qty:2}],
  fbp:"fb.1.1730000000000.123456789",
  fbc:"fb.1.1730000000000.AbCdEf",
  clientUserAgent:"Mozilla/5.0",
  cpf:"12345678901"
 },id,"2026-12-05T15:00:00.000Z");
 assert.equal(event.event_name,"Purchase");
 assert.equal(event.event_id,id);
 assert.equal(event.event_time,Math.floor(Date.parse("2026-12-05T15:00:00.000Z")/1000));
 assert.equal(event.action_source,"website");
 assert.equal(event.custom_data.order_id,id);
 assert.equal(event.custom_data.value,248);
 assert.equal(event.custom_data.currency,"BRL");
 assert.equal(event.custom_data.num_items,2);
 assert.equal(event.user_data.ph[0],sha256("5511999999999"));
 assert.equal(event.user_data.fn[0],sha256("joao"));
 assert.equal(event.user_data.ln[0],sha256("da silva"));
 assert.equal(event.user_data.fbp,"fb.1.1730000000000.123456789");
 assert.equal(event.user_data.fbc,"fb.1.1730000000000.AbCdEf");
 assert.equal(event.user_data.client_user_agent,"Mozilla/5.0");
 assert.equal(Object.prototype.hasOwnProperty.call(event.user_data,"cpf"),false);
});
