/**
 * API for crop buyers, agriculture traders and middlemen (role 'buyer').
 *
 * GET /api/buyer/dashboard: every farmer with the crops they show to buyers, each crop
 * with its varieties, land and quantity. Buyers then chat with or call a farmer
 * (see routes/chat.ts).
 */
import express from 'express';
import type { Response } from 'express';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../auth.ts';
import { findUserById, listMarketFarmers } from '../db.ts';

export function createBuyerRouter(): express.Router {
  const router = express.Router();
  router.use(requireAuth, requireRole('buyer'));

  router.get('/dashboard', (req: AuthenticatedRequest, res: Response) => {
    const buyer = req.authUser ? findUserById(req.authUser.id) : undefined;
    if (!buyer) {
      res.status(404).json({ error: 'Buyer profile not found' });
      return;
    }
    res.json({ farmers: listMarketFarmers() });
  });

  return router;
}
