'use strict';
const $=s=>document.querySelector(s),store=localStorage;
const escapeHTML=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sid=sessionStorage.sukaSid||(sessionStorage.sukaSid=(crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random()).replace(/[^a-z0-9]/gi,''));
let ws,room=null,me=null,isHost=false,pending=null,joined=false,localStream=null,micOn=false,cameraOn=false,audioOn=store.sukaAudioOn==='1',peers=new Map(),remoteStreams=new Map(),pendingIce=new Map(),signalQueue=new Map(),yt=null,ytReady=false,ignoreYT=false,peerWork=false,pendingFileSync=null;
const send=o=>{if(ws&&ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(o));};
const setError=(s='')=>$('#err').textContent=s;
function getMediaIntent(){try{return JSON.parse(store.sukaMediaIntent||'{\"mic\":false,\"camera\":false}')}catch{return {mic:false,camera:false}}}
function saveMediaIntent(kind,value){const intent=getMediaIntent();intent[kind]=!!value;store.sukaMediaIntent=JSON.stringify(intent);}
function connect(){const proto=location.protocol==='https:'?'wss:':'ws:';ws=new WebSocket(proto+'//'+location.host+'/ws');ws.onopen=()=>{$('#conn').textContent='Terhubung';if(pending)send(pending);else if(sessionStorage.sukaSession){try{const s=JSON.parse(sessionStorage.sukaSession);$('#name').value=s.name||$('#name').value;pending={t:'join',room:s.room,pass:s.pass||'',name:s.name||$('#name').value,sid,hostToken:sessionStorage.sukaHostToken||''};send(pending);}catch{sessionStorage.removeItem('sukaSession');}}};ws.onmessage=e=>{let d;try{d=JSON.parse(e.data)}catch{return}handle(d)};ws.onclose=()=>{for(const pc of peers.values())pc.close();peers.clear();remoteStreams.clear();pendingIce.clear();$('#conn').textContent='Menyambung ulang…';setTimeout(connect,1500)};ws.onerror=()=>ws.close();}
function show(id){document.querySelectorAll('.screen').forEach(x=>x.classList.toggle('active',x.id===id));}
function handle(d){
 if(d.t==='err'){setError(d.msg);return;}
 if(d.t==='joined'){joined=true;me=d.me;isHost=d.host;room=d.room;const saved=pending;pending=null;setError();if(d.hostToken)sessionStorage.sukaHostToken=d.hostToken;sessionStorage.sukaSession=JSON.stringify({room:room.id,name:saved?.name||$('#name').value,pass:saved?.pass||''});$('#roomTitle').textContent=room.title;$('#roomCode').textContent=room.id;$('#hostMedia').style.display=isHost?'grid':'none';$('#watchMsg').textContent=isHost?'Kamu host. Tambahkan YouTube untuk ditonton bersama.':'Menunggu host memilih tontonan.';$('#msgs').innerHTML='';(d.chat||[]).forEach(addMessage);show('room');applyRoom();$('#audio').classList.toggle('active',audioOn);restoreMedia();return;}
 if(d.t==='room'){room=d.room;applyRoom();return;}
 if(d.t==='chat'){addMessage(d.msg);return;}
 if(d.t==='signal'){receiveSignal(d);return;}
 if(d.t==='sync'){syncMedia(d);return;}
 if(d.t==='permission-revoked'){revoke(d.kind);return;}
 if(d.t==='kicked'){leaveLocal('Host mengeluarkan kamu dari ruang.');return;}
 if(d.t==='closed'){leaveLocal('Host menutup ruang.');return;}
}

function showChatOverlay(m){
 const layer=$('#chatOverlay');
 if(!layer)return;
 const item=document.createElement('div');
 item.className='chat-fly';
 item.textContent=String(m.who||'')+': '+String(m.text||'');
 layer.append(item);
 item.addEventListener('animationend',()=>item.remove(),{once:true});
}
function addMessage(m){
 const el=document.createElement('div');
 el.className='msg';
 const b=document.createElement('b');
 b.textContent=m.who+': ';
 el.append(b,document.createTextNode(m.text));
 $('#msgs').append(el);
 $('#msgs').scrollTop=$('#msgs').scrollHeight;
 if($('#room').classList.contains('split-mode'))showChatOverlay(m);
}

