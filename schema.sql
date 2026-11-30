
CREATE TABLE IF NOT EXISTS products (product_id TEXT PRIMARY KEY, name TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', launch_date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', indicator TEXT NOT NULL DEFAULT '', custom TEXT NOT NULL DEFAULT '{}', archived INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tracking_products (record_id TEXT PRIMARY KEY, product_id TEXT NOT NULL, name TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', launch_date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', indicator TEXT NOT NULL DEFAULT '', custom TEXT NOT NULL DEFAULT '{}', archived INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL, UNIQUE(product_id,launch_date));
CREATE INDEX IF NOT EXISTS tracking_product_id ON tracking_products(product_id);
CREATE TABLE IF NOT EXISTS sales (product_id TEXT NOT NULL, date TEXT NOT NULL, qty INTEGER NOT NULL, title TEXT NOT NULL DEFAULT '', vendor TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT '', batch_id TEXT NOT NULL, PRIMARY KEY(product_id,date));
DROP INDEX IF EXISTS sales_date;
CREATE TABLE IF NOT EXISTS coverage (date TEXT PRIMARY KEY, complete INTEGER NOT NULL DEFAULT 0, batch_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS imports (id TEXT PRIMARY KEY, filename TEXT NOT NULL, created_at TEXT NOT NULL, mode TEXT NOT NULL, dates TEXT NOT NULL, source_count INTEGER NOT NULL, row_count INTEGER NOT NULL, negatives INTEGER NOT NULL, total INTEGER NOT NULL, hash TEXT NOT NULL, note TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, action TEXT NOT NULL, product_id TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS transfer_guards (id TEXT PRIMARY KEY, ok INTEGER NOT NULL CHECK(ok=1));
CREATE TABLE IF NOT EXISTS login_attempts (key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires INTEGER NOT NULL);
INSERT OR IGNORE INTO settings VALUES ('timezone','America/New_York');
INSERT OR IGNORE INTO tracking_products(record_id,product_id,name,title,url,launch_date,note,indicator,custom,archived,version,updated_at) SELECT product_id||'@'||launch_date,product_id,name,title,url,launch_date,note,indicator,custom,archived,version,updated_at FROM products WHERE NOT EXISTS(SELECT 1 FROM settings WHERE key='tracking_schema_v2');
INSERT OR IGNORE INTO settings VALUES ('tracking_schema_v2','1');
