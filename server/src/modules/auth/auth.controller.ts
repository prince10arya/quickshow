import type { Request, Response } from 'express';
import { env } from '../../config/env.js';
import { getValidated } from '../../middlewares/validate.middleware.js';
import { ApiError } from '../../utils/api-error.js';
import { SESSION_COOKIE, sessionCookieClearOptions, sessionCookieOptions } from './auth-cookie.js';
import { authService } from './auth.service.js';
import type { loginSchemas, registerSchemas } from './auth.schema.js';
import type { NewSession, SessionMeta } from './auth.types.js';

const sessionMeta = (req: Request): SessionMeta => ({
  userAgent: req.get('user-agent'),
  ip: req.ip,
});

const setSessionCookie = (res: Response, session: NewSession): void => {
  res.cookie(SESSION_COOKIE, session.token, sessionCookieOptions(env.NODE_ENV, session.expiresAt.getTime() - Date.now()));
};

export const authController = {
  async register(req: Request, res: Response) {
    const { body } = getValidated<typeof registerSchemas>(req);
    // A new login never reuses an old session: end any session this browser still holds.
    await authService.logout(req.cookies?.[SESSION_COOKIE]);
    const { user, session } = await authService.register(body, sessionMeta(req));
    setSessionCookie(res, session);
    res.status(201).json({ success: true, user });
  },

  async login(req: Request, res: Response) {
    const { body } = getValidated<typeof loginSchemas>(req);
    await authService.logout(req.cookies?.[SESSION_COOKIE]);
    const { user, session } = await authService.login(body, sessionMeta(req));
    setSessionCookie(res, session);
    res.json({ success: true, user });
  },

  async logout(req: Request, res: Response) {
    await authService.logout(req.cookies?.[SESSION_COOKIE]);
    res.clearCookie(SESSION_COOKIE, sessionCookieClearOptions(env.NODE_ENV));
    res.json({ success: true, message: 'Logged out' });
  },

  async me(req: Request, res: Response) {
    if (!req.user) throw ApiError.unauthorized('Authentication required');
    const user = await authService.getProfile(req.user.sub);
    res.json({ success: true, user });
  },
};
