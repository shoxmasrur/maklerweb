ALTER TABLE "Listing" ADD COLUMN "rejectReason" TEXT,
ADD COLUMN "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE UNIQUE INDEX "OwnershipDocument_fileKey_key" ON "OwnershipDocument"("fileKey");
