-- CreateTable
CREATE TABLE "MonitoringPlan" (
    "id" UUID NOT NULL,
    "instrument" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "periodFrom" DATE NOT NULL,
    "periodTo" DATE NOT NULL,
    "cadence" TEXT NOT NULL,
    "periods" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'VIGENTE',
    "owner" TEXT,
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MonitoringPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonitoringIndicator" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "group" TEXT,
    "objective" TEXT,
    "name" TEXT NOT NULL,
    "shortName" TEXT,
    "formula" TEXT,
    "unit" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'percent',
    "goal" TEXT,
    "goalValue" DECIMAL(14,4),
    "weight" DECIMAL(6,2),
    "responsibleUnit" TEXT,
    "numeratorLabel" TEXT,
    "denominatorLabel" TEXT,
    "verification" TEXT,
    "notes" TEXT,
    "extra" JSONB,

    CONSTRAINT "MonitoringIndicator_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonitoringReport" (
    "id" UUID NOT NULL,
    "indicatorId" UUID NOT NULL,
    "periodKey" TEXT NOT NULL,
    "numerator" DECIMAL(18,4),
    "denominator" DECIMAL(18,4),
    "result" DECIMAL(18,4),
    "resultText" TEXT,
    "status" TEXT NOT NULL DEFAULT 'REPORTADO',
    "statusText" TEXT,
    "comment" TEXT,
    "source" TEXT NOT NULL DEFAULT 'plataforma',
    "sourceRef" TEXT,
    "evidenceId" UUID,
    "authorId" UUID,
    "previousId" UUID,
    "reviewerId" UUID,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MonitoringReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MonitoringPlan_code_key" ON "MonitoringPlan"("code");

-- CreateIndex
CREATE INDEX "MonitoringPlan_instrument_idx" ON "MonitoringPlan"("instrument");

-- CreateIndex
CREATE UNIQUE INDEX "MonitoringIndicator_planId_code_key" ON "MonitoringIndicator"("planId", "code");

-- CreateIndex
CREATE INDEX "MonitoringReport_indicatorId_periodKey_idx" ON "MonitoringReport"("indicatorId", "periodKey");

-- AddForeignKey
ALTER TABLE "MonitoringIndicator" ADD CONSTRAINT "MonitoringIndicator_planId_fkey" FOREIGN KEY ("planId") REFERENCES "MonitoringPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonitoringReport" ADD CONSTRAINT "MonitoringReport_indicatorId_fkey" FOREIGN KEY ("indicatorId") REFERENCES "MonitoringIndicator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonitoringReport" ADD CONSTRAINT "MonitoringReport_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "EvidenceFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

