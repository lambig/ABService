import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import test from 'node:test';
import pg from 'pg';

// Run only against a disposable local database with the listener dependencies installed.
test('the generation trigger emits once after commit and never on rollback', { timeout: 15000 }, async t => {
  assert.equal(process.env.PGHOST, '127.0.0.1');
  const listener = new pg.Client();
  const writer = new pg.Client();
  await listener.connect();
  t.after(() => listener.end());
  await writer.connect();
  t.after(() => writer.end());
  const migration = file => readFileSync(new URL('../../../backend/src/main/resources/db/migration/' + file, import.meta.url), 'utf8');
  await writer.query('CREATE SCHEMA notification_test; SET search_path = notification_test');
  for (const table of ['album', 'track', 'track_tune', 'tune', 'album_external_audio', 'article',
    'article_album_reference', 'article_tag', 'article_tag_link', 'site_content']) {
    await writer.query(`CREATE TABLE ${table} (id int)`);
  }
  await writer.query(migration('V47__Track_public_data_generation.sql'));
  await writer.query(migration('V66__Notify_public_data_commit.sql'));
  await listener.query('LISTEN public_data_commit');
  const events = [];
  listener.on('notification', msg => events.push(msg.payload));
  await writer.query('BEGIN; INSERT INTO album VALUES (1); ROLLBACK; BEGIN; INSERT INTO track VALUES (2); DELETE FROM article');
  await listener.query('SELECT 1');
  assert.deepEqual(events, []);
  const received = once(listener, 'notification');
  await writer.query('COMMIT');
  await received;
  await listener.query('SELECT 1');
  assert.deepEqual(events, ['']);
});
