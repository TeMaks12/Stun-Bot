import { Bot,InlineKeyboard,type Context } from 'grammy';
import { env } from './config.js';
import { call,ApiError } from './internal.js';
export const bot=new Bot(env.BOT_TOKEN,{client:{timeoutSeconds:20}});
type Status={channel:string;subscribed:boolean;applications:{client_name:string;status:string;reason:string|null}[]};
const labels:Record<string,string>={pending:'На модерации',approved:'Одобрена',rejected:'Отклонена'};
const keyboard=(channel?:string)=>{const k=new InlineKeyboard().url('Открыть Stun',env.PUBLIC_ORIGIN).row().text('Статус подписки','subscription').text('Мои заявки','applications');if(channel)k.row().url('Канал премии','https://t.me/'+channel.slice(1));return k;};
const errorMessage=(e:unknown)=>e instanceof ApiError?e.message:'Сервис временно недоступен. Повторите позже.';
async function status(ctx:Context,apps=false){
 if(!ctx.from||ctx.chat?.type!=='private')return;
 try{
  const d=await call<Status>('user/status',{telegramId:String(ctx.from.id)});
  const details=apps?(d.applications.length?d.applications.map(a=>a.client_name+': '+(labels[a.status]??a.status)+(a.reason?'\nПричина: '+a.reason:'')).join('\n\n'):'Вы ещё не подавали заявки.'):(d.subscribed?'Подписка подтверждена.':'Подпишитесь на '+d.channel+' и проверьте подписку.');
  await ctx.reply(details.slice(0,3900),{reply_markup:keyboard(d.channel)});
 }catch(e){await ctx.reply(errorMessage(e),{reply_markup:keyboard()});}
}
bot.command('start',async ctx=>{
 if(ctx.chat.type!=='private'||!ctx.from)return;
 const token=ctx.match.trim();
 if(token){
  if(!/^[A-Za-z0-9_-]{43}$/.test(token)){await ctx.reply('Недействительная ссылка. Начните вход на сайте.',{reply_markup:keyboard()});return;}
  try{
   const d=await call<Status>('user/status',{telegramId:String(ctx.from.id)});
   const k=new InlineKeyboard();
   if(!d.subscribed)k.url('Подписаться','https://t.me/'+d.channel.slice(1)).row();
   k.text('Подтвердить вход','login:'+token).row().url('Открыть Stun',env.PUBLIC_ORIGIN);
   await ctx.reply('Подтвердите вход, только если сами запросили ссылку на сайте Stun. '+(d.subscribed?'Подписка подтверждена.':'Сначала подпишитесь на '+d.channel+'.'),{reply_markup:k});
  }catch(e){await ctx.reply(errorMessage(e),{reply_markup:keyboard()});}
 }else await status(ctx);
});
bot.callbackQuery(/^login:([A-Za-z0-9_-]{43})$/,async ctx=>{
 await ctx.answerCallbackQuery();
 if(ctx.chat?.type!=='private')return;
 try{
  await call('login/confirm',{token:ctx.match[1],telegramId:String(ctx.from.id),username:ctx.from.username??null,displayName:[ctx.from.first_name,ctx.from.last_name].filter(Boolean).join(' ').slice(0,160)});
  await ctx.reply('Личность подтверждена. Вернитесь во вкладку сайта.',{reply_markup:keyboard()});
 }catch(e){await ctx.reply(errorMessage(e));}
});
bot.command('status',ctx=>status(ctx));
bot.command('applications',ctx=>status(ctx,true));
bot.command('site',async ctx=>{if(ctx.chat.type==='private')await ctx.reply('Stun',{reply_markup:keyboard()});});
bot.callbackQuery('subscription',async ctx=>{await ctx.answerCallbackQuery();await status(ctx);});
bot.callbackQuery('applications',async ctx=>{await ctx.answerCallbackQuery();await status(ctx,true);});
