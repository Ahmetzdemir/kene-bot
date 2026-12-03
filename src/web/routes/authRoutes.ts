import { Router } from 'express';
import { authController } from '../controllers/panelController';
import { loginRateLimiter, requireCsrf } from '../middleware/auth';

export function createAuthRoutes(): Router {
  const router = Router();
  router.post('/login', loginRateLimiter, authController.login);
  router.post('/refresh', authController.refresh);
  router.post('/logout', requireCsrf, authController.logout);
  return router;
}
