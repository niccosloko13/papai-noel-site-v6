const crypto=require("node:crypto");
const {processPendingPurchaseEvents}=require("../_meta-capi");
function authorized(req){
 const secret=process.env.CRON_SECRET||"";
 const header=String(req.headers.authorization||"");
 const supplied=header.startsWith("Bearer ")?header.slice(7):"";
 if(secret.length<32||supplied.length!==secret.length)return false;
 return crypto.timingSafeEqual(Buffer.from(supplied),Buffer.from(secret));
}
module.exports=async function(req,res){
 res.setHeader("Cache-Control","no-store");
 res.setHeader("X-Content-Type-Options","nosniff");
 if(req.method!=="GET")return res.status(405).end();
 if(!authorized(req))return res.status(401).json({error:"Não autorizado"});
 try{
  const result=await processPendingPurchaseEvents(20);
  return res.status(200).json({ok:true,...result});
 }catch(error){
  console.error("Meta purchase retry job",error?.code||error?.message||"UNKNOWN");
  return res.status(503).json({error:"Não foi possível processar os eventos pendentes"});
 }
};
