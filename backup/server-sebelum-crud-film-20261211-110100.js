'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const UPLOADS = path.join(ROOT, 'uploads');
const MAX = 11;
fs.mkdirSync(UPLOADS, { recursive: true });
const rooms = new Map();
const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml', '.ico':'image/x-icon', '.mp4':'video/mp4', '.m4v':'video/mp4', '.webm':'video/webm', '.ogv':'video/ogg', '.ogg':'video/ogg', '.mov':'video/quicktime', '.3gp':'video/3gpp' };
const VIDEO_TYPES = new Set(['video/mp4','video/webm','video/ogg','video/quicktime','video/3gpp','video/x-m4v']);
const roomFile = r => path.join(UPLOADS, r.id + '.bin');
const publicRoom = r => ({ id:r.id, title:r.title, pass:!!r.pass, video:r.video, members:[...r.members.values()].map(p=>({id:p.id,name:p.name,online:!!p.client,host:p.sid===r.host,micAllowed:p.micAllowed,cameraAllowed:p.cameraAllowed})) });
const send = (c,o) => { if(c && !c.sock.destroyed) c.send(o); };
const broadcast = (r,o,except) => r.members.forEach(p=>{if(p!==except)send(p.client,o)});
const snapshot = r => broadcast(r,{t:'room',room:publicRoom(r)});
function destroyRoom(r){ rooms.delete(r.id); try{fs.unlinkSync(roomFile(r));}catch{} }
function frame(data, opcode=1){ const n=data.length; let h; if(n<126)h=Buffer.from([0x80|opcode,n]); else if(n<65536){h=Buffer.alloc(4);h[0]=0x80|opcode;h[1]=126;h.writeUInt16BE(n,2);}else{h=Buffer.alloc(10);h[0]=0x80|opcode;h[1]=127;h.writeBigUInt64BE(BigInt(n),2);} return Buffer.concat([h,data]); }

const adminSessions = new Map();
const adminAttempts = new Map();

function adminCookie(req){
 const raw=String(req.headers.cookie||'');
 const m=raw.match(/(?:^|;\s*)sn_admin=([a-f0-9]{64})(?:;|$)/);
 return m?m[1]:'';
}
function adminValid(req){
 const token=adminCookie(req), session=adminSessions.get(token);
 if(!session)return false;
 if(session.expires<Date.now()){adminSessions.delete(token);return false;}
 return true;
}
function adminJson(res,status,data){
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
 res.end(JSON.stringify(data));
}
function adminReadBody(req,limit=32768){
 return new Promise((resolve,reject)=>{
  let body='',size=0;
  req.setEncoding('utf8');
  req.on('data',chunk=>{
   size+=Buffer.byteLength(chunk);
   if(size>limit){reject(new Error('Ukuran data terlalu besar'));req.destroy();return;}
   body+=chunk;
  });
  req.on('end',()=>{
   try{resolve(JSON.parse(body||'{}'));}
   catch{reject(new Error('Format JSON tidak valid'));}
  });
  req.on('error',reject);
 });
}
function adminOriginAllowed(req){
 const origin=req.headers.origin;
 if(!origin)return true;
 try{return new URL(origin).host===req.headers.host;}catch{return false;}
}

