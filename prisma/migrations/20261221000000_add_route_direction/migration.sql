-- CreateEnum
CREATE TYPE "RouteDirection" AS ENUM ('UP', 'DOWN', 'BOTH');

-- AlterTable
ALTER TABLE "RouteNode" ADD COLUMN "direction" "RouteDirection" NOT NULL DEFAULT 'BOTH';

-- AlterTable
ALTER TABLE "FloorIcon" ADD COLUMN "direction" "RouteDirection" NOT NULL DEFAULT 'BOTH';
