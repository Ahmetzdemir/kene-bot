/**
 * Ticket HTML sohbet dökümü (transcript) oluşturucu.
 *
 * Kanaldaki tüm mesajları kronolojik sırayla (eskiden yeniye) toplar ve
 * tarayıcıda doğrudan açılabilen, bağımsız, XSS-güvenli bir HTML dosyasına dönüştürür.
 */
import { AttachmentBuilder, type Message, type TextChannel } from 'discord.js';
import { KENES, type TicketTypeKey } from '../config/kenesData';

const MAX_MESSAGES = 5_000;

export interface TranscriptMessageEntry {
  id: string;
  createdTimestamp: number;
  authorTag: string;
  authorDisplayName: string;
  authorId: string;
  authorBot: boolean;
  content: string;
  embeds: { title: string | null; description: string | null; fields: { name: string; value: string }[] }[];
  attachments: { name: string; url: string; size: number; contentType: string | null }[];
}

export interface TranscriptMeta {
  ticketId: number;
  ticketType: TicketTypeKey;
  ticketLabel: string;
  guildName: string;
  channelName: string;
  openerTag: string;
  openerId: string;
  closerTag: string;
  closerId: string;
  createdAt: number;
  closedAt: number;
}

const DATE_FMT = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'Europe/Istanbul',
});

