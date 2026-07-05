import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { Role, User } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { JwtPayload } from './strategies/jwt.strategy';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

/**
 * JWT auth with REFRESH TOKEN ROTATION:
 *
 *  - Access token: short-lived (15m), signed with JWT_ACCESS_SECRET, sent on
 *    every request, never stored server-side.
 *  - Refresh token: long-lived (7d), signed with a DIFFERENT secret. Only a
 *    SHA-256 hash of the *current* refresh token is stored on the user row.
 *    (SHA-256, not bcrypt: bcrypt silently truncates input at 72 bytes, and
 *    JWTs for the same user share their first 72 bytes — header + payload
 *    prefix — so bcrypt would match ANY of the user's tokens. Unsalted
 *    SHA-256 is safe here because tokens are high-entropy random-ish blobs,
 *    unlike passwords.)
 *  - On /auth/refresh the presented token must (a) verify cryptographically
 *    and (b) match the stored hash. A new pair is then issued and the stored
 *    hash replaced — so each refresh token works exactly once. A stolen,
 *    already-used token fails step (b), and we revoke the session entirely,
 *    forcing re-login (standard reuse-detection response).
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async register(dto: RegisterDto): Promise<{ user: PublicUser; tokens: TokenPair }> {
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }

    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        name: dto.name,
        passwordHash: await bcrypt.hash(dto.password, 10),
        role: Role.LEARNER,
      },
    });

    const tokens = await this.issueTokens(user);
    return { user: this.toPublicUser(user), tokens };
  }

  async login(dto: LoginDto): Promise<{ user: PublicUser; tokens: TokenPair }> {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    // Same error for "no such user" and "wrong password" — don't leak which.
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const tokens = await this.issueTokens(user);
    return { user: this.toPublicUser(user), tokens };
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(refreshToken, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET', 'dev-refresh-secret'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || !user.refreshTokenHash) {
      throw new ForbiddenException('Session revoked — please log in again');
    }

    const matchesStored = this.hashToken(refreshToken) === user.refreshTokenHash;
    if (!matchesStored) {
      // Valid signature but not the CURRENT token → it was already rotated.
      // Possible token theft: revoke the whole session as a precaution.
      await this.prisma.user.update({
        where: { id: user.id },
        data: { refreshTokenHash: null },
      });
      throw new ForbiddenException('Refresh token reuse detected — session revoked');
    }

    return this.issueTokens(user);
  }

  async logout(userId: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { refreshTokenHash: null },
    });
  }

  async getProfile(userId: string): Promise<PublicUser> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException('User no longer exists');
    }
    return this.toPublicUser(user);
  }

  /** Sign a fresh access+refresh pair and persist the new refresh hash. */
  private async issueTokens(user: User): Promise<TokenPair> {
    const payload: JwtPayload = { sub: user.id, email: user.email, role: user.role };

    // expiresIn is typed as `number | ms.StringValue`; env vars arrive as
    // plain strings ('15m', '7d'), hence the cast.
    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(payload, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET', 'dev-access-secret'),
        expiresIn: this.configService.get<string>(
          'JWT_ACCESS_EXPIRES_IN',
          '15m',
        ) as JwtSignOptions['expiresIn'],
      }),
      // jti makes every refresh token unique. Without it, two tokens signed
      // within the same second (same payload, same iat) are byte-identical —
      // which would make rotation's "old token no longer matches" guarantee
      // silently fail for back-to-back refreshes.
      this.jwtService.signAsync(
        { ...payload, jti: randomUUID() },
        {
          secret: this.configService.get<string>('JWT_REFRESH_SECRET', 'dev-refresh-secret'),
          expiresIn: this.configService.get<string>(
            'JWT_REFRESH_EXPIRES_IN',
            '7d',
          ) as JwtSignOptions['expiresIn'],
        },
      ),
    ]);

    await this.prisma.user.update({
      where: { id: user.id },
      data: { refreshTokenHash: this.hashToken(refreshToken) },
    });

    return { accessToken, refreshToken };
  }

  /** SHA-256 hex digest — see the class doc for why this is not bcrypt. */
  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private toPublicUser(user: User): PublicUser {
    return { id: user.id, email: user.email, name: user.name, role: user.role };
  }
}
