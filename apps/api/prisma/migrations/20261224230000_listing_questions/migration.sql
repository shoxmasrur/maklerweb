CREATE TABLE "ListingQuestion" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "answer" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ListingQuestion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ListingQuestion_applicationId_idx" ON "ListingQuestion"("applicationId");
ALTER TABLE "ListingQuestion" ADD CONSTRAINT "ListingQuestion_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;
