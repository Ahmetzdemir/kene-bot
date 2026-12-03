import { ActivityType, Events, type Client } from 'discord.js';
import { KENES } from '../config/kenesData';
import { deployCommands } from '../deploy-commands';
import { describeAssets } from '../utils/assetLoader';
import { createLogger } from '../utils/logger';

const log = createLogger('ready');

export function registerReadyEvent(client: Client): void {
  client.once(Events.ClientReady, async (readyClient) => {
    log.info(`Giriş yapıldı: ${readyClient.user.tag} (${readyClient.guilds.cache.size} sunucu)`);

    readyClient.user.setPresence({
      status: 'online',
      activities: [{ name: `${KENES.shortName} • /ban-sorgula`, type: ActivityType.Watching }],
    });

    // assets/ klasöründeki algılanan görselleri özetle
    const { known, extras } = describeAssets();
    const knownList = Object.entries(known).map(([k, v]) => `${k}=${v}`);
    if (knownList.length || extras.length) {
      log.info(
        `assets/ görselleri algılandı — tanımlı: [${knownList.join(', ') || 'yok'}], ek: [${extras.join(', ') || 'yok'}]`,
      );
    } else {
      log.info('assets/ klasörü şu an boş; bot görselsiz olarak sorunsuz çalışmaya devam ediyor.');
    }

    // İsteniyorsa açılışta botun bulunduğu tüm sunuculara slash komutlarını anında senkronize et
    if (process.env.AUTO_DEPLOY_COMMANDS === 'true') {
      const token = process.env.DISCORD_TOKEN?.trim();
      const clientId = process.env.CLIENT_ID?.trim() || readyClient.user.id;
      const configuredGuildId = process.env.GUILD_ID?.trim() || undefined;
      if (token) {
        const guildIds = new Set<string>(readyClient.guilds.cache.keys());
        if (configuredGuildId) guildIds.add(configuredGuildId);
        if (guildIds.size > 0) {
          for (const guildId of guildIds) {
            await deployCommands({ token, clientId, guildId }).catch((err) =>
              log.warn(`Sunucu (${guildId}) için otomatik komut kaydı başarısız oldu.`, err),
            );
          }
        } else {
          await deployCommands({ token, clientId }).catch((err) =>
            log.warn('Global komut kaydı başarısız oldu; `npm run deploy` ile deneyin.', err),
          );
        }
      }
    }
  });
}
