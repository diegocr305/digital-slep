-- AlterTable
ALTER TABLE "User" ADD COLUMN     "localPositions" TEXT[] DEFAULT ARRAY[]::TEXT[];

