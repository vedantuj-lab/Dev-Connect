-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE 'PROJECT_UPDATED';
ALTER TYPE "ActivityType" ADD VALUE 'PROJECT_DELETED';
ALTER TYPE "ActivityType" ADD VALUE 'PROJECT_IMPORTED';

-- AlterTable
ALTER TABLE "Profile"
ADD COLUMN "avatarPublicId" TEXT,
ADD COLUMN "githubUrl" TEXT,
ADD COLUMN "interests" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "linkedinUrl" TEXT;

-- AlterTable
ALTER TABLE "Project"
ADD COLUMN "description" TEXT,
ADD COLUMN "githubRepoId" TEXT,
ADD COLUMN "imagePublicId" TEXT,
ADD COLUMN "imageUrl" TEXT,
ADD COLUMN "status" "ProjectStatus" NOT NULL DEFAULT 'PUBLISHED';

-- CreateIndex
CREATE INDEX "Project_status_visibility_idx" ON "Project"("status", "visibility");

-- CreateIndex
CREATE UNIQUE INDEX "Project_ownerId_githubRepoId_key" ON "Project"("ownerId", "githubRepoId");
