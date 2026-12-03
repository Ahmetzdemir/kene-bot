import type { Client } from 'discord.js';
import { registerGuildCreateEvent } from './guildCreate';
import { registerGuildMemberAddEvent } from './guildMemberAdd';
import { registerInteractionEvent } from './interactionCreate';
import { registerMessageCreateEvent } from './messageCreate';
import { registerReadyEvent } from './ready';

export function registerEvents(client: Client): void {
  registerReadyEvent(client);
  registerGuildCreateEvent(client);
  registerGuildMemberAddEvent(client);
  registerInteractionEvent(client);
  registerMessageCreateEvent(client);
}
