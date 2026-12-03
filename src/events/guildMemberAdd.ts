import { Events, type Client, type GuildMember } from 'discord.js';
import { buildWelcomeMessage } from '../services/contentBuilders';
import { getRole, getTextChannel } from '../utils/guildResolver';
import { createLogger } from '../utils/logger';

const log = createLogger('memberAdd');

export function registerGuildMemberAddEvent(client: Client): void {
  client.on(Events.GuildMemberAdd, async (member: GuildMember) => {
    if (member.user.bot) return;
    const { guild } = member;

    // 1) Otomatik temel rol: Topluluk Üyesi / Misafir
    const guestRole = getRole(guild, 'misafir');
    if (guestRole) {
      if (guestRole.editable) {
        await member.roles
          .add(guestRole, 'Otomatik başlangıç rolü (Squad Türk Keneşi)')
          .catch((err) => log.warn(`${member.user.tag} kullanıcısına misafir rolü verilemedi.`, err));
      } else {
        log.warn(`"${guestRole.name}" rolü botun rolünün üstünde olduğundan otomatik atanamadı.`);
      }
    }

    // 2) Hoş geldin mesajı (Keneş logosu & varsa afişiyle #genel-sohbet-otagi kanalına)
    const welcomeChannel = getTextChannel(guild, 'genelSohbet') ?? guild.systemChannel;
    if (!welcomeChannel) return;

    try {
      const payload = buildWelcomeMessage(member);
      await welcomeChannel.send({
        ...payload,
        allowedMentions: { users: [member.id] },
      });
    } catch (err) {
      log.warn(`${member.user.tag} için hoş geldin mesajı gönderilemedi.`, err);
    }
  });
}
