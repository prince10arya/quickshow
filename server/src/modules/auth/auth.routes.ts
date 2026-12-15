import { Router } from 'express';
import { protect } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { asyncHandler } from '../../utils/async-handler.js';
import { authController } from './auth.controller.js';
import { loginSchemas, registerSchemas } from './auth.schema.js';

export const authRouter = Router();

authRouter.post('/register', validate(registerSchemas), asyncHandler(authController.register));
authRouter.post('/login', validate(loginSchemas), asyncHandler(authController.login));
authRouter.post('/refresh', asyncHandler(authController.refresh));
authRouter.post('/logout', authController.logout);
authRouter.get('/me', protect, asyncHandler(authController.me));
