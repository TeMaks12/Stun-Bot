import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { Bridge } from '../dist/bridge.js';
const secret='a'.repeat(64);
test('bridge authorization, leasing and forwarding',async()=>{
 const gateway=new Bridge(secret,async(id,channel)=>({subscribed:id==='123'&&channel==='@Reaper_DLC',username:'example'}),2000);
 const server=createServer((req,res)=>gateway.handle(req,res));
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port;
 const call=async(path,body={},auth=secret)=>{
  const response=await fetch(base+'/bridge/'+path,{method:'POST',headers:{'content-type':'application/json','x-stun-bridge-secret':auth},body:JSON.stringify(body)});
  return [response.status,await response.json()];
 };
 try{
  assert.equal((await call('probe',{},'wrong'))[0],403);
  assert.deepEqual(await call('probe'),[200,{ok:true}]);
  assert.equal((await call('membership',{telegramId:'bad',channel:'@Reaper_DLC'}))[0],400);
  assert.deepEqual(await call('membership',{telegramId:'123',channel:'@Reaper_DLC'}),[200,{subscribed:true,username:'example'}]);
  await assert.rejects(gateway.request('admin/forbidden'));
  const pending=gateway.request('user/status',{telegramId:'123'});
  const [status,batch]=await call('pull');
  assert.equal(status,200);assert.equal(batch.requests.length,1);
  const item=batch.requests[0];
  assert.equal(item.path,'user/status');assert.deepEqual(item.body,{telegramId:'123'});
  assert.equal((await call('result',{id:item.id,lease:randomUUID(),status:200,body:{}}))[0],409);
  assert.equal((await call('result',{id:item.id,lease:item.lease,status:200,body:{subscribed:true}}))[0],200);
  assert.deepEqual(await pending,{status:200,body:{subscribed:true}});
  assert.equal((await call('result',{id:item.id,lease:item.lease,status:200,body:{}}))[0],409);
 }finally{gateway.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test('unavailable bridge fails closed',async()=>{
 const gateway=new Bridge(secret,async()=>({subscribed:false,username:null}),20);
 assert.equal((await gateway.request('user/status',{telegramId:'123'})).status,503);
 gateway.close();
});
