import * as React from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Button, Caption1, CounterBadge, Menu, MenuDivider, MenuGroup, MenuGroupHeader, MenuItem, MenuItemRadio, MenuList, MenuPopover, MenuTrigger, Text, Tooltip, makeStyles, mergeClasses, tokens, Input, Badge } from '@fluentui/react-components';
import {
  Navigation20Regular, Search20Regular, Subtract16Regular, Maximize16Regular, SquareMultiple16Regular, Dismiss16Regular, Dismiss12Regular, Alert20Regular, CloudCheckmark16Regular, CloudOff16Regular,
  ArrowSync16Regular, Add20Regular, PersonSwap20Regular, SignOut20Regular, LockClosed20Regular, Keyboard20Regular, SlideText20Regular, Translate20Regular, DarkTheme20Regular, Person20Regular, MoreHorizontal24Regular, Alert24Regular,
} from '@fluentui/react-icons';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { mobileNavFor, navFor, NAV_GROUPS, resolvePermissions, type NavItem } from '@microflow/core';
import { useApp } from '../state/store';
import { api, platformKind, onEvent } from '../platform/client';
import { desktop } from '../platform/bridge';
import { useIsMobile, useQ } from '../state/hooks';
import { Avatar, useOrg } from '../components/common';
import { notify } from '../components/feedback';
import { NAV_ICONS, NAV_ICONS_24 } from './icons';
import { CommandPalette, ShortcutSheet } from './Palette';
import { DemoTour } from './Tour';
import { LockScreen } from './Lock';
import { ROUTES } from '../routes';
import { APP_VERSION } from '../version';
import { matchPath } from 'react-router-dom';

