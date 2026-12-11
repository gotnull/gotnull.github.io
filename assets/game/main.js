(function () {
  'use strict';
  const canvas = document.getElementById('tideCanvas');
  const ctx = canvas.getContext('2d');
  const status = document.getElementById('tideStatus');
  const W = 900, H = 560, duration = 75, goal = 8;
  const rocks = [{x:225,y:190,r:35},{x:403,y:335,r:44},{x:625,y:175,r:40},{x:741,y:380,r:34},{x:125,y:415,r:27}];
  const sites = [{x:160,y:110},{x:340,y:230},{x:520,y:105},{x:735,y:250},{x:585,y:445},{x:270,y:455},{x:820,y:115},{x:80,y:270},{x:495,y:250},{x:820,y:465},{x:330,y:110},{x:90,y:110}];
  const keys = {};
  let state, last = 0, clock = 0, pointer = null;
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const distance = (a, b) => Math.hypot(a.x-b.x, a.y-b.y);
  function newState() { return {boat:{x:90,y:500,angle:-.5}, light:0, hits:0, time:duration, inv:0, end:'', wake:[]}; }
  function reset() { state = newState(); pointer = null; status.textContent = 'Collect eight lights. Avoid the rocks.'; }
  function target(s) { return sites[s.light % sites.length]; }
  function collect(s) { s.light++; if (s.light >= goal) s.end = 'win'; }
  function hit(s) { if (s.inv > 0) return; s.hits++; s.inv = 1.8; if (s.hits >= 3) s.end = 'lost'; }
  function update(dt) {
    clock += dt;
    if (state.end) return;
    const b = state.boat;
    let dx = (keys.ArrowRight || keys.d ? 1 : 0) - (keys.ArrowLeft || keys.a ? 1 : 0);
    let dy = (keys.ArrowDown || keys.s ? 1 : 0) - (keys.ArrowUp || keys.w ? 1 : 0);
    if (pointer) { dx = pointer.x-b.x; dy = pointer.y-b.y; if (Math.hypot(dx,dy)<12) dx=dy=0; }
    const len = Math.hypot(dx,dy);
    if (len) { dx/=len; dy/=len; b.x=clamp(b.x+dx*155*dt,18,W-18); b.y=clamp(b.y+dy*155*dt,80,H-18); b.angle=Math.atan2(dy,dx); if (Math.random()<dt*14) state.wake.push({x:b.x-Math.cos(b.angle)*16,y:b.y-Math.sin(b.angle)*16,life:1}); }
    state.wake.forEach(p => p.life-=dt*.7); state.wake=state.wake.filter(p => p.life>0);
    state.inv=Math.max(0,state.inv-dt);
    for (const rock of rocks) if (distance(b,rock)<rock.r+11) { hit(state); const a=Math.atan2(b.y-rock.y,b.x-rock.x); b.x=clamp(rock.x+Math.cos(a)*(rock.r+13),18,W-18); b.y=clamp(rock.y+Math.sin(a)*(rock.r+13),80,H-18); }
    if (distance(b,target(state))<25) { collect(state); status.textContent = state.end ? 'All lights gathered.' : state.light + ' lights gathered.'; }
    state.time=Math.max(0,state.time-dt); if (!state.time && !state.end) state.end='lost';
    if (state.end) { pointer=null; status.textContent=state.end==='win'?'All lights gathered.':'The tide turned. Try again.'; }
  }
  function circle(x,y,r,fill) { ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fillStyle=fill; ctx.fill(); }
  function draw() {
    ctx.fillStyle='#14383e'; ctx.fillRect(0,0,W,H);
    // Fine, moving current lines give the water its own slow life.
    ctx.lineWidth=1; for(let row=0;row<7;row++) for(let col=0;col<6;col++) { const x=(col*170+row*37+clock*8)%1050-70, y=100+row*65; ctx.strokeStyle='rgba(156,195,180,.12)'; ctx.beginPath(); ctx.moveTo(x,y); ctx.bezierCurveTo(x+18,y-4,x+38,y+4,x+58,y); ctx.stroke(); }
    ctx.fillStyle='#102d32'; ctx.fillRect(0,0,W,70);
    ctx.fillStyle='#d8d6bf'; ctx.font='bold 12px system-ui'; ctx.letterSpacing='2px'; ctx.fillText('LIGHTS',25,26); ctx.fillText('TIDE',380,26); ctx.fillText('HULL',735,26); ctx.letterSpacing='0px';
    ctx.fillStyle='#f3db9a'; ctx.font='bold 25px Georgia'; ctx.fillText(String(state.light).padStart(2,'0')+' / 08',25,54);
    ctx.fillStyle='#e6e7d5'; ctx.fillText(String(Math.ceil(state.time)).padStart(2,'0')+'s',380,54);
    for(let i=0;i<3;i++) { ctx.fillStyle=i<3-state.hits?'#e5bc82':'#4e6660'; ctx.fillRect(735+i*29,40,21,8); }
    for (const rock of rocks) { circle(rock.x+5,rock.y+8,rock.r+5,'rgba(5,24,27,.3)'); circle(rock.x,rock.y,rock.r,'#4e6157'); circle(rock.x-5,rock.y-7,rock.r*.72,'#718071'); ctx.strokeStyle='rgba(224,226,193,.22)'; ctx.beginPath(); ctx.arc(rock.x,rock.y,rock.r+8,.15,2.3); ctx.stroke(); }
    const l=target(state), pulse=1+Math.sin(clock*3)*.1;
    const glow=ctx.createRadialGradient(l.x,l.y,2,l.x,l.y,48*pulse); glow.addColorStop(0,'rgba(255,231,160,.45)'); glow.addColorStop(1,'rgba(255,231,160,0)'); ctx.fillStyle=glow; ctx.fillRect(l.x-50,l.y-50,100,100);
    circle(l.x,l.y,8,'#f7d384'); circle(l.x,l.y,3,'#fff8d6');
    ctx.strokeStyle='rgba(250,223,157,.6)'; ctx.beginPath(); ctx.arc(l.x,l.y,16+Math.sin(clock*2)*3,0,Math.PI*2); ctx.stroke();
    state.wake.forEach(p=>circle(p.x,p.y,3+(1-p.life)*5,'rgba(196,223,205,'+(p.life*.3)+')'));
    const b=state.boat; ctx.save(); ctx.translate(b.x,b.y); ctx.rotate(b.angle); ctx.globalAlpha=state.inv && Math.floor(clock*10)%2 ? .48 : 1;
    ctx.fillStyle='rgba(2,20,23,.35)'; ctx.beginPath(); ctx.ellipse(2,5,24,13,0,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='#e7d5a8'; ctx.beginPath(); ctx.moveTo(23,0); ctx.quadraticCurveTo(4,-13,-17,-10); ctx.lineTo(-20,0); ctx.lineTo(-17,10); ctx.quadraticCurveTo(4,13,23,0); ctx.fill();
    ctx.fillStyle='#ad654d'; ctx.fillRect(-12,-7,19,14); ctx.fillStyle='#294743'; ctx.fillRect(-8,-5,10,10); ctx.restore();
    if(state.end) { ctx.fillStyle='rgba(8,27,30,.82)'; ctx.fillRect(0,70,W,H-70); ctx.textAlign='center'; ctx.fillStyle='#f5dfad'; ctx.font='bold 38px Georgia'; ctx.fillText(state.end==='win'?'The lights are home':'The tide has turned',W/2,270); ctx.fillStyle='#d0d9c8'; ctx.font='16px system-ui'; ctx.fillText(state.end==='win'?'A quiet harbour, for tonight.':'Gathered '+state.light+' of 8 lights.',W/2,305); ctx.fillText('Press restart to sail again',W/2,335); ctx.textAlign='left'; }
  }
  function frame(t) { const dt=Math.min((t-last)/1000 || 0, .05); last=t; update(dt); draw(); requestAnimationFrame(frame); }
  function point(e) { const r=canvas.getBoundingClientRect(); return {x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*H/r.height}; }
  canvas.addEventListener('pointerdown',e=>{ e.preventDefault(); canvas.focus(); pointer=point(e); canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove',e=>{ if(pointer) { e.preventDefault(); pointer=point(e); } });
  canvas.addEventListener('pointerup',()=>{pointer=null;}); canvas.addEventListener('pointercancel',()=>{pointer=null;});
  window.addEventListener('keydown',e=>{ if (e.key === ' ' && document.activeElement === canvas) e.preventDefault(); const k=e.key.length===1?e.key.toLowerCase():e.key; if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','w','a','s','d'].includes(k)) { e.preventDefault(); keys[k]=true; } });
  window.addEventListener('keyup',e=>{ const k=e.key.length===1?e.key.toLowerCase():e.key; delete keys[k]; });
  window.addEventListener('blur',()=>{Object.keys(keys).forEach(k=>delete keys[k]); pointer=null;});
  document.getElementById('restartTide').addEventListener('click',reset);
  window.Game={selfTest:function(){ const errors=[], s=newState(); if(s.time!==duration || s.light!==0 || s.hits!==0) errors.push('New voyage is not reset'); for(let i=0;i<goal;i++) collect(s); if(s.end!=='win') errors.push('Collecting eight lights must win'); const h=newState(); for(let i=0;i<3;i++){h.inv=0;hit(h);} if(h.end!=='lost') errors.push('Three collisions must end the voyage'); if(sites.some(p=>rocks.some(r=>distance(p,r)<r.r+25))) errors.push('A light is too close to a rock'); if(clamp(-1,0,10)!==0 || clamp(11,0,10)!==10) errors.push('Movement bounds failed'); return errors; }};
  reset(); requestAnimationFrame(frame);
})();
