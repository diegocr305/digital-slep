-- CreateTable
CREATE TABLE "Procedure" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "dimensions" JSONB NOT NULL DEFAULT '{}',
    "volume" INTEGER NOT NULL DEFAULT 0,
    "pattern" TEXT NOT NULL,
    "wave" TEXT NOT NULL,
    "system" TEXT,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Procedure_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Procedure_code_key" ON "Procedure"("code");

-- CreateIndex
CREATE INDEX "Procedure_wave_idx" ON "Procedure"("wave");

-- CreateIndex
CREATE INDEX "Procedure_area_idx" ON "Procedure"("area");

