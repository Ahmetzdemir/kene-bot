import { Events, type Client, type Guild } from 'discord.js';
import { deployCommands } from '../deploy-commands';
import { createLogger } from '../utils/logger';

const log = createLogger('guildCreate');

/** Bot yeni bir sunucuya eklendiğinde slash komutlarını o sunucuya anında kaydeder. */
export function registerGuildCreateEvent(client: Client): void {
  client.on(Events.GuildCreate, async (guild: Guild) => {
    log.info(`Yeni sunucuya katılındı: ${guild.name} (${guild.id})`);
    if (process.env.AUTO_DEPLOY_COMMANDS !== 'true') return;

    const token = process.env.DISCORD_TOKEN?.trim();
    const clientId = process.env.CLIENT_ID?.trim() || client.user?.id;
    if (!token || !clientId) return;

    await deployCommands({ token, clientId, guildId: guild.id }).catch((err) =>
      log.warn(`${guild.name} (${guild.id}) için otomatik komut kaydı başarısız oldu.`, err),
    );
  });
}
