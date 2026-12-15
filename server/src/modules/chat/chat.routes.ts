import { Router } from 'express';
import { optionalProtect } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { asyncHandler } from '../../utils/async-handler.js';
import { chatController, type ChatController } from './chat.controller.js';
import { chatMessageSchemas, getConversationSchemas } from './chat.schema.js';

export const createChatRouter = (controller: ChatController): Router => {
  const router = Router();
  router.post('/stream', optionalProtect, validate(chatMessageSchemas), asyncHandler(controller.stream));
  router.post('/messages', optionalProtect, validate(chatMessageSchemas), asyncHandler(controller.sendMessage));
  router.get('/conversation', optionalProtect, validate(getConversationSchemas), asyncHandler(controller.getConversation));
  router.post('/new', optionalProtect, asyncHandler(controller.newConversation));
  return router;
};

export const chatRouter = createChatRouter(chatController);
