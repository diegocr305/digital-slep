-- CreateTable
CREATE TABLE "Subrogation" (
    "id" UUID NOT NULL,
    "absentId" UUID NOT NULL,
    "substituteId" UUID,
    "fromDate" DATE NOT NULL,
    "toDate" DATE,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "document" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedById" UUID,

    CONSTRAINT "Subrogation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Subrogation_absentId_fromDate_idx" ON "Subrogation"("absentId", "fromDate");

-- CreateIndex
CREATE INDEX "Subrogation_substituteId_idx" ON "Subrogation"("substituteId");

-- AddForeignKey
ALTER TABLE "Subrogation" ADD CONSTRAINT "Subrogation_absentId_fkey" FOREIGN KEY ("absentId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subrogation" ADD CONSTRAINT "Subrogation_substituteId_fkey" FOREIGN KEY ("substituteId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