const useStyles = makeStyles({
  root: { display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr) auto', gridTemplateColumns: 'minmax(0, 1fr)', height: '100%', overflow: 'hidden' },
  title: { display: 'flex', alignItems: 'center', height: '44px', gap: '8px', paddingLeft: '8px', borderBottom: `1px solid ${tokens.colorNeutralStroke2}`, background: tokens.colorNeutralBackground2 },
  body: { display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', minHeight: 0, minWidth: 0 },
  nav: { width: '248px', borderRight: `1px solid ${tokens.colorNeutralStroke2}`, background: tokens.colorNeutralBackground2, overflowY: 'auto', padding: '8px 6px', transitionProperty: 'width', transitionDuration: '150ms', boxSizing: 'border-box' },
  navC: { width: '52px' },
  group: { padding: '12px 10px 4px', fontSize: tokens.fontSizeBase100, fontWeight: tokens.fontWeightSemibold, color: tokens.colorNeutralForeground3, textTransform: 'uppercase', letterSpacing: '.06em' },
  item: { display: 'flex', alignItems: 'center', gap: '12px', width: '100%', height: '36px', padding: '0 10px', borderRadius: tokens.borderRadiusMedium, border: 'none', background: 'transparent', color: tokens.colorNeutralForeground1, cursor: 'pointer', fontSize: tokens.fontSizeBase300, textAlign: 'left', position: 'relative', fontFamily: 'inherit', ':hover': { background: tokens.colorSubtleBackgroundHover } },
  active: { background: tokens.colorSubtleBackgroundSelected, fontWeight: tokens.fontWeightSemibold, '::before': { content: '""', position: 'absolute', left: 0, top: '9px', bottom: '9px', width: '3px', borderRadius: '2px', background: tokens.colorBrandBackground } },
  main: { display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0, overflow: 'hidden' },
  tabs: { display: 'flex', gap: '2px', padding: '4px 8px 0', borderBottom: `1px solid ${tokens.colorNeutralStroke2}`, background: tokens.colorNeutralBackground2, overflowX: 'auto', flexShrink: 0 },
  tab: { display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 6px 6px 12px', borderRadius: '6px 6px 0 0', cursor: 'pointer', fontSize: tokens.fontSizeBase200, whiteSpace: 'nowrap', color: tokens.colorNeutralForeground2, maxWidth: '200px', ':hover': { background: tokens.colorSubtleBackgroundHover } },
  tabA: { background: tokens.colorNeutralBackground3, color: tokens.colorNeutralForeground1, fontWeight: tokens.fontWeightSemibold, boxShadow: `inset 0 2px 0 ${tokens.colorBrandBackground}` },
  content: { flex: 1, overflow: 'auto', minHeight: 0 },
  status: { display: 'flex', alignItems: 'center', gap: '16px', height: '26px', padding: '0 12px', fontSize: tokens.fontSizeBase100, borderTop: `1px solid ${tokens.colorNeutralStroke2}`, background: tokens.colorNeutralBackground2, color: tokens.colorNeutralForeground3 },
  winBtn: { width: '46px', height: '44px', border: 'none', background: 'transparent', color: tokens.colorNeutralForeground1, display: 'grid', placeItems: 'center', cursor: 'pointer', ':hover': { background: tokens.colorSubtleBackgroundHover } },
  close: { ':hover': { background: '#C42B1C', color: '#fff' } },
  mroot: { display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr) auto', gridTemplateColumns: 'minmax(0, 1fr)', height: '100%', overflow: 'hidden' },
  mhead: { display: 'flex', alignItems: 'center', gap: '8px', padding: 'calc(env(safe-area-inset-top) + 8px) 12px 8px', background: tokens.colorNeutralBackground1, borderBottom: `1px solid ${tokens.colorNeutralStroke2}` },
  bottom: { display: 'grid', gridAutoFlow: 'column', gridAutoColumns: '1fr', paddingBottom: 'env(safe-area-inset-bottom)', background: tokens.colorNeutralBackground1, borderTop: `1px solid ${tokens.colorNeutralStroke2}`, boxShadow: tokens.shadow8 },
  bItem: { display: 'grid', justifyItems: 'center', gap: '2px', padding: '8px 2px 6px', minHeight: '56px', border: 'none', background: 'transparent', color: tokens.colorNeutralForeground3, fontSize: '11px', fontFamily: 'inherit', position: 'relative' },
  bActive: { color: tokens.colorBrandForeground1, fontWeight: tokens.fontWeightSemibold },
  pill: { display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '2px 8px', borderRadius: '10px', fontSize: '11px', fontWeight: 600 },
});

export function useNavItems() {
  const session = useApp((s) => s.session);
  const p = React.useMemo(() => (session ? resolvePermissions(session.roles) : null), [session]);
  return { items: navFor(p), mobile: mobileNavFor(p), perms: p };
}

export function Shell() {
  const mobile = useIsMobile() || platformKind === 'mobile';
  const [palette, setPalette] = React.useState(false);
  const [shortcuts, setShortcuts] = React.useState(false);
  const qc = useQueryClient();
  const setSync = useApp((s) => s.setSync);
  const session = useApp((s) => s.session);
  const setLocked = useApp((s) => s.setLocked);
  const nav = useNavigate();

  // sync status polling + notifications
  React.useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const [st, pending] = await Promise.all([api().settings.all(), api().sync.pendingCount()]);
        if (alive) setSync(st['sync.online'] !== 'false', pending);
      } catch {
        /* session may have ended */
      }
    };
    void tick();
    void api().notifications.generateReminders().catch(() => undefined);
    const t = setInterval(tick, 5000);
    const off = onEvent('sync-status', tick);
    return () => {
      alive = false;
      clearInterval(t);
      off();
    };
  }, [setSync, session?.userId]);

  // global keyboard shortcuts
  React.useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette(true); }
      else if (e.key === 'F1') { e.preventDefault(); setShortcuts(true); }
      else if (e.key === 'F5' && !e.ctrlKey) { e.preventDefault(); void qc.invalidateQueries(); notify('Refreshed', 'info'); }
      else if (e.altKey && e.key.toLowerCase() === 'h') { e.preventDefault(); nav('/'); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') { e.preventDefault(); setLocked(true); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [qc, nav, setLocked]);

  // idle lock after 15 minutes
  React.useEffect(() => {
    let last = Date.now();
    const bump = () => (last = Date.now());
    const evs = ['mousemove', 'keydown', 'touchstart', 'click'];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(() => Date.now() - last > 15 * 60_000 && setLocked(true), 30_000);
    return () => {
      evs.forEach((e) => window.removeEventListener(e, bump));
      clearInterval(t);
    };
  }, [setLocked]);

  // Android hardware back button
  React.useEffect(() => {
    if (platformKind !== 'mobile') return;
    let remove: (() => void) | undefined;
    void import('@capacitor/app').then(({ App }) => App.addListener('backButton', ({ canGoBack }) => (canGoBack && location.hash !== '#/' ? history.back() : App.minimizeApp())).then((h) => (remove = () => void h.remove())));
    void import('@capacitor/splash-screen').then(({ SplashScreen }) => SplashScreen.hide()).catch(() => undefined);
    return () => remove?.();
  }, []);

  return (
    <>
      {mobile ? <MobileShell onSearch={() => setPalette(true)} /> : <DesktopShell onSearch={() => setPalette(true)} onShortcuts={() => setShortcuts(true)} />}
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <ShortcutSheet open={shortcuts} onClose={() => setShortcuts(false)} />
      <DemoTour />
      <LockScreen />
    </>
  );
}

