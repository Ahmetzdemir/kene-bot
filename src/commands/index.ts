import { baskanlikSecimiCommand } from './baskanlikSecimi';
import { banSorgulaCommand } from './banSorgula';
import { kenesKurCommand } from './kenesKur';
import { oneriSunCommand } from './oneriSun';
import { ortakBanYayinlaCommand } from './ortakBanYayinla';
import { ticketPanelKurCommand } from './ticketPanelKur';
import { tuzukDuzenleCommand } from './tuzukDuzenle';
import type { SlashCommand } from './types';
import { yarligYayinlaCommand } from './yarligYayinla';

export const commands: readonly SlashCommand[] = [
  kenesKurCommand,
  oneriSunCommand,
  baskanlikSecimiCommand,
  ortakBanYayinlaCommand,
  yarligYayinlaCommand,
  banSorgulaCommand,
  ticketPanelKurCommand,
  tuzukDuzenleCommand,
];

export const commandMap: ReadonlyMap<string, SlashCommand> = new Map(commands.map((c) => [c.data.name, c]));