function applyRoom(){if(!room)return;$('#roomTitle').textContent=room.title;$('#roomCode').textContent=room.id;$('#memberCount').textContent=`(${room.members.length}/11)`;$('#people').innerHTML='';$('#tiles').innerHTML='';for(const p of room.members){const person=document.createElement('div');person.className='person';const name=document.createElement('span');name.textContent=p.name+(p.host?' · HOST':'')+(p.id===me?' · KAMU':'');person.append(name);if(isHost&&!p.host){const controls=document.createElement('span');for(const [kind,label,allowed] of [['micAllowed','Mic',p.micAllowed],['cameraAllowed','Kamera',p.cameraAllowed]]){const btn=document.createElement('button');btn.textContent=(allowed?'Blokir ':'Izinkan ')+label;btn.onclick=()=>send({t:'permission',id:p.id,kind,allowed:!allowed});controls.append(btn);}const kick=document.createElement('button');kick.textContent='Keluarkan';kick.onclick=()=>send({t:'kick',id:p.id});controls.append(kick);person.append(controls);}$('#people').append(person);}
 const others=room.members.filter(p=>p.id!==me);for(const p of room.members){let tile=document.createElement('div');tile.className='tile';tile.id='tile-'+p.id;let av=document.createElement('div');av.className='avatar';av.textContent='◉';tile.append(av);let nm=document.createElement('span');nm.className='tile-name';nm.textContent=p.name;tile.append(nm);$('#tiles').append(tile);if(p.id===me)setPeerStatus(p.id,'local');else setPeerStatus(p.id,peers.get(p.id)?.connectionState||'connecting');if(p.id!==me&&remoteStreams.has(p.id))attachRemote(p.id,remoteStreams.get(p.id));}
 $('#hostMedia').style.display=isHost?'grid':'none';for(const p of room.members){const pc=peers.get(p.id);if(pc){for(const r of pc.getReceivers()){if(r.track.kind==='audio')r.track.enabled=p.micAllowed!==false;if(r.track.kind==='video')r.track.enabled=p.cameraAllowed!==false;}}}if(cameraOn&&localStream)attachLocal();if(room.video)applyVideo(room.video);else resetVideo();managePeers(others);}
