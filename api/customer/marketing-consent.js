const {revokePurchaseConsentForSession}=require("../_meta-capi");
module.exports=async function(req,res){
 res.setHeader("Cache-Control","no-store");
 res.setHeader("X-Content-Type-Options","nosniff");
 if(req.method!=="POST")return res.status(405).end();
 const origin=String(req.headers.origin||"");
 const host=String(req.headers.host||"");
 const sameOrigin=origin==="https://"+host||
  (process.env.VERCEL_ENV!=="production"&&/^http:\/\/localhost(?::\d+)?$/.test(origin));
 if(!sameOrigin)return res.status(403).json({error:"Origem inválida"});
 const sessionId=String(req.body?.sessionId||"");
 if(!/^[a-zA-Z0-9_-]{16,64}$/.test(sessionId))return res.status(400).json({error:"Sessão inválida"});
 try{
  const result=await revokePurchaseConsentForSession(sessionId);
  return res.status(200).json({ok:true,...result});
 }catch(error){
  console.error("Marketing consent revocation",error?.code||error?.message||"UNKNOWN");
  return res.status(503).json({error:"Não foi possível atualizar a preferência agora"});
 }
};
