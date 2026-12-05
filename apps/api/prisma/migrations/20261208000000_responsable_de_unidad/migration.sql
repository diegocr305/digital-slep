-- Responsable del centro de responsabilidad por unidad (ruta de aprobación de nivel 2). Columna opcional: compatible con la versión anterior.
-- AlterTable
ALTER TABLE "OrgUnit" ADD COLUMN     "responsibleId" UUID;

-- AddForeignKey
ALTER TABLE "OrgUnit" ADD CONSTRAINT "OrgUnit_responsibleId_fkey" FOREIGN KEY ("responsibleId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