function formatDate(ms: number): string {
  return DATE_FMT.format(new Date(ms));
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function linkifyAndFormat(raw: string): string {
  const escaped = escapeHtml(raw);
  return escaped
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\r?\n/g, '<br>');
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Kanaldaki tüm mesajları (100'lük sayfalar halinde) kronolojik sırayla toplar. */
export async function collectChannelMessages(channel: TextChannel): Promise<TranscriptMessageEntry[]> {
  const collected: Message[] = [];
  let before: string | undefined;

  while (collected.length < MAX_MESSAGES) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (batch.size === 0) break;
    collected.push(...batch.values());
    before = batch.last()?.id;
    if (batch.size < 100) break;
  }

  // En eskiden en yeniye sırala
  collected.sort((a, b) => a.createdTimestamp - b.createdTimestamp);

  return collected.map((m) => ({
    id: m.id,
    createdTimestamp: m.createdTimestamp,
    authorTag: m.author.tag,
    authorDisplayName: m.member?.displayName ?? m.author.globalName ?? m.author.username,
    authorId: m.author.id,
    authorBot: m.author.bot,
    content: m.cleanContent || m.content || '',
    embeds: m.embeds.map((e) => ({
      title: e.title ?? null,
      description: e.description ?? null,
      fields: e.fields.map((f) => ({ name: f.name, value: f.value })),
    })),
    attachments: [...m.attachments.values()].map((a) => ({
      name: a.name || 'dosya',
      url: a.url,
      size: a.size,
      contentType: a.contentType,
    })),
  }));
}

/** Mesaj listesini Keneş temalı, bağımsız HTML5 dökümüne dönüştürür. */
export function renderTicketTranscriptHtml(meta: TranscriptMeta, messages: readonly TranscriptMessageEntry[]): string {
  const paddedId = String(meta.ticketId).padStart(4, '0');
  const messageRows = messages
    .map((m) => {
      const botBadge = m.authorBot ? '<span class="badge bot">BOT</span>' : '';
      const contentHtml = m.content ? `<div class="content">${linkifyAndFormat(m.content)}</div>` : '';

      const embedsHtml = m.embeds
        .map((e) => {
          const title = e.title ? `<div class="embed-title">${escapeHtml(e.title)}</div>` : '';
          const desc = e.description ? `<div class="embed-desc">${linkifyAndFormat(e.description)}</div>` : '';
          const fields = e.fields
            .map(
              (f) =>
                `<div class="embed-field"><div class="embed-field-name">${escapeHtml(f.name)}</div><div class="embed-field-val">${linkifyAndFormat(f.value)}</div></div>`,
            )
            .join('');
          return `<div class="embed">${title}${desc}${fields ? `<div class="embed-fields">${fields}</div>` : ''}</div>`;
        })
        .join('');

      const attachmentsHtml = m.attachments.length
        ? `<div class="attachments">${m.attachments
            .map((a) => {
              const safeUrl = escapeHtml(a.url);
              const safeName = escapeHtml(a.name);
              const metaInfo = `${formatBytes(a.size)}${a.contentType ? ` • ${escapeHtml(a.contentType)}` : ''}`;
              return `<div class="attachment">📎 <a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${safeName}</a> <span class="muted">(${metaInfo})</span></div>`;
            })
            .join('')}</div>`
        : '';

      const emptyNote = !contentHtml && !embedsHtml && !attachmentsHtml ? '<div class="muted">(İçeriksiz sistem mesajı)</div>' : '';

      return `<article class="msg">
  <div class="msg-head">
    <span class="author">${escapeHtml(m.authorDisplayName)}</span>
    <span class="tag">${escapeHtml(m.authorTag)}</span>
    <span class="uid">ID: ${escapeHtml(m.authorId)}</span>
    ${botBadge}
    <time class="time">${escapeHtml(formatDate(m.createdTimestamp))}</time>
  </div>
  ${contentHtml}${embedsHtml}${attachmentsHtml}${emptyNote}
</article>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(KENES.shortName)} — Talep #${paddedId} Sohbet Dökümü</title>
<style>
  :root { color-scheme: dark; --bg:#111318; --card:#1a1d24; --border:#2b303b; --gold:#c9a227; --text:#eceff4; --muted:#9aa3b2; --link:#63b3ed; }
  * { box-sizing: border-box; }
  body { margin:0; padding:24px; background:var(--bg); color:var(--text); font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; line-height:1.55; }
  .wrap { max-width:960px; margin:0 auto; }
  .header { background:var(--card); border:1px solid var(--border); border-top:4px solid var(--gold); border-radius:12px; padding:20px 24px; margin-bottom:20px; }
  .header h1 { margin:0 0 6px; font-size:20px; color:var(--gold); }
  .header .sub { color:var(--muted); font-size:13px; margin-bottom:14px; }
  .meta-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:10px 18px; font-size:13px; }
  .meta-item strong { display:block; color:var(--muted); font-size:11px; text-transform:uppercase; letter-spacing:.04em; }
  .stream { display:flex; flex-direction:column; gap:10px; }
  .msg { background:var(--card); border:1px solid var(--border); border-radius:10px; padding:12px 16px; }
  .msg-head { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin-bottom:6px; font-size:13px; }
  .author { font-weight:700; color:#fff; }
  .tag, .uid, .muted { color:var(--muted); font-size:12px; }
  .time { margin-left:auto; color:var(--muted); font-size:12px; }
  .badge.bot { background:#5865f2; color:#fff; font-size:10px; font-weight:700; padding:1px 6px; border-radius:4px; }
  .content { white-space:normal; word-break:break-word; font-size:14px; }
  .content a, .embed a, .attachment a { color:var(--link); text-decoration:none; }
  .content a:hover, .embed a:hover, .attachment a:hover { text-decoration:underline; }
  .embed { margin-top:8px; padding:10px 12px; background:#14171d; border-left:3px solid var(--gold); border-radius:6px; font-size:13px; }
  .embed-title { font-weight:700; margin-bottom:4px; color:#f7e39c; }
  .embed-desc { color:#d8dee9; }
  .embed-fields { display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:8px; margin-top:8px; }
  .embed-field-name { font-weight:600; font-size:12px; color:var(--muted); }
  .embed-field-val { font-size:13px; }
  .attachments { margin-top:8px; display:flex; flex-direction:column; gap:4px; }
  .attachment { font-size:13px; background:#14171d; border:1px solid var(--border); border-radius:6px; padding:6px 10px; }
  footer { margin-top:24px; text-align:center; color:var(--muted); font-size:12px; }
</style>
</head>
<body>
<div class="wrap">
  <header class="header">
    <h1>📜 ${escapeHtml(KENES.shortName)} — Talep #${paddedId} Sohbet Dökümü (Transcript)</h1>
    <div class="sub">${escapeHtml(meta.guildName)} • #${escapeHtml(meta.channelName)} • ${escapeHtml(meta.ticketLabel)}</div>
    <div class="meta-grid">
      <div class="meta-item"><strong>Talebi Açan</strong>${escapeHtml(meta.openerTag)} (${escapeHtml(meta.openerId)})</div>
      <div class="meta-item"><strong>Talebi Kapatan</strong>${escapeHtml(meta.closerTag)} (${escapeHtml(meta.closerId)})</div>
      <div class="meta-item"><strong>Açılış</strong>${escapeHtml(formatDate(meta.createdAt))}</div>
      <div class="meta-item"><strong>Kapanış</strong>${escapeHtml(formatDate(meta.closedAt))}</div>
      <div class="meta-item"><strong>Toplam Mesaj</strong>${messages.length}</div>
    </div>
  </header>
  <main class="stream">
    ${messageRows || '<div class="msg muted">Bu kanalda kayıtlı mesaj bulunamadı.</div>'}
  </main>
  <footer>${escapeHtml(KENES.footer)} • Arşiv oluşturulma: ${escapeHtml(formatDate(meta.closedAt))}</footer>
</div>
</body>
</html>`;
}

export function buildTranscriptAttachment(
  ticketId: number,
  typeKey: TicketTypeKey,
  html: string,
): { attachment: AttachmentBuilder; fileName: string } {
  const fileName = `ticket-${String(ticketId).padStart(4, '0')}-${typeKey}-transcript.html`;
  return {
    fileName,
    attachment: new AttachmentBuilder(Buffer.from(html, 'utf8'), { name: fileName }),
  };
}
