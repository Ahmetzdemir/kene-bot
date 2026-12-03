/**
 * Web Yönetim Paneli Zod doğrulama şemaları.
 */
import { z } from 'zod';
import { STEAM_ID64_REGEX } from '../../services/banService';

const snowflake = z.string().trim().regex(/^\d{17,22}$/, 'Geçersiz Discord ID biçimi.');
const hexColor = z
  .string()
  .trim()
  .regex(/^#?[0-9a-fA-F]{6}$/, 'Renk kodu #RRGGBB biçiminde olmalıdır (örn. #D4A73A).')
  .transform((v) => (v.startsWith('#') ? v.toUpperCase() : `#${v.toUpperCase()}`));

export const loginSchema = z.object({
  password: z.string().min(1, 'Panel şifresi boş bırakılamaz.').max(200),
});

export const sendMessageSchema = z
  .object({
    channelId: snowflake,
    mode: z.enum(['embed', 'plain']).default('embed'),
    title: z.string().trim().max(256, 'Başlık en fazla 256 karakter olabilir.').optional().default(''),
    content: z.string().trim().min(1, 'Mesaj metni boş bırakılamaz.').max(4000, 'Mesaj metni en fazla 4000 karakter olabilir.'),
    color: hexColor.optional().default('#C9A227'),
    pingMode: z.enum(['none', 'everyone', 'here', 'role']).optional().default('none'),
    pingRoleId: z.string().trim().optional().default(''),
    useKenesLogo: z.coerce.boolean().optional().default(true),
    useDefaultBanner: z.coerce.boolean().optional().default(false),
    localAssetName: z.string().trim().max(120).optional().default(''),
  })
  .superRefine((data, ctx) => {
    if (data.mode === 'plain' && data.content.length > 2000) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['content'], message: 'Düz metin mesajı en fazla 2000 karakter olabilir.' });
    }
    if (data.pingMode === 'role' && !/^\d{17,22}$/.test(data.pingRoleId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['pingRoleId'], message: 'Etiketlenecek geçerli bir rol seçin.' });
    }
  });

export const editMessageSchema = z.object({
  channelId: snowflake,
  messageId: snowflake,
  mode: z.enum(['embed', 'plain']).default('embed'),
  title: z.string().trim().max(256, 'Başlık en fazla 256 karakter olabilir.').optional().default(''),
  content: z.string().trim().min(1, 'Yeni metin boş bırakılamaz.').max(4000, 'Metin en fazla 4000 karakter olabilir.'),
  color: hexColor.optional(),
});

export const updateCharterSchema = z.object({
  title: z.string().trim().min(2, 'Başlık en az 2 karakter olmalıdır.').max(200, 'Başlık en fazla 200 karakter olabilir.'),
  body: z.string().trim().max(4000, 'Tüzük metni en fazla 4000 karakter olabilir.').optional().default(''),
  resetToDefault: z.boolean().optional().default(false),
});

export const principleSectionSchema = z.object({
  title: z.string().trim().min(2, 'Bölüm başlığı boş bırakılamaz.').max(256),
  description: z.string().trim().min(10, 'Bölüm metni en az 10 karakter olmalıdır.').max(3900, 'Her bölüm en fazla 3900 karakter olabilir.'),
  color: hexColor.optional().default('#C9A227'),
});

export const updatePrinciplesSchema = z.object({
  sections: z.array(principleSectionSchema).min(1, 'En az 1 bölüm gereklidir.').max(6, 'En fazla 6 bölüm eklenebilir.').optional(),
  resetToDefault: z.boolean().optional().default(false),
});

export const updateRoleSchema = z.object({
  name: z.string().trim().min(1, 'Rol adı boş bırakılamaz.').max(100, 'Rol adı en fazla 100 karakter olabilir.'),
  color: hexColor,
  hoist: z.boolean(),
  mentionable: z.boolean(),
});

export const memberRoleSchema = z.object({
  roleId: snowflake,
  action: z.enum(['add', 'remove']),
});

export const createBanSchema = z.object({
  playerName: z.string().trim().min(1, 'Oyuncu adı gereklidir.').max(64),
  steamId64: z.string().trim().regex(STEAM_ID64_REGEX, 'SteamID64, 7656119 ile başlayan 17 haneli sayı olmalıdır.'),
  reason: z.string().trim().min(3, 'Ban sebebi en az 3 karakter olmalıdır.').max(1000),
  evidenceUrl: z
    .string()
    .trim()
    .url('Geçerli bir kanıt bağlantısı (http/https) girin.')
    .refine((u) => u.startsWith('http://') || u.startsWith('https://'), 'Kanıt bağlantısı http:// veya https:// ile başlamalıdır.'),
});
