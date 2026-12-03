import { Events, type Client, type Message } from 'discord.js';
import { ticketRepository } from '../database/ticketRepository';
import { handleTicketMessage } from '../services/ticketAutoReplyService';
import { createLogger } from '../utils/logger';

const log = createLogger('messageCreate');

export function registerMessageCreateEvent(client: Client): void {
  client.on(Events.MessageCreate, async (message: Message) => {
    if (message.author.bot || !message.inGuild()) return;

    const ticket = ticketRepository.findOpenByChannel(message.channelId);
    if (!ticket) return;

    try {
      await handleTicketMessage(message, ticket);
    } catch (err) {
      log.warn(`Ticket mesajı işlenemedi (#${ticket.id})`, err);
    }
  });
}