function useBadges() {
  const can = useApp((s) => s.session);
  const inbox = useQ(['badge-inbox'], (a) => a.loans.inbox().then((x) => x.filter((i) => i.canAct).length).catch(() => 0), { refetchInterval: 20000, enabled: !!can });
  const notes = useQ(['badge-notes'], (a) => a.notifications.unread(), { refetchInterval: 20000, enabled: !!can });
  return { approvals: inbox.data ?? 0, notifications: notes.data ?? 0 };
}

function DesktopShell({ onSearch, onShortcuts }: { onSearch: () => void; onShortcuts: () => void }) {
  const s = useStyles();
  const { t } = useTranslation();
  const loc = useLocation();
  const nav = useNavigate();
  const prefCollapsed = useApp((x) => x.navCollapsed);
  const [narrow, setNarrow] = React.useState(() => window.innerWidth < 1180);
  React.useEffect(() => {
    const on = () => setNarrow(window.innerWidth < 1180);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const collapsed = prefCollapsed || narrow;
  const setPref = useApp((x) => x.setPref);
  const tabs = useApp((x) => x.tabs);
  const openTab = useApp((x) => x.openTab);
  const closeTab = useApp((x) => x.closeTab);
  const lang = useApp((x) => x.lang);
  const { items } = useNavItems();
  const badges = useBadges();
  const org = useOrg();
  const d = desktop();
  const [max, setMax] = React.useState(false);
  React.useEffect(() => {
    if (!d) return;
    void d.win.isMaximized().then(setMax);
    return d.win.onMaximize(setMax);
  }, [d]);

  React.useEffect(() => {
    const r = ROUTES.find((x) => matchPath(x.path, loc.pathname));
    if (r) openTab({ path: loc.pathname + loc.search, title: r.title });
    if (r && /\/:(id|samityId)$/.test(r.path) && !loc.pathname.endsWith('/new')) {
      const t0 = setTimeout(() => rememberRecent(loc.pathname, r.title, document.querySelector('#mf-content h1')?.textContent ?? r.title), 900);
      return () => clearTimeout(t0);
    }
    document.title = `${t(r?.title ?? 'MicroFlow')} · ${org.name}`;
  }, [loc.pathname, loc.search, openTab, t, org.name]);

  const groups = Object.keys(NAV_GROUPS).map((g) => ({ g, items: items.filter((i) => i.group === g) })).filter((x) => x.items.length);
  const isActive = (n: NavItem) => (n.path === '/' ? loc.pathname === '/' : loc.pathname === n.path || loc.pathname.startsWith(n.path + '/'));
  const badgeOf = (n: NavItem) => (n.key === 'approvals' ? badges.approvals : n.key === 'notifications' ? badges.notifications : 0);

  return (
    <div className={s.root}>
      <header className={mergeClasses(s.title, d && 'mf-drag')}>
        <Button className="mf-nodrag" appearance="subtle" icon={<Navigation20Regular />} onClick={() => setPref('navCollapsed', !prefCollapsed)} aria-label="Toggle navigation" />
        {org.logo ? <img src={org.logo} alt="" style={{ width: 22, height: 22, objectFit: 'contain' }} /> : <div style={{ width: 22, height: 22, borderRadius: 6, background: tokens.colorBrandBackground, color: '#fff', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 700 }}>{org.short.slice(0, 1)}</div>}
        <Text weight="semibold" truncate wrap={false} style={{ maxWidth: narrow ? 180 : 360 }}>{org.name}</Text>
        {!narrow && <Caption1 style={{ color: tokens.colorNeutralForeground3, whiteSpace: 'nowrap' }}>MicroFlow</Caption1>}
        <div className="mf-nodrag" style={{ flex: 1, display: 'flex', justifyContent: 'center' }}>
          <Input data-tour="search" size="small" readOnly onClick={onSearch} onFocus={(e) => { e.target.blur(); onSearch(); }} contentBefore={<Search20Regular />} contentAfter={<Caption1 style={{ color: tokens.colorNeutralForeground4 }}>Ctrl+K</Caption1>} placeholder={t('Search members, loans, vouchers…')} style={{ width: 'min(480px, 34vw)', minWidth: 160 }} />
        </div>
        <div className="mf-nodrag" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <QuickCreate />
          <Tooltip content={t('Notifications')} relationship="label">
            <Button appearance="subtle" icon={<span style={{ position: 'relative', display: 'inline-flex' }}><Alert20Regular />{badges.notifications > 0 && <CounterBadge count={badges.notifications} size="small" color="danger" style={{ position: 'absolute', top: -6, right: -10 }} />}</span>} onClick={() => nav('/notifications')} />
          </Tooltip>
          <ProfileMenu onShortcuts={onShortcuts} />
        </div>
        {d && (
          <div className="mf-nodrag" style={{ display: 'flex' }}>
            <button className={s.winBtn} onClick={() => d.win.minimize()} aria-label="Minimize"><Subtract16Regular /></button>
            <button className={s.winBtn} onClick={() => d.win.maximize()} aria-label="Maximize">{max ? <SquareMultiple16Regular /> : <Maximize16Regular />}</button>
            <button className={mergeClasses(s.winBtn, s.close)} onClick={() => d.win.close()} aria-label="Close"><Dismiss16Regular /></button>
          </div>
        )}
      </header>
      <div className={s.body}>
        <nav className={mergeClasses(s.nav, collapsed && s.navC)} aria-label="Main navigation" data-tour="nav">
          {groups.map(({ g, items: gi }) => (
            <div key={g} role="group">
              {!collapsed && <div className={s.group}>{lang === 'bn' ? NAV_GROUPS[g].label_bn : NAV_GROUPS[g].label}</div>}
              {collapsed && <div style={{ height: 8 }} />}
              {gi.map((n) => {
                const Icon = NAV_ICONS[n.icon];
                const b = badgeOf(n);
                const btn = (
                  <button key={n.key} className={mergeClasses(s.item, isActive(n) && s.active)} onClick={() => nav(n.path)} aria-current={isActive(n) ? 'page' : undefined}>
                    {Icon && <Icon />}
                    {!collapsed && <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lang === 'bn' ? n.label_bn : n.label}</span>}
                    {b > 0 && (collapsed ? <CounterBadge count={b} size="small" color="danger" style={{ position: 'absolute', top: 2, right: 2 }} /> : <CounterBadge count={b} size="small" appearance="filled" color={n.key === 'approvals' ? 'important' : 'danger'} />)}
                  </button>
                );
                return collapsed ? <Tooltip key={n.key} content={lang === 'bn' ? n.label_bn : n.label} relationship="label" positioning="after">{btn}</Tooltip> : btn;
              })}
            </div>
          ))}
        </nav>
        <main className={s.main}>
          <div className={s.tabs} role="tablist">
            {tabs.map((tb) => {
              const active = tb.path === loc.pathname + loc.search;
              return (
                <div key={tb.path} role="tab" aria-selected={active} className={mergeClasses(s.tab, active && s.tabA)} onClick={() => nav(tb.path)} onAuxClick={() => closeTab(tb.path)} title={tb.path}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{t(tb.title)}</span>
                  <Button size="small" appearance="transparent" icon={<Dismiss12Regular />} aria-label="Close tab" onClick={(e) => { e.stopPropagation(); closeTab(tb.path); if (active) { const rest = tabs.filter((x) => x.path !== tb.path); nav(rest[rest.length - 1]?.path ?? '/'); } }} />
                </div>
              );
            })}
          </div>
          <div className={s.content} id="mf-content"><Outlet /></div>
        </main>
      </div>
      <StatusBar />
    </div>
  );
}

function StatusBar() {
  const s = useStyles();
  const session = useApp((x) => x.session);
  const online = useApp((x) => x.online);
  const pending = useApp((x) => x.pending);
  const lang = useApp((x) => x.lang);
  const setPref = useApp((x) => x.setPref);
  const nav = useNavigate();
  const { t } = useTranslation();
  const toggle = async () => {
    await api().sync.setOnline({ online: !online });
    notify(online ? 'Offline mode – changes will queue' : 'Back online', online ? 'warning' : 'success');
  };
  return (
    <footer className={s.status} data-tour="status">
      <span>{session?.roles.map((r) => (lang === 'bn' ? r.name_bn ?? r.name : r.name)).join(', ')}</span>
      <span>{session?.orgUnitName ?? 'All branches'}</span>
      <span className={s.pill} style={{ background: online ? tokens.colorPaletteGreenBackground1 : tokens.colorPaletteDarkOrangeBackground1, color: online ? tokens.colorPaletteGreenForeground1 : tokens.colorPaletteDarkOrangeForeground1, cursor: 'pointer' }} onClick={toggle} title="Click to toggle (simulated network)">
        {online ? <CloudCheckmark16Regular /> : <CloudOff16Regular />}{t(online ? 'Online' : 'Offline')}
      </span>
      <span style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }} onClick={() => nav('/admin/sync')}><ArrowSync16Regular />{t('Pending sync')}: {pending}</span>
      <span style={{ marginLeft: 'auto', cursor: 'pointer' }} onClick={() => setPref('lang', lang === 'en' ? 'bn' : 'en')}>{lang === 'en' ? 'English' : 'বাংলা'}</span>
      <span>v{APP_VERSION} · {platformKind}</span>
    </footer>
  );
}

