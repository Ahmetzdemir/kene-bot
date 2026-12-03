import type { Client } from 'discord.js';
import { registerGuildMemberAddEvent } from './guildMemberAdd';
import { registerInteractionEvent } from './interactionCreate';
import { registerMessageCreateEvent } from './messageCreate';
import { registerReadyEvent } from './ready';

export function registerEvents(client: Client): void {
  registerReadyEvent(client);
  registerGuildMemberAddEvent(client);
  registerInteractionEvent(client);
  registerMessageCreateEvent(client);
}
