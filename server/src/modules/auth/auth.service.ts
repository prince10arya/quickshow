import bcrypt from 'bcryptjs';
import { ApiError } from '../../utils/api-error.js';
import { usersRepository } from '../users/users.repository.js';
import type { PublicUser } from '../users/users.types.js';
import type { LoginBody, RegisterBody } from './auth.schema.js';
import type { LoginResult } from './auth.types.js';
import { tokenService } from './token.service.js';

const BCRYPT_ROUNDS = 10;

export const authService = {
  async register(input: RegisterBody): Promise<LoginResult> {
    if (await usersRepository.findByEmail(input.email)) {
      throw ApiError.of('EMAIL_TAKEN');
    }
    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    const user = await usersRepository.create({ ...input, passwordHash });
    return { user, token: tokenService.sign(user) };
  },

  async login(input: LoginBody): Promise<LoginResult> {
    const record = await usersRepository.findByEmail(input.email);
    if (!record || !(await bcrypt.compare(input.password, record.passwordHash))) {
      throw ApiError.of('INVALID_CREDENTIALS');
    }
    const { passwordHash: _omit, ...user } = record;
    return { user, token: tokenService.sign(user) };
  },

  async getProfile(userId: string): Promise<PublicUser> {
    const user = await usersRepository.findById(userId);
    if (!user) throw ApiError.of('USER_NOT_FOUND');
    return user;
  },
};
