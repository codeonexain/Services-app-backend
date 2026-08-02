-- CreateTable
CREATE TABLE "search_misses" (
    "id" SERIAL NOT NULL,
    "query" TEXT NOT NULL,
    "city" TEXT,
    "source" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_misses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "search_misses_createdAt_idx" ON "search_misses"("createdAt");

-- CreateIndex
CREATE INDEX "search_misses_query_idx" ON "search_misses"("query");
