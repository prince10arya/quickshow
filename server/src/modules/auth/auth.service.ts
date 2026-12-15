import bcrypt from 'bcryptjs';
import { ApiError } from '../../utils/api-error.js';
import { usersRepository } from '../users/users.repository.js';
import type { PublicUser } from '../users/users.types.js';
import type { LoginBody, RegisterBody } from './auth.schema.js';
import type { NewSession, SessionMeta } from './auth.types.js';
import { sessionsService } from './sessions.service.js';

const BCRYPT_ROUNDS = 10;

export type LoginResult = { user: PublicUser; session: NewSession };

export const authService = {
  async register(input: RegisterBody, meta: SessionMeta = {}): Promise<LoginResult> {
    if (await usersRepository.findByEmail(input.email)) {
      throw new ApiError(409, 'Email already registered', 'EMAIL_TAKEN');
    }
    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    const user = await usersRepository.create({ ...input, passwordHash });
    return { user, session: await sessionsService.create(user._id, meta) };
  },

  async login(input: LoginBody, meta: SessionMeta = {}): Promise<LoginResult> {
    const record = await usersRepository.findByEmail(input.email);
    if (!record || !(await bcrypt.compare(input.password, record.passwordHash))) {
      throw ApiError.unauthorized('Invalid credentials');
    }
    const { passwordHash: _omit, ...user } = record;
    return { user, session: await sessionsService.create(user._id, meta) };
  },

  /** Ends the session behind a cookie token. A missing token is not an error. */
  async logout(token: string | undefined): Promise<void> {
    if (token) await sessionsService.destroy(token);
  },

  async getProfile(userId: string): Promise<PublicUser> {
    const user = await usersRepository.findById(userId);
    if (!user) throw ApiError.notFound('User not found');
    return user;
  },
};
