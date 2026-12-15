import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import { serve } from 'inngest/express';
import { env } from './config/env.js';
import { inngest } from './config/inngest.js';
import { functions } from './jobs/expiry.jobs.js';
import { globalErrorHandler, notFoundHandler } from './middlewares/error.middleware.js';
import { originGuard } from './middlewares/origin-guard.middleware.js';
import { requestId } from './middlewares/request-id.middleware.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { stripeWebhookHandler } from './modules/bookings/stripe-webhook.controller.js';
import { bookingsRouter } from './modules/bookings/bookings.routes.js';
import { chatRouter } from './modules/chat/chat.routes.js';
import { reservationsRouter } from './modules/reservations/reservations.routes.js';
import { showsRouter } from './modules/shows/shows.routes.js';
import { usersRouter } from './modules/users/users.routes.js';

/** Builds the Express app. It never binds a port, so tests can import it directly. */
export const createApp = (): Express => {
  const app = express();

  // First, so every response (including Stripe webhook errors) carries an id.
  app.use(requestId);

  // Stripe needs the raw body to verify the signature, so it is mounted before express.json().
  app.use('/api/stripe', express.raw({ type: 'application/json' }), stripeWebhookHandler);

  app.use(express.json());
  app.use(cors({ origin: env.CLIENT_ORIGINS.length > 0 ? env.CLIENT_ORIGINS : true, credentials: true }));
  app.use(cookieParser());

  app.use('/api/inngest', serve({ client: inngest, functions }));

  // Browser-facing routes authenticate with a cookie, so state-changing requests must come from the client origin.
  const csrf = originGuard(env.CLIENT_ORIGINS);
  app.use('/api/auth', csrf, authRouter);
  app.use('/api/shows', csrf, showsRouter);
  app.use('/api/bookings', csrf, bookingsRouter);
  app.use('/api/reservations', csrf, reservationsRouter);
  app.use('/api/admin', csrf, adminRouter);
  app.use('/api/user', csrf, usersRouter);
  app.use('/api/chat', csrf, chatRouter);

  app.get('/', (_req, res) => {
    res.send('<h1>QuickShow API</h1>');
  });

  app.use(notFoundHandler);
  app.use(globalErrorHandler);

  return app;
};

export const app = createApp();
