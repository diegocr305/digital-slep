-- Jefatura directa de cada funcionario: base de la derivación jerárquica (permisos, rectificación de asistencia).
-- Solo agrega una columna opcional: compatible con la versión anterior de la aplicación.
-- AlterTable
ALTER TABLE "User" ADD COLUMN     "managerId" UUID;
-- CreateIndex
CREATE INDEX "User_managerId_idx" ON "User"("managerId");
-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Nadie puede ser su propia jefatura (los ciclos más largos los valida la aplicación).
ALTER TABLE "User" ADD CONSTRAINT "User_manager_not_self" CHECK ("managerId" IS NULL OR "managerId" <> "id");