function resetVideo(){if(yt){try{yt.destroy()}catch{}yt=null;}$('#ytPlayer').innerHTML='';const v=$('#filePlayer');v.pause();v.removeAttribute('src');v.style.display='none';$('#playerPlaceholder').style.display='flex';}
function applyVideo(vd){
 $('#playerPlaceholder').style.display='none';
 if(vd.kind==='youtube'){
  const v=$('#filePlayer');v.pause();v.style.display='none';
  if(!ytReady){loadYT();return;}
  if(!yt||yt.getVideoData?.().video_id!==vd.id){if(yt)yt.destroy();yt=new YT.Player('ytPlayer',{videoId:vd.id,playerVars:{playsinline:1,rel:0,controls:isHost?1:0},events:{onReady:()=>applyYouTubeState(vd),onStateChange:e=>{if(!isHost||ignoreYT)return;const time=yt.getCurrentTime();if(room?.video){room.video.time=time;room.video.playing=e.data===1;}if(e.data===1)send({t:'play',time});if(e.data===2)send({t:'pause',time});}}});}
  else applyYouTubeState(vd);
  return;
 }
 if(vd.kind==='file'){
  if(yt){try{yt.destroy()}catch{}yt=null;}
  $('#ytPlayer').innerHTML='';const v=$('#filePlayer');v.controls=isHost;v.style.display='block';
  const src=new URL(vd.url,location.origin).href;
  if(v.dataset.mediaUrl!==src){v.pause();v.dataset.mediaUrl=src;pendingFileSync={time:Number(vd.time)||0,playing:!!vd.playing};v.onloadedmetadata=()=>{
   if(v.videoWidth&&v.videoHeight){
    $('#playerWrap').style.aspectRatio=`${v.videoWidth} / ${v.videoHeight}`;
   }
   applyFileState(pendingFileSync||{time:vd.time||0,playing:vd.playing});
  };v.onerror=()=>{$('#mediaError').textContent='Video tidak didukung browser atau format/codec tidak cocok. Coba MP4 (H.264 + AAC) atau WebM.';};v.src=src;v.load();}
  else applyFileState({time:Number(vd.time)||0,playing:!!vd.playing});
 }
}
function applyYouTubeState(state){if(!yt)return;ignoreYT=true;try{const current=yt.getCurrentTime?.()||0;if(Math.abs(current-(Number(state.time)||0))>1.25)yt.seekTo(Number(state.time)||0,true);if(state.playing)yt.playVideo();else yt.pauseVideo();}catch{}setTimeout(()=>ignoreYT=false,700);}
function ensureFileResumeButton(){
 let b=$('#fileResume');
 if(!b){
  b=document.createElement('button');
  b.id='fileResume';
  b.type='button';
  b.textContent='▶ Lanjutkan video';
  b.hidden=true;
  $('#playerWrap').append(b);
  b.onclick=()=>{
   const v=$('#filePlayer');
   if(!room?.video?.playing)return;
   v.play().then(()=>{b.hidden=true;}).catch(()=>{
    $('#watchMsg').textContent='Browser belum mengizinkan pemutaran. Coba tekan lagi.';
    b.hidden=false;
   });
  };
 }
 return b;
}
function applyFileState(state){
 const v=$('#filePlayer'),b=ensureFileResumeButton();
 if(!v||!v.src||v.readyState<1){pendingFileSync=state;return;}
 const time=Math.max(0,Number(state.time)||0);
 if(Math.abs((v.currentTime||0)-time)>1.25){
  try{v.currentTime=time;}catch{pendingFileSync=state;return;}
 }
 pendingFileSync=null;
 if(state.playing){
  if(v.paused){
   v.play().then(()=>{b.hidden=true;}).catch(()=>{
    b.hidden=false;
    $('#watchMsg').textContent='Video siap. Tekan Lanjutkan video jika tidak berjalan.';
   });
  }else b.hidden=true;
 }else{
  b.hidden=true;
  if(!v.paused)v.pause();
 }
}
function loadYT(){if(window.YT&&YT.Player){ytReady=true;applyVideo(room.video);return;}if(!document.querySelector('#yt-api')){let s=document.createElement('script');s.id='yt-api';s.src='https://www.youtube.com/iframe_api';document.head.append(s);}window.onYouTubeIframeAPIReady=()=>{ytReady=true;if(room?.video?.kind==='youtube')applyVideo(room.video);};}
function youtubeId(s){try{const u=new URL(s);if(u.hostname==='youtu.be')return u.pathname.slice(1).split('/')[0];if(u.hostname.endsWith('youtube.com'))return u.searchParams.get('v')||u.pathname.split('/').filter(Boolean).pop();}catch{}return null;}
function syncMedia(d){if(!room?.video)return;room.video.time=Number(d.time)||0;room.video.playing=!!d.playing;if(room.video.kind==='youtube'&&yt)applyYouTubeState({time:d.time,playing:d.playing});else if(room.video.kind==='file')applyFileState({time:d.time,playing:d.playing});}
function setupFileSync(){ensureFileResumeButton();const v=$('#filePlayer');v.onplay=()=>{$('#fileResume').hidden=true;if(isHost&&room?.video){room.video.playing=true;room.video.time=v.currentTime;send({t:'play',time:v.currentTime});}};v.onpause=()=>{if(isHost&&room?.video){room.video.playing=false;room.video.time=v.currentTime;send({t:'pause',time:v.currentTime});}};v.onseeked=()=>{if(isHost&&room?.video){room.video.time=v.currentTime;send({t:'seek',time:v.currentTime});}};setInterval(()=>{if(!isHost||!room?.video)return;if(room.video.kind==='file'&&!v.paused){room.video.time=v.currentTime;room.video.playing=true;send({t:'tick',time:v.currentTime});}else if(room.video.kind==='youtube'&&yt&&yt.getPlayerState?.()===1){room.video.time=yt.getCurrentTime();room.video.playing=true;send({t:'tick',time:room.video.time});}},2500);}
function ensureLocal(){if(!localStream)localStream=new MediaStream();return localStream;}
async function enableMic(){const p=room?.members.find(x=>x.id===me);if(p?.micAllowed===false)throw Error('Host memblokir mikrofon kamu.');if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw Error('Kamera/mikrofon membutuhkan HTTPS atau localhost.');const stream=await navigator.mediaDevices.getUserMedia({
audio:{
echoCancellation:true,
noiseSuppression:true,
autoGainControl:true
},
video:false
});const track=stream.getAudioTracks()[0];ensureLocal().getAudioTracks().forEach(t=>{t.stop();localStream.removeTrack(t)});localStream.addTrack(track);micOn=true;saveMediaIntent('mic',true);await replaceLocal('audio',track);renderControls();}
async function enableCamera(){const p=room?.members.find(x=>x.id===me);if(p?.cameraAllowed===false)throw Error('Host memblokir kamera kamu.');if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw Error('Kamera/mikrofon membutuhkan HTTPS atau localhost.');const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});const track=stream.getVideoTracks()[0];ensureLocal().getVideoTracks().forEach(t=>{t.stop();localStream.removeTrack(t)});localStream.addTrack(track);cameraOn=true;saveMediaIntent('camera',true);await replaceLocal('video',track);attachLocal();renderControls();}
async function restoreMedia(){const intent=getMediaIntent();const wantMic=!!intent.mic,wantCamera=!!intent.camera;if(!wantMic&&!wantCamera){renderControls();return;}const member=room?.members.find(x=>x.id===me);const audio=wantMic&&member?.micAllowed!==false,video=wantCamera&&member?.cameraAllowed!==false;if(!audio&&!video){renderControls();return;}try{if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw Error('HTTPS diperlukan untuk memulihkan kamera/mikrofon.');const stream=await navigator.mediaDevices.getUserMedia({
audio:audio?{
echoCancellation:true,
noiseSuppression:true,
autoGainControl:true
}:false,
video:video?{facingMode:'user'}:false
});ensureLocal();for(const track of stream.getTracks()){localStream.addTrack(track);await replaceLocal(track.kind,track);}micOn=audio&&stream.getAudioTracks().length>0;cameraOn=video&&stream.getVideoTracks().length>0;if(wantMic&&!micOn)saveMediaIntent('mic',false);if(wantCamera&&!cameraOn)saveMediaIntent('camera',false);if(cameraOn)attachLocal();renderControls();}catch(e){$('#mediaError').textContent='Kamera/mikrofon belum dipulihkan: '+(e.message||'izin perangkat diperlukan')+'. Tekan tombolnya untuk mengaktifkan kembali.';}}
async function replaceLocal(kind,track){for(const pc of peers.values()){const sender=pc.getSenders().find(s=>s.track?.kind===kind)||pc.getTransceivers().find(t=>t.receiver.track.kind===kind)?.sender;if(sender)await sender.replaceTrack(track).catch(()=>{});}}
function attachLocal(){const tile=$('#tile-'+me);if(!tile)return;let v=tile.querySelector('video');if(!v){v=document.createElement('video');v.autoplay=true;v.muted=true;v.playsInline=true;tile.prepend(v);}v.srcObject=localStream;tile.querySelector('.avatar').style.display='none';}
function attachRemote(id,stream){const tile=$('#tile-'+id);if(!tile)return;let v=tile.querySelector('video');if(!v){v=document.createElement('video');v.autoplay=true;v.playsInline=true;tile.prepend(v);}v.srcObject=stream;v.muted=!audioOn;tile.querySelector('.avatar').style.display='none';}
function renderControls(){$('#mic').classList.toggle('active',micOn);$('#camera').classList.toggle('active',cameraOn);$('#audio').classList.toggle('active',audioOn);$('#mic span').textContent=micOn?'Mic aktif':'Mic mati';$('#camera span').textContent=cameraOn?'Kamera aktif':'Kamera mati';$('#audio span').textContent=audioOn?'Suara aktif':'Suara mati';}
async function disableKind(kind){const tracks=localStream?.getTracks().filter(t=>t.kind===kind)||[];for(const t of tracks){t.stop();localStream.removeTrack(t);}await replaceLocal(kind,null);if(kind==='audio'){micOn=false;saveMediaIntent('mic',false);}else{cameraOn=false;saveMediaIntent('camera',false);const tile=$('#tile-'+me);tile?.querySelector('video')?.remove();if(tile)tile.querySelector('.avatar').style.display='';}renderControls();}
function revoke(kind){disableKind(kind==='micAllowed'?'audio':'video');$('#mediaError').textContent=kind==='micAllowed'?'Host menonaktifkan mikrofon.':'Host menonaktifkan kamera.';}
async function toggle(kind){try{$('#mediaError').textContent='';if(kind==='audio'){audioOn=!audioOn;store.sukaAudioOn=audioOn?'1':'0';for(const a of document.querySelectorAll('.tile video'))if(a.srcObject!==localStream)a.muted=!audioOn;renderControls();return;}const active=kind==='audioinput'?micOn:cameraOn;if(active)await disableKind(kind==='audioinput'?'audio':'video');else if(kind==='audioinput')await enableMic();else await enableCamera();}catch(e){$('#mediaError').textContent=e.message||'Tidak dapat mengakses perangkat.';}}
function setPeerStatus(id,state){
 const tile=document.getElementById('tile-'+id);
 if(!tile)return;
 let el=tile.querySelector('.peer-status');
 if(!el){el=document.createElement('span');el.className='peer-status';tile.append(el);}
 const labels={local:'Perangkat ini',connecting:'Menghubungkan…',connected:'P2P terhubung',disconnected:'Terputus',failed:'Gagal',closed:'Offline',new:'Menunggu'};
 el.textContent=labels[state]||'Menghubungkan…';
 el.dataset.state=state;
}
function managePeers(others){if(peerWork){queueMicrotask(()=>managePeers(others));return;}peerWork=true;try{const valid=new Set(others.map(p=>p.id));for(const [id,pc] of peers){if(!valid.has(id)||['failed','closed','disconnected'].includes(pc.connectionState)){pc.close();peers.delete(id);remoteStreams.delete(id);pendingIce.delete(id);}}
 for(const p of others){if(peers.has(p.id))continue;const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});peers.set(p.id,pc);setPeerStatus(p.id,'connecting');pendingIce.set(p.id,[]);const stream=new MediaStream();remoteStreams.set(p.id,stream);pc.ontrack=e=>{if(!stream.getTracks().some(t=>t.id===e.track.id))stream.addTrack(e.track);attachRemote(p.id,stream);};pc.onicecandidate=e=>{if(e.candidate)send({t:'signal',to:p.id,signal:{candidate:e.candidate}});};pc.onconnectionstatechange=()=>{setPeerStatus(p.id,pc.connectionState);if(['failed','closed'].includes(pc.connectionState)){pc.close();if(peers.get(p.id)===pc){peers.delete(p.id);remoteStreams.delete(p.id);pendingIce.delete(p.id);}}};pc.addTransceiver('audio',{direction:'sendrecv'});pc.addTransceiver('video',{direction:'sendrecv'});if(localStream){for(const t of localStream.getTracks()){const sender=pc.getSenders().find(x=>x.track?.kind===t.kind)||pc.getTransceivers().find(x=>x.receiver.track.kind===t.kind)?.sender;if(sender)sender.replaceTrack(t).catch(()=>{});}}if(me<p.id)pc.createOffer().then(o=>pc.setLocalDescription(o)).then(()=>send({t:'signal',to:p.id,signal:{description:pc.localDescription}})).catch(()=>{});const queued=signalQueue.get(p.id)||[];signalQueue.delete(p.id);queued.forEach(x=>receiveSignal({from:p.id,signal:x}));}}
 finally{peerWork=false;}}
