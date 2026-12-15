-- CreateTable
CREATE TABLE "AdpMedium" (
    "id" UUID NOT NULL,
    "indicatorId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "AdpMedium_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdpDelivery" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "hito" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'BORRADOR',
    "submittedAt" TIMESTAMP(3),
    "submittedById" UUID,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdpDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdpEntry" (
    "id" UUID NOT NULL,
    "deliveryId" UUID NOT NULL,
    "indicatorId" UUID NOT NULL,
    "numerator" DECIMAL(18,4),
    "denominator" DECIMAL(18,4),
    "result" DECIMAL(18,4),
    "assumptionApplies" BOOLEAN NOT NULL DEFAULT false,
    "assumptionName" TEXT,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdpEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdpFile" (
    "id" UUID NOT NULL,
    "entryId" UUID NOT NULL,
    "mediumId" UUID,
    "kind" TEXT NOT NULL DEFAULT 'MEDIO',
    "name" TEXT NOT NULL,
    "evidenceId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "current" BOOLEAN NOT NULL DEFAULT true,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdpFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdpEvent" (
    "id" UUID NOT NULL,
    "deliveryId" UUID NOT NULL,
    "indicatorId" UUID,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" UUID,
    "actorName" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "note" TEXT,

    CONSTRAINT "AdpEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdpDocument" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "docDate" DATE NOT NULL,
    "evidenceId" UUID NOT NULL,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdpDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AdpMedium_indicatorId_year_position_key" ON "AdpMedium"("indicatorId", "year", "position");

-- CreateIndex
CREATE UNIQUE INDEX "AdpDelivery_planId_year_hito_key" ON "AdpDelivery"("planId", "year", "hito");

-- CreateIndex
CREATE UNIQUE INDEX "AdpEntry_deliveryId_indicatorId_key" ON "AdpEntry"("deliveryId", "indicatorId");

-- CreateIndex
CREATE INDEX "AdpFile_entryId_mediumId_kind_idx" ON "AdpFile"("entryId", "mediumId", "kind");

-- CreateIndex
CREATE INDEX "AdpEvent_deliveryId_at_idx" ON "AdpEvent"("deliveryId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "AdpDocument_planId_kind_key" ON "AdpDocument"("planId", "kind");

-- AddForeignKey
ALTER TABLE "AdpMedium" ADD CONSTRAINT "AdpMedium_indicatorId_fkey" FOREIGN KEY ("indicatorId") REFERENCES "MonitoringIndicator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdpDelivery" ADD CONSTRAINT "AdpDelivery_planId_fkey" FOREIGN KEY ("planId") REFERENCES "MonitoringPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdpEntry" ADD CONSTRAINT "AdpEntry_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "AdpDelivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdpFile" ADD CONSTRAINT "AdpFile_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "AdpEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdpFile" ADD CONSTRAINT "AdpFile_mediumId_fkey" FOREIGN KEY ("mediumId") REFERENCES "AdpMedium"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdpFile" ADD CONSTRAINT "AdpFile_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "EvidenceFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdpEvent" ADD CONSTRAINT "AdpEvent_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "AdpDelivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdpDocument" ADD CONSTRAINT "AdpDocument_planId_fkey" FOREIGN KEY ("planId") REFERENCES "MonitoringPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdpDocument" ADD CONSTRAINT "AdpDocument_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "EvidenceFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

