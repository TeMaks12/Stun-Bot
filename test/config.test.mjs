import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const base={...process.env,BOT_TOKEN:'123456:example',PUBLIC_ORIGIN:'https://stun.example.test',WEBHOOK_SECRET:'a'.repeat(64),BRIDGE_SECRET:'b'.repeat(64),PORT:'3001'};
function config(url){
 return spawnSync(process.execPath,['--input-type=module','-e',"import { env } from './dist/config.js'; console.log(env.WEBHOOK_PATH)"],{env:{...base,WEBHOOK_URL:url},encoding:'utf8'});
}
test('Bothost standard and legacy webhooks supported',()=>{
 for(const route of ['/webhook','/telegram/webhook']){
  const result=config('https://stun-bot.bothost.tech'+route);
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stdout.trim(),route);
 }
});
test('reject insecure URLs and bridge/invalid routes',()=>{
 for(const url of ['http://stun-bot.bothost.tech/webhook','https://stun-bot.bothost.tech/bridge/pull','https://stun-bot.bothost.tech/webhook?foo=1','https://stun-bot.bothost.tech/webhook/','https://user:pass@stun-bot.bothost.tech/webhook']){
  assert.notEqual(config(url).status,0,url);
 }
});
