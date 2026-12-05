-- CreateTable
CREATE TABLE "School" (
    "id" UUID NOT NULL,
    "rbd" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "School_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchoolDirector" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "phone" TEXT,
    "startedAt" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" DATE,

    CONSTRAINT "SchoolDirector_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstrumentGrant" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "instrument" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "resources" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "canEvaluate" BOOLEAN NOT NULL DEFAULT false,
    "reference" JSONB,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InstrumentGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdpAgreement" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "directorName" TEXT NOT NULL,
    "startYear" INTEGER NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'EN_SEGUIMIENTO',
    "statusNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdpAgreement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdpIndicator" (
    "id" UUID NOT NULL,
    "agreementId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "area" TEXT NOT NULL,
    "objective" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "formula" TEXT,
    "goals" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "weight" DECIMAL(6,4),
    "weightRaw" TEXT,
    "assumptions" TEXT,

    CONSTRAINT "AdpIndicator_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdpVerifier" (
    "id" UUID NOT NULL,
    "indicatorId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "medium" TEXT NOT NULL,
    "technicalNote" TEXT,
    "provisions" TEXT,

    CONSTRAINT "AdpVerifier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvidenceFile" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvidenceFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdpRecord" (
    "id" UUID NOT NULL,
    "agreementId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "verifierId" UUID,
    "previousId" UUID,
    "authorId" UUID NOT NULL,
    "data" JSONB NOT NULL,
    "evidenceId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdpRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "School_rbd_key" ON "School"("rbd");

-- CreateIndex
CREATE INDEX "SchoolDirector_schoolId_endedAt_idx" ON "SchoolDirector"("schoolId", "endedAt");

-- CreateIndex
CREATE INDEX "SchoolDirector_userId_idx" ON "SchoolDirector"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "InstrumentGrant_userId_instrument_role_key" ON "InstrumentGrant"("userId", "instrument", "role");

-- CreateIndex
CREATE UNIQUE INDEX "AdpAgreement_sourceKey_key" ON "AdpAgreement"("sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "AdpIndicator_agreementId_position_key" ON "AdpIndicator"("agreementId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "AdpVerifier_indicatorId_number_key" ON "AdpVerifier"("indicatorId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "EvidenceFile_key_key" ON "EvidenceFile"("key");

-- CreateIndex
CREATE INDEX "AdpRecord_agreementId_year_type_idx" ON "AdpRecord"("agreementId", "year", "type");

-- AddForeignKey
ALTER TABLE "SchoolDirector" ADD CONSTRAINT "SchoolDirector_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolDirector" ADD CONSTRAINT "SchoolDirector_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstrumentGrant" ADD CONSTRAINT "InstrumentGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdpAgreement" ADD CONSTRAINT "AdpAgreement_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdpIndicator" ADD CONSTRAINT "AdpIndicator_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "AdpAgreement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdpVerifier" ADD CONSTRAINT "AdpVerifier_indicatorId_fkey" FOREIGN KEY ("indicatorId") REFERENCES "AdpIndicator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdpRecord" ADD CONSTRAINT "AdpRecord_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "AdpAgreement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdpRecord" ADD CONSTRAINT "AdpRecord_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "EvidenceFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdpRecord" ADD CONSTRAINT "AdpRecord_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

