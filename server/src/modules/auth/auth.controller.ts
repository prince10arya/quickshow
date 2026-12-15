import type { CookieOptions, Request, Response } from 'express';
import { env } from '../../config/env.js';
import { getValidated } from '../../middlewares/validate.middleware.js';
import { ApiError } from '../../utils/api-error.js';
import { authService } from './auth.service.js';
import type { loginSchemas, registerSchemas } from './auth.schema.js';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

const cookieOptions: CookieOptions = {
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: 'none',
  maxAge: SEVEN_DAYS_MS,
};

export const authController = {
  async register(req: Request, res: Response) {
    const { body } = getValidated<typeof registerSchemas>(req);
    const { user, accessToken, refreshToken } = await authService.register(body);
    res.cookie('refreshToken', refreshToken, cookieOptions);
    res.status(201).json({ success: true, accessToken, user });
  },

  async login(req: Request, res: Response) {
    const { body } = getValidated<typeof loginSchemas>(req);
    const { user, accessToken, refreshToken } = await authService.login(body);
    res.cookie('refreshToken', refreshToken, cookieOptions);
    res.json({ success: true, accessToken, user });
  },

  async refresh(req: Request, res: Response) {
    const { accessToken, refreshToken } = await authService.refresh(req.cookies?.refreshToken);
    res.cookie('refreshToken', refreshToken, cookieOptions);
    res.json({ success: true, accessToken });
  },

  logout(_req: Request, res: Response) {
    res.clearCookie('refreshToken', {
      httpOnly: true,
      sameSite: 'strict',
      secure: env.NODE_ENV === 'production',
    });
    res.json({ success: true, message: 'Logged out' });
  },

  async me(req: Request, res: Response) {
    if (!req.user) throw ApiError.unauthorized('Authentication required');
    const user = await authService.getProfile(req.user.sub);
    res.json({ success: true, user });
  },
};
