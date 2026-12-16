import { z } from 'zod';

export const setPreferenceSchemas = {
  body: z.object({
    key: z.string().trim().min(1).max(60),
    value: z.string().trim().min(1).max(60),
    polarity: z.enum(['positive', 'negative']).default('positive'),
  }),
};

export const removePreferenceSchemas = {
  params: z.object({ id: z.uuid({ error: 'Preference id must be a UUID.' }) }),
};

export const learningSettingsSchemas = {
  body: z.object({ implicitLearning: z.boolean() }),
};

export type SetPreferenceBody = z.output<typeof setPreferenceSchemas.body>;
