-- DropIndex
DROP INDEX "AdpDocument_planId_kind_key";

-- AlterTable
ALTER TABLE "AdpDocument" ADD COLUMN     "convYear" INTEGER,
ADD COLUMN     "docName" TEXT,
ALTER COLUMN "number" DROP NOT NULL,
ALTER COLUMN "docDate" DROP NOT NULL;

-- AlterTable
ALTER TABLE "AdpEntry" ADD COLUMN     "evalAt6M" TIMESTAMP(3),
ADD COLUMN     "evalAtA" TIMESTAMP(3),
ADD COLUMN     "evalBy6MId" UUID,
ADD COLUMN     "evalByAId" UUID,
ADD COLUMN     "evalDenominator6M" DECIMAL(18,4),
ADD COLUMN     "evalDenominatorA" DECIMAL(18,4),
ADD COLUMN     "evalFoundation6M" TEXT,
ADD COLUMN     "evalFoundationA" TEXT,
ADD COLUMN     "evalNumerator6M" DECIMAL(18,4),
ADD COLUMN     "evalNumeratorA" DECIMAL(18,4),
ADD COLUMN     "evalResult6M" DECIMAL(18,4),
ADD COLUMN     "evalResultA" DECIMAL(18,4),
ADD COLUMN     "reportComment" TEXT;

-- CreateIndex
CREATE INDEX "AdpDocument_planId_kind_idx" ON "AdpDocument"("planId", "kind");

