import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { ClsService } from 'nestjs-cls';
import { UserRole } from '@erd-task/shared';
import { PrismaService } from '../prisma/prisma.service';
import { TENANT_CONTEXT_KEY } from '../prisma/tenant-context';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AccessTokenPayload } from '../types/jwt-payload';
import { AuthenticatedUser } from '../types/authenticated-user';

// Step 1 of the pipeline in docs/AUTH_RBAC_TENANT_STRATEGY.md §2:
// Authentication. Verifies the JWT, then re-checks the live user row
// (active, not soft-deleted, tokenVersion still current) before trusting
// the token's claims — the payload is a cache, not the source of truth.
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly cls: ClsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const token = extractBearerToken(request);
    if (!token) throw new UnauthorizedException('Missing access token');

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }

    // Bypasses the Prisma tenant middleware itself: we don't yet have a CLS
    // context set (that's what we're about to build), and this is a
    // by-primary-key lookup, not attacker-controlled.
    const user = await this.prisma.user.findFirst({
      where: { id: payload.sub, deletedAt: null },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Account is disabled or no longer exists');
    }
    if (user.tokenVersion !== payload.tokenVersion) {
      throw new UnauthorizedException('Token has been revoked');
    }

    const authenticatedUser: AuthenticatedUser = {
      id: user.id,
      role: user.role as UserRole,
      companyId: user.companyId,
      email: user.email,
      tokenVersion: user.tokenVersion,
    };
    request.user = authenticatedUser;

    this.cls.set(TENANT_CONTEXT_KEY, {
      userId: user.id,
      role: user.role,
      companyId: user.companyId,
      bypassTenantFilter: user.role === UserRole.SUPER_ADMIN,
    });

    return true;
  }
}

function extractBearerToken(request: Request): string | undefined {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ')) return undefined;
  return header.slice('Bearer '.length).trim() || undefined;
}
