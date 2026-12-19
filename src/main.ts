import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { GrammyError } from 'grammy';
import type { Update } from 'grammy/types';
import { bot } from './bot.js';
import { env } from './config.js';
import { call,bridge } from './internal.js';
const eq=(a:string,b:string)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
let ready=false;
const server=createServer(async(req,res)=>{
 if(req.url?.startsWith('/bridge/')){await bridge.handle(req,res);return;}
 if(req.method==='GET'&&req.url==='/healthz'){res.writeHead(ready?200:503).end();return;}
 if(req.method!=='POST'||req.url!==env.WEBHOOK_PATH){res.writeHead(404).end();return;}
 if(!eq(String(req.headers['x-telegram-bot-api-secret-token']??''),env.WEBHOOK_SECRET)){res.writeHead(403).end();return;}
 if(!ready){res.writeHead(503).end();return;}
 try{
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of req){const b=Buffer.from(chunk);size+=b.length;if(size>256*1024){res.writeHead(413).end();return;}chunks.push(b);}
  const data=JSON.parse(Buffer.concat(chunks).toString('utf8')) as Update;
  if(!Number.isInteger(data.update_id)){res.writeHead(400).end();return;}
  await bot.handleUpdate(data);res.writeHead(200).end();
 }catch{console.error('Webhook processing failed');res.writeHead(500).end();}
});
server.requestTimeout=30000;
server.headersTimeout=10000;
await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(env.BOT_PORT,'0.0.0.0',()=>resolve());});
while(!ready){
 try{
  await bot.init();
  await bot.api.setMyCommands([{command:'start',description:'Вход и подписка'},{command:'status',description:'Статус подписки'},{command:'applications',description:'Мои заявки'},{command:'site',description:'Открыть сайт'}]);
  await bot.api.setWebhook(env.WEBHOOK_URL,{secret_token:env.WEBHOOK_SECRET,allowed_updates:['message','callback_query']});
  ready=true;
 }catch{console.error('Telegram configuration unavailable; retry in 10 seconds');await new Promise(r=>setTimeout(r,10000));}
}
console.log('Stun bot started (Bothost webhook v2: '+env.WEBHOOK_PATH+')');
type Notice={id:string;claim:string;telegram_id:string;message:string};
let running=false;
async function deliver(){
 if(running)return;running=true;
 try{
  const data=await call<{notifications:Notice[]}>('notifications/claim');
  for(const n of data.notifications){
   let result:'delivered'|'retry'|'permanent'='delivered';
   try{await bot.api.sendMessage(Number(n.telegram_id),n.message);}catch(e){result=e instanceof GrammyError&&[400,403].includes(e.error_code)?'permanent':'retry';}
   try{await call('notifications/ack',{id:n.id,claim:n.claim,result});}catch{console.error('Notification acknowledgement failed');}
  }
 }catch{console.error('Notification queue unavailable');}finally{running=false;}
}
void deliver();
const timer=setInterval(()=>void deliver(),10000);
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{clearInterval(timer);bridge.close();server.close(()=>process.exit(0));});
