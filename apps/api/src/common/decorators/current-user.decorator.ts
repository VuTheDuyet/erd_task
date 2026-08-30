import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { AuthenticatedUser } from '../types/authenticated-user';

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const request = ctx.switchToHttp().getRequest();
    // Guaranteed set by JwtAuthGuard, which always runs before this
    // decorator resolves on any route that isn't @Public().
    return request.user as AuthenticatedUser;
  },
);
