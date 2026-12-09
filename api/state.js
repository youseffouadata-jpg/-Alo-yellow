const {json,readBody,authenticate,db}=require("../lib/server");
module.exports=async(req,res)=>{
 if(!["GET","PUT"].includes(req.method))return json(res,405,{error:"method_not_allowed"});
 const user=authenticate(req);if(!user)return json(res,401,{error:"unauthorized"});
 try{
  if(req.method==="GET"){const rows=await db("app_state?select=id,data,revision&id=eq.1");return json(res,200,rows[0]||{data:null,revision:0});}
  const body=await readBody(req);
  if(!body.data||!Array.isArray(body.data.bookings)||!Array.isArray(body.data.employees)||!body.data.pricing||(body.data.expenses!==undefined&&!Array.isArray(body.data.expenses)))return json(res,400,{error:"invalid_state"});
  const current=await db("app_state?select=data,revision&id=eq.1"),revision=current[0]?.revision??0;
  if(user.role!=="admin"&&!current.length)return json(res,403,{error:"admin_initial_sync_required"});
  if(user.role!=="admin"&&JSON.stringify(body.data.pricing)!==JSON.stringify(current[0].data.pricing))return json(res,403,{error:"forbidden"});
  if(user.role!=="admin"&&JSON.stringify(body.data.employees)!==JSON.stringify(current[0].data.employees))return json(res,403,{error:"forbidden"});
  if(user.role!=="admin"&&JSON.stringify(body.data.expenses||[])!==JSON.stringify(current[0].data.expenses||[]))return json(res,403,{error:"forbidden"});
  if(user.role!=="admin"&&JSON.stringify(body.data.deletedExpenseIds||[])!==JSON.stringify(current[0].data.deletedExpenseIds||[]))return json(res,403,{error:"forbidden"});
  if(user.role!=="admin"&&JSON.stringify(body.data.deletedEmployeeIds||[])!==JSON.stringify(current[0].data.deletedEmployeeIds||[]))return json(res,403,{error:"forbidden"});
  if(Number(body.revision)!==revision)return json(res,409,{error:"revision_conflict",revision});
  const rows=current.length
   ? await db("app_state?id=eq.1&revision=eq."+revision,{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({data:body.data,revision:revision+1,updated_at:new Date().toISOString()})})
   : await db("app_state",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify({id:1,data:body.data,revision:1})});
  if(!rows.length)return json(res,409,{error:"revision_conflict"});
  return json(res,200,rows[0]);
 }catch(e){console.error("Database sync failed");return json(res,503,{error:"database_unavailable"});}
};

