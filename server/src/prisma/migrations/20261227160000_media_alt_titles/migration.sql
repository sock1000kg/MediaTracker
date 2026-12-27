-- CreateEnum
CREATE TYPE "TitleKind" AS ENUM ('original', 'alternate');

-- CreateTable
CREATE TABLE "MediaAltTitle" (
    "id" UUID NOT NULL,
    "mediaId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "titleKey" TEXT NOT NULL,
    "kind" "TitleKind" NOT NULL DEFAULT 'alternate',
    "language" TEXT,

    CONSTRAINT "MediaAltTitle_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MediaAltTitle_mediaId_idx" ON "MediaAltTitle"("mediaId");

-- CreateIndex
CREATE INDEX "MediaAltTitle_titleKey_idx" ON "MediaAltTitle"("titleKey");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAltTitle_mediaId_titleKey_key" ON "MediaAltTitle"("mediaId", "titleKey");

-- AddForeignKey
ALTER TABLE "MediaAltTitle" ADD CONSTRAINT "MediaAltTitle_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill existing Media.originalTitle rows
INSERT INTO "MediaAltTitle" ("id", "mediaId", "title", "titleKey", "kind")
SELECT
  gen_random_uuid(),
  m."id",
  btrim(m."originalTitle"),
  lower(regexp_replace(btrim(m."originalTitle"), '\s+', ' ', 'g')),
  'original'::"TitleKind"
FROM "Media" m
WHERE m."originalTitle" IS NOT NULL
  AND btrim(m."originalTitle") <> ''
  AND lower(regexp_replace(btrim(m."originalTitle"), '\s+', ' ', 'g'))
      <> lower(regexp_replace(btrim(m."title"), '\s+', ' ', 'g'))
ON CONFLICT ("mediaId", "titleKey") DO NOTHING;

-- AlterTable
ALTER TABLE "Media" DROP COLUMN "originalTitle";
