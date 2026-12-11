const express=require('express'),http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {Server}=require('socket.io'),multer=require('multer');
const app=express(),server=http.createServer(app),io=new Server(server);
const UP=path.join(__dirname,'uploads');fs.mkdirSync(UP,{recursive:true});
const rooms=new Map(),MAX=10;
const rnd=n=>crypto.randomBytes(n).toString('hex');
const cur=r=>r.state.playing?r.state.time+(Date.now()-r.state.at)/1000:r.state.time;
const snap=r=>({playing:r.state.playing,time:cur(r)});
const list=r=>[...r.members.values()].map(m=>({cid:m.cid,name:m.name,host:m.host,online:m.online}));
const rmFile=r=>{if(r.file)fs.unlink(path.join(UP,path.basename(r.file)),()=>{});r.file=null};
const kill=r=>{clearTimeout(r.timer);rmFile(r);rooms.delete(r.id)};
const idle=r=>{clearTimeout(r.timer);if(![...r.members.values()].some(m=>m.online))r.timer=setTimeout(()=>kill(r),600000)};

app.use(express.json());
app.use(express.static(path.join(__dirname,'public')));
app.use('/media',express.static(UP));

app.get('/api/rooms',(q,res)=>res.json([...rooms.values()].map(r=>({id:r.id,title:r.title,locked:!!r.password,count:r.members.size,max:MAX}))));
app.post('/api/rooms',(q,res)=>{
  const t=String(q.body.title||'').trim().slice(0,60);
  if(!t)return res.status(400).json({err:'Judul kosong'});
  let id;do id=rnd(3).toUpperCase();while(rooms.has(id));
  const r={id,title:t,password:String(q.body.password||''),hostToken:rnd(16),file:null,
    state:{playing:false,time:0,at:Date.now()},members:new Map(),banned:new Set(),chat:[],timer:null};
  rooms.set(id,r);idle(r);res.json({id,token:r.hostToken});
});

const up=multer({
  storage:multer.diskStorage({destination:UP,filename:(q,f,cb)=>cb(null,q.params.id+'-'+Date.now()+(path.extname(f.originalname)||'.mp4'))}),
  limits:{fileSize:300*1024*1024}
});
app.post('/upload/:id',(q,res,next)=>{
  const r=rooms.get(q.params.id);
  if(!r||q.headers['x-token']!==r.hostToken)return res.status(403).json({err:'Bukan host'});
  next();
},up.single('film'),(q,res)=>{
  const r=rooms.get(q.params.id);
  rmFile(r);
  r.file='/media/'+q.file.filename;
  r.state={playing:false,time:0,at:Date.now()};
  io.to(r.id).emit('file',{file:r.file,state:snap(r)});
  res.json({ok:true});
});
app.use((e,q,res,n)=>res.status(400).json({err:e.message}));

io.on('connection',s=>{
  let room=null,me=null;
  const ok=()=>room&&me&&room.members.get(me.cid)===me;

  s.on('join',({id,cid,name,password,token},cb)=>{
    const r=rooms.get(String(id||'').toUpperCase());
    if(!r)return cb({err:'Ruang tidak ditemukan'});
    if(!cid)return cb({err:'ID tidak valid'});
    if(r.banned.has(cid))return cb({err:'Kamu dikeluarkan dari ruang ini'});
    const isHost=!!token&&token===r.hostToken;
    let m=r.members.get(cid);
    if(!m){
      if(!isHost&&r.password&&r.password!==password)return cb({err:'Sandi salah'});
      if(!isHost&&[...r.members.values()].filter(x=>!x.host).length>=MAX)return cb({err:'Ruang penuh (maks 10 peserta)'});
      m={cid,name:String(name||'Tamu').slice(0,20),host:isHost};
      r.members.set(cid,m);
    }
    m.sid=s.id;m.online=true;if(isHost)m.host=true;
    clearTimeout(r.timer);
    room=r;me=m;s.join(r.id);
    io.to(r.id).emit('members',list(r));
    cb({ok:true,host:m.host,title:r.title,file:r.file,state:snap(r),members:list(r),chat:r.chat});
  });

  s.on('control',({action,time})=>{
    if(!ok()||!me.host)return;
    const st=room.state;
    room.state={playing:action==='play'?true:action==='pause'?false:st.playing,time:Number(time)||0,at:Date.now()};
    s.to(room.id).emit('state',snap(room));
  });

  s.on('chat',t=>{
    if(!ok())return;
    const msg={name:me.name,host:me.host,text:String(t).slice(0,300)};
    room.chat.push(msg);if(room.chat.length>100)room.chat.shift();
    io.to(room.id).emit('chat',msg);
  });

  s.on('kick',cid=>{
    if(!ok()||!me.host)return;
    const m=room.members.get(cid);
    if(!m||m.host)return;
    room.banned.add(cid);room.members.delete(cid);
    const t=io.sockets.sockets.get(m.sid);
    if(t){t.emit('kicked');t.leave(room.id)}
    io.to(room.id).emit('members',list(room));
  });

  s.on('leave',()=>{
    if(!ok())return;
    const r=room;
    if(me.host){io.to(r.id).emit('closed');kill(r)}
    else{r.members.delete(me.cid);s.leave(r.id);io.to(r.id).emit('members',list(r));idle(r)}
    room=null;me=null;
  });

  s.on('disconnect',()=>{
    if(!ok()||me.sid!==s.id)return;
    const r=room,m=me;
    m.online=false;
    io.to(r.id).emit('members',list(r));
    idle(r);
    setTimeout(()=>{
      if(r.members.get(m.cid)===m&&!m.online&&!m.host){r.members.delete(m.cid);io.to(r.id).emit('members',list(r))}
    },20000);
  });
});

const PORT=process.env.SERVER_PORT||process.env.PORT||13836;
server.listen(PORT,'0.0.0.0',()=>console.log('jalan di',PORT));
