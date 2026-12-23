import { Router } from 'express';
import * as authController from '../controllers/auth.controller.js';
import { createLoginRateLimit } from '../middleware/loginRateLimit.js';

export function createAdminAuthRouter(): Router {
  const router = Router();
  router.post('/login', createLoginRateLimit(), authController.login);
  router.post('/refresh', authController.refresh);
  router.post('/logout', authController.logout);
  router.get('/me', authController.me);
  return router;
}