async function receiveSignal(d){let pc=peers.get(d.from);if(!pc){const q=signalQueue.get(d.from)||[];q.push(d.signal);signalQueue.set(d.from,q);return;}try{if(d.signal.description){await pc.setRemoteDescription(d.signal.description);for(const c of pendingIce.get(d.from)||[])await pc.addIceCandidate(c).catch(()=>{});pendingIce.set(d.from,[]);if(d.signal.description.type==='offer'){const answer=await pc.createAnswer();await pc.setLocalDescription(answer);send({t:'signal',to:d.from,signal:{description:pc.localDescription}});}}else if(d.signal.candidate){if(pc.remoteDescription)await pc.addIceCandidate(d.signal.candidate);else pendingIce.get(d.from)?.push(d.signal.candidate);}}catch(e){console.warn('WebRTC signal:',e);}}
function cleanupMedia(){for(const pc of peers.values())pc.close();peers.clear();pendingIce.clear();signalQueue.clear();for(const t of localStream?.getTracks()||[])t.stop();localStream=null;remoteStreams.clear();micOn=cameraOn=false;}
function leaveLocal(msg=''){cleanupMedia();room=null;me=null;isHost=false;joined=false;sessionStorage.removeItem('sukaSession');sessionStorage.removeItem('sukaHostToken');resetVideo();show('home');if(msg)setError(msg);}
function joinRequest(type){const name=$('#name').value.trim();if(!name){setError('Isi nama terlebih dahulu.');return;}store.sukaName=name;const pass=type==='create'?$('#cpass').value:$('#jpass').value;pending={t:type,name,pass,sid,...(type==='create'?{title:$('#title').value}:{room:$('#code').value.trim().toUpperCase(),hostToken:sessionStorage.sukaHostToken||''})};if(ws?.readyState===WebSocket.OPEN)send(pending);else setError('Sedang menghubungkan ke server.');}
$('#mk').onclick=()=>joinRequest('create');$('#jn').onclick=()=>joinRequest('join');$('#cs').onclick=()=>{const t=$('#ci').value.trim();if(t){send({t:'chat',text:t});$('#ci').value='';}};$('#ci').onkeydown=e=>{if(e.key==='Enter')$('#cs').click();};$('#leave').onclick=()=>{send({t:'leave'});leaveLocal();};$('#mic').onclick=()=>toggle('audioinput');$('#camera').onclick=()=>toggle('video');$('#audio').onclick=()=>toggle('audio');$('#copy').onclick=()=>navigator.clipboard?.writeText(room?.id||'').then(()=>$('#copy').textContent='Tersalin').catch(()=>{});
$('#setYt').onclick=()=>{const id=youtubeId($('#ytUrl').value.trim());if(!id||id.length!==11){$('#mediaError').textContent='Link YouTube tidak valid.';return;}send({t:'media',kind:'youtube',id});$('#ytUrl').value='';};
$('#uploadVideo').onclick=()=>{const f=$('#videoFile').files[0];if(!f){$('#mediaError').textContent='Pilih file video terlebih dahulu.';return;}if(f.size>500*1024*1024){$('#mediaError').textContent='Ukuran maksimum 500 MB.';return;}const x=new XMLHttpRequest();x.open('POST','/upload?room='+encodeURIComponent(room.id)+'&sid='+encodeURIComponent(sid));x.setRequestHeader('Content-Type',f.type||'video/mp4');x.setRequestHeader('X-Host-Token',sessionStorage.sukaHostToken||'');x.upload.onprogress=e=>$('#watchMsg').textContent=e.lengthComputable?'Mengunggah '+Math.round(e.loaded/e.total*100)+'%':'Mengunggah video…';x.onload=()=>$('#watchMsg').textContent=x.status===200?'Video berhasil dibagikan.':'Upload gagal.';x.onerror=()=>$('#watchMsg').textContent='Upload gagal.';x.send(f);};
$('#list').onclick=e=>{const b=e.target.closest('[data-room]');if(b){$('#code').value=b.dataset.room;joinRequest('join');}};
async function loadRooms(){if(room)return;try{const r=await fetch('/api/rooms',{cache:'no-store'});const data=await r.json();$('#list').innerHTML=data.length?data.map(x=>`<div class="room-card"><span><b>${escapeHTML(x.title)}</b><br><small class="muted">${x.id} · ${x.count}/${x.max}${x.locked?' · 🔒':''}</small></span><button class="secondary tiny" data-room="${x.id}">Gabung</button></div>`).join(''):'Belum ada ruang aktif.';}catch{$('#list').textContent='Tidak dapat memuat ruang.';}}
initSplitLayout();$('#name').value=store.sukaName||'';setupFileSync();connect();loadRooms();setInterval(loadRooms,4000);setInterval(()=>send({t:'ping'}),20000);


