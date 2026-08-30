// Mirrors the `UserRole` enum in prisma/schema.prisma. Kept as a plain TS
// enum (not imported from @prisma/client) so apps/web can use it without
// depending on the Prisma client.
export enum UserRole {
  SUPER_ADMIN = 'SUPER_ADMIN',
  COMPANY_ADMIN = 'COMPANY_ADMIN',
  DEPARTMENT_MEMBER = 'DEPARTMENT_MEMBER',
  VIEWER = 'VIEWER',
}
