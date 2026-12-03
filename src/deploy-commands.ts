#!/usr/bin/env node
/**
 * Slash komutlarını Discord API'ye kaydeder.
 *
 * - GUILD_ID tanımlıysa yalnızca o sunucuya anında kaydeder (geliştirme ve tek sunuculu kullanım için ideal).
 * - GUILD_ID boşsa global kayıt yapar (Discord genelinde yayılması 1 saate kadar sürebilir).
 *
 * Hem `npm run deploy` ile tek başına hem de bot açılışında (`AUTO_DEPLOY_COMMANDS=true`) çağrılabilir.
 */
import 'dotenv/config';
import { REST, Routes } from 'discord.js';
import { commands } from './commands';
import { createLogger } from './utils/logger';

const log = createLogger('deploy');

export interface DeployOptions {
  token: string;
  clientId: string;
  guildId?: string;
}

export async function deployCommands(options: DeployOptions): Promise<number> {
  const body = commands.map((c) => c.data.toJSON());
  const rest = new REST({ version: '10' }).setToken(options.token);

  if (options.guildId) {
    await rest.put(Routes.applicationGuildCommands(options.clientId, options.guildId), { body });
    log.info(`${body.length} slash komutu sunucuya kaydedildi (GUILD_ID=${options.guildId}).`);
  } else {
    await rest.put(Routes.applicationCommands(options.clientId), { body });
    log.info(`${body.length} slash komutu global olarak kaydedildi.`);
  }
  return body.length;
}

if (require.main === module) {
  const token = process.env.DISCORD_TOKEN?.trim();
  const clientId = process.env.CLIENT_ID?.trim();
  const guildId = process.env.GUILD_ID?.trim() || undefined;

  if (!token || !clientId) {
    log.error('DISCORD_TOKEN ve CLIENT_ID ortam değişkenleri .env dosyasında tanımlı olmalıdır.');
    process.exit(1);
  }

  deployCommands({ token, clientId, guildId })
    .then(() => {
      process.exitCode = 0;
    })
    .catch((err) => {
      log.error('Komut kaydı başarısız oldu.', err);
      process.exitCode = 1;
    });
}
