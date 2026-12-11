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
 const stage=document.createElement('div');
 stage.id='splitStage';

 const cameraPanel=document.createElement('div');
 cameraPanel.id='cameraPanel';
 cameraPanel.className='camera-panel';

 const toggle=document.createElement('button');
 toggle.id='splitToggle';
 toggle.type='button';
 toggle.className='split-toggle';
 toggle.textContent='Perbesar tampilan';

 const dock=document.createElement('div');
 dock.id='splitChatDock';
 dock.className='split-chat-dock';

 const overlay=document.createElement('div');
 overlay.id='chatOverlay';
 overlay.setAttribute('aria-live','polite');

 const participantHead=tiles.previousElementSibling;
 const chatPanel=$('#msgs').closest('.panel');
 const chatPlaceholder=document.createComment('Posisi asli panel chat');

 chatPanel.parentNode.insertBefore(chatPlaceholder,chatPanel);

 watch.parentNode.insertBefore(stage,watch);
 stage.append(cameraPanel,watch);
 cameraPanel.append(participantHead,tiles,controls,mediaError);

 watch.insertBefore(toggle,watch.firstChild);
 watch.insertBefore(dock,$('#hostMedia'));
 playerWrap.append(overlay);

 const chatParent=chatPlaceholder.parentNode;
 let active=false;
 let entering=false;

 function update(){
   roomEl.classList.toggle('split-mode',active);
   toggle.textContent=active?'Perkecil tampilan':'Perbesar tampilan';

   if(active){
     if(chatPanel.parentElement!==dock) dock.append(chatPanel);
   }else{
     if(chatPanel.parentElement!==chatParent){
       chatParent.insertBefore(chatPanel,chatPlaceholder.nextSibling);
     }
     tiles.querySelectorAll('.camera-focused').forEach(x=>x.classList.remove('camera-focused'));
   }
 }

 async function enlarge(){
   if(active)return;
   active=true;
   entering=true;
   update();

   try{
     if(!document.fullscreenElement && stage.requestFullscreen){
       await stage.requestFullscreen({navigationUI:'hide'});
     }
     if(screen.orientation && screen.orientation.lock){
       await screen.orientation.lock('landscape');
     }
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
     if(screen.orientation && screen.orientation.unlock)screen.orientation.unlock();
     if(document.fullscreenElement)await document.exitFullscreen();
   }catch(err){
     console.warn('Keluar fullscreen:',err);
   }
 }
