-- CreateTable
CREATE TABLE "OirsRequest" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "trackingCode" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'INGRESADA',
    "channel" TEXT NOT NULL DEFAULT 'CORREO_VERIFICADO',
    "identityValidated" BOOLEAN NOT NULL DEFAULT false,
    "name" TEXT NOT NULL,
    "run" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "subject" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "sensitive" BOOLEAN NOT NULL DEFAULT false,
    "deliveryMode" TEXT NOT NULL DEFAULT 'ELECTRONICA',
    "deliveryStatus" TEXT NOT NULL DEFAULT 'NO_APLICA',
    "dueAt" DATE NOT NULL,
    "internalDueAt" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "OirsRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OirsAssignment" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "assigneeId" UUID NOT NULL,
    "groupKind" TEXT NOT NULL,
    "instruction" TEXT NOT NULL,
    "authorizationReason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "dueAt" DATE NOT NULL,
    "returnReason" TEXT,
    "contribution" TEXT,
    "contributedAt" TIMESTAMP(3),
    "observation" TEXT,
    "assignedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OirsAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OirsResponse" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "templateCode" TEXT,
    "body" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PREPARADA',
    "authorId" UUID NOT NULL,
    "sentAt" TIMESTAMP(3),
    "sendError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OirsResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OirsEvent" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" UUID,
    "actorLabel" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" TEXT,

    CONSTRAINT "OirsEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OirsEmailCode" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "verifiedAt" TIMESTAMP(3),
    "usedAt" TIMESTAMP(3),
    "ipHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OirsEmailCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OirsTemplate" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "validated" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OirsTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OirsSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "validated" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OirsSetting_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "OirsRequest_code_key" ON "OirsRequest"("code");

-- CreateIndex
CREATE UNIQUE INDEX "OirsRequest_trackingCode_key" ON "OirsRequest"("trackingCode");

-- CreateIndex
CREATE INDEX "OirsRequest_status_dueAt_idx" ON "OirsRequest"("status", "dueAt");

-- CreateIndex
CREATE INDEX "OirsRequest_email_idx" ON "OirsRequest"("email");

-- CreateIndex
CREATE UNIQUE INDEX "OirsRequest_year_seq_key" ON "OirsRequest"("year", "seq");

-- CreateIndex
CREATE INDEX "OirsAssignment_assigneeId_status_idx" ON "OirsAssignment"("assigneeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "OirsAssignment_requestId_seq_key" ON "OirsAssignment"("requestId", "seq");

-- CreateIndex
CREATE INDEX "OirsResponse_requestId_idx" ON "OirsResponse"("requestId");

-- CreateIndex
CREATE INDEX "OirsEvent_requestId_at_idx" ON "OirsEvent"("requestId", "at");

-- CreateIndex
CREATE INDEX "OirsEmailCode_email_createdAt_idx" ON "OirsEmailCode"("email", "createdAt");

-- CreateIndex
CREATE INDEX "OirsEmailCode_ipHash_createdAt_idx" ON "OirsEmailCode"("ipHash", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OirsTemplate_code_key" ON "OirsTemplate"("code");

-- AddForeignKey
ALTER TABLE "OirsAssignment" ADD CONSTRAINT "OirsAssignment_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "OirsRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OirsAssignment" ADD CONSTRAINT "OirsAssignment_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OirsResponse" ADD CONSTRAINT "OirsResponse_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "OirsRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OirsEvent" ADD CONSTRAINT "OirsEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "OirsRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

