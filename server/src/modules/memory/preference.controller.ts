import type { Request, Response } from 'express';
import { getValidated } from '../../middlewares/validate.middleware.js';
import { ApiError } from '../../utils/api-error.js';
import { learningPrivacyService } from './learning-privacy.service.js';
import { preferenceService } from './preference.service.js';
import type { learningSettingsSchemas, removePreferenceSchemas, setPreferenceSchemas } from './preference.schema.js';

const requireUserId = (req: Request): string => {
  if (!req.user) throw ApiError.of('UNAUTHORIZED');
  return req.user.sub;
};

export const preferenceController = {
  async learningSettings(req: Request, res: Response) {
    res.status(200).json({ success: true, settings: await learningPrivacyService.getSettings(requireUserId(req)) });
  },

  async setLearning(req: Request, res: Response) {
    const { body } = getValidated<typeof learningSettingsSchemas>(req);
    res.status(200).json({ success: true, settings: await learningPrivacyService.setImplicitLearning(requireUserId(req), body.implicitLearning) });
  },

  async resetLearning(req: Request, res: Response) {
    res.status(200).json({ success: true, removed: await learningPrivacyService.resetInferred(requireUserId(req)) });
  },

  async deleteLearningHistory(req: Request, res: Response) {
    res.status(200).json({ success: true, removed: await learningPrivacyService.deleteHistory(requireUserId(req)) });
  },

  async list(req: Request, res: Response) {
    res.status(200).json({ success: true, preferences: await preferenceService.list(requireUserId(req)) });
  },

  async set(req: Request, res: Response) {
    const { body } = getValidated<typeof setPreferenceSchemas>(req);
    res.status(200).json({ success: true, preference: await preferenceService.set(requireUserId(req), body) });
  },

  async remove(req: Request, res: Response) {
    const { params } = getValidated<typeof removePreferenceSchemas>(req);
    await preferenceService.remove(requireUserId(req), params.id);
    res.status(200).json({ success: true, message: 'Preference removed' });
  },
};
