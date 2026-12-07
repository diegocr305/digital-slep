-- AlterTable
ALTER TABLE "SignatureSigner" ADD COLUMN     "capacity" TEXT;

-- CreateTable
CREATE TABLE "CdpRequest" (
    "id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "program" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'BORRADOR',
    "title" TEXT NOT NULL,
    "subsidy" TEXT NOT NULL,
    "requesterId" UUID NOT NULL,
    "requesterName" TEXT NOT NULL,
    "requesterUnit" TEXT,
    "data" JSONB NOT NULL,
    "netAmount" DECIMAL(16,0) NOT NULL,
    "taxAmount" DECIMAL(16,0) NOT NULL,
    "totalAmount" DECIMAL(16,0) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "route" JSONB NOT NULL DEFAULT '[]',
    "formNumber" TEXT,
    "assigneeId" UUID,
    "assigneeName" TEXT,
    "returnedFrom" TEXT,
    "returnedReason" TEXT,
    "returnedFields" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "CdpRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CdpVersion" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "totalAmount" DECIMAL(16,0) NOT NULL,
    "substantiveHash" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CdpVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CdpApproval" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "stage" TEXT NOT NULL,
    "approverId" UUID NOT NULL,
    "approverName" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "reason" TEXT,
    "substantiveHash" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CdpApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CdpAttachment" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "evidenceId" UUID NOT NULL,
    "filename" TEXT NOT NULL,
    "addedById" UUID NOT NULL,
    "addedInVersion" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "CdpAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CdpEvent" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "actorId" UUID,
    "actorName" TEXT NOT NULL,
    "capacity" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "fromStatus" TEXT,
    "toStatus" TEXT,
    "nextResponsible" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CdpEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Cdp" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "caseId" UUID,
    "year" INTEGER NOT NULL,
    "program" TEXT NOT NULL,
    "number" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'BORRADOR',
    "activity" TEXT NOT NULL,
    "financing" TEXT NOT NULL,
    "budgetFolio" TEXT NOT NULL,
    "projectCode" TEXT NOT NULL DEFAULT '0',
    "subtitle" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "assignment" TEXT NOT NULL,
    "glosa" TEXT NOT NULL,
    "exerciseYear" INTEGER NOT NULL,
    "totalBudget" DECIMAL(16,0) NOT NULL,
    "committed" DECIMAL(16,0) NOT NULL,
    "actAmount" DECIMAL(16,0) NOT NULL,
    "finalBalance" DECIMAL(16,0) NOT NULL,
    "balanceSource" TEXT NOT NULL,
    "balanceDate" DATE NOT NULL,
    "balanceEvidenceId" UUID,
    "observations" TEXT,
    "issuedAt" TIMESTAMP(3),
    "replacesId" UUID,
    "voidReason" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedById" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Cdp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CdpLine" (
    "id" UUID NOT NULL,
    "cdpId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "rbd" TEXT NOT NULL,
    "subsidy" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amount" DECIMAL(16,0) NOT NULL,

    CONSTRAINT "CdpLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CdpSigner" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "slot" TEXT NOT NULL,
    "capacity" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "validFrom" DATE,
    "validTo" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CdpSigner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CdpCatalog" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "CdpCatalog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CdpRequest_status_idx" ON "CdpRequest"("status");

-- CreateIndex
CREATE INDEX "CdpRequest_requesterId_idx" ON "CdpRequest"("requesterId");

-- CreateIndex
CREATE INDEX "CdpRequest_assigneeId_idx" ON "CdpRequest"("assigneeId");

-- CreateIndex
CREATE UNIQUE INDEX "CdpRequest_year_seq_key" ON "CdpRequest"("year", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "CdpVersion_requestId_version_key" ON "CdpVersion"("requestId", "version");

-- CreateIndex
CREATE INDEX "CdpApproval_requestId_stage_idx" ON "CdpApproval"("requestId", "stage");

-- CreateIndex
CREATE INDEX "CdpApproval_approverId_idx" ON "CdpApproval"("approverId");

-- CreateIndex
CREATE INDEX "CdpAttachment_requestId_idx" ON "CdpAttachment"("requestId");

-- CreateIndex
CREATE INDEX "CdpEvent_requestId_at_idx" ON "CdpEvent"("requestId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "Cdp_caseId_key" ON "Cdp"("caseId");

-- CreateIndex
CREATE INDEX "Cdp_requestId_idx" ON "Cdp"("requestId");

-- CreateIndex
CREATE INDEX "Cdp_status_idx" ON "Cdp"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Cdp_year_program_number_key" ON "Cdp"("year", "program", "number");

-- CreateIndex
CREATE INDEX "CdpLine_cdpId_idx" ON "CdpLine"("cdpId");

-- CreateIndex
CREATE INDEX "CdpSigner_slot_active_idx" ON "CdpSigner"("slot", "active");

-- CreateIndex
CREATE INDEX "CdpSigner_userId_idx" ON "CdpSigner"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CdpCatalog_kind_code_key" ON "CdpCatalog"("kind", "code");

-- AddForeignKey
ALTER TABLE "CdpVersion" ADD CONSTRAINT "CdpVersion_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "CdpRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CdpApproval" ADD CONSTRAINT "CdpApproval_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "CdpRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CdpAttachment" ADD CONSTRAINT "CdpAttachment_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "CdpRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CdpEvent" ADD CONSTRAINT "CdpEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "CdpRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cdp" ADD CONSTRAINT "Cdp_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "CdpRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cdp" ADD CONSTRAINT "Cdp_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "Case"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CdpLine" ADD CONSTRAINT "CdpLine_cdpId_fkey" FOREIGN KEY ("cdpId") REFERENCES "Cdp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

