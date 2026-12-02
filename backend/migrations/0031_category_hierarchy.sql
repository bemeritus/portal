-- Optional one-level category hierarchy. Existing categories remain top-level;
-- a category becomes a subcategory only when parent_id is explicitly set.
ALTER TABLE categories
    ADD COLUMN parent_id UUID REFERENCES categories(id) ON DELETE RESTRICT;

CREATE INDEX categories_parent_idx ON categories (parent_id);

ALTER TABLE categories
    ADD CONSTRAINT categories_not_own_parent CHECK (parent_id IS NULL OR parent_id <> id);
