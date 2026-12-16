import { Router } from 'express';
import { protectAdmin } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { asyncHandler } from '../../utils/async-handler.js';
import { showsController } from './shows.controller.js';
import { addShowSchemas, getShowSchemas } from './shows.schema.js';

export const showsRouter = Router();

showsRouter.get('/nowshowing', protectAdmin, asyncHandler(showsController.nowPlaying));
showsRouter.post('/addshow', protectAdmin, validate(addShowSchemas), asyncHandler(showsController.addShow));
showsRouter.get('/all', asyncHandler(showsController.listMovies));
showsRouter.get('/catalog', asyncHandler(showsController.catalog));
showsRouter.get('/:movieId', validate(getShowSchemas), asyncHandler(showsController.getShow));
