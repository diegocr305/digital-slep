-- La persona elige si marca entrada o salida y puede marcar varias veces al día: ya no hay una sola entrada y una sola salida por día.
DROP INDEX "AttendanceMark_userId_day_kind_key";
CREATE INDEX "AttendanceMark_userId_day_idx" ON "AttendanceMark"("userId", "day");
