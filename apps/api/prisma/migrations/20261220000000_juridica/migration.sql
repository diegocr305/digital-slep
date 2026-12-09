-- CreateTable
CREATE TABLE "LegalCase" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "regime" TEXT,
    "title" TEXT NOT NULL,
    "subject" TEXT,
    "stage" TEXT NOT NULL,
    "rexNumber" TEXT,
    "rexDate" DATE,
    "externalRef" TEXT,
    "reserved" BOOLEAN NOT NULL DEFAULT true,
    "openedAt" DATE NOT NULL,
    "closedAt" TIMESTAMP(3),
    "closeNote" TEXT,
    "folioNext" INTEGER NOT NULL DEFAULT 1,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LegalCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalAccess" (
    "id" UUID NOT NULL,
    "caseId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" TEXT NOT NULL,
    "fromAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "toAt" TIMESTAMP(3),
    "grantedById" UUID NOT NULL,
    "note" TEXT,

    CONSTRAINT "LegalAccess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalParty" (
    "id" UUID NOT NULL,
    "caseId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "run" TEXT,
    "position" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "userId" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegalParty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalHearing" (
    "id" UUID NOT NULL,
    "caseId" UUID NOT NULL,
    "partyId" UUID,
    "kind" TEXT NOT NULL,
    "modality" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "place" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PROGRAMADA',
    "note" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LegalHearing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalDeadline" (
    "id" UUID NOT NULL,
    "caseId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "days" INTEGER,
    "dueDate" DATE NOT NULL,
    "originalDueDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'VIGENTE',
    "provisional" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "doneAt" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegalDeadline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalEvent" (
    "id" UUID NOT NULL,
    "caseId" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" UUID,
    "actorName" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "data" JSONB,

    CONSTRAINT "LegalEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalTemplate" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "folder" TEXT,
    "types" TEXT[],
    "body" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LegalTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalDocument" (
    "id" UUID NOT NULL,
    "caseId" UUID NOT NULL,
    "templateCode" TEXT,
    "templateVersion" INTEGER,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'BORRADOR',
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegalDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalDocumentVersion" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'BORRADOR',
    "reason" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sha256" TEXT,
    "pdfKey" TEXT,
    "folioFrom" INTEGER,
    "folioTo" INTEGER,

    CONSTRAINT "LegalDocumentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalFile" (
    "id" UUID NOT NULL,
    "caseId" UUID NOT NULL,
    "evidenceId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'ANTECEDENTE',
    "folioFrom" INTEGER,
    "folioTo" INTEGER,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegalFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalCounter" (
    "key" TEXT NOT NULL,
    "last" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "LegalCounter_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "LegalCase_code_key" ON "LegalCase"("code");

-- CreateIndex
CREATE INDEX "LegalCase_type_stage_idx" ON "LegalCase"("type", "stage");

-- CreateIndex
CREATE INDEX "LegalCase_closedAt_idx" ON "LegalCase"("closedAt");

-- CreateIndex
CREATE INDEX "LegalAccess_userId_toAt_idx" ON "LegalAccess"("userId", "toAt");

-- CreateIndex
CREATE INDEX "LegalAccess_caseId_role_idx" ON "LegalAccess"("caseId", "role");

-- CreateIndex
CREATE INDEX "LegalParty_caseId_idx" ON "LegalParty"("caseId");

-- CreateIndex
CREATE INDEX "LegalHearing_caseId_scheduledAt_idx" ON "LegalHearing"("caseId", "scheduledAt");

-- CreateIndex
CREATE INDEX "LegalHearing_scheduledAt_idx" ON "LegalHearing"("scheduledAt");

-- CreateIndex
CREATE INDEX "LegalDeadline_status_dueDate_idx" ON "LegalDeadline"("status", "dueDate");

-- CreateIndex
CREATE INDEX "LegalDeadline_caseId_idx" ON "LegalDeadline"("caseId");

-- CreateIndex
CREATE INDEX "LegalEvent_caseId_at_idx" ON "LegalEvent"("caseId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "LegalTemplate_code_key" ON "LegalTemplate"("code");

-- CreateIndex
CREATE INDEX "LegalDocument_caseId_idx" ON "LegalDocument"("caseId");

-- CreateIndex
CREATE UNIQUE INDEX "LegalDocumentVersion_documentId_version_key" ON "LegalDocumentVersion"("documentId", "version");

-- CreateIndex
CREATE INDEX "LegalFile_caseId_idx" ON "LegalFile"("caseId");

-- AddForeignKey
ALTER TABLE "LegalAccess" ADD CONSTRAINT "LegalAccess_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalAccess" ADD CONSTRAINT "LegalAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalParty" ADD CONSTRAINT "LegalParty_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalHearing" ADD CONSTRAINT "LegalHearing_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalDeadline" ADD CONSTRAINT "LegalDeadline_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalEvent" ADD CONSTRAINT "LegalEvent_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalDocument" ADD CONSTRAINT "LegalDocument_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalDocumentVersion" ADD CONSTRAINT "LegalDocumentVersion_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "LegalDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalFile" ADD CONSTRAINT "LegalFile_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegalFile" ADD CONSTRAINT "LegalFile_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "EvidenceFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

