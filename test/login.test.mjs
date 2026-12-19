import test from 'node:test';
import assert from 'node:assert/strict';
Object.assign(process.env,{BOT_TOKEN:'123456:example',PUBLIC_ORIGIN:'https://stun.example.test',WEBHOOK_URL:'https://bot.example.test/webhook',WEBHOOK_SECRET:'a'.repeat(64),BRIDGE_SECRET:'b'.repeat(64),PORT:'3001'});
const {bot}=await import('../dist/bot.js');
const {bridge}=await import('../dist/internal.js');
const token='t'.repeat(43), from={id:123,is_bot:false,first_name:'Tester',username:'tester'},chat={id:123,type:'private',first_name:'Tester'};
bot.botInfo={id:456,is_bot:true,first_name:'STUN',username:'example_bot'};
let subscribed=true, confirmReject=false, updates=0, confirmCalls=[], sent=[];
bridge.request=async(path,body)=>{
 if(path==='user/status')return {status:200,body:{channel:'@Reaper_DLC',subscribed,applications:[]}};
 if(path==='login/confirm'){
  confirmCalls.push(body);
  return confirmReject?{status:403,body:{code:'SUBSCRIPTION',message:'Подпишитесь на канал'}}:{status:200,body:{ok:true}};
 }
 throw Error('Unexpected '+path);
};
bot.api.config.use(async(_prev,method,payload)=>{
 if(method==='sendMessage'||method==='editMessageText'){
  sent.push({...payload,method});
  return {ok:true,result:{message_id:sent.length,date:1,chat,text:payload.text}};
 }
 if(method==='answerCallbackQuery')return {ok:true,result:true};
 throw Error('Unexpected Telegram method '+method);
});
async function command(text){
 const cmd=text.split(' ')[0];
 await bot.handleUpdate({update_id:++updates,message:{message_id:updates,date:1,chat,from,text,entities:[{type:'bot_command',offset:0,length:cmd.length}]}});
 return sent.at(-1);
}
async function callback(data){
 await bot.handleUpdate({update_id:++updates,callback_query:{id:String(updates),from,chat_instance:'test',data,message:{message_id:updates,date:1,chat,text:'message'}}});
 return sent.at(-1);
}
const buttons=m=>m.reply_markup.inline_keyboard.flat();
function quiet(m){
 assert.ok(!/подписк|подписан/i.test(m.text),m.text);
 assert.ok(buttons(m).every(b=>!/подписк|подписать/i.test(b.text)));
 assert.ok(buttons(m).some(b=>b.text==='Перейти на сайт'));
}
test('subscribed users see only login, normal site and application actions',async()=>{
 subscribed=true;
 quiet(await command('/start'));
 const start=await command('/start '+token);quiet(start);
 assert.equal(buttons(start).find(b=>b.text==='Подтвердить вход').callback_data,'login:'+token);
 const done=await callback('login:'+token);quiet(done);
 assert.equal(confirmCalls.at(-1).token,token);
 assert.equal(confirmCalls.at(-1).telegramId,'123');
 assert.ok(done.text.includes('Вход подтверждён'));
 quiet(await command('/status'));
 quiet(await command('/applications'));
});
test('unsubscribed user receives exact warning and token-preserving retry',async()=>{
 subscribed=false;
 const first=await command('/start '+token);
 assert.equal(first.text,'Вы не подписаны на канал проекта.');
 assert.ok(buttons(first).some(b=>b.text==='Подписаться'&&b.url==='https://t.me/Reaper_DLC'));
 assert.ok(buttons(first).some(b=>b.text==='Проверить подписку'&&b.callback_data==='sub:'+token));
 assert.ok(!buttons(first).some(b=>b.text==='Подтвердить вход'));
 const still=await callback('sub:'+token);assert.equal(still.text,first.text);
 subscribed=true;
 const now=await callback('sub:'+token);quiet(now);
 assert.equal(now.method,'editMessageText');
 assert.equal(buttons(now).find(b=>b.text==='Подтвердить вход').callback_data,'login:'+token);
});
test('server subscription rejection keeps the same login token for retry',async()=>{
 subscribed=false;confirmReject=true;
 const m=await callback('login:'+token);
 assert.equal(m.text,'Вы не подписаны на канал проекта.');
 assert.ok(buttons(m).find(b=>b.text==='Проверить подписку').callback_data==='sub:'+token);
 confirmReject=false;subscribed=true;
});
