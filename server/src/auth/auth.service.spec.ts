import { ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';

/** Mirrors AuthService's refresh-token hashing (SHA-256, not bcrypt). */
const sha256 = (token: string) => createHash('sha256').update(token).digest('hex');

describe('AuthService', () => {
  let service: AuthService;
  let jwtService: JwtService;

  const prismaMock = {
    user: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  };

  const baseUser = {
    id: 'user-1',
    email: 'jane@example.com',
    name: 'Jane',
    role: Role.LEARNER,
    passwordHash: '',
    refreshTokenHash: null as string | null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prismaMock },
        {
          provide: JwtService,
          useValue: {
            signAsync: jest.fn().mockResolvedValue('signed-token'),
            verifyAsync: jest.fn(),
          },
        },
        {
          provide: ConfigService,
          useValue: { get: jest.fn((_key: string, fallback: string) => fallback) },
        },
      ],
    }).compile();

    service = moduleRef.get(AuthService);
    jwtService = moduleRef.get(JwtService);
  });

  describe('register', () => {
    it('creates a learner, returns public user + token pair, stores refresh hash', async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);
      prismaMock.user.create.mockResolvedValue(baseUser);
      prismaMock.user.update.mockResolvedValue(baseUser);

      const result = await service.register({
        email: 'jane@example.com',
        name: 'Jane',
        password: 'password123',
      });

      expect(result.user).toEqual({
        id: 'user-1',
        email: 'jane@example.com',
        name: 'Jane',
        role: Role.LEARNER,
      });
      expect(result.tokens).toEqual({
        accessToken: 'signed-token',
        refreshToken: 'signed-token',
      });
      // the refresh token hash must be persisted for rotation
      expect(prismaMock.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-1' },
          data: { refreshTokenHash: expect.any(String) },
        }),
      );
      // and the response must never leak the password hash
      expect(result.user).not.toHaveProperty('passwordHash');
    });

    it('rejects duplicate emails with 409', async () => {
      prismaMock.user.findUnique.mockResolvedValue(baseUser);

      await expect(
        service.register({ email: 'jane@example.com', name: 'Jane', password: 'password123' }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('login', () => {
    it('returns tokens for valid credentials', async () => {
      const user = { ...baseUser, passwordHash: await bcrypt.hash('correct-pass', 4) };
      prismaMock.user.findUnique.mockResolvedValue(user);
      prismaMock.user.update.mockResolvedValue(user);

      const result = await service.login({ email: 'jane@example.com', password: 'correct-pass' });

      expect(result.tokens.accessToken).toBe('signed-token');
    });

    it('rejects a wrong password with the same error as an unknown email', async () => {
      const user = { ...baseUser, passwordHash: await bcrypt.hash('correct-pass', 4) };
      prismaMock.user.findUnique.mockResolvedValueOnce(user).mockResolvedValueOnce(null);

      await expect(service.login({ email: 'jane@example.com', password: 'wrong' })).rejects.toThrow(
        UnauthorizedException,
      );
      await expect(
        service.login({ email: 'nobody@example.com', password: 'whatever' }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('refresh (rotation)', () => {
    it('issues a new pair when the presented token matches the stored hash', async () => {
      (jwtService.verifyAsync as jest.Mock).mockResolvedValue({
        sub: 'user-1',
        email: 'jane@example.com',
        role: Role.LEARNER,
      });
      const user = {
        ...baseUser,
        refreshTokenHash: sha256('the-current-refresh-token'),
      };
      prismaMock.user.findUnique.mockResolvedValue(user);
      prismaMock.user.update.mockResolvedValue(user);

      const tokens = await service.refresh('the-current-refresh-token');

      expect(tokens).toEqual({ accessToken: 'signed-token', refreshToken: 'signed-token' });
      // rotation: a NEW hash replaces the old one
      expect(prismaMock.user.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { refreshTokenHash: expect.any(String) } }),
      );
    });

    it('detects reuse of a rotated token and revokes the session', async () => {
      (jwtService.verifyAsync as jest.Mock).mockResolvedValue({
        sub: 'user-1',
        email: 'jane@example.com',
        role: Role.LEARNER,
      });
      // stored hash belongs to a NEWER token than the one presented
      const user = { ...baseUser, refreshTokenHash: sha256('newer-token') };
      prismaMock.user.findUnique.mockResolvedValue(user);
      prismaMock.user.update.mockResolvedValue(user);

      await expect(service.refresh('old-stolen-token')).rejects.toThrow(ForbiddenException);
      // the whole session is revoked as a precaution
      expect(prismaMock.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { refreshTokenHash: null },
      });
    });

    it('rejects tokens that fail signature verification', async () => {
      (jwtService.verifyAsync as jest.Mock).mockRejectedValue(new Error('bad signature'));

      await expect(service.refresh('garbage')).rejects.toThrow(UnauthorizedException);
    });

    it('rejects refresh after logout (no stored hash)', async () => {
      (jwtService.verifyAsync as jest.Mock).mockResolvedValue({
        sub: 'user-1',
        email: 'jane@example.com',
        role: Role.LEARNER,
      });
      prismaMock.user.findUnique.mockResolvedValue({ ...baseUser, refreshTokenHash: null });

      await expect(service.refresh('previously-valid')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('logout', () => {
    it('nulls the stored refresh hash', async () => {
      prismaMock.user.update.mockResolvedValue(baseUser);

      await service.logout('user-1');

      expect(prismaMock.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { refreshTokenHash: null },
      });
    });
  });
});
