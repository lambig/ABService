import assert from 'node:assert/strict';
import pg from 'pg';
import { production } from './relay.mjs';

assert.equal(process.env.PUBLIC_REBUILD_ENABLED, 'true');
const wake = production(process.env);
const db = new pg.Client({ keepAlive: true, keepAliveInitialDelayMillis: 30000, connectionTimeoutMillis: 15000 });
const disconnected = () => {
  console.error('Public change listener disconnected; restart to reconcile');
  process.exit(1);
};
db.on('error', disconnected);
db.on('end', disconnected);
db.on('notification', () => { void wake(); });
try {
  await db.connect();
  await db.query('LISTEN public_data_commit');
  // Reconcile only after LISTEN commits, closing the startup race.
  await wake();
} catch {
  disconnected();
}
