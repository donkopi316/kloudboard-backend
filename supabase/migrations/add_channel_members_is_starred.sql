-- Add is_starred column to channel_members table to support favorite channels feature

-- Add the column if it doesn't exist
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'channel_members'
    AND column_name = 'is_starred'
  ) THEN
    ALTER TABLE channel_members
    ADD COLUMN is_starred BOOLEAN DEFAULT FALSE;

    -- Create an index for better query performance when filtering starred channels
    CREATE INDEX IF NOT EXISTS idx_channel_members_starred
    ON channel_members(user_id, is_starred)
    WHERE is_starred = TRUE;

    RAISE NOTICE 'Added is_starred column to channel_members table';
  ELSE
    RAISE NOTICE 'is_starred column already exists';
  END IF;
END $$;
