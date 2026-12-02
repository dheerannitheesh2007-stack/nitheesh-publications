import { createClient } from '@libsql/client';
import { initializeSchema, setTestDatabaseClient } from '../config/db.js';

export async function setupTestSqlite() {
  const client = createClient({ url: ':memory:' });
  setTestDatabaseClient(client, 'nitheesh_publications_test');
  await initializeSchema(client);

  return {
    client,
    async cleanup() {
      setTestDatabaseClient(null);
      if (typeof client.close === 'function') {
        client.close();
      }
    },
  };
}
