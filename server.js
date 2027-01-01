import express from 'express';
import {createServer} from 'node:http';
import {Server} from 'socket.io';
import {randomBytes} from 'node:crypto';
const app=express(), server=createServer(app), io=new Server(server);
app.use(express.static('public')); app.use('/three',express.static('node_modules/three/build'));
app.get('/healthz',(_,r)=>r.send('ok'));
const rooms=new Map(), walls=[[-9,0,3,12],[9,0,3,12],[0,-10,12,3],[0,10,12,3],[-15,-15,5,5],[15,15,5,5],[-15,15,5,5],[15,-15,5,5]];
const guns={AR:[30,25,110,65],SMG:[32,18,75,40],SNIPER:[5,100,900,100],PISTOL:[12,35,300,50]};
function blocked(x,z){return Math.abs(x)>23||Math.abs(z)>23||walls.some(([a,b,w,d])=>Math.abs(x-a)<w/2+.45&&Math.abs(z-b)<d/2+.45)}
function spawn(p){let x,z;do{x=Math.random()*42-21;z=Math.random()*42-21}while(blocked(x,z));Object.assign(p,{x,z,y:1.65,vy:0,hp:100,ammo:guns[p.gun][0],reload:0,dead:0})}
function raybox(x,z,dx,dz,a,b,w,d){let lo=0,hi=120;for(const [o,v,c,s] of [[x,dx,a,w],[z,dz,b,d]]){if(Math.abs(v)<1e-8){if(Math.abs(o-c)>s/2)return Infinity;continue}let t=(c-s/2-o)/v,u=(c+s/2-o)/v;lo=Math.max(lo,Math.min(t,u));hi=Math.min(hi,Math.max(t,u));if(hi<lo)return Infinity}return lo}
io.on('connection',s=>{
let room,p;
function leave(){if(room){room.players.delete(s.id);s.leave(room.code);if(!room.players.size)rooms.delete(room.code)}room=null;p=null}
s.on('join',(d,ack)=>{if(typeof ack!=='function'||!d||typeof d!=='object')return;let code=String(d.code||'').toUpperCase().trim(), target=rooms.get(code);if(code&&!target)return ack({error:'Room not found'});if(target?.players.size>=16)return ack({error:'Room full'});leave();if(!target){do{code=randomBytes(3).toString('hex').toUpperCase()}while(rooms.has(code));target={code,mode:d.mode==='TDM'?'TDM':'FFA',players:new Map()};rooms.set(code,target)}else rooms.set(code,target);room=target;p={id:s.id,name:String(d.name||'Operator').slice(0,20),gun:'AR',yaw:0,pitch:0,kills:0,deaths:0,team:room.players.size%2,input:{},last:0};spawn(p);room.players.set(s.id,p);s.join(code);ack({code,id:s.id,walls,mode:room.mode})});
s.on('input',d=>{if(!p||!d||typeof d!=='object')return;p.input={f:Math.max(-1,Math.min(1,Number(d.f)||0)),r:Math.max(-1,Math.min(1,Number(d.r)||0)),sprint:!!d.sprint,crouch:!!d.crouch,jump:!!d.jump};if(Number.isFinite(d.yaw))p.yaw=d.yaw%(Math.PI*2);if(Number.isFinite(d.pitch))p.pitch=Math.max(-1.5,Math.min(1.5,d.pitch))});
s.on('gun',g=>{if(p&&Object.hasOwn(guns,g)&&!p.dead){p.gun=g;p.ammo=guns[g][0];p.reload=0;p.last=Date.now()+400}});
s.on('reload',()=>{if(p&&!p.dead&&!p.reload)p.reload=Date.now()+1400});
s.on('fire',()=>{if(!p||p.dead||p.reload||!p.ammo)return;const now=Date.now(),[cap,damage,delay,range]=guns[p.gun];if(now-p.last<delay)return;p.last=now;p.ammo--;const dx=-Math.sin(p.yaw),dz=-Math.cos(p.yaw);let nearest=Math.min(range,...walls.map(w=>raybox(p.x,p.z,dx,dz,...w))),victim;for(const q of room.players.values()){if(q===p||q.dead||(room.mode==='TDM'&&q.team===p.team))continue;const t=(q.x-p.x)*dx+(q.z-p.z)*dz;if(t<=0||t>=nearest)continue;const side=Math.hypot(q.x-p.x-t*dx,q.z-p.z-t*dz),height=p.y+Math.tan(p.pitch)*t;if(side<.55&&height>q.y-1.5&&height<q.y+.25){nearest=t;victim=q}}if(victim){victim.hp-=damage;s.emit('hit');if(victim.hp<=0){victim.hp=0;victim.dead=now+2500;victim.deaths++;p.kills++;io.to(room.code).emit('kill',{killer:p.name,victim:victim.name,gun:p.gun})}}});
s.on('disconnect',leave)
});
setInterval(()=>{const now=Date.now();for(const room of rooms.values()){for(const p of room.players.values()){if(p.dead){if(now>=p.dead)spawn(p);continue}if(p.reload&&now>=p.reload){p.ammo=guns[p.gun][0];p.reload=0}const i=p.input, len=Math.max(1,Math.hypot(i.f||0,i.r||0)),speed=(i.crouch?2.6:i.sprint?8:5)/20, f=(i.f||0)/len*speed,r=(i.r||0)/len*speed;const x=p.x-Math.sin(p.yaw)*f+Math.cos(p.yaw)*r,z=p.z-Math.cos(p.yaw)*f-Math.sin(p.yaw)*r;if(!blocked(x,p.z))p.x=x;if(!blocked(p.x,z))p.z=z;const base=i.crouch?1.1:1.65;if(i.jump&&p.y<=base+.01)p.vy=5;p.vy-=.49;p.y=Math.max(base,p.y+p.vy/20);if(p.y===base)p.vy=0}io.to(room.code).emit('state',[...room.players.values()].map(({input,last,vy,...p})=>p))}},50);
server.listen(process.env.PORT||3000,'0.0.0.0');
