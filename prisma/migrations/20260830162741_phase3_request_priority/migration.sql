-- CreateEnum
CREATE TYPE "RequestPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');

-- AlterTable
ALTER TABLE "requests" ADD COLUMN     "priority" "RequestPriority" NOT NULL DEFAULT 'MEDIUM';
