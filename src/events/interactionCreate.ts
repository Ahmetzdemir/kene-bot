/**
 * Merkezi etkileşim yönlendiricisi:
 * - Slash komutları (merkezi yetki + #kenes-komut-odasi middleware'i ile)
 * - Autocomplete (assets/ yerel görsel önerileri)
 * - Seçilebilir menüler (ticket kategorisi seçimi, yetkili hazır cevapları)
 * - Kalıcı butonlar (DM memnuniyet puanı, ticket yetkili çağırma/kapatma, 5/5 oylama, 4/5 seçim)
 * - Modal formları (ticket ön başvuru formu, veto gerekçesi)
 */
import { Events, MessageFlags, type Client, type Interaction } from 'discord.js';
import { commandMap } from '../commands';
import { handleCharterModal } from '../commands/tuzukDuzenle';
import { handleElectionButton } from '../services/electionService';
import { handleProposalButton, handleProposalModal } from '../services/proposalService';
import {
  callStaff,
  closeTicket,
  deleteTicket,
  handleTicketRating,
  promptTicketModal,
  sendCannedResponse,
  submitTicketModal,
} from '../services/ticketService';
import { scanAssetFiles } from '../utils/assetLoader';
import { safeReply } from '../utils/embeds';
import { createLogger } from '../utils/logger';
import { enforceCommandAccess } from '../utils/permissions';

const log = createLogger('interaction');

function parsePositiveInt(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function registerInteractionEvent(client: Client): void {
  client.on(Events.InteractionCreate, async (interaction: Interaction) => {
    try {
      /* 1) Autocomplete (yerel görsel seçimi) -------------------------- */
      if (interaction.isAutocomplete()) {
        const focused = interaction.options.getFocused(true);
        if (focused.name === 'yerel_gorsel') {
          const query = focused.value.trim().toLowerCase();
          const choices = scanAssetFiles()
            .filter((name) => !query || name.toLowerCase().includes(query))
            .slice(0, 25)
            .map((name) => ({ name, value: name }));
          await interaction.respond(choices);
        }
        return;
      }

      /* 2) Slash komutları --------------------------------------------- */
      if (interaction.isChatInputCommand()) {
        if (!interaction.inCachedGuild()) {
          await interaction.reply({ content: '⚠️ Bu komut yalnızca bir Discord sunucusu içinde kullanılabilir.', flags: MessageFlags.Ephemeral });
          return;
        }
        const command = commandMap.get(interaction.commandName);
        if (!command) {
          await interaction.reply({ content: '⚠️ Bilinmeyen komut.', flags: MessageFlags.Ephemeral });
          return;
        }
        if (!(await enforceCommandAccess(interaction, command.policy))) return;
        await command.execute(interaction);
        return;
      }

      /* 3) Seçilebilir menüler (destek kategorisi & hazır cevaplar) ---- */
      if (interaction.isStringSelectMenu()) {
        if (!interaction.inCachedGuild()) return;
        const [scope, action, arg1] = interaction.customId.split(':');

        if (scope === 'ticket' && action === 'select' && interaction.values[0]) {
          return await promptTicketModal(interaction, interaction.values[0]);
        }
        if (scope === 'ticket' && action === 'canned' && interaction.values[0]) {
          const id = parsePositiveInt(arg1);
          if (id) return await sendCannedResponse(interaction, id, interaction.values[0]);
        }
        return;
      }

      /* 4) Kalıcı butonlar --------------------------------------------- */
      if (interaction.isButton()) {
        const [scope, action, arg1, arg2] = interaction.customId.split(':');

        // #7 DM üzerinden gelen memnuniyet değerlendirmesi (sunucu dışında çalışır!)
        if (scope === 'ticket' && action === 'rate') {
          const id = parsePositiveInt(arg1);
          const stars = parsePositiveInt(arg2);
          if (id && stars) return await handleTicketRating(interaction, id, stars);
          return;
        }

        if (!interaction.inCachedGuild()) return;

        // /kenes-kur onay butonları kendi collector'ı tarafından işlenir
        if (scope === 'kur') return;

        if (scope === 'ticket') {
          if (action === 'open' && arg1) return await promptTicketModal(interaction, arg1);
          const id = parsePositiveInt(arg1);
          if (action === 'call' && id) return await callStaff(interaction, id);
          if (action === 'close' && id) return await closeTicket(interaction, id);
          if (action === 'delete' && id) return await deleteTicket(interaction, id);
          return;
        }

        if (scope === 'oneri') {
          const id = parsePositiveInt(arg1);
          if (action && id) return await handleProposalButton(interaction, action, id);
          return;
        }

        if (scope === 'secim' && action === 'vote') {
          const id = parsePositiveInt(arg1);
          if (id && arg2) return await handleElectionButton(interaction, id, arg2);
          return;
        }
        return;
      }

      /* 5) Modal formları ---------------------------------------------- */
      if (interaction.isModalSubmit()) {
        if (!interaction.inCachedGuild()) return;
        const [scope, action, arg1] = interaction.customId.split(':');

        if (scope === 'ticket' && action === 'modal' && arg1) {
          return await submitTicketModal(interaction, arg1);
        }
        if (scope === 'tuzuk' && action === 'modal') {
          return await handleCharterModal(interaction);
        }
        if (scope === 'oneri') {
          const id = parsePositiveInt(arg1);
          if (action && id) return await handleProposalModal(interaction, action, id);
        }
      }
    } catch (err) {
      log.error('Etkileşim işlenirken beklenmeyen hata oluştu.', err);
      if (interaction.isRepliable()) {
        await safeReply(interaction, '❌ İşlem sırasında beklenmeyen bir hata oluştu. Lütfen tekrar deneyin veya yetkiliye bildirin.');
      }
    }
  });
}
