import { UserRole } from '@erd-task/shared';

// Attached to `req.user` by JwtAuthGuard after verifying the access token
// and re-checking the user's current DB state.
export interface AuthenticatedUser {
  id: string;
  role: UserRole;
  companyId: string | null;
  email: string;
  tokenVersion: number;
}
