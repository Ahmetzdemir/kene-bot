/**
 * Ticket sohbet dökümü (transcript) oluşturucu.
 *
 * Discord .html eklerini ham kaynak kodu olarak önizlediği için, Discord içinde
 * doğrudan okunabilir, düzenli ve sade bir UTF-8 `.txt` sohbet dökümü üretir.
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

const FULL_DATE_FMT = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'Europe/Istanbul',
});

const SHORT_TIME_FMT = new Intl.DateTimeFormat('tr-TR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  timeZone: 'Europe/Istanbul',
});

function formatDate(ms: number): string {
  return FULL_DATE_FMT.format(new Date(ms));
}

function formatStamp(ms: number): string {
  return SHORT_TIME_FMT.format(new Date(ms));
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Kanaldaki tüm mesajları (100'lük sayfalar halinde) kronolojik sırayla toplar. */
export async function collectChannelMessages(
  channel: TextChannel,
  excludeMessageIds: ReadonlySet<string> = new Set(),
): Promise<TranscriptMessageEntry[]> {
  const collected: Message[] = [];
  let before: string | undefined;

  while (collected.length < MAX_MESSAGES) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (batch.size === 0) break;
    collected.push(...batch.values());
    before = batch.last()?.id;
    if (batch.size < 100) break;
  }

  collected.sort((a, b) => a.createdTimestamp - b.createdTimestamp);

  return collected
    .filter((m) => !excludeMessageIds.has(m.id))
    .map((m) => ({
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

/** Mesaj listesini Discord'da doğrudan okunabilir, düzenli düz metin (.txt) dökümüne dönüştürür. */
export function renderTicketTranscriptText(meta: TranscriptMeta, messages: readonly TranscriptMessageEntry[]): string {
  const paddedId = String(meta.ticketId).padStart(4, '0');
  const humanCount = messages.filter((m) => !m.authorBot).length;
  const line = '═'.repeat(64);
  const sep = '─'.repeat(64);

  const out: string[] = [
    line,
    `  ${KENES.shortName.toLocaleUpperCase('tr-TR')} — TALEP #${paddedId} SOHBET DÖKÜMÜ`,
    line,
    `Sunucu       : ${meta.guildName} (#${meta.channelName})`,
    `Talep Türü   : ${meta.ticketLabel}`,
    `Talebi Açan  : ${meta.openerTag} (ID: ${meta.openerId})`,
    `Kapatan      : ${meta.closerTag} (ID: ${meta.closerId})`,
    `Açılış       : ${formatDate(meta.createdAt)}`,
    `Kapanış      : ${formatDate(meta.closedAt)}`,
    `Mesaj Sayısı : ${messages.length} toplam (${humanCount} kullanıcı mesajı)`,
    sep,
    '',
  ];

  if (messages.length === 0) {
    out.push('(Bu kanalda kayıtlı mesaj bulunamadı.)');
  } else {
    for (const m of messages) {
      const roleTag = m.authorBot ? ' [BOT]' : '';
      const namePart = m.authorDisplayName !== m.authorTag ? `${m.authorDisplayName} (${m.authorTag})` : m.authorTag;
      out.push(`[${formatStamp(m.createdTimestamp)}] ${namePart}${roleTag} | ID: ${m.authorId}`);

      let hasBody = false;
      if (m.content.trim()) {
        hasBody = true;
        for (const row of m.content.split(/\r?\n/)) out.push(`  ${row}`);
      }

      for (const e of m.embeds) {
        hasBody = true;
        if (e.title) out.push(`  [Kart] ${e.title}`);
        if (e.description) {
          for (const row of e.description.split(/\r?\n/)) out.push(`    ${row}`);
        }
        for (const f of e.fields) {
          out.push(`    • ${f.name}: ${f.value.replace(/\r?\n/g, ' / ')}`);
        }
      }

      for (const a of m.attachments) {
        hasBody = true;
        out.push(`  [Ek Dosya] ${a.name} (${formatBytes(a.size)}) -> ${a.url}`);
      }

      if (!hasBody) out.push('  (İçeriksiz sistem mesajı)');
      out.push('');
    }
  }

  out.push(sep);
  out.push(`${KENES.footer} • Arşiv tarihi: ${formatDate(meta.closedAt)}`);
  return out.join('\n');
}

/** DM / log embed'inde doğrudan gösterilecek kısa konuşma özeti (yalnızca kullanıcı mesajları). */
export function buildConversationPreview(messages: readonly TranscriptMessageEntry[], maxChars = 900): string {
  const userMsgs = messages.filter((m) => !m.authorBot && (m.content.trim() || m.attachments.length > 0));
  if (userMsgs.length === 0) return '*Bu talepte kullanıcı mesajı yazılmadı.*';

  const lines: string[] = [];
  let length = 0;
  for (const m of userMsgs) {
    const snippet = m.content.trim().replace(/\r?\n/g, ' ').slice(0, 140);
    const attPart = m.attachments.length ? ` 📎(${m.attachments.length} ek)` : '';
    const entry = `**${m.authorDisplayName}:** ${snippet || '*[dosya]*'}${attPart}`;
    if (length + entry.length + 1 > maxChars) {
      lines.push(`*… ve ${userMsgs.length - lines.length} mesaj daha (tamamı ekteki .txt dosyasında).*`);
      break;
    }
    lines.push(entry);
    length += entry.length + 1;
  }
  return lines.join('\n');
}

export function buildTranscriptAttachment(
  ticketId: number,
  typeKey: TicketTypeKey,
  text: string,
): { attachment: AttachmentBuilder; fileName: string } {
  const fileName = `ticket-${String(ticketId).padStart(4, '0')}-${typeKey}-transcript.txt`;
  return {
    fileName,
    attachment: new AttachmentBuilder(Buffer.from(text, 'utf8'), { name: fileName }),
  };
}
