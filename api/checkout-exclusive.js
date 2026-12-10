const crypto=require("node:crypto");
const {db,init}=require("./_db");
const {validatePixPayload}=require("./_pix");
const PRICE=124.00;
const ACCESS_TOKEN_SHA256=String(process.env.EXCLUSIVE_CHECKOUT_TOKEN_SHA256||"");
const ACCESS_TOKEN_EXPIRES_AT=Date.parse(process.env.EXCLUSIVE_CHECKOUT_EXPIRES_AT||"");
const PIX_PAYLOAD="00020101021226780014br.gov.bcb.pix2556qrcode.lbpay.com.br/cob/951d5ec7b87243aeb0ef274afb56774b5204000053039865802BR5905LBPay6009SAO PAULO62070503***63043EC1";
const digits=value=>String(value||"").replace(/\D/g,"");
const clean=(value,max)=>typeof value==="string"?value.trim().slice(0,max):"";
function validCpf(value){
 const cpf=digits(value);
 if(!/^\d{11}$/.test(cpf)||/^(\d)\1{10}$/.test(cpf))return false;
 let sum=0;for(let i=0;i<9;i++)sum+=Number(cpf[i])*(10-i);
 let check=(sum*10)%11;if(check===10)check=0;if(check!==Number(cpf[9]))return false;
 sum=0;for(let i=0;i<10;i++)sum+=Number(cpf[i])*(11-i);
 check=(sum*10)%11;if(check===10)check=0;return check===Number(cpf[10]);
}
function validOrigin(req){
 const origin=req.headers.origin,host=req.headers.host;
 return !!origin&&(origin==="https://"+host||(process.env.VERCEL_ENV!=="production"&&/^http:\/\/localhost(?::\d+)?$/.test(origin)));
}
function sameHash(a,b){
 if(typeof a!=="string"||typeof b!=="string"||a.length!==64||b.length!==64||!/^[a-f0-9]{64}$/.test(a)||!/^[a-f0-9]{64}$/.test(b))return false;
 return crypto.timingSafeEqual(Buffer.from(a,"hex"),Buffer.from(b,"hex"));
}
function reply(res,record,accessKey,statusCode){
 return res.status(statusCode).json({ok:true,id:record.id,accessKey,status:record.status||"Aguardando pagamento",total:PRICE});
}
module.exports=async function(req,res){
 res.setHeader("Cache-Control","no-store");res.setHeader("X-Robots-Tag","noindex,nofollow");res.setHeader("X-Content-Type-Options","nosniff");
 if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).end()}
 if(!validOrigin(req))return res.status(403).json({error:"Origem não autorizada"});
 if(!/^[a-f0-9]{64}$/.test(ACCESS_TOKEN_SHA256)||!Number.isFinite(ACCESS_TOKEN_EXPIRES_AT))
  return res.status(503).json({error:"Checkout exclusivo temporariamente indisponível."});
 const body=req.body||{},accessKey=typeof body.accessKey==="string"?body.accessKey:"";
 const suppliedHash=crypto.createHash("sha256").update(accessKey).digest("hex");
 if(!sameHash(suppliedHash,ACCESS_TOKEN_SHA256))return res.status(403).json({error:"Este link exclusivo não é válido."});
 try{
  await init();
  await db().query("CREATE UNIQUE INDEX IF NOT EXISTS natal_orders_exclusive_token_hash_uq ON natal_orders ((data->>'exclusiveTokenHash')) WHERE data ? 'exclusiveTokenHash'");
  const existing=await db().query("SELECT id,status,data FROM natal_orders WHERE data->>'exclusiveTokenHash'=$1 LIMIT 1",[ACCESS_TOKEN_SHA256]);
  if(existing.rowCount)return reply(res,existing.rows[0],accessKey,200);
  if(Date.now()>ACCESS_TOKEN_EXPIRES_AT)return res.status(410).json({error:"Este link exclusivo expirou junto com o QR Code Pix. Solicite uma nova cobrança ao atendimento."});
  const customerName=clean(body.customerName,100),cpf=digits(body.cpf),cep=digits(body.cep);
  const address=clean(body.address,120),number=clean(body.number,20),complement=clean(body.complement,100);
  const neighborhood=clean(body.neighborhood,100),city=clean(body.city,100),state=clean(body.state,2).toUpperCase();
  if(customerName.length<3||!validCpf(cpf)||cep.length!==8||address.length<3||!number||neighborhood.length<2||city.length<2||!/^[A-Z]{2}$/.test(state)||body.acceptTerms!==true)
   return res.status(400).json({error:"Confira nome completo, CPF, CEP, endereço, número e aceite dos termos."});
  const checked=await validatePixPayload(PIX_PAYLOAD,PRICE);
  if(!checked.crcValid||!checked.dynamic)return res.status(503).json({error:"O Pix reservado não passou na validação. Fale com nosso atendimento."});
  const id="NATAL-"+crypto.randomBytes(6).toString("hex").toUpperCase(),now=new Date().toISOString();
  const order={
   customerName,cpf,phone:"",cep,address,number,complement,neighborhood,city,state,
   items:[{id:"basic",name:"Lareira Feliz",qty:1,unitPrice:PRICE}],subtotal:PRICE,shipping:0,shippingLabel:"Frete grátis",total:PRICE,
   paymentClaimHash:ACCESS_TOKEN_SHA256,exclusiveTokenHash:ACCESS_TOKEN_SHA256,paymentMethod:"Pix",
   paymentStatus:"Pix dinâmico · confira recebedor e valor no banco",pixPayload:checked.payload,paymentReceiverName:checked.receiverName||"LBPay",
   pixDynamic:true,pixAmountVerified:false,pixAmountVerifiedAt:null,paymentExpectedAmount:PRICE,paymentReleasedAt:now,
   expiresAt:new Date(ACCESS_TOKEN_EXPIRES_AT).toISOString(),
   source:"checkout_exclusivo_lbp",termsAcceptedAt:now,marketingConsent:false,createdAt:now
  };
  const inserted=await db().query("INSERT INTO natal_orders(id,status,data) VALUES($1,'Aguardando pagamento',$2::jsonb) ON CONFLICT DO NOTHING RETURNING id,status",[id,JSON.stringify(order)]);
  if(!inserted.rowCount){
   const raced=await db().query("SELECT id,status,data FROM natal_orders WHERE data->>'exclusiveTokenHash'=$1 LIMIT 1",[ACCESS_TOKEN_SHA256]);
   if(raced.rowCount)return reply(res,raced.rows[0],accessKey,200);
   return res.status(409).json({error:"Não foi possível reservar este checkout. Atualize a página e tente novamente."});
  }
  return reply(res,inserted.rows[0],accessKey,201);
 }catch(error){
  const message=String(error?.message||"");
  if(/Pix|CRC|valor|formato|assinatura/i.test(message))return res.status(400).json({error:message});
  console.error("Exclusive checkout failed",error.code||error.message);
  return res.status(503).json({error:"Não foi possível registrar o pedido agora. Tente novamente em instantes."});
 }
};
