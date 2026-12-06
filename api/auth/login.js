const {json,readBody,sign,hashMatches}=require("../../lib/server");
module.exports=async(req,res)=>{
 if(req.method!=="POST")return json(res,405,{error:"method_not_allowed"});
 try{
  const body=await readBody(req), username=String(body.username||"").trim().toLowerCase(), password=String(body.password||"");
  let role="",name="",hash="";
  if(username===String(process.env.ADMIN_USERNAME||"admin").toLowerCase()){role="admin";name="مدير النظام";hash=process.env.ADMIN_PASSWORD_HASH||"";}
  else if(username===String(process.env.CASHIER_USERNAME||"cashier").toLowerCase()){role="cashier";name="موظف الكاشير";hash=process.env.CASHIER_PASSWORD_HASH||"";}
  if(!role||!hash||!hashMatches(password,hash))return json(res,401,{error:"invalid_credentials"});
  const now=Math.floor(Date.now()/1000),token=sign({sub:username,role,name,iat:now,exp:now+28800});
  return json(res,200,{token,user:{username,role,name}});
 }catch(e){console.error("Authentication unavailable");return json(res,503,{error:"authentication_unavailable"});}
};

