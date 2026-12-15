import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/api-error.js';
import { usersRepository } from '../users/users.repository.js';
import type { PublicUser } from '../users/users.types.js';
import type { AccessTokenPayload, AuthResult, TokenClaims } from './auth.types.js';
import type { LoginBody, RegisterBody } from './auth.schema.js';

const ISSUER = 'quickshow';
const BCRYPT_ROUNDS = 10;

export const signAccessToken = (claims: TokenClaims): string =>
  jwt.sign(claims, env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '15m', issuer: ISSUER });

export const signRefreshToken = (claims: TokenClaims): string =>
  jwt.sign(claims, env.JWT_REFRESH_SECRET, { algorithm: 'HS256', expiresIn: '7d', issuer: ISSUER });

export const verifyAccessToken = (token: string): AccessTokenPayload =>
  jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'], issuer: ISSUER }) as AccessTokenPayload;

export const verifyRefreshToken = (token: string): AccessTokenPayload =>
  jwt.verify(token, env.JWT_REFRESH_SECRET, { algorithms: ['HS256'], issuer: ISSUER }) as AccessTokenPayload;

const issueTokens = (user: PublicUser): AuthResult => {
  const claims: TokenClaims = { sub: user._id, role: user.role };
  return { accessToken: signAccessToken(claims), refreshToken: signRefreshToken(claims) };
};

export const authService = {
  async register(input: RegisterBody): Promise<AuthResult & { user: PublicUser }> {
    if (await usersRepository.findByEmail(input.email)) {
      throw new ApiError(409, 'Email already registered', 'EMAIL_TAKEN');
    }
    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    const user = await usersRepository.create({ ...input, passwordHash });
    return { user, ...issueTokens(user) };
  },

  async login(input: LoginBody): Promise<AuthResult & { user: PublicUser }> {
    const record = await usersRepository.findByEmail(input.email);
    if (!record || !(await bcrypt.compare(input.password, record.passwordHash))) {
      throw ApiError.unauthorized('Invalid credentials');
    }
    const { passwordHash: _omit, ...user } = record;
    return { user, ...issueTokens(user) };
  },

  async refresh(refreshToken: string | undefined): Promise<AuthResult> {
    if (!refreshToken) throw ApiError.unauthorized('No refresh token');
    let decoded: AccessTokenPayload;
    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch {
      throw ApiError.unauthorized('Invalid or expired refresh token');
    }
    const user = await usersRepository.findById(decoded.sub);
    if (!user) throw ApiError.unauthorized('User not found');
    return issueTokens(user);
  },

  async getProfile(userId: string): Promise<PublicUser> {
    const user = await usersRepository.findById(userId);
    if (!user) throw ApiError.notFound('User not found');
    return user;
  },
};
