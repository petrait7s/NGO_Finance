/** One service registry used by every shell. Desktop runs it in the Electron main process behind typed IPC;
 * Android and the browser preview run it in-process. UI code only ever sees the `Services` interface. */
import { Ctx, type Env } from './context';
import { authService } from './services/auth';
import { settingsService, orgService, rolesService, usersService } from './services/admin';
import { membersService, samityService } from './services/members';
import { loansService } from './services/loans';
import { savingsService } from './services/savings';
import { collectionService } from './services/collection';
import { accountsService } from './services/accounts';
import { grantsService } from './services/grants';
import { hrService } from './services/hr';
import { reportsService } from './services/reports';
import { dashboardService } from './services/dashboard';
import { auditService, notificationsService, documentsService, searchService, importService } from './services/platform';
import { syncService } from './services/sync';
import { systemService } from './services/system';

export function createServices(env: Env) {
  const ctx = new Ctx(env);
  return {
    ctx,
    api: {
      auth: authService(ctx), settings: settingsService(ctx), org: orgService(ctx), roles: rolesService(ctx), users: usersService(ctx),
      members: membersService(ctx), samity: samityService(ctx), loans: loansService(ctx), savings: savingsService(ctx), collection: collectionService(ctx),
      accounts: accountsService(ctx), grants: grantsService(ctx), hr: hrService(ctx), reports: reportsService(ctx), dashboard: dashboardService(ctx),
      audit: auditService(ctx), notifications: notificationsService(ctx), documents: documentsService(ctx), search: searchService(ctx), import: importService(ctx),
      sync: syncService(ctx), system: systemService(ctx),
    },
  };
}
type Api = ReturnType<typeof createServices>['api'];
/** Every method becomes async (it may cross an IPC boundary). */
export type Services = { [M in keyof Api]: { [F in keyof Api[M]]: Api[M][F] extends (...a: infer A) => infer R ? (...a: A) => Promise<Awaited<R>> : never } };
export const SERVICE_MODULES = ['auth', 'settings', 'org', 'roles', 'users', 'members', 'samity', 'loans', 'savings', 'collection', 'accounts', 'grants', 'hr', 'reports', 'dashboard', 'audit', 'notifications', 'documents', 'search', 'import', 'sync', 'system'] as const;
