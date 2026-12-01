import initSqlJs from 'sql.js';
import { writeFileSync, mkdirSync } from 'node:fs';
import { SqlJsAdapter, createDb, migrate } from '@microflow/data';
import { createServices, seedDemo, hashPassword, verifyPassword } from '@microflow/core';

export async function run(out: string) {
  const SQL = await initSqlJs();
  const adapter = new SqlJsAdapter(SQL);
  await migrate(adapter);
  const { ctx } = createServices({ adapter, db: createDb(adapter), deviceId: 'seed-cli', platform: 'web', appVersion: 'cli', hashPassword, verifyPassword });
  const t0 = Date.now();
  const r = await seedDemo(ctx, { passwordHash: await hashPassword('Demo@1234') }, (p) => process.stdout.write(`\r${p.pct}% ${p.phase}`.padEnd(60)));
  mkdirSync(out.replace(/[/\\][^/\\]+$/, ''), { recursive: true });
  writeFileSync(out, await adapter.exportBytes());
  console.log(`\nSeeded ${r.members} members, ${r.loans} loans, ${r.records} records in ${((Date.now() - t0) / 1000).toFixed(1)}s → ${out}`);
}
