import type { ChatInputCommandInteraction, RESTPostAPIChatInputApplicationCommandsJSONBody } from 'discord.js';
import type { CommandPolicy } from '../utils/permissions';

export interface SlashCommand {
  data: { name: string; toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody };
  /** Komut yetki ve özel komut odası (#kenes-komut-odasi) politikası */
  policy: CommandPolicy;
  execute(interaction: ChatInputCommandInteraction<'cached'>): Promise<void>;
}
