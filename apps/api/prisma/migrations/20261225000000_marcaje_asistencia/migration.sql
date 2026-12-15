-- CreateTable
CREATE TABLE "AttendanceSite" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "radiusM" INTEGER NOT NULL DEFAULT 100,
    "accuracyTolM" INTEGER NOT NULL DEFAULT 50,
    "maxAccuracyM" INTEGER NOT NULL DEFAULT 150,
    "minIntervalMin" INTEGER NOT NULL DEFAULT 5,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AttendanceSite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceDevice" (
    "id" UUID NOT NULL,
    "siteId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendanceDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendancePin" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "pinHash" TEXT NOT NULL,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AttendancePin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceMark" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "day" DATE NOT NULL,
    "channel" TEXT NOT NULL,
    "deviceId" UUID,
    "siteId" UUID,
    "authMethod" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'VALIDA',
    "geo" TEXT,
    "distanceM" INTEGER,
    "accuracyM" INTEGER,
    "clientKey" TEXT,
    "note" TEXT,
    "prevHash" TEXT,
    "hash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendanceMark_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceDevice_tokenHash_key" ON "AttendanceDevice"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "AttendancePin_userId_key" ON "AttendancePin"("userId");

-- CreateIndex
CREATE INDEX "AttendanceMark_day_idx" ON "AttendanceMark"("day");

-- CreateIndex
CREATE INDEX "AttendanceMark_userId_at_idx" ON "AttendanceMark"("userId", "at");

-- CreateIndex
CREATE INDEX "AttendanceMark_clientKey_day_idx" ON "AttendanceMark"("clientKey", "day");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceMark_userId_day_kind_key" ON "AttendanceMark"("userId", "day", "kind");

-- AddForeignKey
ALTER TABLE "AttendanceDevice" ADD CONSTRAINT "AttendanceDevice_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "AttendanceSite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendancePin" ADD CONSTRAINT "AttendancePin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceMark" ADD CONSTRAINT "AttendanceMark_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceMark" ADD CONSTRAINT "AttendanceMark_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "AttendanceSite"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceMark" ADD CONSTRAINT "AttendanceMark_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "AttendanceDevice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

