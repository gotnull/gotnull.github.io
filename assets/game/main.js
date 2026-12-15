(function () {
  'use strict';
  const canvas = document.getElementById('tideCanvas');
  const ctx = canvas.getContext('2d');
  const status = document.getElementById('tideStatus');
  const W = 900, H = 560, duration = 150, goal = 8;
  const harbour = {x: 76, y: 485, r: 34};
  const rocks = [{x:225,y:190,r:35},{x:403,y:335,r:44},{x:625,y:175,r:40},{x:741,y:380,r:34},{x:125,y:340,r:27}];
  const sites = [{x:130,y:105},{x:340,y:235},{x:520,y:110},{x:760,y:240},{x:585,y:450},{x:270,y:455},{x:820,y:110},{x:820,y:480}];
  const keys = {};
  let state, last = 0, clock = 0, pointer = null, rowing = false;
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const distance = (a, b) => Math.hypot(a.x-b.x, a.y-b.y);
  function newState() { return {boat:{x:harbour.x,y:harbour.y,angle:0}, collected:sites.map(()=>false), lights:sites.map(p=>({x:p.x,y:p.y,adrift:false})), cargo:[], banked:0, hits:0, time:duration, inv:0, end:'', wake:[], stamina:1, exhausted:false}; }
  function reset() { state = newState(); pointer = null; rowing = false; Object.keys(keys).forEach(k=>delete keys[k]); status.textContent = 'Gather lights and bring them to the harbour. Rocks scatter your cargo.'; }
  function collect(s, i) { if (s.collected[i]) return; s.collected[i]=true; s.cargo.push(i); }
  function hit(s, rock) {
    if (s.inv > 0) return;
    s.hits++;
    const count=s.cargo.length;
    s.cargo.forEach((i,n)=>{
      const outward=rock ? Math.atan2(s.boat.y-rock.y,s.boat.x-rock.x) : s.boat.angle;
      const a=outward+(count===1 ? 0 : (n/(count-1)-.5)*2);
      s.lights[i]={x:clamp(s.boat.x+Math.cos(a)*55,24,W-24),y:clamp(s.boat.y+Math.sin(a)*55,96,H-24),adrift:true};
      s.collected[i]=false;
    });
    s.cargo=[]; s.inv = 1.8; if (s.hits >= 3) s.end = 'lost';
  }
  function finishAtHarbour(s) { if (distance(s.boat, harbour) < harbour.r && s.cargo.length) { s.banked += s.cargo.length; s.cargo = []; if (s.banked === goal) s.end = 'win'; return true; } return false; }
  function current(time) { const a = (duration-time)*Math.PI/30; return {x:Math.cos(a)*21,y:Math.sin(a)*21}; }
  function driftLights(s, flow, dt) {
    s.lights.forEach((light,i)=>{
      if (!s.collected[i] && light.adrift) {
        const next={x:clamp(light.x+flow.x*dt*.35,24,W-24),y:clamp(light.y+flow.y*dt*.35,96,H-24)};
        if (!rocks.some(rock=>distance(next,rock)<rock.r+20)) { light.x=next.x; light.y=next.y; }
      }
    });
  }
  function row(s, moving, held, dt) {
    if (!held) s.exhausted = false;
    const boosting = moving && held && !s.exhausted && s.stamina > 0;
    s.stamina = clamp(s.stamina + (boosting ? -.32 : .13) * dt, 0, 1);
    if (s.stamina === 0) s.exhausted = true;
    return boosting;
  }
  function update(dt) {
    clock += dt;
    if (state.end) return;
    const b = state.boat;
    let dx = (keys.ArrowRight || keys.d ? 1 : 0) - (keys.ArrowLeft || keys.a ? 1 : 0);
    let dy = (keys.ArrowDown || keys.s ? 1 : 0) - (keys.ArrowUp || keys.w ? 1 : 0);
    if (pointer) { dx = pointer.x-b.x; dy = pointer.y-b.y; if (Math.hypot(dx,dy)<12) dx=dy=0; }
    const len = Math.hypot(dx,dy), flow=current(state.time);
    if (len) { dx/=len; dy/=len; b.angle=Math.atan2(dy,dx); if (Math.random()<dt*14) state.wake.push({x:b.x-Math.cos(b.angle)*16,y:b.y-Math.sin(b.angle)*16,life:1}); }
    const boosting=row(state, len > 0, rowing || keys[' '], dt);
    const speed=160-state.cargo.length*9+(boosting ? 85 : 0);
    b.x=clamp(b.x+(dx*speed+flow.x)*dt,18,W-18); b.y=clamp(b.y+(dy*speed+flow.y)*dt,88,H-18);
    state.wake.forEach(p => p.life-=dt*.7); state.wake=state.wake.filter(p => p.life>0);
    state.inv=Math.max(0,state.inv-dt);
    for (const rock of rocks) if (distance(b,rock)<rock.r+11) { const lost=state.cargo.length; const a=Math.atan2(b.y-rock.y,b.x-rock.x); b.x=clamp(rock.x+Math.cos(a)*(rock.r+13),18,W-18); b.y=clamp(rock.y+Math.sin(a)*(rock.r+13),88,H-18); hit(state,rock); if (lost && !state.cargo.length) status.textContent='Cargo scattered. Gather the lights again.'; }
    state.lights.forEach((site,i)=>{ if (!state.collected[i] && distance(b,site)<25) { collect(state,i); status.textContent = state.cargo.length + ' lights aboard. Return to harbour to secure them.'; } });
    driftLights(state,flow,dt);
    if (finishAtHarbour(state) && !state.end) status.textContent=state.banked+' of eight lights secured.';
    state.time=Math.max(0,state.time-dt); if (!state.time && !state.end) state.end='lost';
    if (state.end) { pointer=null; status.textContent=state.end==='win'?'All lights returned to harbour.':'The voyage ended. Try again.'; }
  }
  function circle(x,y,r,fill) { ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fillStyle=fill; ctx.fill(); }
  function draw() {
    ctx.fillStyle='#14383e'; ctx.fillRect(0,0,W,H);
    const flow=current(state.time), angle=Math.atan2(flow.y,flow.x);
    ctx.lineWidth=1; for(let row=0;row<7;row++) for(let col=0;col<6;col++) { const x=(col*170+row*37+clock*8)%1050-70, y=100+row*65; ctx.strokeStyle='rgba(156,195,180,.12)'; ctx.beginPath(); ctx.moveTo(x,y); ctx.bezierCurveTo(x+18,y-4,x+38,y+4,x+58,y); ctx.stroke(); }
    ctx.fillStyle='#102d32'; ctx.fillRect(0,0,W,70);
    ctx.fillStyle='#d8d6bf'; ctx.font='bold 12px system-ui'; ctx.fillText('SECURED / ABOARD',25,25); ctx.fillText('TIDE',300,25); ctx.fillText('CURRENT',455,25); ctx.fillText('ROW',575,25); ctx.fillText('HULL',735,25);
    ctx.fillStyle='#f3db9a'; ctx.font='bold 25px Georgia'; ctx.fillText(String(state.banked).padStart(2,'0')+' / '+String(state.cargo.length).padStart(2,'0'),25,54);
    ctx.fillStyle='#e6e7d5'; ctx.fillText(String(Math.ceil(state.time)).padStart(2,'0')+'s',300,54);
    ctx.save(); ctx.translate(480,46); ctx.rotate(angle); ctx.strokeStyle='#b9d2bd'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(-13,0); ctx.lineTo(13,0); ctx.lineTo(7,-6); ctx.moveTo(13,0); ctx.lineTo(7,6); ctx.stroke(); ctx.restore();
    ctx.fillStyle='#435f5a'; ctx.fillRect(575,40,115,8); ctx.fillStyle=state.stamina<.25?'#d88969':'#e5bc82'; ctx.fillRect(575,40,115*state.stamina,8);
    for(let i=0;i<3;i++) { ctx.fillStyle=i<3-state.hits?'#e5bc82':'#4e6660'; ctx.fillRect(735+i*29,40,21,8); }
    // The harbour is the destination as well as the starting point.
    circle(harbour.x,harbour.y,harbour.r+7,'rgba(232,202,139,.08)');
    ctx.strokeStyle=state.cargo.length?'#f4d997':'rgba(224,219,184,.5)'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(harbour.x,harbour.y,harbour.r,0,Math.PI*2); ctx.stroke();
    ctx.fillStyle='#d4d3bb'; ctx.font='bold 10px system-ui'; ctx.textAlign='center'; ctx.fillText('HARBOUR',harbour.x,harbour.y+53); ctx.textAlign='left';
    for (const rock of rocks) { circle(rock.x+5,rock.y+8,rock.r+5,'rgba(5,24,27,.3)'); circle(rock.x,rock.y,rock.r,'#4e6157'); circle(rock.x-5,rock.y-7,rock.r*.72,'#718071'); ctx.strokeStyle='rgba(224,226,193,.22)'; ctx.beginPath(); ctx.arc(rock.x,rock.y,rock.r+8,.15,2.3); ctx.stroke(); }
    state.lights.forEach((l,i)=>{ if(state.collected[i]) return; const pulse=1+Math.sin(clock*3+i)*.1; const glow=ctx.createRadialGradient(l.x,l.y,2,l.x,l.y,37*pulse); glow.addColorStop(0,'rgba(255,231,160,.42)'); glow.addColorStop(1,'rgba(255,231,160,0)'); ctx.fillStyle=glow; ctx.fillRect(l.x-42,l.y-42,84,84); if(l.adrift) { ctx.strokeStyle='rgba(250,223,157,.4)'; ctx.beginPath(); ctx.ellipse(l.x,l.y+10,18,6,0,0,Math.PI*2); ctx.stroke(); } circle(l.x,l.y,7,'#f7d384'); circle(l.x,l.y,3,'#fff8d6'); ctx.strokeStyle='rgba(250,223,157,.5)'; ctx.beginPath(); ctx.arc(l.x,l.y,14+Math.sin(clock*2+i)*2,0,Math.PI*2); ctx.stroke(); });
    state.wake.forEach(p=>circle(p.x,p.y,3+(1-p.life)*5,'rgba(196,223,205,'+(p.life*.3)+')'));
    const b=state.boat; ctx.save(); ctx.translate(b.x,b.y); ctx.rotate(b.angle); ctx.globalAlpha=state.inv && Math.floor(clock*10)%2 ? .48 : 1;
    ctx.fillStyle='rgba(2,20,23,.35)'; ctx.beginPath(); ctx.ellipse(2,5,24,13,0,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='#e7d5a8'; ctx.beginPath(); ctx.moveTo(23,0); ctx.quadraticCurveTo(4,-13,-17,-10); ctx.lineTo(-20,0); ctx.lineTo(-17,10); ctx.quadraticCurveTo(4,13,23,0); ctx.fill();
    ctx.fillStyle='#ad654d'; ctx.fillRect(-12,-7,19,14); ctx.fillStyle='#294743'; ctx.fillRect(-8,-5,10,10); ctx.restore();
    if(state.cargo.length && !state.end) { ctx.fillStyle='#f4d997'; ctx.font='bold 12px system-ui'; ctx.textAlign='center'; ctx.fillText('CARGO SLOWS THE BOAT  /  HARBOUR SECURES IT',W/2,95); ctx.textAlign='left'; }
    if(state.end) { ctx.fillStyle='rgba(8,27,30,.85)'; ctx.fillRect(0,70,W,H-70); ctx.textAlign='center'; ctx.fillStyle='#f5dfad'; ctx.font='bold 38px Georgia'; ctx.fillText(state.end==='win'?'The lights are home':'The voyage ended',W/2,270); ctx.fillStyle='#d0d9c8'; ctx.font='16px system-ui'; ctx.fillText(state.end==='win'?'A quiet harbour, for tonight.':state.banked+' of 8 lights secured.',W/2,305); ctx.fillText('Press restart to sail again',W/2,335); ctx.textAlign='left'; }
  }
  function frame(t) { const dt=Math.min((t-last)/1000 || 0, .05); last=t; update(dt); draw(); requestAnimationFrame(frame); }
  function point(e) { const r=canvas.getBoundingClientRect(); return {x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*H/r.height}; }
  canvas.addEventListener('pointerdown',e=>{ e.preventDefault(); canvas.focus(); pointer=point(e); canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove',e=>{ if(pointer) { e.preventDefault(); pointer=point(e); } });
  canvas.addEventListener('pointerup',()=>{pointer=null;}); canvas.addEventListener('pointercancel',()=>{pointer=null;});
  window.addEventListener('keydown',e=>{ if (e.key === ' ') e.preventDefault(); const k=e.key.length===1?e.key.toLowerCase():e.key; if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','w','a','s','d',' '].includes(k)) { e.preventDefault(); keys[k]=true; } });
  window.addEventListener('keyup',e=>{ const k=e.key.length===1?e.key.toLowerCase():e.key; delete keys[k]; });
  window.addEventListener('blur',()=>{Object.keys(keys).forEach(k=>delete keys[k]); pointer=null; rowing=false;});
  const rowButton=document.getElementById('rowTide');
  rowButton.addEventListener('pointerdown',e=>{ e.preventDefault(); rowing=true; rowButton.setPointerCapture(e.pointerId); });
  rowButton.addEventListener('pointerup',()=>{rowing=false;});
  rowButton.addEventListener('pointercancel',()=>{rowing=false;});
  rowButton.addEventListener('lostpointercapture',()=>{rowing=false;});
  document.getElementById('restartTide').addEventListener('click',reset);
  window.Game={selfTest:function(){
    const errors=[], s=newState();
    const staminaTest=newState();
    if(!row(staminaTest,true,true,1) || Math.abs(staminaTest.stamina-.68)>.001) errors.push('Rowing must consume stamina');
    row(staminaTest,false,true,1);
    if(Math.abs(staminaTest.stamina-.81)>.001) errors.push('Stamina must recover while resting');
    staminaTest.stamina=.01; row(staminaTest,true,true,1);
    if(!staminaTest.exhausted || row(staminaTest,true,true,1)) errors.push('An exhausted crew must stop rowing');
    row(staminaTest,true,false,1);
    if(!row(staminaTest,true,true,.1)) errors.push('Releasing row must allow another burst');
    if(s.time!==duration || s.banked!==0 || s.cargo.length) errors.push('New voyage is not reset');
    collect(s,3); collect(s,3);
    if(s.cargo.length!==1) errors.push('A light can be collected twice');
    s.boat={x:400,y:400}; finishAtHarbour(s);
    if(s.banked || !s.cargo.length) errors.push('Cargo secured away from harbour');
    hit(s);
    if(s.cargo.length || s.collected[3] || s.hits!==1 || !s.lights[3].adrift || distance(s.lights[3],s.boat)<30) errors.push('A collision must scatter cargo near the boat');
    const scatteredX=s.lights[3].x; driftLights(s,{x:20,y:0},1);
    if(s.lights[3].x<=scatteredX || s.lights[0].x!==sites[0].x) errors.push('Only scattered lights should drift');
    collect(s,3); s.boat={x:harbour.x,y:harbour.y}; finishAtHarbour(s);
    if(s.banked!==1 || s.cargo.length || !s.collected[3]) errors.push('Harbour must secure cargo');
    for(let i=0;i<goal;i++) collect(s,i);
    finishAtHarbour(s);
    if(s.end!=='win' || s.banked!==goal) errors.push('Securing all lights must win');
    const h=newState(); for(let i=0;i<3;i++){h.inv=0;hit(h);}
    if(h.end!=='lost') errors.push('Three collisions must end the voyage');
    if(sites.some(p=>rocks.some(r=>distance(p,r)<r.r+25))) errors.push('A light is too close to a rock');
    if(Math.abs(Math.hypot(current(60).x,current(60).y)-21)>.01 || Math.abs(current(150).x-current(135).x)<10) errors.push('Current must turn');
    return errors;
  }};
  reset(); requestAnimationFrame(frame);
})();
