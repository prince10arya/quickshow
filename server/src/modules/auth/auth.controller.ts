import type { Request, Response } from 'express';
import { getValidated } from '../../middlewares/validate.middleware.js';
import { ApiError } from '../../utils/api-error.js';
import { authService } from './auth.service.js';
import type { loginSchemas, registerSchemas } from './auth.schema.js';

export const authController = {
  async register(req: Request, res: Response) {
    const { body } = getValidated<typeof registerSchemas>(req);
    const { user, token } = await authService.register(body);
    res.status(201).json({ success: true, user, token });
  },

  async login(req: Request, res: Response) {
    const { body } = getValidated<typeof loginSchemas>(req);
    const { user, token } = await authService.login(body);
    res.json({ success: true, user, token });
  },

  async me(req: Request, res: Response) {
    if (!req.user) throw ApiError.of('UNAUTHORIZED');
    const user = await authService.getProfile(req.user.sub);
    res.json({ success: true, user });
  },
};
