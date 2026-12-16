import type { Request, Response } from 'express';
import { getValidated } from '../../middlewares/validate.middleware.js';
import { showsService } from './shows.service.js';
import type { addShowSchemas, getShowSchemas } from './shows.schema.js';

export const showsController = {
  async nowPlaying(_req: Request, res: Response) {
    const movies = await showsService.getNowPlaying();
    res.json({ success: true, movies });
  },

  async addShow(req: Request, res: Response) {
    const { body } = getValidated<typeof addShowSchemas>(req);
    await showsService.addShow(body);
    res.json({ success: true, message: 'show Added successfully' });
  },

  async listMovies(_req: Request, res: Response) {
    const show = await showsService.getUpcomingMovies();
    res.status(200).json({ success: true, show });
  },

  async catalog(_req: Request, res: Response) {
    const movies = await showsService.getCatalog();
    res.status(200).json({ success: true, movies });
  },

  async getShow(req: Request, res: Response) {
    const { params } = getValidated<typeof getShowSchemas>(req);
    const { movie, dateTime } = await showsService.getMovieShows(params.movieId);
    res.status(200).json({ success: true, movie, dateTime });
  },
};
