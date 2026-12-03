import type { Client } from 'discord.js';
import { Router } from 'express';
import multer from 'multer';
import { createPanelController } from '../controllers/panelController';
import { requireAuth, requireCsrf } from '../middleware/auth';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024, files: 2 },
});

const mediaFields = upload.fields([
  { name: 'image', maxCount: 1 },
  { name: 'video', maxCount: 1 },
]);

export function createApiRoutes(client: Client): Router {
  const router = Router();
  const ctrl = createPanelController(client);

  router.use(requireAuth, requireCsrf);

  router.get('/guilds', ctrl.listGuilds);
  router.get('/guilds/:guildId/overview', ctrl.overview);

  // Kanallar, duyuru / mesaj gönderme ve mevcut bot mesajı düzenleme
  router.get('/guilds/:guildId/channels', ctrl.listChannels);
  router.get('/guilds/:guildId/channels/:channelId/messages', ctrl.listBotMessages);
  router.post('/guilds/:guildId/messages', mediaFields, ctrl.sendMessage);
  router.patch('/guilds/:guildId/messages', ctrl.editMessage);

  // Uzaktan metin düzenleme (Tüzük, İlkeler ve Çalışma Mantığı, Destek Paneli)
  router.get('/guilds/:guildId/charter', ctrl.getCharter);
  router.put('/guilds/:guildId/charter', ctrl.updateCharter);
  router.get('/guilds/:guildId/principles', ctrl.getPrinciples);
  router.put('/guilds/:guildId/principles', ctrl.updatePrinciples);
  router.post('/guilds/:guildId/ticket-panel/refresh', ctrl.refreshTicketPanel);

  // Roller & Üyeler
  router.get('/guilds/:guildId/roles', ctrl.listRoles);
  router.patch('/guilds/:guildId/roles/:roleId', ctrl.updateRole);
  router.get('/guilds/:guildId/members', ctrl.listMembers);
  router.post('/guilds/:guildId/members/:memberId/roles', ctrl.setMemberRole);

  // Ortak Ban, Ticket ve 5/5 Oylama
  router.get('/guilds/:guildId/bans', ctrl.listBans);
  router.post('/guilds/:guildId/bans', mediaFields, ctrl.createBan);
  router.delete('/guilds/:guildId/bans/:banId', ctrl.deleteBan);
  router.get('/guilds/:guildId/tickets', ctrl.listTickets);
  router.get('/guilds/:guildId/proposals', ctrl.listProposals);

  return router;
}
