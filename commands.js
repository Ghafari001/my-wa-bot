const runtimePrefs = new Map();
const msgCache = new Map();
const MAX_CACHE_PER_SESSION = 500;

const COMMAND_LIST = [
  { name: 'ضدلینک', usage: '.ضدلینک روشن | خاموش', desc: 'حذف خودکار لینک‌ها در گروپ (غیرادمین)' },
  { name: 'ریاکشن', usage: '.ریاکشن روشن ❤️ | خاموش', desc: 'ری‌اکشن خودکار به پیام‌های جدید' },
  { name: 'استوری', usage: '.استوری روشن 🔥 | خاموش', desc: 'مشاهده و ری‌اکشن خودکار به استوری‌ها' },
  { name: 'ضدحذف', usage: '.ضدحذف روشن | خاموش', desc: 'برگرداندن خودکار پیام‌های حذف‌شده' },
  { name: 'وضعیت', usage: '.وضعیت', desc: 'نمایش روشن/خاموش بودن همه قابلیت‌ها' },
  { name: 'منو', usage: '.منو', desc: 'نمایش همین لیست دستورات' },
  { name: 'پینگ', usage: '.پینگ', desc: 'تست سرعت پاسخگویی بات' }
];

const ALIASES = {
  منو: 'منو', راهنما: 'منو', menu: 'منو', help: 'منو',
  وضعیت: 'وضعیت', status: 'وضعیت',
  پینگ: 'پینگ', ping: 'پینگ', آنلاین: 'پینگ', alive: 'پینگ',
  ضدلینک: 'ضدلینک', زدلینک: 'ضدلینک', زدیلینک: 'ضدلینک', antilink: 'ضدلینک',
  ریاکشن: 'ریاکشن', 'ری‌اکشن': 'ریاکشن', ریگشن: 'ریاکشن', autoreact: 'ریاکشن',
  استوری: 'استوری', استتوس: 'استوری', statusreact: 'استوری',
  ضدحذف: 'ضدحذف', ضددیلیت: 'ضدحذف', زدحذف: 'ضدحذف', زددیلیت: 'ضدحذف', antidelete: 'ضدحذف'
};

function getPrefs(session) {
  const id = session.id || 'default';
  if (!runtimePrefs.has(id)) {
    runtimePrefs.set(id, {
      antiLink: Boolean(session.settings?.antiLink),
      autoReact: false,
      autoReactEmoji: '❤️',
      autoStatusReact: false,
      autoStatusEmoji: '🔥',
      antiDelete: false
    });
  }
  return runtimePrefs.get(id);
}

function getCache(sessionId) {
  if (!msgCache.has(sessionId)) msgCache.set(sessionId, new Map());
  return msgCache.get(sessionId);
}

function cacheMessage(sessionId, msg) {
  const id = msg.key?.id;
  if (!id) return;
  const text = extractText(msg);
  if (!text) return;
  const cache = getCache(sessionId);
  if (cache.size >= MAX_CACHE_PER_SESSION) {
    cache.delete(cache.keys().next().value);
  }
  cache.set(id, {
    text,
    remoteJid: msg.key.remoteJid,
    participant: msg.key.participant || msg.key.remoteJid,
    pushName: msg.pushName || '',
    fromMe: Boolean(msg.key.fromMe)
  });
}

function extractText(msg) {
  if (!msg.message) return '';
  return (
    msg.message.conversation ||
    msg.message.extendedTextMessage?.text ||
    msg.message.imageMessage?.caption ||
    msg.message.videoMessage?.caption ||
    msg.message.documentMessage?.caption ||
    ''
  ).trim();
}

async function isGroupAdmin(sock, groupJid, participantJid) {
  try {
    const meta = await sock.groupMetadata(groupJid);
    const member = meta.participants.find(p => p.id === participantJid);
    return Boolean(member && (member.admin === 'admin' || member.admin === 'superadmin'));
  } catch {
    return false;
  }
}

function statusLine(on, extra = '') {
  return on ? `روشن ✅${extra ? ' (' + extra + ')' : ''}` : 'خاموش ❌';
}

function buildStatusText(session, prefs) {
  const prefix = session.settings?.prefix || '.';
  return (
    `*وضعیت قابلیت‌های ${session.settings?.botName || 'NOVA-MD'}*\n\n` +
    `• ضد لینک گروپ (${prefix}ضدلینک): ${statusLine(prefs.antiLink)}\n` +
    `• ری‌اکشن خودکار پیام (${prefix}ریاکشن): ${statusLine(prefs.autoReact, prefs.autoReactEmoji)}\n` +
    `• ری‌اکشن خودکار استوری (${prefix}استوری): ${statusLine(prefs.autoStatusReact, prefs.autoStatusEmoji)}\n` +
    `• ضد حذف پیام (${prefix}ضدحذف): ${statusLine(prefs.antiDelete)}`
  );
}

function buildMenuText(session, prefs) {
  const prefix = session.settings?.prefix || '.';
  const lines = COMMAND_LIST.map(c => `• *${c.usage.replace(/^\./, prefix)}*\n  ${c.desc}`).join('\n\n');
  return `*${session.settings?.botName || 'NOVA-MD'} — منوی فارسی*\n\n${lines}\n\n${buildStatusText(session, prefs)}`;
}

