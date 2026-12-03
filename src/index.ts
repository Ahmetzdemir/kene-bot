#!/usr/bin/env node
/**
 * Squad Türk Keneşi (Türk Squad Sunucuları Birliği) — Discord Botu + Web Yönetim Paneli giriş noktası.
 */
import 'dotenv/config';
import { Client, GatewayIntentBits, Partials } from 'discord.js';
import { db, runMigrations } from './database/db';
import { registerEvents } from './events';
import { ensureAssetsDir } from './utils/assetLoader';
import { createLogger } from './utils/logger';
import { startWebPanel } from './web/server';

const log = createLogger('main');

const token = process.env.DISCORD_TOKEN?.trim();
if (!token) {
  log.error('DISCORD_TOKEN bulunamadı. `.env.example` dosyasını `.env` olarak kopyalayıp doldurun.');
  process.exit(1);
}

ensureAssetsDir();
runMigrations();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers, // Otomatik rol, hoş geldin mesajı ve seçmen sayımı (Server Members Intent)
    GatewayIntentBits.GuildMessages, // Ticket içi SteamID64 tarayıcı ve anahtar kelime oto-cevapları
    GatewayIntentBits.MessageContent, // Ticket içi mesaj içeriğini okumak için (Message Content Intent)
  ],
  partials: [Partials.GuildMember],
});

registerEvents(client);
const webServer = startWebPanel(client);

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info(`${signal} alındı, bot ve web panel kapatılıyor…`);
  try {
    if (webServer) {
      await new Promise<void>((resolve) => webServer.close(() => resolve()));
    }
    await client.destroy();
  } finally {
    try {
      db.close();
    } catch {
      /* zaten kapalı */
    }
    process.exitCode = 0;
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => log.error('Yakalanmamış Promise reddi', reason));
process.on('uncaughtException', (err) => log.error('Yakalanmamış istisna', err));

client.login(token).catch((err) => {
  log.error('Discord bağlantısı kurulamadı. Token ve Privileged Intent ayarlarını kontrol edin.', err);
  process.exit(1);
});
