import { randomUUID,timingSafeEqual } from 'node:crypto';
import type { IncomingMessage,ServerResponse } from 'node:http';
import { z } from 'zod';

const paths=['login/confirm','user/status','notifications/claim','notifications/ack'] as const;
type Path=(typeof paths)[number];
const requestSchema=z.object({path:z.enum(paths),body:z.record(z.string(),z.unknown())}).strict();
const memberSchema=z.object({telegramId:z.string().regex(/^[1-9]\d{0,15}$/),channel:z.string().regex(/^@[A-Za-z0-9_]{5,32}$/)}).strict();
const answerSchema=z.object({id:z.string().uuid(),lease:z.string().uuid(),status:z.number().int().min(200).max(599),body:z.record(z.string(),z.unknown())}).strict();
const empty=z.object({}).strict();
type Result={status:number;body:Record<string,unknown>};
type Entry={id:string;path:Path;body:Record<string,unknown>;expires:number;lease:string|null;leaseUntil:number;resolve:(r:Result)=>void;timer:ReturnType<typeof setTimeout>};
type MemberProfile={subscribed:boolean;username:string|null};
export type Membership=(telegramId:string,channel:string)=>Promise<MemberProfile>;
const unavailable=():Result=>({status:503,body:{code:'BRIDGE',message:'Сайт временно недоступен. Повторите позже.'}});
const same=(a:string,b:string)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
const send=(res:ServerResponse,status:number,body:object)=>{
 if(res.destroyed||res.writableEnded)return;
 res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
 res.end(JSON.stringify(body));
};
async function readJson(req:IncomingMessage){
 const parts:Buffer[]=[];let n=0;
 for await(const chunk of req){const b=Buffer.from(chunk);n+=b.length;if(n>128*1024)throw new Error('size');parts.push(b);}
 return JSON.parse(Buffer.concat(parts).toString('utf8')||'{}');
}
export class Bridge {
 private pending=new Map<string,Entry>();
 private waiters=new Set<()=>void>();
 private rateWindow=0;private rateCount=0;private members=0;
 constructor(private secret:string,private membership:Membership,private timeoutMs=24000){}
 private wake(){for(const end of [...this.waiters])end();}
 private finish(id:string,result:Result){
  const item=this.pending.get(id);if(!item)return;
  this.pending.delete(id);clearTimeout(item.timer);item.resolve(result);
 }
 async request(path:string,body:object={}):Promise<Result>{
  const data=requestSchema.parse({path,body});
  if(this.pending.size>=64||JSON.stringify(data.body).length>96000)return unavailable();
  return new Promise(resolve=>{
   const id=randomUUID();
   const timer=setTimeout(()=>this.finish(id,unavailable()),this.timeoutMs);
   this.pending.set(id,{id,path:data.path,body:data.body,expires:Date.now()+this.timeoutMs,lease:null,leaseUntil:0,resolve,timer});
   this.wake();
  });
 }
 private pull(){
  const now=Date.now();
  return [...this.pending.values()].filter(e=>e.expires>now&&e.leaseUntil<=now).slice(0,8).map(e=>{
   e.lease=randomUUID();e.leaseUntil=now+18000;
   return {id:e.id,lease:e.lease,path:e.path,body:e.body};
  });
 }
 private async wait(){
  if(this.waiters.size>=2)return;
  await new Promise<void>(resolve=>{
   const end=()=>{clearTimeout(timer);this.waiters.delete(end);resolve();};
   const timer=setTimeout(end,10000);
   this.waiters.add(end);
  });
 }
 async handle(req:IncomingMessage,res:ServerResponse){
  if(req.method!=='POST'||!req.url||!['/bridge/probe','/bridge/pull','/bridge/result','/bridge/membership'].includes(req.url)){send(res,404,{code:'NOT_FOUND'});return;}
  if(!same(String(req.headers['x-stun-bridge-secret']??''),this.secret)){send(res,403,{code:'FORBIDDEN'});return;}
  const minute=Math.floor(Date.now()/60000);if(minute!==this.rateWindow){this.rateWindow=minute;this.rateCount=0;}
  if(++this.rateCount>1000){send(res,429,{code:'RATE'});return;}
  try {
   const data=await readJson(req);
   if(req.url==='/bridge/probe'){empty.parse(data);send(res,200,{ok:true});return;}
   if(req.url==='/bridge/pull'){
    empty.parse(data);
    let requests=this.pull();
    if(!requests.length){await this.wait();requests=this.pull();}
    send(res,200,{requests});return;
   }
   if(req.url==='/bridge/result'){
    const a=answerSchema.parse(data),entry=this.pending.get(a.id);
    if(!entry||entry.lease!==a.lease||entry.expires<=Date.now()){send(res,409,{code:'LEASE'});return;}
    this.finish(a.id,{status:a.status,body:a.body});send(res,200,{ok:true});return;
   }
   const a=memberSchema.parse(data);
   if(this.members>=12){send(res,429,{code:'RATE'});return;}
   this.members++;
   try{send(res,200,await this.membership(a.telegramId,a.channel));}catch{send(res,503,{code:'TELEGRAM'});}finally{this.members--;}
  }catch{send(res,400,{code:'REQUEST'});}
 }
 close(){for(const id of this.pending.keys())this.finish(id,unavailable());this.wake();}
}
