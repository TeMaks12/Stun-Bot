import { Bot, GrammyError, InlineKeyboard, type Context } from 'grammy';
import { env } from './config.js';
import { call, ApiError } from './internal.js';

export const bot = new Bot(env.BOT_TOKEN, { client: { timeoutSeconds: 20 } });
type Status = { channel: string; subscribed: boolean; applications: { client_name: string; status: string; reason: string | null }[] };
type Flow = { kind: 'login'; token: string } | { kind: 'home' | 'applications' };
const labels: Record<string, string> = { pending: 'На модерации', approved: 'Одобрена', rejected: 'Отклонена' };
const siteLabel = 'Перейти на сайт';
const siteKeyboard = () => new InlineKeyboard().url(siteLabel, env.PUBLIC_ORIGIN);
const errorMessage = (e: unknown) => e instanceof ApiError ? e.message : 'Сервис временно недоступен. Повторите позже.';
const warning = 'Вы не подписаны на канал проекта.';
const confirmation = 'Подтвердите вход, только если сами запросили ссылку на сайте Stun.';
const statusOf = (ctx: Context) => call<Status>('user/status', { telegramId: String(ctx.from!.id) });
const retryData = (flow: Flow) => flow.kind === 'login' ? 'sub:' + flow.token : 'sub:' + flow.kind;
async function send(ctx: Context, text: string, keyboard: InlineKeyboard, replace = false) {
  if (replace && ctx.callbackQuery?.message) {
    try {
      await ctx.editMessageText(text, { reply_markup: keyboard });
      return;
    } catch (e) {
      if (e instanceof GrammyError && e.description.includes('message is not modified')) return;
      // If an older message can no longer be edited, send a new one.
    }
  }
  await ctx.reply(text, { reply_markup: keyboard });
}
async function warn(ctx: Context, flow: Flow, channel?: string, replace = false) {
  const k = new InlineKeyboard();
  if (channel && /^@[A-Za-z0-9_]{5,32}$/.test(channel)) {
    k.url('Подписаться', 'https://t.me/' + channel.slice(1)).row();
  }
  k.text('Проверить подписку', retryData(flow)).row().url(siteLabel, env.PUBLIC_ORIGIN);
  await send(ctx, warning, k, replace);
}
async function respond(ctx: Context, flow: Flow, data: Status, replace = false) {
  if (!data.subscribed) {
    await warn(ctx, flow, data.channel, replace);
    return;
  }
  if (flow.kind === 'login') {
    await send(ctx, confirmation, new InlineKeyboard().text('Подтвердить вход', 'login:' + flow.token).row().url(siteLabel, env.PUBLIC_ORIGIN), replace);
  } else if (flow.kind === 'applications') {
    const details = data.applications.length ? data.applications.map(a => a.client_name + ': ' + (labels[a.status] ?? a.status) + (a.reason ? '\nПричина: ' + a.reason : '')).join('\n\n') : 'Вы ещё не подавали заявки.';
    await send(ctx, details.slice(0, 3900), siteKeyboard(), replace);
  } else {
    await send(ctx, 'Добро пожаловать в Stun! Для входа перейдите на сайт.', siteKeyboard(), replace);
  }
}
async function begin(ctx: Context, flow: Flow, replace = false) {
  if (!ctx.from || ctx.chat?.type !== 'private') return;
  try {
    await respond(ctx, flow, await statusOf(ctx), replace);
  } catch (e) {
    if (e instanceof ApiError && e.code === 'SUBSCRIPTION') {
      await warn(ctx, flow, undefined, replace);
    } else {
      await ctx.reply(errorMessage(e), { reply_markup: siteKeyboard() });
    }
  }
}

bot.command('start', async ctx => {
  if (ctx.chat.type !== 'private' || !ctx.from) return;
  const token = ctx.match.trim();
  if (token && !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    await ctx.reply('Недействительная ссылка. Начните вход на сайте.', { reply_markup: siteKeyboard() });
    return;
  }
  await begin(ctx, token ? { kind: 'login', token } : { kind: 'home' });
});
bot.callbackQuery(/^login:([A-Za-z0-9_-]{43})$/, async ctx => {
  await ctx.answerCallbackQuery();
  if (ctx.chat?.type !== 'private') return;
  const token = ctx.match[1];
  try {
    await call('login/confirm', {
      token,
      telegramId: String(ctx.from.id),
      username: ctx.from.username ?? null,
      displayName: [ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(' ').slice(0, 160)
    });
    await send(ctx, 'Вход подтверждён. Вернитесь в ту вкладку сайта, где начали вход.', siteKeyboard(), true);
  } catch (e) {
    if (e instanceof ApiError && e.code === 'SUBSCRIPTION') {
      const flow: Flow = { kind: 'login', token };
      try {
        await respond(ctx, flow, await statusOf(ctx), true);
      } catch {
        // Keep the original login token even if the status API is temporarily unavailable.
        await warn(ctx, flow, undefined, true);
      }
    } else {
      await ctx.reply(errorMessage(e), { reply_markup: siteKeyboard() });
    }
  }
});
bot.callbackQuery(/^sub:([A-Za-z0-9_-]{43}|home|applications)$/, async ctx => {
  await ctx.answerCallbackQuery();
  if (ctx.chat?.type !== 'private') return;
  const id = ctx.match[1];
  await begin(ctx, id === 'home' || id === 'applications' ? { kind: id } : { kind: 'login', token: id }, true);
});
bot.command('applications', ctx => begin(ctx, { kind: 'applications' }));
bot.command('site', async ctx => {
  if (ctx.chat.type === 'private') await ctx.reply('Stun', { reply_markup: siteKeyboard() });
});
// Old messages and commands continue to work without exposing a permanent subscription menu.
bot.command('status', ctx => begin(ctx, { kind: 'home' }));
bot.callbackQuery('subscription', async ctx => {
  await ctx.answerCallbackQuery();
  await begin(ctx, { kind: 'home' }, true);
});
bot.callbackQuery('applications', async ctx => {
  await ctx.answerCallbackQuery();
  await begin(ctx, { kind: 'applications' }, true);
});
