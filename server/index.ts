import { initDatabase } from './db.js';
import { seedDatabaseIfEmpty } from './seed.js';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT ?? 4310);

const db = initDatabase();
seedDatabaseIfEmpty(db);

const app = createApp();
app.listen(PORT, '127.0.0.1', () => {
  console.log(`[SocialGrid API] Listening on http://127.0.0.1:${PORT}`);
});
