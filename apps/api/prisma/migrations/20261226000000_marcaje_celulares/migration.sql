-- CreateTable
CREATE TABLE "AttendancePhone" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "keyHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "AttendancePhone_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AttendancePhone_keyHash_idx" ON "AttendancePhone"("keyHash");

-- CreateIndex
CREATE UNIQUE INDEX "AttendancePhone_userId_keyHash_key" ON "AttendancePhone"("userId", "keyHash");

-- AddForeignKey
ALTER TABLE "AttendancePhone" ADD CONSTRAINT "AttendancePhone_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

