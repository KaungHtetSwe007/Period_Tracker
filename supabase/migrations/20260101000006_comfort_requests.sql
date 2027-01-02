CREATE TABLE IF NOT EXISTS public.comfort_requests (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_type TEXT NOT NULL CHECK (char_length(request_type) BETWEEN 1 AND 64),
  label        TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  is_done      BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_comfort_requests_created
  ON public.comfort_requests (is_done, created_at DESC);

ALTER TABLE public.comfort_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comfort_requests FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS comfort_requests_select_own ON public.comfort_requests;
CREATE POLICY comfort_requests_select_own ON public.comfort_requests
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS comfort_requests_insert_own ON public.comfort_requests;
CREATE POLICY comfort_requests_insert_own ON public.comfort_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));
