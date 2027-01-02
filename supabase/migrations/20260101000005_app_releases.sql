CREATE TABLE IF NOT EXISTS public.app_releases (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  platform            TEXT NOT NULL UNIQUE CHECK (platform IN ('android', 'ios')),
  latest_version      TEXT NOT NULL CHECK (char_length(latest_version) BETWEEN 1 AND 32),
  latest_version_code INTEGER NOT NULL CHECK (latest_version_code >= 1),
  download_url        TEXT NOT NULL CHECK (char_length(download_url) BETWEEN 8 AND 2048),
  release_notes       TEXT NOT NULL DEFAULT '',
  force_update        BOOLEAN NOT NULL DEFAULT false,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.app_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_releases FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS app_releases_public_read ON public.app_releases;
CREATE POLICY app_releases_public_read ON public.app_releases
  FOR SELECT
  TO anon, authenticated
  USING (true);
