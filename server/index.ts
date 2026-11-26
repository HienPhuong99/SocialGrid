import { initDatabase } from './db.js';
import { seedDatabaseIfEmpty } from './seed.js';
import { createApp } from './app.js';
import { runSchedulerTick } from './scheduler.js';
import { jobEngine } from './jobEngine.js';

const PORT = Number(process.env.PORT ?? 4310);

const db = initDatabase();
seedDatabaseIfEmpty(db);

// C5: Lightweight 15s tick for Sandbox scheduled publishing & Graph API overdue verification
let ticking = false; // R15: skip a tick while the previous one (slow Meta calls) is still running
const tickTimer = setInterval(() => {
  if (ticking) return;
  ticking = true;
  void runSchedulerTick(db)
    .then(({ publishedCount, failedCount }) => {
      if (publishedCount > 0 || failedCount > 0) {
        jobEngine.broadcast({ event: 'data:changed', data: { scope: 'scheduled_posts' } });
      }
    })
    .catch(() => {
      // keep server resilient on transient network errors
    })
    .finally(() => {
      ticking = false;
    });
}, 15_000);
tickTimer.unref();

const app = createApp();
app.listen(PORT, '127.0.0.1', () => {
  console.log(`[SocialGrid API] Listening on http://127.0.0.1:${PORT}`);
});