export function ProfileMenu({ onShortcuts }: { onShortcuts?: () => void }) {
  const session = useApp((x) => x.session)!;
  const setSession = useApp((x) => x.setSession);
  const setPref = useApp((x) => x.setPref);
  const setTour = useApp((x) => x.setTour);
  const setLocked = useApp((x) => x.setLocked);
  const lang = useApp((x) => x.lang);
  const theme = useApp((x) => x.theme);
  const nav = useNavigate();
  const qc = useQueryClient();
  const { t } = useTranslation();
  const demo = useQ(['demo-users'], (a) => a.auth.demoUsers());
  const switchTo = async (id: string) => {
    const s = await api().auth.loginDemo({ userId: id });
    qc.clear();
    setSession(s);
    nav('/');
    notify(`${s.fullName} · ${s.roles.map((r) => r.name).join(', ')}`, 'success');
  };
  return (
    <Menu checkedValues={{ lang: [lang], theme: [theme] }} onCheckedValueChange={(_, d) => (d.name === 'lang' ? setPref('lang', d.checkedItems[0] as 'en' | 'bn') : setPref('theme', d.checkedItems[0] as 'light'))}>
      <MenuTrigger disableButtonEnhancement>
        <Button appearance="subtle" data-tour="profile" style={{ gap: 8 }}>
          <Avatar name={session.fullName} photo={session.photo} size={28} />
          <span style={{ textAlign: 'left', lineHeight: 1.1 }} className="mf-hide-mobile"><Text size={200} weight="semibold" block>{lang === 'bn' ? session.fullNameBn ?? session.fullName : session.fullName}</Text><Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{session.post}</Caption1></span>
        </Button>
      </MenuTrigger>
      <MenuPopover>
        <MenuList>
          <MenuItem icon={<Person20Regular />} onClick={() => nav('/profile')}>{t('Profile')}</MenuItem>
          {(demo.data?.length ?? 0) > 0 && (
            <Menu>
              <MenuTrigger disableButtonEnhancement><MenuItem icon={<PersonSwap20Regular />}>{t('Switch role')}</MenuItem></MenuTrigger>
              <MenuPopover><MenuList>{demo.data!.map((u) => <MenuItem key={u.id} disabled={u.id === session.userId} icon={<Avatar name={u.full_name} size={20} />} secondaryContent={u.role} onClick={() => void switchTo(u.id)}>{u.full_name}</MenuItem>)}</MenuList></MenuPopover>
            </Menu>
          )}
          <MenuDivider />
          <MenuGroup><MenuGroupHeader><Translate20Regular style={{ verticalAlign: 'middle' }} /> {t('Language')}</MenuGroupHeader>
            <MenuItemRadio name="lang" value="en">English</MenuItemRadio><MenuItemRadio name="lang" value="bn">বাংলা</MenuItemRadio></MenuGroup>
          <MenuGroup><MenuGroupHeader><DarkTheme20Regular style={{ verticalAlign: 'middle' }} /> {t('Theme')}</MenuGroupHeader>
            <MenuItemRadio name="theme" value="light">{t('Light')}</MenuItemRadio><MenuItemRadio name="theme" value="dark">{t('Dark')}</MenuItemRadio><MenuItemRadio name="theme" value="contrast">{t('High contrast')}</MenuItemRadio><MenuItemRadio name="theme" value="system">System</MenuItemRadio></MenuGroup>
          <MenuDivider />
          <MenuItem icon={<SlideText20Regular />} onClick={() => { nav('/'); setTour(true); }}>{t('Demo Tour')}</MenuItem>
          {onShortcuts && <MenuItem icon={<Keyboard20Regular />} secondaryContent="F1" onClick={onShortcuts}>{t('Keyboard shortcuts')}</MenuItem>}
          <MenuItem icon={<LockClosed20Regular />} secondaryContent="Ctrl+L" onClick={() => setLocked(true)}>Lock</MenuItem>
          <MenuItem icon={<SignOut20Regular />} onClick={async () => { await api().auth.logout(); qc.clear(); setSession(null); }}>{t('Sign out')}</MenuItem>
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}

function MobileShell({ onSearch }: { onSearch: () => void }) {
  const s = useStyles();
  const loc = useLocation();
  const nav = useNavigate();
  const { t } = useTranslation();
  const { items, mobile } = useNavItems();
  const lang = useApp((x) => x.lang);
  const online = useApp((x) => x.online);
  const pending = useApp((x) => x.pending);
  const badges = useBadges();
  const org = useOrg();
  const [more, setMore] = React.useState(false);
  React.useEffect(() => setMore(false), [loc.pathname]);
  const isActive = (n: NavItem) => (n.path === '/' ? loc.pathname === '/' : loc.pathname.startsWith(n.path));
  const rest = items.filter((i) => !mobile.includes(i));
  return (
    <div className={s.mroot}>
      <header className={s.mhead}>
        {org.logo ? <img src={org.logo} alt="" style={{ width: 28, height: 28, objectFit: 'contain' }} /> : <div style={{ width: 28, height: 28, borderRadius: 8, background: tokens.colorBrandBackground, color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 700 }}>{org.short.slice(0, 1)}</div>}
        <div style={{ flex: 1, minWidth: 0 }}>
          <Text weight="semibold" block truncate wrap={false}>{org.name}</Text>
          <span onClick={() => nav('/admin/sync')} className={s.pill} style={{ background: online ? tokens.colorPaletteGreenBackground1 : tokens.colorPaletteDarkOrangeBackground2, color: online ? tokens.colorPaletteGreenForeground1 : tokens.colorPaletteDarkOrangeForeground1, padding: '1px 8px' }}>
            {online ? <CloudCheckmark16Regular /> : <CloudOff16Regular />}{t(online ? 'Online' : 'Offline')}{pending ? ` · ${pending} ${t('Pending sync').toLowerCase()}` : ''}
          </span>
        </div>
        <Button appearance="subtle" size="large" icon={<Search20Regular />} onClick={onSearch} aria-label="Search" />
        <Button appearance="subtle" size="large" icon={<span style={{ position: 'relative', display: 'inline-flex' }}><Alert24Regular />{badges.notifications > 0 && <CounterBadge count={badges.notifications} size="small" color="danger" style={{ position: 'absolute', top: -4, right: -8 }} />}</span>} onClick={() => nav('/notifications')} aria-label="Notifications" />
        <ProfileMenu />
      </header>
      <main style={{ overflowY: 'auto', overflowX: 'hidden', minHeight: 0, minWidth: 0, WebkitOverflowScrolling: 'touch' }} id="mf-content"><Outlet /></main>
      <nav className={s.bottom} aria-label="Main">
        {mobile.map((n) => {
          const Icon = NAV_ICONS_24[n.icon] ?? NAV_ICONS[n.icon];
          const b = n.key === 'approvals' ? badges.approvals : 0;
          return (
            <button key={n.key} className={mergeClasses(s.bItem, isActive(n) && s.bActive)} onClick={() => nav(n.path)}>
              <span style={{ position: 'relative' }}><Icon />{b > 0 && <Badge size="small" color="danger" style={{ position: 'absolute', top: -4, right: -10 }}>{b}</Badge>}</span>
              <span>{lang === 'bn' ? n.label_bn : n.label.replace(' Sheet', '').replace(' Inbox', '')}</span>
            </button>
          );
        })}
        <button className={mergeClasses(s.bItem, more && s.bActive)} onClick={() => setMore(!more)}><MoreHorizontal24Regular /><span>{t('More')}</span></button>
      </nav>
      {more && (
        <div onClick={() => setMore(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.3)', zIndex: 30 }}>
          <div className="mf-pop" onClick={(e) => e.stopPropagation()} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: tokens.colorNeutralBackground1, borderRadius: '16px 16px 0 0', padding: '12px 12px calc(16px + env(safe-area-inset-bottom))', maxHeight: '70vh', overflow: 'auto' }}>
            <div style={{ width: 40, height: 4, borderRadius: 2, background: tokens.colorNeutralStroke1, margin: '0 auto 12px' }} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              {rest.map((n) => {
                const Icon = NAV_ICONS[n.icon];
                return (
                  <button key={n.key} onClick={() => nav(n.path)} style={{ display: 'grid', justifyItems: 'center', gap: 6, padding: '12px 4px', minHeight: 72, border: 'none', borderRadius: 12, background: tokens.colorNeutralBackground3, color: tokens.colorNeutralForeground1, fontSize: 11, fontFamily: 'inherit' }}>
                    <Icon style={{ color: tokens.colorBrandForeground1 }} />{lang === 'bn' ? n.label_bn : n.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export interface RecentItem { path: string; kind: string; title: string; at: number }
export function rememberRecent(path: string, kind: string, title: string) {
  try {
    const cur = JSON.parse(localStorage.getItem('mf.recent') ?? '[]') as RecentItem[];
    const next = [{ path, kind, title, at: Date.now() }, ...cur.filter((x) => x.path !== path)].slice(0, 10);
    localStorage.setItem('mf.recent', JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
}
export function recentItems(): RecentItem[] {
  try {
    return JSON.parse(localStorage.getItem('mf.recent') ?? '[]') as RecentItem[];
  } catch {
    return [];
  }
}

/** Title-bar "New" menu: create the most common records from anywhere. */
function QuickCreate() {
  const nav = useNavigate();
  const { t } = useTranslation();
  const session = useApp((x) => x.session);
  const has = (p: string) => !!session && (session.isSuperAdmin || session.permissions.includes(p));
  const items = [
    ['members.create', 'New member', '/members/new'], ['loans.create', 'Loan application', '/loans/new'], ['savings.create', 'Savings account', '/savings?open='],
    ['collection.create', 'Collection sheet', '/collection'], ['accounts.create', 'Voucher', '/accounts/vouchers/new'], ['grants.create', 'Project', '/grants'],
  ].filter(([p]) => has(p));
  if (!items.length) return null;
  return (
    <Menu>
      <MenuTrigger disableButtonEnhancement><Button appearance="primary" size="small" icon={<Add20Regular />}>{t('New')}</Button></MenuTrigger>
      <MenuPopover><MenuList>{items.map(([, label, path]) => <MenuItem key={path} onClick={() => nav(path)}>{t(label)}</MenuItem>)}</MenuList></MenuPopover>
    </Menu>
  );
}
