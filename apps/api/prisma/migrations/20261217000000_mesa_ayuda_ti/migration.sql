-- DropForeignKey
ALTER TABLE "TicketEntry" DROP CONSTRAINT "TicketEntry_authorId_fkey";

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "autoClosed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "data" JSONB,
ADD COLUMN     "externalId" TEXT,
ADD COLUMN     "externalRequester" JSONB,
ADD COLUMN     "firstResponseDueAt" TIMESTAMP(3),
ADD COLUMN     "groupId" UUID,
ADD COLUMN     "schoolRbd" TEXT,
ADD COLUMN     "slaPausedAt" TIMESTAMP(3),
ADD COLUMN     "slaPausedMin" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'PLATAFORMA';

-- AlterTable
ALTER TABLE "TicketAgent" ADD COLUMN     "role" TEXT NOT NULL DEFAULT 'AGENTE',
ADD COLUMN     "scope" TEXT NOT NULL DEFAULT 'TODOS',
ADD COLUMN     "signature" TEXT;

-- AlterTable
ALTER TABLE "TicketCategory" ADD COLUMN     "autoClose" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "autoReply" TEXT,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "fields" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "groupId" UUID,
ADD COLUMN     "useOwnSla" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "TicketEntry" ADD COLUMN     "authorLabel" TEXT,
ALTER COLUMN "authorId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "TicketQueue" ADD COLUMN     "copyTeam" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "TicketHours" (
    "id" UUID NOT NULL,
    "queueId" UUID NOT NULL,
    "weekday" INTEGER NOT NULL,
    "startMin" INTEGER NOT NULL,
    "endMin" INTEGER NOT NULL,

    CONSTRAINT "TicketHours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketSla" (
    "id" UUID NOT NULL,
    "queueId" UUID NOT NULL,
    "priority" TEXT NOT NULL,
    "firstResponseMin" INTEGER NOT NULL,
    "resolutionMin" INTEGER NOT NULL,

    CONSTRAINT "TicketSla_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketGroup" (
    "id" UUID NOT NULL,
    "queueId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "TicketGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketGroupMember" (
    "id" UUID NOT NULL,
    "groupId" UUID NOT NULL,
    "userId" UUID NOT NULL,

    CONSTRAINT "TicketGroupMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketReply" (
    "id" UUID NOT NULL,
    "queueId" UUID NOT NULL,
    "ownerId" UUID,
    "title" TEXT NOT NULL,
    "folder" TEXT,
    "body" TEXT NOT NULL,
    "action" TEXT NOT NULL DEFAULT 'NINGUNA',
    "secretHours" INTEGER NOT NULL DEFAULT 24,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "uses" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketReply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TicketHours_queueId_weekday_key" ON "TicketHours"("queueId", "weekday");

-- CreateIndex
CREATE UNIQUE INDEX "TicketSla_queueId_priority_key" ON "TicketSla"("queueId", "priority");

-- CreateIndex
CREATE UNIQUE INDEX "TicketGroup_queueId_name_key" ON "TicketGroup"("queueId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "TicketGroupMember_groupId_userId_key" ON "TicketGroupMember"("groupId", "userId");

-- CreateIndex
CREATE INDEX "TicketReply_queueId_active_idx" ON "TicketReply"("queueId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_source_externalId_key" ON "Ticket"("source", "externalId");

-- AddForeignKey
ALTER TABLE "TicketEntry" ADD CONSTRAINT "TicketEntry_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketHours" ADD CONSTRAINT "TicketHours_queueId_fkey" FOREIGN KEY ("queueId") REFERENCES "TicketQueue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketSla" ADD CONSTRAINT "TicketSla_queueId_fkey" FOREIGN KEY ("queueId") REFERENCES "TicketQueue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketGroup" ADD CONSTRAINT "TicketGroup_queueId_fkey" FOREIGN KEY ("queueId") REFERENCES "TicketQueue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketGroupMember" ADD CONSTRAINT "TicketGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "TicketGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketReply" ADD CONSTRAINT "TicketReply_queueId_fkey" FOREIGN KEY ("queueId") REFERENCES "TicketQueue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Las categorías que ya existían conservan su plazo propio (ahora en horas hábiles); las nuevas usan la política por prioridad.
UPDATE "TicketCategory" SET "useOwnSla" = true;
