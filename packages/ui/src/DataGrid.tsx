import * as React from 'react';
import {
  flexRender, getCoreRowModel, getFilteredRowModel, getSortedRowModel, getGroupedRowModel, getExpandedRowModel, useReactTable,
  type ColumnDef, type SortingState, type VisibilityState, type ColumnSizingState, type GroupingState, type ExpandedState, type Row,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Button, Checkbox, Input, Menu, MenuItem, MenuItemCheckbox, MenuList, MenuPopover, MenuTrigger, MenuDivider, Tooltip, makeStyles, tokens, mergeClasses, Dropdown, Option } from '@fluentui/react-components';
import { ArrowSortDown16Regular, ArrowSortUp16Regular, Search20Regular, ColumnTriple20Regular, ArrowDownload20Regular, Filter20Regular, Group20Regular, Bookmark20Regular, ChevronRight16Regular, ChevronDown16Regular, Dismiss16Regular } from '@fluentui/react-icons';

export type GridColType = 'text' | 'money' | 'number' | 'date' | 'percent' | 'badge';
export interface GridColumn<T> {
  key: string;
  label: string;
  type?: GridColType;
  width?: number;
  total?: boolean;
  hidden?: boolean;
  pin?: boolean;
  accessor?: (row: T) => unknown;
  render?: (row: T) => React.ReactNode;
}
export interface GridFormatters {
  money: (v: number) => string;
  number: (v: number) => string;
  date: (v: string) => string;
  percent: (v: number) => string;
}
export interface DataGridProps<T> {
  gridKey: string;
  rows: T[];
  columns: GridColumn<T>[];
  fmt: GridFormatters;
  onRowClick?: (row: T) => void;
  loading?: boolean;
  height?: number | string;
  dense?: boolean;
  selectable?: boolean;
  selected?: Set<string>;
  onSelectedChange?: (s: Set<string>) => void;
  rowId?: (row: T) => string;
  onExport?: (kind: 'xlsx' | 'pdf' | 'csv', rows: T[], cols: GridColumn<T>[]) => void;
  toolbar?: React.ReactNode;
  mobileCard?: (row: T) => React.ReactNode;
  emptyText?: string;
  labels?: Partial<Record<'search' | 'columns' | 'export' | 'group' | 'views' | 'totals' | 'saveView' | 'none' | 'rows', string>>;
  initialSort?: SortingState;
  rowClass?: (row: T) => string | undefined;
}

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', flex: 1, width: '100%', minWidth: 0, minHeight: 0, boxSizing: 'border-box', border: `1px solid ${tokens.colorNeutralStroke2}`, borderRadius: tokens.borderRadiusLarge, background: tokens.colorNeutralBackground1, overflow: 'hidden' },
  bar: { display: 'flex', gap: '8px', alignItems: 'center', padding: '8px', borderBottom: `1px solid ${tokens.colorNeutralStroke2}`, flexWrap: 'wrap' },
  scroll: { overflow: 'auto', flex: 1, position: 'relative', minHeight: 0, minWidth: 0 },
  alt: { ':not(:hover)': { background: tokens.colorNeutralBackground2 } },
  table: { display: 'grid', minWidth: '100%' },
  head: { display: 'flex', position: 'sticky', top: 0, zIndex: 2, background: tokens.colorNeutralBackground2, borderBottom: `1px solid ${tokens.colorNeutralStroke2}` },
  th: { position: 'relative', display: 'flex', alignItems: 'center', gap: '4px', padding: '0 10px', height: '36px', fontWeight: tokens.fontWeightSemibold, fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground2, userSelect: 'none', cursor: 'pointer', boxSizing: 'border-box', whiteSpace: 'nowrap', overflow: 'hidden' },
  resizer: { position: 'absolute', right: 0, top: '6px', bottom: '6px', width: '5px', cursor: 'col-resize', borderRight: `2px solid ${tokens.colorNeutralStroke2}`, ':hover': { borderRightColor: tokens.colorBrandStroke1 } },
  row: { display: 'flex', position: 'absolute', left: 0, width: '100%', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, ':hover': { background: tokens.colorSubtleBackgroundHover } },
  click: { cursor: 'pointer' },
  td: { display: 'flex', alignItems: 'center', padding: '0 10px', boxSizing: 'border-box', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', fontSize: tokens.fontSizeBase300 },
  num: { justifyContent: 'flex-end', fontVariantNumeric: 'tabular-nums' },
  pin: { position: 'sticky', left: 0, zIndex: 1, background: 'inherit' },
  totals: { display: 'flex', position: 'sticky', bottom: 0, background: tokens.colorNeutralBackground3, borderTop: `1px solid ${tokens.colorNeutralStroke1}`, fontWeight: tokens.fontWeightSemibold, zIndex: 2 },
  group: { background: tokens.colorNeutralBackground2, fontWeight: tokens.fontWeightSemibold },
  empty: { padding: '48px', textAlign: 'center', color: tokens.colorNeutralForeground3 },
  skel: { height: '12px', borderRadius: '6px', width: '70%', background: `linear-gradient(90deg, ${tokens.colorNeutralBackground3}, ${tokens.colorNeutralBackground5}, ${tokens.colorNeutralBackground3})`, backgroundSize: '200% 100%', animationName: { from: { backgroundPosition: '200% 0' }, to: { backgroundPosition: '-200% 0' } }, animationDuration: '1.4s', animationIterationCount: 'infinite' },
  count: { marginLeft: 'auto', color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  card: { position: 'absolute', left: 0, width: '100%', padding: '4px 8px', boxSizing: 'border-box' },
});

