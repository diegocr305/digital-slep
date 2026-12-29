-- AlterTable
ALTER TABLE "AttendanceMark" ADD COLUMN     "phoneKeyHash" TEXT;

-- CreateTable
CREATE TABLE "AttendanceMarkReview" (
    "id" UUID NOT NULL,
    "markId" UUID NOT NULL,
    "reviewerId" UUID NOT NULL,
    "result" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendanceMarkReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AttendanceMark_phoneKeyHash_day_idx" ON "AttendanceMark"("phoneKeyHash", "day");

-- CreateIndex
CREATE INDEX "AttendanceMarkReview_markId_idx" ON "AttendanceMarkReview"("markId");

-- AddForeignKey
ALTER TABLE "AttendanceMarkReview" ADD CONSTRAINT "AttendanceMarkReview_markId_fkey" FOREIGN KEY ("markId") REFERENCES "AttendanceMark"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceMarkReview" ADD CONSTRAINT "AttendanceMarkReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;