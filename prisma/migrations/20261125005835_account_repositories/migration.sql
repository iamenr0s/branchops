-- AlterTable
ALTER TABLE "GitHubAccount" ADD COLUMN     "discoveredAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "GitHubAccountRepository" (
    "githubAccountId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,

    CONSTRAINT "GitHubAccountRepository_pkey" PRIMARY KEY ("githubAccountId","repositoryId")
);

-- CreateIndex
CREATE INDEX "GitHubAccountRepository_repositoryId_idx" ON "GitHubAccountRepository"("repositoryId");

-- AddForeignKey
ALTER TABLE "GitHubAccountRepository" ADD CONSTRAINT "GitHubAccountRepository_githubAccountId_fkey" FOREIGN KEY ("githubAccountId") REFERENCES "GitHubAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GitHubAccountRepository" ADD CONSTRAINT "GitHubAccountRepository_repositoryId_fkey" FOREIGN KEY ("repositoryId") REFERENCES "Repository"("id") ON DELETE CASCADE ON UPDATE CASCADE;
