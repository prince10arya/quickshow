import { Router } from 'express';
import { protect } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { asyncHandler } from '../../utils/async-handler.js';
import { preferenceController } from './preference.controller.js';
import { learningSettingsSchemas, removePreferenceSchemas, setPreferenceSchemas } from './preference.schema.js';

export const preferenceRouter = Router();

preferenceRouter.get('/', protect, asyncHandler(preferenceController.list));
preferenceRouter.put('/', protect, validate(setPreferenceSchemas), asyncHandler(preferenceController.set));
preferenceRouter.get('/learning', protect, asyncHandler(preferenceController.learningSettings));
preferenceRouter.put('/learning', protect, validate(learningSettingsSchemas), asyncHandler(preferenceController.setLearning));
preferenceRouter.post('/learning/reset', protect, asyncHandler(preferenceController.resetLearning));
preferenceRouter.delete('/learning/history', protect, asyncHandler(preferenceController.deleteLearningHistory));
preferenceRouter.delete('/:id', protect, validate(removePreferenceSchemas), asyncHandler(preferenceController.remove));
