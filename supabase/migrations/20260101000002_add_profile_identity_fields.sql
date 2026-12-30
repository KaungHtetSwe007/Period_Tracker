-- ============================================================================
-- Add Profile Identity Fields (display_name, birth_year, avatar_color)
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS display_name TEXT CHECK (display_name IS NULL OR char_length(display_name) <= 60),
  ADD COLUMN IF NOT EXISTS birth_year SMALLINT CHECK (birth_year IS NULL OR birth_year BETWEEN 1940 AND 2020),
  ADD COLUMN IF NOT EXISTS avatar_color TEXT NOT NULL DEFAULT 'rose' CHECK (avatar_color IN ('rose', 'sage', 'iris', 'ochre', 'slate'));
