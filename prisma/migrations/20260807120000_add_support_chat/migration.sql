-- Adds in-app "Contact Us" support chat: a SupportAgent identity plus the
-- ability for a Conversation to be a SUPPORT thread (no service provider on
-- the other end) opened by either a consumer or a service provider.

CREATE TYPE "ConversationType" AS ENUM ('SP_CONSUMER', 'SUPPORT');

CREATE TABLE "support_agents" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_agents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "support_agents_email_key" ON "support_agents"("email");

ALTER TABLE "conversations"
    ADD COLUMN "type" "ConversationType" NOT NULL DEFAULT 'SP_CONSUMER',
    ADD COLUMN "requesterId" INTEGER,
    ADD COLUMN "requesterType" TEXT,
    ADD COLUMN "supportAgentId" INTEGER,
    ALTER COLUMN "serviceProviderId" DROP NOT NULL,
    ALTER COLUMN "consumerId" DROP NOT NULL;

CREATE INDEX "conversations_type_requesterId_requesterType_idx"
    ON "conversations"("type", "requesterId", "requesterType");

ALTER TABLE "conversations"
    ADD CONSTRAINT "conversations_supportAgentId_fkey"
    FOREIGN KEY ("supportAgentId") REFERENCES "support_agents"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
