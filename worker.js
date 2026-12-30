// JUST TALK TAMIL Cloudflare Worker
// Required bindings: DB (D1), MEDIA (R2)
// Required secrets: RESEND_API_KEY, APP_ORIGIN, FROM_EMAIL
const cors = (env) => ({
 "Access-Control-Allow-Origin": env.APP_ORIGIN || "*",
 "Access-Control-Allow-Methods":"GET,POST,OPTIONS",
 "Access-Control-Allow-Headers":"Content-Type,Authorization"
});
const json=(data,status=200,env={})=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json",...cors(env)}});
const rand=n=>{let a=new Uint8Array(n);crypto.getRandomValues(a);return [...a].map(x=>x.toString(16).padStart(2,"0")).join("");};
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
async function hash(s){return hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));}
async function pwHash(password,salt){return hash(salt+":"+password);}
async function sendEmail(env,to,subject,html){
 if(!env.RESEND_API_KEY||!env.FROM_EMAIL)throw Error("Email அமைப்பு இல்லை: RESEND_API_KEY மற்றும் FROM_EMAIL secrets சேர்க்கவும்.");
 const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json"},body:JSON.stringify({from:env.FROM_EMAIL,to:[to],subject,html})});
 if(!r.ok)throw Error("Email அனுப்ப முடியவில்லை. Resend Domain/API Key அமைப்பைச் சரிபார்க்கவும்.");
}
async function body(req){let ct=req.headers.get("content-type")||"";return ct.includes("application/json")?req.json():{};}
function bearer(req){return (req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");}
async function auth(req,env){let t=bearer(req);if(!t)return null;let h=await hash(t);let s=await env.DB.prepare("SELECT user_id FROM sessions WHERE token_hash=? AND expires_at>datetime('now')").bind(h).first();if(!s)return null;return await env.DB.prepare("SELECT id,name,username,email,account_type,created_at FROM users WHERE id=? AND deleted_at IS NULL").bind(s.user_id).first();}
async function session(env,userId){let token=rand(32),h=await hash(token);await env.DB.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,datetime('now','+30 days'))").bind(h,userId).run();return token;}
async function cleanup(env){await env.DB.prepare("DELETE FROM otp_codes WHERE expires_at<datetime('now')").run();await env.DB.prepare("DELETE FROM sessions WHERE expires_at<datetime('now')").run();}
export default {async fetch(req,env){
 const u=new URL(req.url),p=u.pathname;
 if(req.method==="OPTIONS")return new Response(null,{headers:cors(env)});
 try{
 await cleanup(env);
 if(p==="/health")return json({success:true,service:"JUST TALK TAMIL API"},200,env);

 if(p==="/auth/register/request-otp"&&req.method==="POST"){
  let d=await body(req);let {name,gender,dob,username,email,password,acceptedTerms}=d;
  if(!name||!gender||!dob||!username||!email||!password||!acceptedTerms)return json({success:false,message:"அனைத்து விவரங்களும் தேவை."},400,env);
  if(password.length<8)return json({success:false,message:"Password குறைந்தது 8 எழுத்துகள்."},400,env);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({success:false,message:"சரியான Email கொடுக்கவும்."},400,env);
  let exists=await env.DB.prepare("SELECT id FROM users WHERE lower(email)=lower(?) OR lower(username)=lower(?)").bind(email,username).first();
  if(exists)return json({success:false,message:"Email அல்லது Username ஏற்கனவே பயன்படுத்தப்படுகிறது."},409,env);
  let otp=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,"0");
  let salt=rand(16),ph=await pwHash(password,salt);
  await env.DB.prepare("DELETE FROM otp_codes WHERE email=? AND purpose='register'").bind(email).run();
  await env.DB.prepare("INSERT INTO otp_codes(email,purpose,otp_hash,payload_json,expires_at,attempts) VALUES(?,'register',?,?,datetime('now','+10 minutes'),0)").bind(email,await hash(otp),JSON.stringify({name,gender,dob,username,email,password_hash:ph,password_salt:salt})).run();
  await sendEmail(env,email,"JUST TALK TAMIL - Email OTP",`<div style="font-family:Arial"><h2>JUST TALK TAMIL</h2><p>உங்கள் Email சரிபார்ப்பு OTP:</p><h1 style="letter-spacing:8px">${otp}</h1><p>இந்த OTP 10 நிமிடங்களில் காலாவதியாகும். யாரிடமும் பகிர வேண்டாம்.</p></div>`);
  return json({success:true,message:"OTP உங்கள் Email-க்கு அனுப்பப்பட்டது."},200,env);
 }
 if(p==="/auth/register/resend-otp"&&req.method==="POST"){
  let {email}=await body(req);let row=await env.DB.prepare("SELECT payload_json FROM otp_codes WHERE email=? AND purpose='register'").bind(email).first();if(!row)return json({success:false,message:"முதலில் Registration தொடங்குங்கள்."},404,env);
  let otp=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,"0");
  await env.DB.prepare("UPDATE otp_codes SET otp_hash=?,expires_at=datetime('now','+10 minutes'),attempts=0 WHERE email=? AND purpose='register'").bind(await hash(otp),email).run();
  await sendEmail(env,email,"JUST TALK TAMIL - புதிய OTP",`<h2>உங்கள் OTP: ${otp}</h2><p>10 நிமிடங்களில் காலாவதியாகும்.</p>`);
  return json({success:true,message:"புதிய OTP அனுப்பப்பட்டது."},200,env);
 }
 if(p==="/auth/register/verify-otp"&&req.method==="POST"){
  let {email,otp}=await body(req);let row=await env.DB.prepare("SELECT * FROM otp_codes WHERE email=? AND purpose='register'").bind(email).first();
  if(!row)return json({success:false,message:"OTP இல்லை அல்லது காலாவதியானது."},400,env);
  if(row.attempts>=5)return json({success:false,message:"பலமுறை தவறான OTP. மீண்டும் OTP கோருங்கள்."},429,env);
  if(await hash(String(otp))!==row.otp_hash){await env.DB.prepare("UPDATE otp_codes SET attempts=attempts+1 WHERE email=? AND purpose='register'").bind(email).run();return json({success:false,message:"OTP தவறானது."},400,env);}
  let d=JSON.parse(row.payload_json),id="JTT-"+rand(6).toUpperCase();
  try{await env.DB.prepare("INSERT INTO users(id,name,gender,dob,username,email,password_hash,password_salt,account_type) VALUES(?,?,?,?,?,?,?,?, 'permanent')").bind(id,d.name,d.gender,d.dob,d.username,d.email,d.password_hash,d.password_salt).run();}
  catch(e){return json({success:false,message:"Email அல்லது Username ஏற்கனவே உள்ளது."},409,env);}
  await env.DB.prepare("DELETE FROM otp_codes WHERE email=? AND purpose='register'").bind(email).run();
  return json({success:true,user:{id}},200,env);
 }
 if(p==="/auth/temporary"&&req.method==="POST"){
  let d=await body(req);if(!d.name||!d.gender||!d.dob||!d.acceptedTerms)return json({success:false,message:"அனைத்து விவரங்களும் தேவை."},400,env);
  let count=await env.DB.prepare("SELECT COUNT(*) n FROM users WHERE account_type='temporary' AND date(created_at)=date('now')").first();
  if(count.n>=4)return json({success:false,message:"இன்று Temporary Account வரம்பு முடிந்தது."},429,env);
  let id="TMP-"+rand(5).toUpperCase(),salt=rand(12),password=rand(12),ph=await pwHash(password,salt);
  await env.DB.prepare("INSERT INTO users(id,name,gender,dob,username,email,password_hash,password_salt,account_type) VALUES(?,?,?,?,NULL,NULL,?,?,'temporary')").bind(id,d.name,d.gender,d.dob,ph,salt).run();
  let token=await session(env,id);return json({success:true,token,user:{id,name:d.name,type:"temporary"}},200,env);
 }
 if(p==="/auth/login"&&req.method==="POST"){
  let d=await body(req),x=await env.DB.prepare("SELECT * FROM users WHERE (lower(username)=lower(?) OR lower(email)=lower(?)) AND account_type='permanent' AND deleted_at IS NULL").bind(d.identity,d.identity).first();
  if(!x||await pwHash(d.password,x.password_salt)!==x.password_hash)return json({success:false,message:"Login விவரங்கள் தவறு."},401,env);
  let token=await session(env,x.id);return json({success:true,token,user:{id:x.id,name:x.name,type:x.account_type}},200,env);
 }
 if(p==="/users/search"&&req.method==="POST"){
  let me=await auth(req,env);if(!me)return json({success:false,message:"Login தேவை."},401,env);let {query}=await body(req);
  let rows=await env.DB.prepare("SELECT id,name,username FROM users WHERE deleted_at IS NULL AND id<>? AND (name LIKE ? OR username LIKE ? OR id LIKE ?) LIMIT 30").bind(me.id,"%"+query+"%","%"+query+"%","%"+query+"%").all();
  return json({success:true,users:rows.results||[]},200,env);
 }
 if(p==="/chat/send"&&req.method==="POST"){
  let me=await auth(req,env);if(!me)return json({success:false,message:"Login தேவை."},401,env);let d=await body(req);
  if(!["public","private","group"].includes(d.roomType)||!d.body||d.body.length>3000)return json({success:false,message:"செய்தியைச் சரிபார்க்கவும்."},400,env);
  if(d.roomType==="private"&&!await env.DB.prepare("SELECT id FROM users WHERE id=? AND deleted_at IS NULL").bind(d.targetId).first())return json({success:false,message:"பயனர் கிடைக்கவில்லை."},404,env);
  let room=d.roomType==="public"?"public":d.roomType+":"+[me.id,d.targetId||""].sort().join(":");
  await env.DB.prepare("INSERT INTO messages(room_type,room_key,sender_id,sender_name,body) VALUES(?,?,?,?,?)").bind(d.roomType,room,me.id,me.name,d.body).run();
  return json({success:true},200,env);
 }
 if(p==="/chat/list"&&req.method==="POST"){
  let me=await auth(req,env);if(!me)return json({success:false,message:"Login தேவை."},401,env);let d=await body(req);
  let room=d.roomType==="public"?"public":d.roomType+":"+[me.id,d.targetId||""].sort().join(":");
  let rows=await env.DB.prepare("SELECT sender_id,sender_name,body,created_at FROM messages WHERE room_type=? AND room_key=? ORDER BY id DESC LIMIT 100").bind(d.roomType,room).all();
  return json({success:true,messages:(rows.results||[]).reverse()},200,env);
 }
 if(p==="/media/upload"&&req.method==="POST"){
  let me=await auth(req,env);if(!me)return json({success:false,message:"Login தேவை."},401,env);
  if(!env.MEDIA)return json({success:false,message:"Cloudflare R2 MEDIA binding அமைக்கப்படவில்லை."},500,env);
  let fd=await req.formData(),file=fd.get("file"),kind=fd.get("kind");
  if(!file||!["photo","voice"].includes(kind))return json({success:false,message:"கோப்பு தவறு."},400,env);
  if(file.size>8*1024*1024)return json({success:false,message:"8 MB வரம்பு."},413,env);
  if(kind==="photo"&&!file.type.startsWith("image/"))return json({success:false,message:"Image கோப்பு மட்டும்."},400,env);
  if(kind==="voice"&&!file.type.startsWith("audio/"))return json({success:false,message:"Audio கோப்பு மட்டும்."},400,env);
  let key=me.id+"/"+kind+"/"+rand(16),limit=kind==="photo"?5:2;
  let old=await env.DB.prepare("SELECT id,object_key FROM media WHERE user_id=? AND kind=? ORDER BY id DESC").bind(me.id,kind).all();
  let toDelete=(old.results||[]).slice(limit-1);
  for(let item of toDelete){await env.MEDIA.delete(item.object_key);await env.DB.prepare("DELETE FROM media WHERE id=?").bind(item.id).run();}
  await env.MEDIA.put(key,await file.arrayBuffer(),{httpMetadata:{contentType:file.type}});
  await env.DB.prepare("INSERT INTO media(user_id,kind,object_key,mime_type,size_bytes) VALUES(?,?,?,?,?)").bind(me.id,kind,key,file.type,file.size).run();
  return json({success:true,message:"பதிவேற்றப்பட்டது."},200,env);
 }
 if(p==="/auth/password/request-otp"&&req.method==="POST"){
  let {email}=await body(req),x=await env.DB.prepare("SELECT id FROM users WHERE email=? AND account_type='permanent' AND deleted_at IS NULL").bind(email).first();
  // Avoid account enumeration; reset completion endpoint is intentionally not exposed in this starter.
  if(x){let otp=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,"0");await env.DB.prepare("DELETE FROM otp_codes WHERE email=? AND purpose='reset'").bind(email).run();await env.DB.prepare("INSERT INTO otp_codes(email,purpose,otp_hash,payload_json,expires_at,attempts) VALUES(?,'reset',?,'{}',datetime('now','+10 minutes'),0)").bind(email,await hash(otp)).run();await sendEmail(env,email,"JUST TALK TAMIL - Password Reset OTP",`<h2>OTP: ${otp}</h2>`);}
  return json({success:true,message:"கணக்கு இருந்தால் Reset OTP அனுப்பப்பட்டுள்ளது. Password மாற்றும் endpoint அடுத்த கட்டத்தில் அமைக்கப்பட வேண்டும்."},200,env);
 }
 return json({success:false,message:"API route கிடைக்கவில்லை."},404,env);
 }catch(e){return json({success:false,message:e.message||"Server error"},500,env);}
}};
