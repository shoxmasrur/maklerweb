ALTER TABLE "Media" ALTER COLUMN "room" SET DEFAULT '';
CREATE UNIQUE INDEX "Media_fileKey_key" ON "Media"("fileKey");
