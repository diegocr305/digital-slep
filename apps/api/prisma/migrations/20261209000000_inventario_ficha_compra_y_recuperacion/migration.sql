-- Inventario TI: ficha del equipo, datos de la compra y casos de recuperación de equipos de personas desvinculadas. Solo agrega columnas opcionales y tablas nuevas.
-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "accessories" TEXT,
ADD COLUMN     "accountCode" TEXT,
ADD COLUMN     "acquisitionId" UUID,
ADD COLUMN     "color" TEXT,
ADD COLUMN     "deliveredAt" DATE,
ADD COLUMN     "externalKey" TEXT,
ADD COLUMN     "hostname" TEXT,
ADD COLUMN     "purchaseValue" DECIMAL(14,2),
ADD COLUMN     "site" TEXT,
ADD COLUMN     "usefulLifeYears" INTEGER,
ADD COLUMN     "warranty" TEXT,
ADD COLUMN     "yearsInUse" INTEGER;

-- CreateTable
CREATE TABLE "AssetAcquisition" (
    "id" UUID NOT NULL,
    "purchaseOrder" TEXT NOT NULL,
    "orderDate" DATE,
    "supplier" TEXT,
    "supplierRun" TEXT,
    "dispatchGuide" TEXT,
    "dispatchDate" DATE,
    "subsidy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssetAcquisition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EquipmentRecovery" (
    "id" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "caseId" UUID,
    "status" TEXT NOT NULL DEFAULT 'ABIERTO',
    "source" TEXT NOT NULL DEFAULT 'DESVINCULACION',
    "reason" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" UUID,
    "notes" TEXT,

    CONSTRAINT "EquipmentRecovery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AssetAcquisition_purchaseOrder_key" ON "AssetAcquisition"("purchaseOrder");

-- CreateIndex
CREATE UNIQUE INDEX "EquipmentRecovery_caseId_key" ON "EquipmentRecovery"("caseId");

-- CreateIndex
CREATE INDEX "EquipmentRecovery_status_openedAt_idx" ON "EquipmentRecovery"("status", "openedAt");

-- CreateIndex
CREATE INDEX "EquipmentRecovery_userId_idx" ON "EquipmentRecovery"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_externalKey_key" ON "Asset"("externalKey");

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_acquisitionId_fkey" FOREIGN KEY ("acquisitionId") REFERENCES "AssetAcquisition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentRecovery" ADD CONSTRAINT "EquipmentRecovery_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentRecovery" ADD CONSTRAINT "EquipmentRecovery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Un solo caso de recuperación abierto por equipo.
CREATE UNIQUE INDEX "EquipmentRecovery_asset_open" ON "EquipmentRecovery"("assetId") WHERE "status" = 'ABIERTO';