async function handleIncomingMessage({ sock, msg, session }) {
  const jid = msg.key?.remoteJid;
  if (!jid) return;
  const sessionId = session.id || 'default';
  const prefs = getPrefs(session);

  if (jid === 'status@broadcast') {
    if (prefs.autoStatusReact && !msg.key.fromMe) {
      try {
        await sock.readMessages([msg.key]);
        await sock.sendMessage(
          'status@broadcast',
          { react: { text: prefs.autoStatusEmoji || '🔥', key: msg.key } },
          { statusJidList: [msg.key.participant].filter(Boolean) }
        );
      } catch {}
    }
    return;
  }

  const proto = msg.message?.protocolMessage;
  if (proto && proto.type === 0 && proto.key?.id) {
    if (prefs.antiDelete) {
      const saved = getCache(sessionId).get(proto.key.id);
      if (saved && !saved.fromMe) {
        const senderNum = String(saved.participant || '').split('@')[0];
        const who = saved.pushName ? `${saved.pushName} (@${senderNum})` : `@${senderNum}`;
        try {
          await sock.sendMessage(saved.remoteJid, {
            text: `🚫 *ضد حذف پیام*\nفرستنده: ${who}\n\n*متن پیام حذف‌شده:*\n${saved.text}`,
            mentions: saved.participant ? [saved.participant] : []
          });
        } catch {}
      }
    }
    return;
  }

  cacheMessage(sessionId, msg);

  const text = extractText(msg);
  const isGroup = jid.endsWith('@g.us');
  const sender = msg.key.fromMe ? (sock.user?.id?.split(':')[0] || '') + '@s.whatsapp.net' : (msg.key.participant || jid);

  if (prefs.autoReact && !msg.key.fromMe && text) {
    try {
      await sock.sendMessage(jid, { react: { text: prefs.autoReactEmoji || '❤️', key: msg.key } });
    } catch {}
  }

  if (isGroup && prefs.antiLink && !msg.key.fromMe && /https?:\/\/\S+|chat\.whatsapp\.com\/\S+/i.test(text)) {
    const senderIsAdmin = await isGroupAdmin(sock, jid, sender);
    if (!senderIsAdmin) {
      try {
        await sock.sendMessage(jid, { delete: msg.key });
        await sock.sendMessage(jid, { text: '🚫 ارسال لینک در این گروپ مجاز نیست.' });
      } catch {}
      return;
    }
  }

  const prefix = session.settings?.prefix || '.';
  if (!text.startsWith(prefix)) return;

  const body = text.slice(prefix.length).trim();
  const [rawCmd, ...args] = body.split(/\s+/);
  const cmd = ALIASES[(rawCmd || '').toLowerCase()] || (rawCmd || '').toLowerCase();
  const sub = (args[0] || '').trim().toLowerCase();
  const extraArg = (args[1] || '').trim();
  const reply = (content) => sock.sendMessage(jid, { text: content }, { quoted: msg });
  const isOn = ['روشن', 'فعال', 'on', '1', 'enable'].includes(sub);
  const isOff = ['خاموش', 'غیرفعال', 'off', '0', 'disable'].includes(sub);

  switch (cmd) {
    case 'منو':
      await reply(buildMenuText(session, prefs));
      break;
    case 'وضعیت':
      await reply(buildStatusText(session, prefs));
      break;
    case 'پینگ': {
      const t0 = Date.now();
      const sent = await reply('در حال بررسی...');
      await sock.sendMessage(jid, { text: `سرعت پاسخگویی: *${Date.now() - t0}ms*`, edit: sent.key });
      break;
    }
    case 'ضدلینک':
      if (isOn) { prefs.antiLink = true; if (session.settings) session.settings.antiLink = true; await reply('ضد لینک گروپ *روشن* شد ✅'); }
      else if (isOff) { prefs.antiLink = false; if (session.settings) session.settings.antiLink = false; await reply('ضد لینک گروپ *خاموش* شد ❌'); }
      else await reply(`وضعیت ضد لینک: ${statusLine(prefs.antiLink)}\n• ${prefix}ضدلینک روشن\n• ${prefix}ضدلینک خاموش`);
      break;
    case 'ریاکشن':
      if (isOn) { prefs.autoReact = true; if (extraArg) prefs.autoReactEmoji = extraArg; await reply(`ری‌اکشن خودکار پیام *روشن* شد ✅ (${prefs.autoReactEmoji})`); }
      else if (isOff) { prefs.autoReact = false; await reply('ری‌اکشن خودکار پیام *خاموش* شد ❌'); }
      else await reply(`وضعیت ری‌اکشن پیام: ${statusLine(prefs.autoReact, prefs.autoReactEmoji)}\n• ${prefix}ریاکشن روشن ❤️\n• ${prefix}ریاکشن خاموش`);
      break;
    case 'استوری':
      if (isOn) { prefs.autoStatusReact = true; if (extraArg) prefs.autoStatusEmoji = extraArg; await reply(`ری‌اکشن خودکار استوری *روشن* شد ✅ (${prefs.autoStatusEmoji})`); }
      else if (isOff) { prefs.autoStatusReact = false; await reply('ری‌اکشن خودکار استوری *خاموش* شد ❌'); }
      else await reply(`وضعیت ری‌اکشن استوری: ${statusLine(prefs.autoStatusReact, prefs.autoStatusEmoji)}\n• ${prefix}استوری روشن 🔥\n• ${prefix}استوری خاموش`);
      break;
    case 'ضدحذف':
      if (isOn) { prefs.antiDelete = true; await reply('ضد حذف پیام‌ها *روشن* شد ✅'); }
      else if (isOff) { prefs.antiDelete = false; await reply('ضد حذف پیام‌ها *خاموش* شد ❌'); }
      else await reply(`وضعیت ضد حذف: ${statusLine(prefs.antiDelete)}\n• ${prefix}ضدحذف روشن\n• ${prefix}ضدحذف خاموش`);
      break;
    default:
      break;
  }
}

module.exports = { handleIncomingMessage, COMMAND_LIST };
