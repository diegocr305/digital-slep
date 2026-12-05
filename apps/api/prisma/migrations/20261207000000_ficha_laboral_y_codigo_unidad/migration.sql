-- Ficha laboral del funcionario (carga de GDP) y código estable de unidad. Solo agrega columnas opcionales: compatible con la versión anterior.
-- AlterTable
ALTER TABLE "User" ADD COLUMN     "bienniums" INTEGER,
ADD COLUMN     "bienniumsDate" DATE,
ADD COLUMN     "contractEnd" DATE,
ADD COLUMN     "contractStart" DATE,
ADD COLUMN     "employeeType" TEXT,
ADD COLUMN     "escalafon" TEXT,
ADD COLUMN     "externalRrhhId" INTEGER,
ADD COLUMN     "externalSimpleId" INTEGER,
ADD COLUMN     "extraPositions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "gender" TEXT,
ADD COLUMN     "grade" INTEGER,
ADD COLUMN     "hrNotes" TEXT,
ADD COLUMN     "initials" TEXT,
ADD COLUMN     "legalStatus" TEXT,
ADD COLUMN     "workdayHours" INTEGER;

-- AlterTable
ALTER TABLE "OrgUnit" ADD COLUMN     "code" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "OrgUnit_code_key" ON "OrgUnit"("code");