const server = http.createServer((req,res)=>{
 const adminPath=new URL(req.url,'http://localhost').pathname;

 if(req.method==='POST'&&adminPath==='/api/admin/login'){
  (async()=>{
   if(!process.env.ADMIN_PASSWORD){
    return adminJson(res,503,{error:'Password admin belum dikonfigurasi di server'});
   }
   const ip=req.socket.remoteAddress||'unknown';
   const attempt=adminAttempts.get(ip)||{count:0,until:0};
   if(attempt.until>Date.now())return adminJson(res,429,{error:'Terlalu banyak percobaan. Coba lagi nanti.'});
   const body=await adminReadBody(req,4096);
   const supplied=Buffer.from(String(body.password||''));
   const expected=Buffer.from(process.env.ADMIN_PASSWORD);
   const valid=supplied.length===expected.length&&crypto.timingSafeEqual(supplied,expected);
   if(!valid){
    attempt.count++;
    if(attempt.count>=5){attempt.count=0;attempt.until=Date.now()+60000;}
    adminAttempts.set(ip,attempt);
    return adminJson(res,401,{error:'Password admin salah'});
   }
   adminAttempts.delete(ip);
   const token=crypto.randomBytes(32).toString('hex');
   adminSessions.set(token,{expires:Date.now()+8*60*60*1000});
   const secure=req.headers['x-forwarded-proto']==='https'?' Secure;':'';
   res.setHeader('Set-Cookie','sn_admin='+token+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800;'+secure);
   return adminJson(res,200,{ok:true});
  })().catch(()=>adminJson(res,400,{error:'Permintaan login tidak valid'}));
  return;
 }

 if(req.method==='GET'&&adminPath==='/api/admin/session'){
  return adminJson(res,200,{authenticated:adminValid(req)});
 }

 if(req.method==='POST'&&adminPath==='/api/admin/logout'){
  const token=adminCookie(req);
  adminSessions.delete(token);
  res.setHeader('Set-Cookie','sn_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  return adminJson(res,200,{ok:true});
 }

 if(adminPath.startsWith('/api/admin/films')&&req.method!=='GET'){
  if(!adminOriginAllowed(req))return adminJson(res,403,{error:'Origin tidak diizinkan'});
  if(!adminValid(req))return adminJson(res,401,{error:'Login admin diperlukan'});
  return adminJson(res,501,{error:'Pengelolaan film sedang disiapkan'});
 }
 if(req.method==='GET'&&req.url.split('?')[0]==='/api/films'){
  try{
   const films=JSON.parse(fs.readFileSync(path.join(ROOT,'data','films.json'),'utf8'));
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
   return res.end(JSON.stringify(films));
  }catch(e){
   res.writeHead(500,{'Content-Type':'application/json; charset=utf-8'});
   return res.end(JSON.stringify({error:'Gagal membaca katalog film'}));
  }
 }

  const u=new URL(req.url,'http://localhost');
  if(req.method==='GET'&&u.pathname==='/api/rooms'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end(JSON.stringify([...rooms.values()].map(r=>({id:r.id,title:r.title,locked:!!r.pass,count:r.members.size,max:MAX}))));}
  if(req.method==='POST'&&u.pathname==='/upload'){
    const r=rooms.get(u.searchParams.get('room')); const p=r&&r.members.get(u.searchParams.get('sid'));
    if(!r||!p||p.sid!==r.host||req.headers['x-host-token']!==r.hostToken){res.writeHead(403);return res.end('Forbidden');}
    const requestedType=String(req.headers['content-type']||'').split(';')[0].toLowerCase();const type=VIDEO_TYPES.has(requestedType)?requestedType:'video/mp4';
    const out=fs.createWriteStream(roomFile(r));req.pipe(out);
    out.on('finish',()=>{r.video={kind:'file',url:'/video/'+r.id+'?v='+Date.now(),type,playing:false,time:0};snapshot(r);res.end('ok');});
    out.on('error',()=>{res.writeHead(500);res.end('Upload gagal');});return;
  }
  if(req.method==='GET'&&u.pathname.startsWith('/video/')){
    const r=rooms.get(u.pathname.slice(7));if(!r||!r.video||r.video.kind!=='file'||!fs.existsSync(roomFile(r))){res.writeHead(404);return res.end();}
    const size=fs.statSync(roomFile(r)).size;const m=/bytes=(\d*)-(\d*)/.exec(req.headers.range||'');let a=0,b=size-1;
    if(m){if(!m[1]){const suffix=Number(m[2]);a=Math.max(0,size-suffix);}else{a=Number(m[1]);if(m[2])b=Math.min(Number(m[2]),size-1);}}
    if(a>b||a>=size||a<0){res.writeHead(416,{'Content-Range':`bytes */${size}`});return res.end();}
    const h={'Content-Type':r.video.type,'Accept-Ranges':'bytes','Content-Length':b-a+1,'Cache-Control':'no-store','Content-Disposition':'inline'};if(m)h['Content-Range']=`bytes ${a}-${b}/${size}`;
    res.writeHead(m?206:200,h);return fs.createReadStream(roomFile(r),{start:a,end:b}).pipe(res);
  }
  const pathname=u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname);const file=path.resolve(PUBLIC,'.'+pathname);
  if(!file.startsWith(PUBLIC+path.sep)){res.writeHead(403);return res.end('Forbidden');}
  fs.readFile(file,(e,data)=>{if(e){res.writeHead(404);return res.end('Not found');}res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});res.end(data);});
});
server.requestTimeout=0;
server.on('upgrade',(req,sock)=>{
  if(req.url!=='/ws'||!req.headers['sec-websocket-key']||req.headers.upgrade?.toLowerCase()!=='websocket'){sock.destroy();return;}
  const accept=crypto.createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n');
  const c={sock,buffer:Buffer.alloc(0),room:null,sid:null,send(o){if(!sock.destroyed)sock.write(frame(Buffer.from(JSON.stringify(o))));}};
  sock.on('data',chunk=>{c.buffer=Buffer.concat([c.buffer,chunk]);parseFrames(c);});
  sock.on('close',()=>{const r=c.room,p=r&&r.members.get(c.sid);if(p&&p.client===c){p.client=null;snapshot(r);}});
  sock.on('error',()=>sock.destroy());
});
function parseFrames(c){while(c.buffer.length>=2){const b=c.buffer;const fin=!!(b[0]&128),op=b[0]&15,masked=!!(b[1]&128);let n=b[1]&127,o=2;if(!masked){c.sock.destroy();return;}if(n===126){if(b.length<4)return;n=b.readUInt16BE(2);o=4;}else if(n===127){if(b.length<10)return;const z=b.readBigUInt64BE(2);if(z>1000000n){c.sock.destroy();return;}n=Number(z);o=10;}if(n>1000000){c.sock.destroy();return;}if(b.length<o+4+n)return;const mask=b.subarray(o,o+4),data=Buffer.from(b.subarray(o+4,o+4+n));for(let i=0;i<n;i++)data[i]^=mask[i&3];c.buffer=b.subarray(o+4+n);if(op===8){c.sock.end();return;}if(op===9){c.sock.write(frame(data,10));continue;}if(op!==1||!fin)continue;try{handle(c,JSON.parse(data.toString()));}catch{send(c,{t:'err',msg:'Pesan tidak valid'});}}}
function handle(c,d){
  const fail=msg=>send(c,{t:'err',msg});
  if(d.t==='ping'){send(c,{t:'pong'});return;}
  if(d.t==='create'||d.t==='join'){
    const name=String(d.name||'').trim().slice(0,20),sid=String(d.sid||'');if(!name||sid.length<8||sid.length>100)return fail('Nama atau identitas tidak valid.');
    let r;
    if(d.t==='create'){const title=String(d.title||'').trim().slice(0,60);if(!title)return fail('Judul ruang wajib diisi.');let id;do{id=crypto.randomBytes(3).toString('hex').toUpperCase();}while(rooms.has(id));r={id,title,pass:String(d.pass||'').slice(0,80),host:sid,hostToken:crypto.randomBytes(32).toString('hex'),members:new Map(),chat:[],video:null,banned:new Set(),idle:Date.now()};rooms.set(id,r);}
    else{r=rooms.get(String(d.room||'').toUpperCase());if(!r)return fail('Ruang tidak ditemukan.');if(r.banned.has(sid))return fail('Akses ke ruang ini telah dicabut.');if(sid===r.host&&d.hostToken!==r.hostToken)return fail('Token host tidak valid. Buka kembali room dari tab host semula.');if(!r.members.has(sid)){if(r.pass!==String(d.pass||''))return fail('Sandi ruang salah.');if(r.members.size>=MAX)return fail('Ruang penuh.');}}
    let p=r.members.get(sid);if(p&&p.client&&p.client!==c)p.client.sock.destroy();if(!p)p={sid,id:crypto.randomBytes(4).toString('hex'),name,micAllowed:true,cameraAllowed:true,client:c};p.name=name;p.client=c;r.members.set(sid,p);c.room=r;c.sid=sid;c.hostAuthorized=sid===r.host&&(d.t==='create'||d.hostToken===r.hostToken);r.idle=Date.now();send(c,{t:'joined',id:r.id,me:p.id,host:c.hostAuthorized,hostToken:c.hostAuthorized?r.hostToken:undefined,chat:r.chat,room:publicRoom(r)});snapshot(r);return;
  }
  const r=c.room;if(!r)return;const me=r.members.get(c.sid);if(!me)return;r.idle=Date.now();const host=c.hostAuthorized===true&&c.sid===r.host;
  if(d.t==='chat'){const text=String(d.text||'').trim().slice(0,500);if(text){const msg={who:me.name,id:me.id,text,at:Date.now()};r.chat.push(msg);if(r.chat.length>200)r.chat.shift();broadcast(r,{t:'chat',msg});}}
  else if(d.t==='signal'){const target=[...r.members.values()].find(p=>p.id===d.to);if(target&&target!==me)send(target.client,{t:'signal',from:me.id,signal:d.signal});}
  else if(d.t==='permission'&&host){const target=[...r.members.values()].find(p=>p.id===d.id);if(target&&target!==me&&['micAllowed','cameraAllowed'].includes(d.kind)){target[d.kind]=!!d.allowed;if(!d.allowed)send(target.client,{t:'permission-revoked',kind:d.kind});snapshot(r);}}
  else if(d.t==='kick'&&host){const target=[...r.members.values()].find(p=>p.id===d.id);if(target&&target!==me){r.banned.add(target.sid);r.members.delete(target.sid);send(target.client,{t:'kicked'});if(target.client){target.client.room=null;target.client.sid=null;}snapshot(r);}}
  else if(d.t==='media'&&host){const kind=d.kind==='youtube'?'youtube':'file';if(kind==='youtube'){const id=String(d.id||'');if(!/^[\w-]{11}$/.test(id))return fail('Link YouTube tidak valid.');r.video={kind:'youtube',id,playing:false,time:0};snapshot(r);}}
  else if(['play','pause','seek','tick'].includes(d.t)&&host&&r.video){const time=Math.max(0,Math.min(86400,Number(d.time)||0));if(d.t==='play'||d.t==='pause')r.video.playing=d.t==='play';r.video.time=time;broadcast(r,{t:'sync',a:d.t,time,playing:r.video.playing},me);}
  else if(d.t==='leave'){if(host){broadcast(r,{t:'closed'});r.members.forEach(p=>{if(p.client){p.client.room=null;p.client.sid=null;}});destroyRoom(r);}else{r.members.delete(c.sid);c.room=null;c.sid=null;snapshot(r);}}
}
setInterval(()=>{for(const r of rooms.values())if(![...r.members.values()].some(p=>p.client)&&Date.now()-r.idle>600000)destroyRoom(r);},60000).unref();
server.listen(PORT,'0.0.0.0',()=>console.log(`SUKA NONTON aktif di port ${PORT}`));
