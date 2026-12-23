(function () {
  'use strict';
  const canvas = document.getElementById('tideCanvas');
  const ctx = canvas.getContext('2d');
  const status = document.getElementById('tideStatus');
  const anchorButton = document.getElementById('anchorTide');
  const repairButton = document.getElementById('repairTide');
  const W = 900, H = 560, duration = 150, goal = 8;
  const harbour = {x: 76, y: 485, r: 34};
  const rocks = [{x:225,y:190,r:35},{x:403,y:335,r:44},{x:625,y:175,r:40},{x:741,y:380,r:34},{x:125,y:340,r:27}];
  const sites = [{x:130,y:105},{x:340,y:235},{x:520,y:110},{x:760,y:240},{x:585,y:450},{x:270,y:455},{x:820,y:110},{x:820,y:480}];
  const keys = {};
  let state, last = 0, clock = 0, pointer = null, anchorHeld = false;
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const distance = (a, b) => Math.hypot(a.x-b.x, a.y-b.y);
  function newState() { return {boat:{x:harbour.x,y:harbour.y,angle:0}, collected:sites.map(()=>false), lights:sites.map(p=>({x:p.x,y:p.y,adrift:false})), cargo:[], banked:0, hits:0, time:duration, inv:0, end:'', wake:[]}; }
  function setAnchor(held) { anchorHeld=held; anchorButton.setAttribute('aria-pressed', String(held)); }
  function canRepair(s) { return !s.end && s.hits > 0 && s.time > 15 && distance(s.boat, harbour) < harbour.r; }
  function repair(s) {
    if (!canRepair(s)) return false;
    s.hits--; s.time -= 15; return true;
  }
  function tryRepair() {
    if (repair(state)) status.textContent = 'Hull repaired. Fifteen seconds spent.';
    else status.textContent = 'Repair requires hull damage, 15 seconds and a boat in harbour.';
    updateRepairButton();
  }
  function updateRepairButton() { repairButton.disabled = !canRepair(state); }
  function reset() { state = newState(); pointer = null; setAnchor(false); Object.keys(keys).forEach(k=>delete keys[k]); status.textContent = 'Gather lights and bring them to the harbour. Rocks scatter your cargo.'; updateRepairButton(); }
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
  // Adjacent lanes pull in opposite directions, easing through slack water before reversing.
  function current(time, y) {
    const lane = clamp(Math.floor((y-70)/((H-70)/3)), 0, 2);
    const tide = Math.cos((duration-time)*Math.PI/24);
    return {x: tide * (lane === 1 ? -1 : 1) * 48, y: 0};
  }
  // Slack falls halfway between each pair of strongest opposing currents.
  function tideClock(time) {
    const phase = ((duration-time)%24+24)%24;
    return {phase:phase, untilSlack:phase < 12 ? 12-phase : 36-phase};
  }
  // A rock breaks the flow in a tapered patch on its downstream side.
  function shelteredCurrent(time, point) {
    const flow = current(time, point.y);
    if (Math.abs(flow.x) < .01) return flow;
    const direction = Math.sign(flow.x);
    let strength = 1;
    for (const rock of rocks) {
      const downstream = (point.x-rock.x)*direction;
      const across = Math.abs(point.y-rock.y);
      const length = rock.r*3.4;
      const width = rock.r*(1-downstream/length);
      if (downstream > 0 && downstream < length && across < width) {
        const shelter = (1-downstream/length)*(1-across/width);
        strength = Math.min(strength, 1-.85*shelter);
      }
    }
    return {x:flow.x*strength, y:0};
  }
  function driftLights(s, flow, dt) {
    s.lights.forEach((light,i)=>{
      if (!s.collected[i] && light.adrift) {
        const localFlow=flow || shelteredCurrent(s.time,light);
        const next={x:clamp(light.x+localFlow.x*dt*.35,24,W-24),y:clamp(light.y+localFlow.y*dt*.35,96,H-24)};
        if (!rocks.some(rock=>distance(next,rock)<rock.r+20)) { light.x=next.x; light.y=next.y; }
      }
    });
  }
  function movement(dx, dy, flow, speed, anchored) {
    return anchored ? {x:0,y:0} : {x:dx*speed+flow.x,y:dy*speed+flow.y};
  }
  function update(dt) {
    clock += dt;
    if (state.end) return;
    const b = state.boat;
    let dx = (keys.ArrowRight || keys.d ? 1 : 0) - (keys.ArrowLeft || keys.a ? 1 : 0);
    let dy = (keys.ArrowDown || keys.s ? 1 : 0) - (keys.ArrowUp || keys.w ? 1 : 0);
    if (pointer) { dx = pointer.x-b.x; dy = pointer.y-b.y; if (Math.hypot(dx,dy)<12) dx=dy=0; }
    const len = Math.hypot(dx,dy), flow=shelteredCurrent(state.time,b);
    if (len) { dx/=len; dy/=len; if (!anchorHeld) b.angle=Math.atan2(dy,dx); if (!anchorHeld && Math.random()<dt*14) state.wake.push({x:b.x-Math.cos(b.angle)*16,y:b.y-Math.sin(b.angle)*16,life:1}); }
    const speed=160-state.cargo.length*9;
    const velocity=movement(dx,dy,flow,speed,anchorHeld);
    b.x=clamp(b.x+velocity.x*dt,18,W-18); b.y=clamp(b.y+velocity.y*dt,88,H-18);
    state.wake.forEach(p => p.life-=dt*.7); state.wake=state.wake.filter(p => p.life>0);
    state.inv=Math.max(0,state.inv-dt);
    for (const rock of rocks) if (distance(b,rock)<rock.r+11) { const lost=state.cargo.length; const a=Math.atan2(b.y-rock.y,b.x-rock.x); b.x=clamp(rock.x+Math.cos(a)*(rock.r+13),18,W-18); b.y=clamp(rock.y+Math.sin(a)*(rock.r+13),88,H-18); hit(state,rock); if (lost && !state.cargo.length) status.textContent='Cargo scattered. Gather the lights again.'; }
    state.lights.forEach((site,i)=>{ if (!state.collected[i] && distance(b,site)<25) { collect(state,i); status.textContent = state.cargo.length + ' lights aboard. Return to harbour to secure them.'; } });
    driftLights(state,null,dt);
    if (finishAtHarbour(state) && !state.end) status.textContent=state.banked+' of eight lights secured.';
    state.time=Math.max(0,state.time-dt); if (!state.time && !state.end) state.end='lost';
    updateRepairButton();
    if (state.end) { pointer=null; status.textContent=state.end==='win'?'All lights returned to harbour.':'The voyage ended. Try again.'; }
  }
  function circle(x,y,r,fill) { ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fillStyle=fill; ctx.fill(); }
  function draw() {
    ctx.fillStyle='#14383e'; ctx.fillRect(0,0,W,H);
    const flow=shelteredCurrent(state.time,state.boat), openFlow=current(state.time,state.boat.y), angle=openFlow.x < 0 ? Math.PI : 0;
    ctx.lineWidth=1; for(let row=0;row<7;row++) for(let col=0;col<6;col++) { const x=(col*170+row*37+clock*8)%1050-70, y=100+row*65; ctx.strokeStyle='rgba(156,195,180,.12)'; ctx.beginPath(); ctx.moveTo(x,y); ctx.bezierCurveTo(x+18,y-4,x+38,y+4,x+58,y); ctx.stroke(); }
    // Stream marks show the direction and strength of each lane in the water.
    for (let lane=0; lane<3; lane++) {
      const top=70+lane*(H-70)/3, mid=top+(H-70)/6;
      if (lane) { ctx.strokeStyle='rgba(180,211,191,.09)'; ctx.beginPath(); ctx.moveTo(0,top); ctx.lineTo(W,top); ctx.stroke(); }
      const laneFlow=current(state.time,mid);
      for (let col=0; col<5; col++) {
        const x=(col*205+lane*57+clock*laneFlow.x*.28+2000)%1025-60;
        ctx.save(); ctx.translate(x,mid); if(laneFlow.x<0) ctx.rotate(Math.PI);
        ctx.globalAlpha=.12+Math.abs(laneFlow.x)/48*.16;
        ctx.strokeStyle='#bad8c6'; ctx.lineWidth=1.5; ctx.beginPath(); ctx.moveTo(-22,0); ctx.lineTo(22,0); ctx.lineTo(16,-5); ctx.moveTo(22,0); ctx.lineTo(16,5); ctx.stroke(); ctx.restore();
      }
    }
    ctx.fillStyle='#102d32'; ctx.fillRect(0,0,W,70);
    ctx.fillStyle='#d8d6bf'; ctx.font='bold 12px system-ui'; ctx.fillText('SECURED / ABOARD',25,25); ctx.fillText('TIME',300,25); ctx.fillText('YOUR CURRENT',480,25); ctx.fillText('NEXT SLACK',615,25); ctx.fillText('HULL',735,25);
    ctx.fillStyle='#f3db9a'; ctx.font='bold 25px Georgia'; ctx.fillText(String(state.banked).padStart(2,'0')+' / '+String(state.cargo.length).padStart(2,'0'),25,54);
    ctx.fillStyle='#e6e7d5'; ctx.fillText(String(Math.ceil(state.time)).padStart(2,'0')+'s',300,54);
    ctx.save(); ctx.translate(505,46); ctx.rotate(angle); ctx.strokeStyle='#b9d2bd'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(-13,0); ctx.lineTo(13,0); ctx.lineTo(7,-6); ctx.moveTo(13,0); ctx.lineTo(7,6); ctx.stroke(); ctx.restore();
    ctx.fillStyle='#b9d2bd'; ctx.font='11px system-ui'; ctx.fillText(Math.abs(openFlow.x)<6?'SLACK':Math.abs(flow.x)<Math.abs(openFlow.x)*.7?'SHELTERED':Math.abs(openFlow.x)<27?'EASING':'FLOWING',535,50);
    const tide=tideClock(state.time);
    ctx.fillStyle='#e6e7d5'; ctx.font='bold 19px Georgia'; ctx.fillText(Math.ceil(tide.untilSlack)+'s',615,51);
    // A small dial makes the approach to slack legible at a glance.
    ctx.strokeStyle='rgba(185,210,189,.25)'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(693,44,13,0,Math.PI*2); ctx.stroke();
    ctx.strokeStyle='#e5bc82'; ctx.beginPath(); ctx.arc(693,44,13,-Math.PI/2,-Math.PI/2+(1-tide.untilSlack/24)*Math.PI*2); ctx.stroke();
    circle(693,31,2,'#f3db9a');
    for(let i=0;i<3;i++) { ctx.fillStyle=i<3-state.hits?'#e5bc82':'#4e6660'; ctx.fillRect(735+i*29,40,21,8); }
    // Soft tapered wakes reveal the sheltered side of each rock.
    for (const rock of rocks) {
      const f=current(state.time,rock.y).x;
      if (Math.abs(f)<3) continue;
      const direction=Math.sign(f), length=rock.r*3.4;
      ctx.save(); ctx.translate(rock.x,rock.y); ctx.scale(direction,1);
      ctx.fillStyle='rgba(179,213,190,'+(Math.abs(f)/48*.11)+')';
      ctx.beginPath(); ctx.moveTo(0,-rock.r); ctx.quadraticCurveTo(length*.48,-rock.r*.8,length,0); ctx.quadraticCurveTo(length*.48,rock.r*.8,0,rock.r); ctx.closePath(); ctx.fill();
      ctx.strokeStyle='rgba(190,221,199,'+(Math.abs(f)/48*.22)+')'; ctx.lineWidth=1;
      ctx.beginPath(); ctx.moveTo(rock.r*.8,-rock.r*.65); ctx.quadraticCurveTo(length*.55,-rock.r*.6,length,0); ctx.quadraticCurveTo(length*.55,rock.r*.6,rock.r*.8,rock.r*.65); ctx.stroke(); ctx.restore();
    }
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
    if(anchorHeld && !state.end) { ctx.strokeStyle='#f4d997'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(b.x,b.y,29+Math.sin(clock*3)*2,0,Math.PI*2); ctx.stroke(); ctx.fillStyle='#f4d997'; ctx.font='bold 11px system-ui'; ctx.textAlign='center'; ctx.fillText('ANCHORED',b.x,b.y-37); ctx.textAlign='left'; }
    if(canRepair(state)) { ctx.fillStyle='#f4d997'; ctx.font='bold 11px system-ui'; ctx.textAlign='center'; ctx.fillText('REPAIR AVAILABLE / 15s',harbour.x,harbour.y-49); ctx.textAlign='left'; }
    if(state.cargo.length && !state.end) { ctx.fillStyle='#f4d997'; ctx.font='bold 12px system-ui'; ctx.textAlign='center'; ctx.fillText('CARGO SLOWS THE BOAT  /  HARBOUR SECURES IT',W/2,95); ctx.textAlign='left'; }
    if(state.end) { ctx.fillStyle='rgba(8,27,30,.85)'; ctx.fillRect(0,70,W,H-70); ctx.textAlign='center'; ctx.fillStyle='#f5dfad'; ctx.font='bold 38px Georgia'; ctx.fillText(state.end==='win'?'The lights are home':'The voyage ended',W/2,270); ctx.fillStyle='#d0d9c8'; ctx.font='16px system-ui'; ctx.fillText(state.end==='win'?'A quiet harbour, for tonight.':state.banked+' of 8 lights secured.',W/2,305); ctx.fillText('Press restart to sail again',W/2,335); ctx.textAlign='left'; }
  }
  function frame(t) { const dt=Math.min((t-last)/1000 || 0, .05); last=t; update(dt); draw(); requestAnimationFrame(frame); }
  function point(e) { const r=canvas.getBoundingClientRect(); return {x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*H/r.height}; }
  canvas.addEventListener('pointerdown',e=>{ e.preventDefault(); canvas.focus(); pointer=point(e); canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove',e=>{ if(pointer) { e.preventDefault(); pointer=point(e); } });
  canvas.addEventListener('pointerup',()=>{pointer=null;}); canvas.addEventListener('pointercancel',()=>{pointer=null;});
  anchorButton.addEventListener('pointerdown',e=>{ e.preventDefault(); anchorButton.setPointerCapture(e.pointerId); setAnchor(true); });
  anchorButton.addEventListener('pointerup',()=>setAnchor(false));
  anchorButton.addEventListener('pointercancel',()=>setAnchor(false));
  anchorButton.addEventListener('lostpointercapture',()=>setAnchor(false));
  window.addEventListener('keydown',e=>{ if (e.key.toLowerCase()==='r' && !e.repeat) { e.preventDefault(); tryRepair(); } if (e.code === 'Space' && document.activeElement !== document.getElementById('restartTide')) { e.preventDefault(); setAnchor(true); } const k=e.key.length===1?e.key.toLowerCase():e.key; if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','w','a','s','d'].includes(k)) { e.preventDefault(); keys[k]=true; } });
  window.addEventListener('keyup',e=>{ if(e.code==='Space') setAnchor(false); const k=e.key.length===1?e.key.toLowerCase():e.key; delete keys[k]; });
  window.addEventListener('blur',()=>{Object.keys(keys).forEach(k=>delete keys[k]); pointer=null;setAnchor(false);});
  repairButton.addEventListener('click',tryRepair);
  document.getElementById('restartTide').addEventListener('click',reset);
  window.Game={selfTest:function(){
    const errors=[], s=newState();
    const held=movement(1,0,{x:48,y:0},160,true), sailing=movement(1,0,{x:48,y:0},160,false);
    if(held.x!==0 || held.y!==0 || sailing.x!==208) errors.push('Anchor must hold against steering and current');
    const damaged=newState(); damaged.hits=2; damaged.boat={x:400,y:400};
    if(repair(damaged) || damaged.hits!==2 || damaged.time!==duration) errors.push('Repair must require harbour');
    damaged.boat={x:harbour.x,y:harbour.y};
    if(!repair(damaged) || damaged.hits!==1 || damaged.time!==duration-15) errors.push('Repair must restore one hull mark for 15 seconds');
    damaged.time=15; if(repair(damaged) || damaged.hits!==1) errors.push('Repair must leave time to sail');
    damaged.time=30; damaged.end='lost'; if(repair(damaged)) errors.push('A finished voyage cannot be repaired');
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
    if (current(150,150).x <= 0 || current(150,300).x >= 0 || current(150,480).x <= 0) errors.push('Adjacent tide lanes must oppose each other');
    if (Math.abs(current(138,150).x) > .01 || current(126,150).x >= 0) errors.push('Tide must ease to slack and reverse');
    if (tideClock(150).untilSlack!==12 || tideClock(139).untilSlack!==1 || tideClock(138).untilSlack!==24 || tideClock(126).untilSlack!==12) errors.push('Tide clock must predict each slack water');
    const rock=rocks[1], downstream={x:rock.x+rock.r*1.2,y:rock.y}, upstream={x:rock.x-rock.r*1.2,y:rock.y};
    // The middle lane flows left at the start, then right after reversal.
    if (Math.abs(shelteredCurrent(150,upstream).x)>=Math.abs(current(150,upstream.y).x)*.7) errors.push('Downstream water must shelter the boat');
    if (shelteredCurrent(150,downstream).x!==current(150,downstream.y).x) errors.push('Upstream water must retain the open current');
    if (Math.abs(shelteredCurrent(126,downstream).x)>=Math.abs(current(126,downstream.y).x)*.7) errors.push('Shelter must switch sides when the tide reverses');
    const drifting=newState(); drifting.lights[0].adrift=true; drifting.lights[0].x=500; drifting.lights[0].y=120; driftLights(drifting,null,1);
    if (drifting.lights[0].x<=500) errors.push('Scattered lights must follow their local tide lane');
    return errors;
  }};
  reset(); requestAnimationFrame(frame);
})();
