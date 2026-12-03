-- Firma electrónica simple (Ley 19.799 art. 2 f) y verificación por código QR.
-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "verificationCode" TEXT;

-- AlterTable
ALTER TABLE "SignatureSigner" ADD COLUMN     "authAt" TIMESTAMP(3),
ADD COLUMN     "authMethod" TEXT,
ADD COLUMN     "declaration" TEXT,
ADD COLUMN     "documentSha256" TEXT,
ADD COLUMN     "ip" TEXT,
ADD COLUMN     "userAgent" TEXT,
ADD COLUMN     "userId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "Document_verificationCode_key" ON "Document"("verificationCode");

-- CreateIndex
CREATE INDEX "SignatureSigner_userId_status_idx" ON "SignatureSigner"("userId", "status");

