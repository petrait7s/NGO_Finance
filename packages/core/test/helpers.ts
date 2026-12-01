import initSqlJs from 'sql.js';
import { SqlJsAdapter, createDb, migrate } from '@microflow/data';
import { createServices } from '../src';

/** Fast deterministic test hasher (argon2 is exercised in the platform layer). */
export const testHasher = {
  hashPassword: async (pw: string) => `plain$${pw}`,
  verifyPassword: async (pw: string, h: string) => h === `plain$${pw}`,
};

export async function makeServices(now?: () => Date) {
  const SQL = await initSqlJs();
  const adapter = new SqlJsAdapter(SQL);
  await migrate(adapter);
  const db = createDb(adapter);
  return createServices({ adapter, db, deviceId: 'test-device', platform: 'web', appVersion: 'test', now, ...testHasher });
}
