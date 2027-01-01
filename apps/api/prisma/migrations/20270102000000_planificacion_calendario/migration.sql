-- CreateTable
CREATE TABLE "PlanningActivity" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "startTime" TEXT,
    "endTime" TEXT,
    "category" TEXT NOT NULL DEFAULT 'INTERNA',
    "kind" TEXT NOT NULL DEFAULT 'ACTIVIDAD',
    "status" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "responsible" TEXT,
    "place" TEXT,
    "notes" TEXT,
    "createdById" UUID,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlanningActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlanningActivity_startDate_endDate_idx" ON "PlanningActivity"("startDate", "endDate");