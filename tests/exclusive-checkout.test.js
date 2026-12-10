const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
// Token determinístico exclusivo para testes. Nunca reutilizar um token real aqui.
const token="a".repeat(64),hash=crypto.createHash("sha256").update(token).digest("hex");
const testExpiry="2099-12-31T23:59:59.000Z";
process.env.EXCLUSIVE_CHECKOUT_TOKEN_SHA256=hash;
process.env.EXCLUSIVE_CHECKOUT_EXPIRES_AT=testExpiry;
const records=new Map();
const fakeDb={async query(sql,params=[]){
 if(sql.startsWith("CREATE UNIQUE INDEX"))return {rows:[],rowCount:0};
 if(sql.includes("SELECT id,status,data FROM natal_orders WHERE data->>'exclusiveTokenHash'")){const r=records.get(params[0]);return r?{rows:[r],rowCount:1}:{rows:[],rowCount:0}}
 if(sql.startsWith("INSERT INTO natal_orders")){const data=JSON.parse(params[1]),r={id:params[0],status:"Aguardando pagamento",data};records.set(data.exclusiveTokenHash,r);return {rows:[{id:r.id,status:r.status}],rowCount:1}}
 throw Error("Unexpected SQL: "+sql)
}};
const dbPath=require.resolve("../api/_db");
require.cache[dbPath]={id:dbPath,filename:dbPath,loaded:true,exports:{db:()=>fakeDb,init:async()=>{}}};
const handler=require("../api/checkout-exclusive");
function response(){return {statusCode:200,headers:{},body:null,setHeader(k,v){this.headers[k]=v},status(n){this.statusCode=n;return this},json(v){this.body=v;return this},end(){return this}}}
function request(body){return {method:"POST",body,headers:{origin:"https://papainoelpassouaqui.com.br",host:"papainoelpassouaqui.com.br"}}}
const valid={accessKey:token,customerName:"Maria da Silva",cpf:"52998224725",cep:"01001000",address:"Praça da Sé",number:"100",complement:"",neighborhood:"Sé",city:"São Paulo",state:"SP",acceptTerms:true};
test("exclusive checkout creates one R$124 order with expiring dynamic Pix",async()=>{
 records.clear();const res=response();await handler(request(valid),res);assert.equal(res.statusCode,201);assert.equal(res.body.total,124);assert.match(res.body.id,/^NATAL-[A-F0-9]{12}$/);
 const order=records.get(hash).data;assert.equal(order.total,124);assert.equal(order.pixDynamic,true);assert.equal(order.pixAmountVerified,false);assert.equal(order.cpf,"52998224725");assert.equal(order.expiresAt,testExpiry);
 const again=response();await handler(request(valid),again);assert.equal(again.statusCode,200);assert.equal(again.body.id,res.body.id);assert.equal(records.size,1)
});
test("exclusive checkout rejects invalid token and invalid CPF",async()=>{
 const badToken=response();await handler(request({...valid,accessKey:"0".repeat(64)}),badToken);assert.equal(badToken.statusCode,403);
 records.clear();const badCpf=response();await handler(request({...valid,cpf:"11111111111"}),badCpf);assert.equal(badCpf.statusCode,400)
});
