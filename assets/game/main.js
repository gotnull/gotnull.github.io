(function () {
  'use strict';
  const canvas = document.getElementById('relayCanvas'), screen = canvas.getContext('2d');
  const layer = document.createElement('canvas'); layer.width=900; layer.height=620;
  let ctx=layer.getContext('2d'), painted='';
  const resetButton = document.getElementById('resetRelay'), nextButton = document.getElementById('nextRelay'), status = document.getElementById('relayStatus');
  const N=5, SIZE=91, X=223, Y=94, DX=[0,1,0,-1], DY=[-1,0,1,0];
  // Every route is a simple path from the west edge to the east edge.
  const routes = [
    [[0,2],[1,2],[1,1],[2,1],[3,1],[3,2],[3,3],[4,3]],
    [[0,1],[1,1],[1,2],[0,2],[0,3],[1,3],[2,3],[2,2],[3,2],[3,1],[4,1]],
    [[0,3],[1,3],[1,2],[1,1],[2,1],[2,2],[2,3],[3,3],[3,2],[3,1],[4,1]],
    [[0,1],[1,1],[1,2],[2,2],[2,3],[3,3],[3,2],[3,1],[4,1]],
    [[0,3],[1,3],[1,2],[0,2],[0,1],[1,1],[2,1],[2,2],[3,2],[3,3],[4,3]],
    [[0,2],[1,2],[1,3],[2,3],[2,2],[2,1],[1,1],[1,0],[2,0],[3,0],[3,1],[3,2],[4,2]]
  ];
  const checkpoints = [[[1,1],[3,3]], [[0,3],[3,2]], [[1,1],[3,3]], [[1,2],[3,3]], [[0,1],[3,2]], [[2,3],[3,1]]];
  // Each pair is geared: turning one tile turns its partner backwards.
  const pairs = [
    [[[1,1],[3,3]]], [[[0,3],[3,2]]], [[[1,1],[3,3]]],
    [[[1,2],[3,3]], [[1,1],[3,2]]],
    [[[0,1],[3,2]], [[1,3],[2,1]]],
    [[[2,3],[3,1]], [[1,1],[3,0]]]
  ];
  let board, level=0, selected={x:0,y:2}, hint=null, clock=0, last=0, turnAmount=1;
  const directionButton=document.getElementById('directionRelay');
  function setDirection(amount) { turnAmount=amount; directionButton.textContent=amount===1?'Turn: clockwise':'Turn: anticlockwise'; directionButton.setAttribute('aria-pressed',String(amount===3)); }
  const opposite=d=>(d+2)%4;
  function direction(a,b) { return DX.findIndex((v,i)=>a[0]+v===b[0] && a[1]+DY[i]===b[1]); }
  function rotate(mask, amount) { for(let i=0;i<amount;i++) mask=((mask<<1)&15)|(mask>>3); return mask; }
  function makeBoard(index) {
    const route=routes[index], cells=Array.from({length:N*N},(_,i)=>rotate(i%3===0?5:3,(i*7+index)%4)), solution=cells.slice();
    route.forEach((p,i)=>{
      const incoming=i===0?3:direction(p,route[i-1]);
      const outgoing=i===route.length-1?1:direction(p,route[i+1]);
      const mask=(1<<incoming)|(1<<outgoing), pos=p[1]*N+p[0];
      solution[pos]=mask; cells[pos]=rotate(mask,(i*3+index+1)%4);
    });
    const gears=pairs[index].map(pair=>pair.map(([x,y])=>y*N+x));
    // Scramble each gear as one operation, so its solution is reachable.
    gears.forEach((pair,g)=>{
      const offset=(index+g)%2+1;
      cells[pair[0]]=rotate(solution[pair[0]],offset);
      cells[pair[1]]=rotate(solution[pair[1]],4-offset);
    });
    return {cells,solution,gears,start:route[0][1],end:route[route.length-1][1],checkpoints:checkpoints[index],moves:0,won:false,history:[]};
  }
  function trace(b) {
    let x=0,y=b.start,entry=3; const visited=new Set(), path=[]; let fault=null;
    while(x>=0&&x<N&&y>=0&&y<N) {
      const id=y*N+x, key=id+':'+entry, mask=b.cells[id];
      if(visited.has(key)) { fault={x,y,entry,kind:'loop'}; break; }
      if(!(mask&(1<<entry))) { fault={x,y,entry,kind:'gap'}; break; }
      visited.add(key);
      const exit=[0,1,2,3].find(d=>d!==entry && (mask&(1<<d)));
      if(exit===undefined) break;
      path.push({x,y,entry,exit}); x+=DX[exit]; y+=DY[exit]; entry=opposite(exit);
    }
    let reached=0, wrongOrder=false;
    for(const p of path) {
      const checkpoint=b.checkpoints.findIndex(([cx,cy])=>p.x===cx&&p.y===cy);
      if(checkpoint<0) continue;
      if(checkpoint===reached) reached++;
      else if(checkpoint>reached) wrongOrder=true;
    }
    const receiver=x===N&&y===b.end&&entry===3;
    if(!fault && !receiver) fault={x,y,entry,kind:'edge'};
    return {path,reached,wrongOrder,receiver,fault,win:receiver&&!wrongOrder&&reached===b.checkpoints.length};
  }
  function start() { hint=null; board=makeBoard(level); selected={x:0,y:board.start}; nextButton.disabled=true; nextButton.textContent=level===routes.length-1?'Start again':'Next board'; status.textContent='Board '+(level+1)+'. Route the signal through checkpoints 1 then 2 to the receiver.'; }
  function applyTurn(b, i, amount) {
    b.cells[i]=rotate(b.cells[i],amount);
    const pair=b.gears.find(p=>p.includes(i));
    const partner=pair?(pair[0]===i?pair[1]:pair[0]):-1;
    if(partner>=0) b.cells[partner]=rotate(b.cells[partner],4-amount);
  }
  function turn(x,y) {
    if(board.won) return;
    hint=null; const i=y*N+x; applyTurn(board,i,turnAmount); board.history.push({i,amount:turnAmount}); board.moves++;
    const result=trace(board);
    if(!result.win) status.textContent=diagnosis(result)+'. Checkpoints '+result.reached+' of 2 reached.';
    if(result.win) { board.won=true; nextButton.disabled=false; status.textContent='Connection made in '+board.moves+' turns. '+(level===routes.length-1?'All stations connected.':'Select next board.'); }
  }
  function diagnosis(result) {
    if(result.wrongOrder) return 'Checkpoint 2 reached before 1';
    if(result.receiver) return 'Receiver reached before both checkpoints';
    if(result.fault && result.fault.kind==='loop') return 'Signal caught in a loop';
    if(result.fault && result.fault.kind==='edge') return 'Signal leaves the board';
    return 'Signal stops at a gap';
  }
  function line(x1,y1,x2,y2) { ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke(); }
  function drawBoard() {
    ctx.fillStyle='#171d20';ctx.fillRect(0,0,900,620);
    // Fine drafting marks give the board the feel of an instrument panel.
    ctx.strokeStyle='rgba(221,226,202,.035)';ctx.lineWidth=1;
    for(let x=18;x<900;x+=24) line(x,0,x,620);
    for(let y=14;y<620;y+=24) line(0,y,900,y);
    ctx.fillStyle='#aeb9a9';ctx.font='700 12px system-ui';ctx.fillText('SIGNAL ROUTING',34,45);
    ctx.fillStyle='#e9dfc4';ctx.font='28px Georgia';ctx.fillText('Station 0'+(level+1),34,78);
    ctx.fillStyle='#85968a';ctx.font='11px system-ui';ctx.fillText('TURNS',751,44);ctx.fillStyle='#e9dfc4';ctx.font='28px Georgia';ctx.fillText(String(board.moves).padStart(2,'0'),751,77);
    ctx.fillStyle='#222c2a';ctx.fillRect(X-10,Y-10,SIZE*N+20,SIZE*N+20);
    const result=trace(board), active=new Map(result.path.map(p=>[p.y*N+p.x,p]));
    for(let y=0;y<N;y++) for(let x=0;x<N;x++) {
      const i=y*N+x, px=X+x*SIZE,py=Y+y*SIZE,cx=px+SIZE/2,cy=py+SIZE/2, mask=board.cells[i];
      ctx.fillStyle=(x+y)%2?'#35433e':'#3a4942';ctx.fillRect(px+2,py+2,SIZE-4,SIZE-4);
      ctx.strokeStyle='rgba(228,226,197,.10)';ctx.lineWidth=1;ctx.strokeRect(px+5,py+5,SIZE-10,SIZE-10);
      if(selected.x===x&&selected.y===y){ctx.strokeStyle=hint===i?'#fff1b3':'#e6d6a9';ctx.lineWidth=hint===i?4:2;ctx.strokeRect(px+7,py+7,SIZE-14,SIZE-14);}
      if(hint===i){ctx.fillStyle='#fff1b3';ctx.font='700 10px system-ui';ctx.textAlign='right';ctx.fillText('TURN',px+SIZE-12,py+SIZE-12);ctx.textAlign='left';}
      ctx.lineCap='round';ctx.lineWidth=12;ctx.strokeStyle='#202d2b';
      for(let d=0;d<4;d++) if(mask&(1<<d)) line(cx,cy,cx+DX[d]*SIZE*.46,cy+DY[d]*SIZE*.46);
      ctx.lineWidth=3;ctx.strokeStyle='#7e9383';
      for(let d=0;d<4;d++) if(mask&(1<<d)) line(cx,cy,cx+DX[d]*SIZE*.46,cy+DY[d]*SIZE*.46);
      if(active.has(i)) {
        const p=active.get(i);ctx.strokeStyle='#f4c777';ctx.lineWidth=5;
        line(cx+DX[p.entry]*SIZE*.46,cy+DY[p.entry]*SIZE*.46,cx,cy);line(cx,cy,cx+DX[p.exit]*SIZE*.46,cy+DY[p.exit]*SIZE*.46);
      }
      ctx.fillStyle=active.has(i)?'#fff0c0':'#a9b8a4';ctx.beginPath();ctx.arc(cx,cy,3,0,Math.PI*2);ctx.fill();
      const gear=board.gears.findIndex(p=>p.includes(i));
      if(gear>=0) {
        ctx.fillStyle='#d69b83';ctx.font='700 11px system-ui';ctx.textAlign='left';ctx.fillText('LINK '+String.fromCharCode(65+gear),px+12,py+20);
        ctx.strokeStyle='#d69b83';ctx.lineWidth=1.5;ctx.strokeRect(px+10,py+9,SIZE-20,SIZE-18);
      }
      const checkpoint=board.checkpoints.findIndex(p=>p[0]===x&&p[1]===y);
      if(checkpoint>=0) {
        ctx.save();ctx.translate(cx,cy);ctx.rotate(Math.PI/4);ctx.fillStyle=active.has(i)?'#f8d58c':'#35433e';ctx.strokeStyle='#f2c975';ctx.lineWidth=3;ctx.fillRect(-12,-12,24,24);ctx.strokeRect(-12,-12,24,24);ctx.rotate(-Math.PI/4);ctx.fillStyle=active.has(i)?'#27312f':'#f8d58c';ctx.font='700 14px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(checkpoint+1),0,1);ctx.restore();
      }
    }
    // Mark the exact boundary where the signal stopped, including the source.
    if(result.fault && result.fault.kind!=='loop') {
      const f=result.fault, fx=X+(f.x+.5)*SIZE+DX[f.entry]*SIZE*.5, fy=Y+(f.y+.5)*SIZE+DY[f.entry]*SIZE*.5;
      ctx.save();ctx.translate(fx,fy);ctx.fillStyle='#e99578';ctx.beginPath();ctx.arc(0,0,10,0,Math.PI*2);ctx.fill();
      ctx.strokeStyle='#27312f';ctx.lineWidth=2.5;line(-3,-3,3,3);line(-3,3,3,-3);ctx.restore();
    }
    const sy=Y+(board.start+.5)*SIZE, ey=Y+(board.end+.5)*SIZE;
    ctx.strokeStyle='#e9b967';ctx.lineWidth=4;line(X-41,sy,X,sy);
    ctx.fillStyle='#e9b967';ctx.beginPath();ctx.arc(X-46,sy,7,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle=board.won?'#f8d58c':'#8d9b88';ctx.lineWidth=4;line(X+SIZE*N,ey,X+SIZE*N+37,ey);
    ctx.beginPath();ctx.arc(X+SIZE*N+47,ey,10,0,Math.PI*2);ctx.stroke();if(board.won){ctx.fillStyle='#f8d58c';ctx.fill();}
    ctx.fillStyle='#9dac9d';ctx.font='700 10px system-ui';ctx.textAlign='center';ctx.fillText('SOURCE',X-46,sy+32);ctx.fillText('RECEIVER',X+SIZE*N+48,ey+34);ctx.textAlign='left';
    ctx.fillStyle=board.won?'#f1d39b':'#9dac9d';ctx.font='700 12px system-ui';ctx.textAlign='center';ctx.fillText(board.won?(level===routes.length-1?'ALL STATIONS CONNECTED':'CONNECTION MADE  /  SELECT NEXT BOARD'):diagnosis(result).toUpperCase()+'  /  CHECKPOINTS '+result.reached+' OF 2',450,590);ctx.textAlign='left';
  }
  function sourcePulse(time) { return X-46+(time*32)%46; }
  function draw() {
    const key=[level,board.cells.join(','),board.moves,board.won,selected.x,selected.y,hint].join('|');
    if(key!==painted) { ctx=layer.getContext('2d'); drawBoard(); painted=key; }
    ctx=screen; ctx.drawImage(layer,0,0);
    const sy=Y+(board.start+.5)*SIZE;
    ctx.fillStyle='#e9b967';ctx.beginPath();ctx.arc(X-46,sy,7+Math.sin(clock*3)*1.5,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#fff7d4';ctx.beginPath();ctx.arc(sourcePulse(clock),sy,4,0,Math.PI*2);ctx.fill();
    const result=trace(board);
    // A pulse runs continuously along the currently connected track.
    if(result.path.length) {
      const p=result.path[Math.floor(clock*2)%result.path.length], t=(clock*2)%1, cx=X+(p.x+.5)*SIZE,cy=Y+(p.y+.5)*SIZE;
      const dx=t<.5?DX[p.entry]*(.5-t)*SIZE:DX[p.exit]*(t-.5)*SIZE,dy=t<.5?DY[p.entry]*(.5-t)*SIZE:DY[p.exit]*(t-.5)*SIZE;
      ctx.fillStyle='#fff7d4';ctx.beginPath();ctx.arc(cx+dx,cy+dy,4,0,Math.PI*2);ctx.fill();
    }
  }
  function frame(t){const dt=Math.min((t-last)/1000||0,.05);last=t;clock+=dt;draw();requestAnimationFrame(frame);}
  canvas.addEventListener('pointerdown',e=>{e.preventDefault();canvas.focus();const r=canvas.getBoundingClientRect(),x=Math.floor(((e.clientX-r.left)*900/r.width-X)/SIZE),y=Math.floor(((e.clientY-r.top)*620/r.height-Y)/SIZE);if(x>=0&&x<N&&y>=0&&y<N){selected={x,y};turn(x,y);}});
  window.addEventListener('keydown',e=>{const k=e.key;if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' ','Enter','w','a','s','d','W','A','S','D','r','R'].includes(k)){if(e.target.tagName==='BUTTON'&&(k===' '||k==='Enter')) return;e.preventDefault();if(e.repeat&&(k===' '||k==='Enter'))return;if(k.toLowerCase()==='r'){if(!e.repeat)setDirection(turnAmount===1?3:1);}else if(k===' '||k==='Enter')turn(selected.x,selected.y);else {const d={ArrowUp:0,w:0,ArrowRight:1,d:1,ArrowDown:2,s:2,ArrowLeft:3,a:3}[k.length===1?k.toLowerCase():k];selected.x=Math.max(0,Math.min(4,selected.x+DX[d]));selected.y=Math.max(0,Math.min(4,selected.y+DY[d]));}}});
  // Find a short turn that restores one cell or a linked pair to the
  // authored solution. Both ends of a pair must agree before suggesting it.
  function findHint(b) {
    for(const pair of b.gears) {
      if(pair.every(i=>b.cells[i]===b.solution[i])) continue;
      for(const i of pair) for(const turns of [1,3,2]) {
        const other=pair[0]===i?pair[1]:pair[0];
        if(rotate(b.cells[i],turns)===b.solution[i] && rotate(b.cells[other],4-turns)===b.solution[other]) return {i,turns};
      }
    }
    for(let i=0;i<N*N;i++) {
      if(b.gears.some(pair=>pair.includes(i)) || b.cells[i]===b.solution[i]) continue;
      for(const turns of [1,3,2]) if(rotate(b.cells[i],turns)===b.solution[i]) return {i,turns};
    }
    return null;
  }
  document.getElementById('hintRelay').addEventListener('click',()=>{
    if(board.won) return;
    const suggestion=findHint(board);
    if(!suggestion) return;
    hint=suggestion.i; selected={x:hint%N,y:Math.floor(hint/N)};
    const amount=suggestion.turns===3?3:1, count=suggestion.turns===2?2:1;
    setDirection(amount);
    status.textContent='Hint: turn the highlighted tile '+(amount===1?'clockwise':'anticlockwise')+' '+count+' '+(count===1?'time':'times')+'.';
  });
  document.getElementById('undoRelay').addEventListener('click',()=>{
    if(!board.history.length) return;
    hint=null; const move=board.history.pop(); applyTurn(board,move.i,4-move.amount);board.moves--;board.won=false;nextButton.disabled=true;
    status.textContent='Move undone.';
  });
  directionButton.addEventListener('click',()=>setDirection(turnAmount===1?3:1));
  resetButton.addEventListener('click',start);nextButton.addEventListener('click',()=>{if(board.won){level=(level+1)%routes.length;start();}});
  window.Game={selfTest(){const errors=[];if(sourcePulse(0)===sourcePulse(.7))errors.push('Source pulse does not move');for(let i=0;i<routes.length;i++){const b=makeBoard(i);if(trace(b).win)errors.push('Board '+(i+1)+' starts solved');b.cells=b.solution.slice();if(!trace(b).win)errors.push('Board '+(i+1)+' has no solution');if(trace(b).reached!==2)errors.push('Board '+(i+1)+' misses a checkpoint');b.checkpoints.reverse();if(trace(b).win||!trace(b).wrongOrder)errors.push('Board '+(i+1)+' accepts checkpoints in reverse order');b.checkpoints.reverse();const checkpoint=b.checkpoints[0];b.checkpoints=[[checkpoint[0],checkpoint[1]],[-1,-1]];if(trace(b).win)errors.push('Board '+(i+1)+' wins without all checkpoints');const original=b.cells[0];if(rotate(original,4)!==original)errors.push('Rotation does not return to start');const reachable=makeBoard(i);reachable.gears.forEach((pair,g)=>applyTurn(reachable,pair[0],4-((i+g)%2+1)));for(let j=0;j<N*N;j++){if(reachable.gears.some(pair=>pair.includes(j)))continue;for(let n=0;n<4&&reachable.cells[j]!==reachable.solution[j];n++)applyTurn(reachable,j,1);}if(!trace(reachable).win)errors.push('Board '+(i+1)+' cannot be solved with linked turns');const paired=makeBoard(i), before=paired.cells.slice();paired.gears.forEach(pair=>{applyTurn(paired,pair[0],1);if(paired.cells[pair[1]]!==rotate(before[pair[1]],3))errors.push('Linked tile did not turn backwards');applyTurn(paired,pair[0],3);});if(paired.cells.some((v,j)=>v!==before[j]))errors.push('Linked turn cannot be undone');const ids=paired.gears.flat();if(new Set(ids).size!==ids.length)errors.push('A tile belongs to multiple links');}for(let i=0;i<routes.length;i++){const guided=makeBoard(i);let steps=0;while(!trace(guided).win && steps<100){const h=findHint(guided);if(!h)break;for(let j=0;j<h.turns;j++)applyTurn(guided,h.i,1);steps++;}if(!trace(guided).win)errors.push('Hints do not solve board '+(i+1));}const reverse=makeBoard(0), original=reverse.cells.slice(); applyTurn(reverse,reverse.gears[0][0],3); applyTurn(reverse,reverse.gears[0][0],1); if(reverse.cells.some((v,i)=>v!==original[i]))errors.push('Anticlockwise linked turn cannot be undone'); const b=makeBoard(0);b.cells=b.solution.slice();b.cells[b.start*N]=0;if(trace(b).win)errors.push('Broken source still connects');const broken=trace(b);if(!broken.fault||broken.fault.kind!=='gap'||broken.fault.x!==0||broken.fault.y!==b.start)errors.push('Broken source is not diagnosed at its entry');const solved=makeBoard(0);solved.cells=solved.solution.slice();if(trace(solved).fault)errors.push('Solved board reports a fault');return errors;}};
  start();requestAnimationFrame(frame);
})();
