-- CreateTable
CREATE TABLE "AttendancePeriod" (
    "id" UUID NOT NULL,
    "periodFrom" DATE NOT NULL,
    "periodTo" DATE NOT NULL,
    "toleranceMinutes" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ABIERTO',
    "uploadedById" UUID NOT NULL,
    "sourceSha256" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendancePeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceIncidence" (
    "id" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "type" TEXT NOT NULL,
    "entry" TEXT,
    "exit" TEXT,
    "owedMinutes" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "reason" TEXT,
    "justification" TEXT,
    "justifiedAt" TIMESTAMP(3),
    "reviewerId" UUID,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AttendanceIncidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AttendancePeriod_periodFrom_periodTo_key" ON "AttendancePeriod"("periodFrom", "periodTo");

-- CreateIndex
CREATE INDEX "AttendanceIncidence_userId_status_idx" ON "AttendanceIncidence"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceIncidence_periodId_userId_date_key" ON "AttendanceIncidence"("periodId", "userId", "date");

-- AddForeignKey
ALTER TABLE "AttendanceIncidence" ADD CONSTRAINT "AttendanceIncidence_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "AttendancePeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceIncidence" ADD CONSTRAINT "AttendanceIncidence_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