interface SavedView { name: string; sorting: SortingState; visibility: VisibilityState; grouping: GroupingState; sizing: ColumnSizingState }
const store = {
  get<T>(k: string, d: T): T {
    try {
      const v = localStorage.getItem(k);
      return v ? (JSON.parse(v) as T) : d;
    } catch {
      return d;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {
      /* ignore */
    }
  },
};

export function DataGrid<T extends object>(p: DataGridProps<T>) {
  const s = useStyles();
  const L = { search: 'Search', columns: 'Columns', export: 'Export', group: 'Group by', views: 'Views', totals: 'Total', saveView: 'Save current view…', none: 'None', rows: 'rows', ...p.labels };
  const key = `mf.grid.${p.gridKey}`;
  const [sorting, setSorting] = React.useState<SortingState>(() => store.get(`${key}.sort`, p.initialSort ?? []));
  const [visibility, setVisibility] = React.useState<VisibilityState>(() => store.get(`${key}.vis`, Object.fromEntries(p.columns.filter((c) => c.hidden).map((c) => [c.key, false]))));
  const [sizing, setSizing] = React.useState<ColumnSizingState>(() => store.get(`${key}.size`, {}));
  const [grouping, setGrouping] = React.useState<GroupingState>([]);
  const [expanded, setExpanded] = React.useState<ExpandedState>(true);
  const [filter, setFilter] = React.useState('');
  const [colFilter, setColFilter] = React.useState<{ id: string; value: string } | null>(null);
  const [views, setViews] = React.useState<SavedView[]>(() => store.get(`${key}.views`, []));
  const [narrow, setNarrow] = React.useState(() => typeof window !== 'undefined' && window.innerWidth < 720);
  React.useEffect(() => {
    const on = () => setNarrow(window.innerWidth < 720);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  React.useEffect(() => store.set(`${key}.sort`, sorting), [key, sorting]);
  React.useEffect(() => store.set(`${key}.vis`, visibility), [key, visibility]);
  React.useEffect(() => store.set(`${key}.size`, sizing), [key, sizing]);

  const fmtCell = React.useCallback((c: GridColumn<T>, v: unknown) => {
    if (v === null || v === undefined || v === '') return '';
    switch (c.type) {
      case 'money': return p.fmt.money(Number(v));
      case 'number': return p.fmt.number(Number(v));
      case 'date': return p.fmt.date(String(v));
      case 'percent': return p.fmt.percent(Number(v));
      default: return String(v);
    }
  }, [p.fmt]);

  const columns = React.useMemo<ColumnDef<T>[]>(() => {
    const cols: ColumnDef<T>[] = p.columns.map((c) => ({
      id: c.key,
      header: c.label,
      accessorFn: (r: T) => (c.accessor ? c.accessor(r) : (r as Record<string, unknown>)[c.key]),
      size: c.width ?? (c.type === 'money' ? 130 : c.type === 'date' ? 112 : c.type === 'number' || c.type === 'percent' ? 96 : 160),
      minSize: 60,
      sortingFn: c.type === 'text' || c.type === 'badge' || !c.type ? 'alphanumeric' : 'basic',
      aggregationFn: c.total ? 'sum' : undefined,
      filterFn: 'includesString',
      cell: (info) => (c.render ? c.render(info.row.original) : fmtCell(c, info.getValue())),
      meta: c,
    }));
    if (p.selectable) cols.unshift({ id: '__sel', header: '', size: 40, enableSorting: false, cell: () => null });
    return cols;
  }, [p.columns, p.selectable, fmtCell]);

  const table = useReactTable({
    data: p.rows,
    columns,
    state: { sorting, columnVisibility: visibility, columnSizing: sizing, globalFilter: filter, grouping, expanded, columnFilters: colFilter?.value ? [colFilter] : [] },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setVisibility,
    onColumnSizingChange: setSizing,
    onGroupingChange: setGrouping,
    onExpandedChange: setExpanded,
    onGlobalFilterChange: setFilter,
    columnResizeMode: 'onChange',
    autoResetAll: false,
    autoResetExpanded: false,
    enableMultiSort: true,
    isMultiSortEvent: (e) => (e as MouseEvent).shiftKey,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getGroupedRowModel: getGroupedRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    globalFilterFn: 'includesString',
  });
  const rows = table.getRowModel().rows;
  const leafRows = table.getFilteredRowModel().rows;
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const rowH = p.dense ? 32 : 40;
  const useCards = narrow && !!p.mobileCard;
  const virt = useVirtualizer({ count: rows.length, getScrollElement: () => scrollRef.current, estimateSize: () => (useCards ? 88 : rowH), overscan: 12 });
  const visibleCols = table.getVisibleLeafColumns();
  const rawW = table.getTotalSize();
  // Stretch columns proportionally so the grid always fills the available width (no dead space, no needless scrolling).
  const [viewW, setViewW] = React.useState(0);
  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewW(el.clientWidth));
    ro.observe(el);
    setViewW(el.clientWidth);
    return () => ro.disconnect();
  }, [useCards]);
  const scale = viewW > 0 ? Math.max(0.8, (viewW - 1) / rawW) : 1;
  const W = (n: number) => Math.floor(n * scale);
  const totalW = Math.max(Math.floor(rawW * scale), viewW - 1);
  const focusRow = (i: number) => {
    if (i < 0 || i >= rows.length) return;
    virt.scrollToIndex(i);
    requestAnimationFrame(() => (scrollRef.current?.querySelector(`[data-ri="${i}"]`) as HTMLElement | null)?.focus());
  };
  const hasTotals = p.columns.some((c) => c.total);
  const idOf = (r: T) => (p.rowId ? p.rowId(r) : String((r as Record<string, unknown>).id));

  const exportRows = (kind: 'xlsx' | 'pdf' | 'csv') => {
    const cols = p.columns.filter((c) => table.getColumn(c.key)?.getIsVisible() !== false);
    p.onExport?.(kind, leafRows.map((r) => r.original), cols);
  };
  const saveView = () => {
    const name = window.prompt(L.saveView.replace('…', ''), `View ${views.length + 1}`);
    if (!name) return;
    const next = [...views.filter((v) => v.name !== name), { name, sorting, visibility, grouping, sizing }];
    setViews(next);
    store.set(`${key}.views`, next);
  };
  const applyView = (v: SavedView) => {
    setSorting(v.sorting);
    setVisibility(v.visibility);
    setGrouping(v.grouping);
    setSizing(v.sizing);
  };

  const cellCls = (c?: GridColumn<T>, idx?: number) => mergeClasses(s.td, (c?.type === 'money' || c?.type === 'number' || c?.type === 'percent') && s.num, idx === 0 && c?.pin && s.pin);
  const toggleSel = (id: string) => {
    if (!p.onSelectedChange) return;
    const n = new Set(p.selected ?? []);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    p.onSelectedChange(n);
  };

  return (
    <div className={s.root} style={{ height: p.height ?? '100%' }} role="grid" aria-rowcount={rows.length}>
      <div className={s.bar}>
        <Input size="small" contentBefore={<Search20Regular />} placeholder={L.search} value={filter} onChange={(_, d) => setFilter(d.value)} style={{ minWidth: 180, maxWidth: 280 }} aria-label={L.search} />
        {p.toolbar}
        {!narrow && (
          <>
            <Menu>
              <MenuTrigger disableButtonEnhancement>
                <Tooltip content={L.columns} relationship="label"><Button size="small" appearance="subtle" icon={<ColumnTriple20Regular />} /></Tooltip>
              </MenuTrigger>
              <MenuPopover>
                <MenuList checkedValues={{ cols: visibleCols.map((c) => c.id) }} onCheckedValueChange={(_, d) => setVisibility(Object.fromEntries(p.columns.map((c) => [c.key, d.checkedItems.includes(c.key)])))}>
                  {p.columns.map((c) => <MenuItemCheckbox key={c.key} name="cols" value={c.key}>{c.label}</MenuItemCheckbox>)}
                </MenuList>
              </MenuPopover>
            </Menu>
            <Menu>
              <MenuTrigger disableButtonEnhancement>
                <Tooltip content={L.group} relationship="label"><Button size="small" appearance={grouping.length ? 'primary' : 'subtle'} icon={<Group20Regular />} /></Tooltip>
              </MenuTrigger>
              <MenuPopover>
                <MenuList>
                  <MenuItem onClick={() => setGrouping([])}>{L.none}</MenuItem>
                  {p.columns.filter((c) => !c.type || c.type === 'text' || c.type === 'badge').map((c) => <MenuItem key={c.key} onClick={() => setGrouping([c.key])}>{c.label}</MenuItem>)}
                </MenuList>
              </MenuPopover>
            </Menu>
            <Menu>
              <MenuTrigger disableButtonEnhancement>
                <Tooltip content="Filter" relationship="label"><Button size="small" appearance={colFilter?.value ? 'primary' : 'subtle'} icon={<Filter20Regular />} /></Tooltip>
              </MenuTrigger>
              <MenuPopover>
                <div style={{ padding: 12, display: 'grid', gap: 8, width: 260 }}>
                  <Dropdown size="small" placeholder="Column" value={p.columns.find((c) => c.key === colFilter?.id)?.label ?? ''} onOptionSelect={(_, d) => setColFilter({ id: d.optionValue as string, value: colFilter?.value ?? '' })}>
                    {p.columns.map((c) => <Option key={c.key} value={c.key}>{c.label}</Option>)}
                  </Dropdown>
                  <Input size="small" placeholder="contains…" value={colFilter?.value ?? ''} disabled={!colFilter?.id} onChange={(_, d) => setColFilter({ id: colFilter!.id, value: d.value })} contentAfter={colFilter?.value ? <Dismiss16Regular style={{ cursor: 'pointer' }} onClick={() => setColFilter(null)} /> : undefined} />
                </div>
              </MenuPopover>
            </Menu>
            <Menu>
              <MenuTrigger disableButtonEnhancement>
                <Tooltip content={L.views} relationship="label"><Button size="small" appearance="subtle" icon={<Bookmark20Regular />} /></Tooltip>
              </MenuTrigger>
              <MenuPopover>
                <MenuList>
                  {views.map((v) => <MenuItem key={v.name} onClick={() => applyView(v)}>{v.name}</MenuItem>)}
                  {views.length > 0 && <MenuDivider />}
                  <MenuItem onClick={saveView}>{L.saveView}</MenuItem>
                </MenuList>
              </MenuPopover>
            </Menu>
          </>
        )}
        {p.onExport && (
          <Menu>
            <MenuTrigger disableButtonEnhancement>
              <Tooltip content={L.export} relationship="label"><Button size="small" appearance="subtle" icon={<ArrowDownload20Regular />} /></Tooltip>
            </MenuTrigger>
            <MenuPopover>
              <MenuList>
                <MenuItem onClick={() => exportRows('xlsx')}>Excel (.xlsx)</MenuItem>
                <MenuItem onClick={() => exportRows('pdf')}>PDF</MenuItem>
                <MenuItem onClick={() => exportRows('csv')}>CSV</MenuItem>
              </MenuList>
            </MenuPopover>
          </Menu>
        )}
        <span className={s.count}>{p.fmt.number(leafRows.length)} {L.rows}</span>
      </div>
      <div ref={scrollRef} className={s.scroll}>
        {useCards ? (
          <div style={{ height: virt.getTotalSize(), position: 'relative' }}>
            {virt.getVirtualItems().map((vi) => {
              const r = rows[vi.index];
              return (
                <div key={r.id} data-index={vi.index} ref={virt.measureElement} className={s.card} style={{ transform: `translateY(${vi.start}px)` }} onClick={() => p.onRowClick?.(r.original)}>
                  {p.mobileCard!(r.original)}
                </div>
              );
            })}
          </div>
        ) : (
          <div className={s.table} style={{ width: totalW }}>
            <div className={s.head} role="row">
              {table.getHeaderGroups()[0].headers.map((h, i) => {
                const c = (h.column.columnDef.meta as GridColumn<T> | undefined);
                const sorted = h.column.getIsSorted();
                return (
                  <div key={h.id} role="columnheader" className={mergeClasses(s.th, (c?.type === 'money' || c?.type === 'number' || c?.type === 'percent') && s.num, i === 0 && c?.pin && s.pin)} style={{ width: W(h.getSize()) }} onClick={h.column.getToggleSortingHandler()} aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'}>
                    {h.id === '__sel' ? (
                      <Checkbox checked={!!p.selected && p.selected.size > 0 && p.selected.size === leafRows.length ? true : p.selected?.size ? 'mixed' : false} onClick={(e) => e.stopPropagation()} onChange={(_, d) => p.onSelectedChange?.(d.checked ? new Set(leafRows.map((r) => idOf(r.original))) : new Set())} />
                    ) : (
                      <>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{flexRender(h.column.columnDef.header, h.getContext())}</span>
                        {sorted === 'asc' && <ArrowSortUp16Regular />}
                        {sorted === 'desc' && <ArrowSortDown16Regular />}
                      </>
                    )}
                    <div className={s.resizer} onMouseDown={h.getResizeHandler()} onTouchStart={h.getResizeHandler()} onClick={(e) => e.stopPropagation()} />
                  </div>
                );
              })}
            </div>
            {p.loading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className={s.row} style={{ position: 'relative', height: rowH }}>
                  {visibleCols.map((c) => <div key={c.id} className={s.td} style={{ width: W(c.getSize()) }}><div className={s.skel} /></div>)}
                </div>
              ))
            ) : rows.length === 0 ? (
              <div className={s.empty}>{p.emptyText ?? 'No records'}</div>
            ) : (
              <div style={{ height: virt.getTotalSize(), position: 'relative' }}>
                {virt.getVirtualItems().map((vi) => {
                  const r: Row<T> = rows[vi.index];
                  if (r.getIsGrouped()) {
                    return (
                      <div key={r.id} className={mergeClasses(s.row, s.group)} style={{ height: rowH, transform: `translateY(${vi.start}px)`, cursor: 'pointer' }} onClick={r.getToggleExpandedHandler()}>
                        {visibleCols.map((c, i) => {
                          const meta = c.columnDef.meta as GridColumn<T> | undefined;
                          const content = i === 0 || c.id === r.groupingColumnId ? <>{r.getIsExpanded() ? <ChevronDown16Regular /> : <ChevronRight16Regular />} {String(r.groupingValue ?? '—')} ({r.subRows.length})</> : meta?.total ? fmtCell(meta, r.getValue(c.id)) : '';
                          return <div key={c.id} className={cellCls(meta)} style={{ width: W(c.getSize()) }}>{content}</div>;
                        })}
                      </div>
                    );
                  }
                  const id = idOf(r.original);
                  return (
                    <div key={r.id} role="row" data-ri={vi.index} className={mergeClasses(s.row, vi.index % 2 === 1 && s.alt, p.onRowClick && s.click, p.rowClass?.(r.original))} style={{ height: rowH, transform: `translateY(${vi.start}px)` }} onClick={() => p.onRowClick?.(r.original)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') p.onRowClick?.(r.original); else if (e.key === 'ArrowDown') { e.preventDefault(); focusRow(vi.index + 1); } else if (e.key === 'ArrowUp') { e.preventDefault(); focusRow(vi.index - 1); } else if (e.key === 'Home') { e.preventDefault(); focusRow(0); } else if (e.key === 'End') { e.preventDefault(); focusRow(rows.length - 1); } }}>
                      {r.getVisibleCells().map((cell, i) => {
                        const meta = cell.column.columnDef.meta as GridColumn<T> | undefined;
                        if (cell.column.id === '__sel') return <div key={cell.id} className={s.td} style={{ width: W(cell.column.getSize()) }} onClick={(e) => e.stopPropagation()}><Checkbox checked={!!p.selected?.has(id)} onChange={() => toggleSel(id)} /></div>;
                        return <div key={cell.id} role="gridcell" className={cellCls(meta, i)} style={{ width: W(cell.column.getSize()) }}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</div>;
                      })}
                    </div>
                  );
                })}
              </div>
            )}
            {hasTotals && !p.loading && rows.length > 0 && (
              <div className={s.totals} style={{ height: rowH }}>
                {visibleCols.map((c, i) => {
                  const meta = c.columnDef.meta as GridColumn<T> | undefined;
                  const v = meta?.total ? leafRows.reduce((a, r) => a + Number(r.getValue(c.id) ?? 0), 0) : null;
                  return <div key={c.id} className={cellCls(meta)} style={{ width: W(c.getSize()) }}>{i === 0 ? L.totals : v !== null && meta ? fmtCell(meta, v) : ''}</div>;
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
