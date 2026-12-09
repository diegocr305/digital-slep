-- AlterTable
ALTER TABLE "School" ADD COLUMN     "techProfile" JSONB,
ADD COLUMN     "techUpdatedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "TicketCategory" ADD COLUMN     "audience" TEXT NOT NULL DEFAULT 'INTERNO';

-- CreateTable
CREATE TABLE "SchoolStaff" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "roleLabel" TEXT NOT NULL,
    "phone" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SchoolStaff_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SchoolStaff_userId_key" ON "SchoolStaff"("userId");

-- CreateIndex
CREATE INDEX "SchoolStaff_schoolId_idx" ON "SchoolStaff"("schoolId");

-- AddForeignKey
ALTER TABLE "SchoolStaff" ADD CONSTRAINT "SchoolStaff_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SchoolStaff" ADD CONSTRAINT "SchoolStaff_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

