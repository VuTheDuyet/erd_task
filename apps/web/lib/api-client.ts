import type { ApiResponse } from '@erd-task/shared';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  user: { id: string; email: string; fullName: string; role: string; companyId: string | null };
}

// Minimal fetch wrapper for the Phase 2 login page. Token storage, refresh
// handling, and a proper typed client for every endpoint are frontend
// concerns for later phases (docs/ARCHITECTURE.md — apps/web/lib is where
// that grows).
export async function login(email: string, password: string): Promise<LoginResult> {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = (await res.json()) as ApiResponse<LoginResult>;
  if (!body.success) {
    throw new Error(body.error.message);
  }
  return body.data;
}
