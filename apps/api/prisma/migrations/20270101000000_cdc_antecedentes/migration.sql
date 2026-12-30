-- CreateTable
CREATE TABLE "CdcReport" (
    "id" UUID NOT NULL,
    "indicatorId" UUID NOT NULL,
    "periodKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "numerator" DECIMAL(18,4),
    "denominator" DECIMAL(18,4),
    "result" DECIMAL(18,4),
    "comment" TEXT,
    "status" TEXT NOT NULL DEFAULT 'BORRADOR',
    "source" TEXT NOT NULL DEFAULT 'plataforma',
    "authorId" UUID,
    "submittedAt" TIMESTAMP(3),
    "reviewerId" UUID,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "cureDeadline" DATE,
    "reviewDraft" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CdcReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CdcMonitoring" (
    "id" UUID NOT NULL,
    "indicatorId" UUID NOT NULL,
    "periodKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "numerator" DECIMAL(18,4),
    "denominator" DECIMAL(18,4),
    "result" DECIMAL(18,4),
    "comment" TEXT,
    "authorId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CdcMonitoring_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CdcMediaDelivery" (
    "id" UUID NOT NULL,
    "indicatorId" UUID NOT NULL,
    "mediumCode" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "reviewerId" UUID,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "cureDeadline" DATE,
    "reviewDraft" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CdcMediaDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CdcMediaFile" (
    "id" UUID NOT NULL,
    "deliveryId" UUID NOT NULL,
    "slot" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "current" BOOLEAN NOT NULL DEFAULT true,
    "name" TEXT NOT NULL,
    "evidenceId" UUID NOT NULL,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CdcMediaFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CdcEvent" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "indicatorId" UUID,
    "periodKey" TEXT,
    "mediumCode" TEXT,
    "type" TEXT NOT NULL,
    "actorId" UUID,
    "note" TEXT,
    "data" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CdcEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CdcReport_indicatorId_periodKey_version_key" ON "CdcReport"("indicatorId", "periodKey", "version");

-- CreateIndex
CREATE UNIQUE INDEX "CdcMonitoring_indicatorId_periodKey_version_key" ON "CdcMonitoring"("indicatorId", "periodKey", "version");

-- CreateIndex
CREATE UNIQUE INDEX "CdcMediaDelivery_indicatorId_mediumCode_dueDate_key" ON "CdcMediaDelivery"("indicatorId", "mediumCode", "dueDate");

-- CreateIndex
CREATE INDEX "CdcMediaFile_deliveryId_slot_idx" ON "CdcMediaFile"("deliveryId", "slot");

-- CreateIndex
CREATE INDEX "CdcEvent_planId_indicatorId_createdAt_idx" ON "CdcEvent"("planId", "indicatorId", "createdAt");

-- AddForeignKey
ALTER TABLE "CdcReport" ADD CONSTRAINT "CdcReport_indicatorId_fkey" FOREIGN KEY ("indicatorId") REFERENCES "MonitoringIndicator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CdcMonitoring" ADD CONSTRAINT "CdcMonitoring_indicatorId_fkey" FOREIGN KEY ("indicatorId") REFERENCES "MonitoringIndicator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CdcMediaDelivery" ADD CONSTRAINT "CdcMediaDelivery_indicatorId_fkey" FOREIGN KEY ("indicatorId") REFERENCES "MonitoringIndicator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CdcMediaFile" ADD CONSTRAINT "CdcMediaFile_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "CdcMediaDelivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CdcMediaFile" ADD CONSTRAINT "CdcMediaFile_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "EvidenceFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

