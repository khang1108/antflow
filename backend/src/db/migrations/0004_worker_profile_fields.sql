-- Add organizational and presentation metadata fields to digital_workers

ALTER TABLE digital_workers ADD COLUMN department TEXT NOT NULL DEFAULT '';
ALTER TABLE digital_workers ADD COLUMN summary TEXT NOT NULL DEFAULT '';
ALTER TABLE digital_workers ADD COLUMN accent_color TEXT NOT NULL DEFAULT 'purple';
