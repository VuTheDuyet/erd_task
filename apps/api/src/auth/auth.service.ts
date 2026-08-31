import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { User } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service';
import { AccessTokenPayload } from '../common/types/jwt-payload';
import { parseDurationToMs } from '../common/utils/duration.util';
import { generateOpaqueToken, hashOpaqueToken } from '../common/utils/opaque-token.util';
import { ActivityLogsService } from '../activity-logs/activity-logs.service';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly activityLogsService: ActivityLogsService,
  ) {}

  // Explicit call, not the global ActivityLogInterceptor: /auth/login is
  // @Public(), so req.user isn't set yet when that interceptor runs — see
  // the Phase 5 plan.
  async login(dto: LoginDto, context: { ip?: string; userAgent?: string | null }) {
    const user = await this.prisma.user.findFirst({
      where: { email: dto.email, deletedAt: null },
    });
    // Same message whether the email doesn't exist or the password is
    // wrong — don't help an attacker enumerate registered emails.
    if (!user || !user.isActive || !(await argon2.verify(user.passwordHash, dto.password))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    await this.activityLogsService.record({
      companyId: user.companyId,
      actorId: user.id,
      action: 'LOGIN',
      entityType: 'AUTH_SESSION',
      entityId: null,
      ip: context.ip ?? null,
      userAgent: context.userAgent ?? null,
    });
    return this.issueTokenPair(user);
  }

  async refresh(dto: RefreshTokenDto) {
    const tokenHash = hashOpaqueToken(dto.refreshToken);
    const record = await this.prisma.refreshToken.findFirst({ where: { tokenHash } });
    if (!record) throw new UnauthorizedException('Invalid refresh token');

    if (record.revokedAt) {
      // Reuse of an already-rotated/revoked token — treat as a possible
      // theft and kill the whole token family for this user.
      await this.prisma.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Refresh token has been revoked');
    }
    if (record.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token has expired');
    }

    const user = await this.prisma.user.findFirst({
      where: { id: record.userId, deletedAt: null },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Account is disabled or no longer exists');
    }

    await this.prisma.refreshToken.update({
      where: { id: record.id },
      data: { revokedAt: new Date() },
    });
    return this.issueTokenPair(user);
  }

  async logout(dto: RefreshTokenDto) {
    const tokenHash = hashOpaqueToken(dto.refreshToken);
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const user = await this.prisma.user.findFirst({
      where: { email: dto.email, deletedAt: null, isActive: true },
    });
    // Always respond the same way regardless of whether the email exists.
    if (!user) return;

    const rawToken = generateOpaqueToken();
    const minutes = Number(this.configService.get<string>('PASSWORD_RESET_EXPIRES_IN_MINUTES') ?? '30');
    await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: hashOpaqueToken(rawToken),
        expiresAt: new Date(Date.now() + minutes * 60_000),
      },
    });

    // Phase 2 has no email channel yet (§12 lists email as a later
    // channel) — logged so the flow is usable/testable locally.
    this.logger.log(`Password reset token for ${user.email}: ${rawToken}`);
  }

  async resetPassword(dto: ResetPasswordDto) {
    const tokenHash = hashOpaqueToken(dto.token);
    const record = await this.prisma.passwordResetToken.findFirst({ where: { tokenHash } });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new UnauthorizedException('Invalid or expired reset token');
    }

    const passwordHash = await argon2.hash(dto.newPassword);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: record.userId },
        // Bumping tokenVersion invalidates every access token already
        // issued for this user, not just future ones.
        data: { passwordHash, tokenVersion: { increment: 1 } },
      }),
      this.prisma.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
  }

  private async issueTokenPair(user: User) {
    const payload: AccessTokenPayload = {
      sub: user.id,
      role: user.role,
      companyId: user.companyId,
      tokenVersion: user.tokenVersion,
    };
    const accessToken = await this.jwtService.signAsync(payload);

    const rawRefreshToken = generateOpaqueToken();
    const refreshMs = parseDurationToMs(
      this.configService.get<string>('JWT_REFRESH_EXPIRES_IN') ?? '7d',
    );
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashOpaqueToken(rawRefreshToken),
        expiresAt: new Date(Date.now() + refreshMs),
      },
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        companyId: user.companyId,
      },
    };
  }
}
