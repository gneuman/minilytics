-- Custom order of the websites list (drag and drop) and pinned sites, which always go first.
ALTER TABLE sites ADD COLUMN position INTEGER;
ALTER TABLE sites ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
