-- 1. Add profile avatar_url column
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_url TEXT;

-- 2. Create gift_messages table for admin-sent pop-up care notes
CREATE TABLE IF NOT EXISTS public.gift_messages (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  title             TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body              TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  is_read           BOOLEAN NOT NULL DEFAULT false,
  read_at           TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_gift_messages_unread
  ON public.gift_messages (is_read, created_at DESC)
  WHERE is_read = false;

ALTER TABLE public.gift_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gift_messages FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS gift_messages_select_own ON public.gift_messages;
CREATE POLICY gift_messages_select_own ON public.gift_messages
  FOR SELECT
  TO authenticated
  USING (recipient_user_id IS NULL OR recipient_user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS gift_messages_update_read_own ON public.gift_messages;
CREATE POLICY gift_messages_update_read_own ON public.gift_messages
  FOR UPDATE
  TO authenticated
  USING (recipient_user_id IS NULL OR recipient_user_id = (SELECT auth.uid()))
  WITH CHECK (recipient_user_id IS NULL OR recipient_user_id = (SELECT auth.uid()));
