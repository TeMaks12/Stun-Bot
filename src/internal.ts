import { env } from './config.js';
import { Bridge } from './bridge.js';
import { Api } from 'grammy';
export class ApiError extends Error {
 constructor(public code:string,message:string){super(message);}
}
const telegram=new Api(env.BOT_TOKEN,{timeoutSeconds:7});
export const bridge=new Bridge(env.BRIDGE_SECRET,async(telegramId,channel)=>{
 const m=await telegram.getChatMember(channel,Number(telegramId));
 return {subscribed:['creator','administrator','member'].includes(m.status)||(m.status==='restricted'&&m.is_member===true),username:m.user.username??null};
});
export async function call<T>(path:string,body:object={}):Promise<T>{
 const response=await bridge.request(path,body);
 if(response.status<200||response.status>=300)throw new ApiError(typeof response.body.code==='string'?response.body.code:'ERROR',typeof response.body.message==='string'?response.body.message:'Сервис временно недоступен');
 return response.body as T;
}
