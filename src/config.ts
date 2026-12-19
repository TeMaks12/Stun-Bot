import { z } from 'zod';
const origin=z.string().url().refine(v=>v.startsWith('https://')&&new URL(v).origin===v);
const values=z.object({
 BOT_TOKEN:z.string().regex(/^\d+:[A-Za-z0-9_-]+$/),
 PUBLIC_ORIGIN:origin,
 WEBHOOK_URL:z.string().url().refine(v=>{
   const u=new URL(v);return u.protocol==='https:'&&['/webhook','/telegram/webhook'].includes(u.pathname)&&!u.search&&!u.hash&&!u.username&&!u.password;
 }),
 WEBHOOK_SECRET:z.string().regex(/^[A-Za-z0-9_-]{32,256}$/),
 BRIDGE_SECRET:z.string().regex(/^[a-f0-9]{64}$/),
 PORT:z.coerce.number().int().min(1).max(65535).optional(),
 BOT_PORT:z.coerce.number().int().min(1).max(65535).default(3001)
}).refine(v=>v.WEBHOOK_SECRET!==v.BRIDGE_SECRET,'Use distinct secrets').parse(process.env);
export const env={...values,BOT_PORT:values.PORT??values.BOT_PORT,WEBHOOK_PATH:new URL(values.WEBHOOK_URL).pathname};