function initSplitLayout(){
 const roomEl=$('#room');
 const watch=$('.watch-card');
 const tiles=$('#tiles');
 const controls=$('.controls');
 const mediaError=$('#mediaError');
 const playerWrap=$('#playerWrap');

 if(!roomEl||!watch||!tiles||!controls||!playerWrap)return;

 const stage=document.createElement('div');
 stage.id='splitStage';

 const cameraPanel=document.createElement('div');
 cameraPanel.id='cameraPanel';
 cameraPanel.className='camera-panel';

 const toggle=document.createElement('button');
 toggle.id='splitToggle';
 toggle.type='button';
 toggle.className='split-toggle';
 toggle.textContent='Perbesar';

 const dock=document.createElement('div');
 dock.id='splitChatDock';
 dock.className='split-chat-dock';

 const overlay=document.createElement('div');
 overlay.id='chatOverlay';
 overlay.setAttribute('aria-live','polite');

 const participantHead=tiles.previousElementSibling;
 const chatPanel=$('#msgs')?.closest('.panel');
 if(!participantHead||!chatPanel)return;

 const chatPlaceholder=document.createComment('Posisi asli chat');
 const controlsPlaceholder=document.createComment('Posisi asli kontrol');

 chatPanel.parentNode.insertBefore(chatPlaceholder,chatPanel);
 controls.parentNode.insertBefore(controlsPlaceholder,controls);

 watch.parentNode.insertBefore(stage,watch);
 stage.append(watch,cameraPanel);
 cameraPanel.append(participantHead,tiles,controls,mediaError);

 watch.insertBefore(toggle,watch.firstChild);
 watch.insertBefore(dock,$('#hostMedia'));
 playerWrap.append(overlay);

 const chatParent=chatPlaceholder.parentNode;
 let active=false;
 let entering=false;

 function update(){
   roomEl.classList.toggle('split-mode',active);
   toggle.textContent=active?'×':'Perbesar';

   if(active){
     if(chatPanel.parentElement!==dock)dock.append(chatPanel);
     if(controls.parentElement!==dock)dock.append(controls);
   }else{
     if(chatPanel.parentElement!==chatParent)
       chatParent.insertBefore(chatPanel,chatPlaceholder.nextSibling);
     if(controls.parentElement!==controlsPlaceholder.parentNode)
       controlsPlaceholder.parentNode.insertBefore(controls,controlsPlaceholder.nextSibling);
     tiles.querySelectorAll('.camera-focused').forEach(x=>x.classList.remove('camera-focused'));
   }
 }

 async function enlarge(){
   if(active)return;
   active=true;
   entering=true;
   update();

   try{
     if(!document.fullscreenElement&&stage.requestFullscreen)
       await stage.requestFullscreen({navigationUI:'hide'});
     if(screen.orientation?.lock)
       await screen.orientation.lock('landscape');
   }catch(err){
     console.warn('Fullscreen/orientasi tidak didukung:',err);
   }finally{
     entering=false;
   }
 }

 async function minimize(){
   active=false;
   update();
   try{
     if(screen.orientation?.unlock)screen.orientation.unlock();
     if(document.fullscreenElement)await document.exitFullscreen();
   }catch(err){
     console.warn('Keluar fullscreen:',err);
   }
 }

 toggle.addEventListener('click',()=>{
   if(active)minimize();
   else enlarge();
 });

 document.addEventListener('fullscreenchange',()=>{
   if(!document.fullscreenElement&&active&&!entering){
     active=false;
     update();
     if(screen.orientation?.unlock)screen.orientation.unlock();
   }
 });

 update();
}
