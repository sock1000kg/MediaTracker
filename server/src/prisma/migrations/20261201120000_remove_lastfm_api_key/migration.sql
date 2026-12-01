-- Last.fm was removed (API keys need Pro since 2026-12-01): drop the enum value and any keys stored for it.
-- Media rows and external ids that mention lastfm are kept (old data).
DELETE FROM "UserAPIKey" WHERE "service"::text = 'lastfm';

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'ApiKeyService' AND e.enumlabel = 'lastfm'
    ) THEN
        ALTER TYPE "ApiKeyService" RENAME TO "ApiKeyService_old";
        CREATE TYPE "ApiKeyService" AS ENUM ('tmdb', 'rawg', 'bgg');
        ALTER TABLE "UserAPIKey"
            ALTER COLUMN "service" TYPE "ApiKeyService" USING "service"::text::"ApiKeyService";
        DROP TYPE "ApiKeyService_old";
    END IF;
END $$;
