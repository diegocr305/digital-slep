-- Cada sede puede enviar sus comprobantes desde su propia casilla de Google (clave de aplicación cifrada), para repartir la cuota diaria de envío.
ALTER TABLE "AttendanceSite" ADD COLUMN "mailUser" TEXT, ADD COLUMN "mailFromName" TEXT, ADD COLUMN "mailPassEnc" TEXT;
