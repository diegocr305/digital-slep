-- Gestión de Personas: solicitudes de permisos, saldos informados por GDP y festivos. Solo agrega tablas y una columna con valor por defecto.
-- AlterTable
ALTER TABLE "SignatureSigner" ADD COLUMN     "seq" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "LeaveRequest" (
    "id" UUID NOT NULL,
    "caseId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDIENTE_SOLICITANTE',
    "requesterId" UUID NOT NULL,
    "requesterName" TEXT NOT NULL,
    "requesterRun" TEXT NOT NULL,
    "requesterPosition" TEXT,
    "requesterUnit" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "amount" DECIMAL(6,2) NOT NULL,
    "dayPart" TEXT,
    "startTime" TEXT,
    "endTime" TEXT,
    "reason" TEXT,
    "exceptionReason" TEXT,
    "balanceAtRequest" DECIMAL(6,2),
    "rejectedById" UUID,
    "rejectedRole" TEXT,
    "rejectedReason" TEXT,
    "decidedAt" TIMESTAMP(3),
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveBalance" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "base" DECIMAL(6,2) NOT NULL,
    "asOf" TIMESTAMP(3) NOT NULL,
    "importedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaveBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Holiday" (
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Holiday_pkey" PRIMARY KEY ("date")
);

-- CreateIndex
CREATE UNIQUE INDEX "LeaveRequest_caseId_key" ON "LeaveRequest"("caseId");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveRequest_idempotencyKey_key" ON "LeaveRequest"("idempotencyKey");

-- CreateIndex
CREATE INDEX "LeaveRequest_requesterId_status_idx" ON "LeaveRequest"("requesterId", "status");

-- CreateIndex
CREATE INDEX "LeaveRequest_status_idx" ON "LeaveRequest"("status");

-- CreateIndex
CREATE INDEX "LeaveRequest_startDate_endDate_idx" ON "LeaveRequest"("startDate", "endDate");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveBalance_userId_year_kind_key" ON "LeaveBalance"("userId", "year", "kind");

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "Case"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveBalance" ADD CONSTRAINT "LeaveBalance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

