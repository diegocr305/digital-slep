-- CreateTable
CREATE TABLE "ModuleSetting" (
    "code" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ModuleSetting_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "ModuleGrant" (
    "id" UUID NOT NULL,
    "moduleCode" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "includeChildren" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ModuleGrant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ModuleGrant_kind_ref_idx" ON "ModuleGrant"("kind", "ref");

-- CreateIndex
CREATE UNIQUE INDEX "ModuleGrant_moduleCode_kind_ref_key" ON "ModuleGrant"("moduleCode", "kind", "ref");

