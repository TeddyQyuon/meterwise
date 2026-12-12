import { lazy, Suspense, useState, useEffect, useCallback, useRef } from 'react';
import {
  Zap,
  Building2,
  LayoutDashboard,
  DatabaseZap,
  ClipboardCheck,
  FileBarChart2,
  BookOpen,
  ArrowUpRight,
  ArrowRight,
  Download,
  RefreshCw,
  Menu,
  X,
  TriangleAlert,
  CheckCircle2,
  LoaderCircle,
  Eye,
  ShieldCheck,
  ChevronDown,
  CircleHelp,
  CalendarDays,
  MapPin,
  ChartNoAxesCombined,
  LogIn,
  PanelLeft,
  UserRound,
} from 'lucide-react';
import Overview from './Overview';
import { addDays } from '../shared/analytics';
import { estateApi, postEstate, bootstrapEstate } from './estate-api';
import { fetchMLAnomalies } from './ml-api';

const MLForecastView = lazy(() => import('./MLForecastView'));
const AuthModal = lazy(() => import('./AuthModal'));
import BootScreen from './BootScreen';
import { number, date } from './estate-ui';
const BlocksPage = lazy(() => import('./EstatePages').then((module) => ({ default: module.BlocksPage })));
const EstateImports = lazy(() =>
  import('./EstatePages').then((module) => ({ default: module.EstateImports })),
);
const OrdersPage = lazy(() => import('./EstatePages').then((module) => ({ default: module.OrdersPage })));
const NewOrderDialog = lazy(() =>
  import('./EstatePages').then((module) => ({ default: module.NewOrderDialog })),
);
const OrderDialog = lazy(() => import('./EstatePages').then((module) => ({ default: module.OrderDialog })));
const ReportsPage = lazy(() => import('./EstatePages').then((module) => ({ default: module.ReportsPage })));
const SourcesPage = lazy(() => import('./EstatePages').then((module) => ({ default: module.SourcesPage })));

const navigation = [
  { group: 'Workspace', id: 'estate', label: 'Estate overview', icon: LayoutDashboard },
  { id: 'estate-forecast', label: 'Forecasts', icon: ChartNoAxesCombined },
  { id: 'estate-blocks', label: 'Blocks & assets', icon: Building2 },
  { group: 'Operations', id: 'estate-orders', label: 'Work orders', icon: ClipboardCheck },
  { id: 'estate-imports', label: 'Data quality', icon: DatabaseZap },
  { id: 'estate-reports', label: 'Reports & scenarios', icon: FileBarChart2 },
  { group: 'Resources', id: 'estate-sources', label: 'Sources & methods', icon: BookOpen },
];

function Filter({ icon: Icon, label, children, ...props }) {
  return (
    <label className="scope-filter">
      <Icon size={16} />
      <select aria-label={label} {...props}>
        {children}
      </select>
      <ChevronDown size={14} />
    </label>
  );
}

function DateRange({ data, from, to, setFrom, setTo }) {
  return (
    <div className="date-range">
      <label>
        From
        <input
          type="date"
          required
          aria-label="Estate from date"
          min={data.bounds.from}
          max={data.bounds.to}
          value={from}
          onChange={(event) => setFrom(event.target.value)}
        />
      </label>
      <label>
        To
        <input
          type="date"
          required
          aria-label="Estate to date"
          min={from || data.bounds.from}
          max={data.bounds.to}
          value={to}
          onChange={(event) => setTo(event.target.value)}
        />
      </label>
    </div>
  );
}

export default function EstateApp() {
  const [page, setPage] = useState(
    navigation.find((item) => item.id === location.hash.slice(1))?.id ?? 'estate',
  );
  const [role, setRole] = useState(null),
    [data, setData] = useState(null);
  const [town, setTown] = useState('all'),
    [block, setBlock] = useState('all'),
    [period, setPeriod] = useState('7');
  const [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [busy, setBusy] = useState(true),
    [error, setError] = useState('');
  const [loadedKey, setLoadedKey] = useState(''),
    [notice, setNotice] = useState(''),
    [navOpen, setNavOpen] = useState(false);
  const [newIssue, setNewIssue] = useState(null),
    [selected, setSelected] = useState(null);
  const [anomalies, setAnomalies] = useState([]),
    [anomaliesLoading, setAnomaliesLoading] = useState(true);
  const [anomaliesDegraded, setAnomaliesDegraded] = useState(false),
    [anomalyReason, setAnomalyReason] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [compact, setCompact] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const bootData = useRef(null),
    startedAt = useRef(performance.now());
  const [authInfo, setAuthInfo] = useState(null),
    [authOpen, setAuthOpen] = useState(false);
  const bounds = useRef(null),
    counter = useRef(0),
    rail = useRef(null),
    navTrigger = useRef(null);
  const canManage = role === 'manager' || role === 'org_admin';
  const invalidRange =
    period === 'custom' &&
    (!from || !to || from > to || from < bounds.current?.from || to > bounds.current?.to);
  const filterKey = [role, town, block, period, from, to].join('|');
  const notify = useCallback((message) => setNotice(message), []);
  const navigate = useCallback((next) => {
    location.hash = next;
    setPage(next);
    setNavOpen(false);
    setGuideOpen(false);
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    const change = () => {
      const current = navigation.find((item) => item.id === location.hash.slice(1));
      if (current || !location.hash) setPage(current?.id ?? 'estate');
      setNavOpen(false);
    };
    addEventListener('hashchange', change);
    return () => removeEventListener('hashchange', change);
  }, []);
  useEffect(() => {
    document.title = `${navigation.find((item) => item.id === page)?.label} · MeterWise`;
    window.scrollTo(0, 0);
    document.querySelector('.estate-app h1')?.focus({ preventScroll: true });
  }, [page]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (role && !canManage && page === 'estate-imports') navigate('estate');
  }, [role, canManage, page, navigate]);
  // Start the chart bundle while the estate request is still in flight.
  useEffect(() => {
    void import('./EstateChart').catch(() => {});
  }, []);
  useEffect(() => {
    if (data) return;
    const timer = setInterval(() => setElapsed((performance.now() - startedAt.current) / 1000), 1000);
    setElapsed((performance.now() - startedAt.current) / 1000);
    return () => clearInterval(timer);
  }, [data]);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const current = await bootstrapEstate();
        if (active) {
          bootData.current = current.overview;
          setAuthInfo(current.authInfo);
          setRole(current.role);
        }
      } catch (error) {
        if (active) {
          setError(error.message);
          setBusy(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  const refresh = useCallback(async () => {
    if (!role) return;
    const request = ++counter.current;
    if (invalidRange) {
      setBusy(false);
      setAnomaliesLoading(false);
      setError('Choose a valid start and end date within the available period.');
      return;
    }
    setBusy(true);
    setError('');
    setAnomalies([]);
    setAnomaliesLoading(true);
    const query = new URLSearchParams({ town, block, resolution: 'hourly' });
    if (period === 'custom') {
      query.set('from', from);
      query.set('to', to);
    } else if (bounds.current) {
      query.set('to', bounds.current.to);
      query.set('from', addDays(bounds.current.to, 1 - Number(period)));
    }
    try {
      // Load the dashboard first. The ML pass then reuses the workspace the
      // overview created, instead of racing it and seeding the same readings twice.
      const initial = bootData.current;
      bootData.current = null;
      const current = initial ?? (await estateApi(`/estate/overview?${query}`));
      if (request !== counter.current) return;
      bounds.current = current.bounds;
      setData(current);
      setLoadedKey([role, town, block, period, from, to].join('|'));
      setBusy(false);
      fetchMLAnomalies(town, block)
        .then((anomRes) => {
          if (request === counter.current) {
            setAnomalies(
              anomRes.anomalies
                .filter((item) => current.blocks.some((block) => block.id === item.block_id))
                .map((item) => {
                  const registered = current.catalogue.find((block) => block.id === item.block_id);
                  return {
                    ...item,
                    town: registered.town,
                    block_label: `Blk ${registered.block} ${registered.street}`,
                  };
                }),
            );
            setAnomaliesDegraded(!!anomRes.degraded);
            setAnomalyReason(anomRes.degradedReason || '');
            setAnomaliesLoading(false);
          }
        })
        .catch(() => {
          if (request === counter.current) {
            setAnomaliesDegraded(true);
            setAnomalyReason('Live ML service could not be reached.');
            setAnomaliesLoading(false);
          }
        });
    } catch (error) {
      if (request === counter.current) {
        setError(error.message);
        setAnomaliesLoading(false);
      }
    } finally {
      if (request === counter.current) setBusy(false);
    }
  }, [role, town, block, period, from, to, invalidRange]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  // A login or logout replaces the cookie and invalidates every cached selection.
  const changeWorkspace = () => location.reload();
  const ready = !!data && !busy && !error && loadedKey === filterKey;
  const summary = useRef(null);
  summary.current = ready ? data : null;
  const slow = !data && elapsed > 8;
  const stage = slow ? 'Preparing your first-visit readings…' : 'Loading your estate workspace…';
  const detail = slow
    ? 'The first visit prepares your private demo dataset. Your dashboard will open as soon as it is ready.'
    : 'Connecting securely and loading your estate summary.';
  useEffect(() => {
    const context = document.modelContext;
    if (!context?.registerTool) return;
    const lifecycle = new AbortController();
    try {
      void Promise.resolve(
        context.registerTool(
          {
            name: 'get_meterwise_estate_summary',
            title: 'Read permitted estate energy summary',
            description:
              'Read the current permitted town/block energy balance, coverage and work-order counts. Public building inventory; simulated energy. No record changes.',
            inputSchema: { type: 'object', properties: {}, additionalProperties: false },
            annotations: { readOnlyHint: true },
            execute() {
              const current = summary.current;
              if (!current) throw new Error('A current estate summary is not available.');
              return {
                from: current.from,
                to: current.to,
                blocks: current.blocks.map((block) => ({
                  block: block.block,
                  street: block.street,
                  town: block.town,
                })),
                energyDataType: 'simulated',
                inventory: 'HDB public property data',
                ...current.metrics,
              };
            },
          },
          { signal: lifecycle.signal },
        ),
      ).catch(() => {});
    } catch {}
    return () => lifecycle.abort();
  }, []);
  useEffect(() => {
    if (!navOpen) return;
    const origin = document.activeElement;
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const controls = () => Array.from(rail.current?.querySelectorAll('a[href],button:not([disabled])') ?? []);
    controls()[0]?.focus();
    const key = (event) => {
      if (event.key === 'Escape') setNavOpen(false);
      if (event.key === 'Tab') {
        const all = controls(),
          first = all[0],
          last = all.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    const resize = () => {
      if (innerWidth > 900) setNavOpen(false);
    };
    addEventListener('keydown', key);
    addEventListener('resize', resize);
    return () => {
      document.body.style.overflow = old;
      removeEventListener('keydown', key);
      removeEventListener('resize', resize);
      if (origin instanceof HTMLElement) origin.focus({ preventScroll: true });
    };
  }, [navOpen]);
  async function switchRole() {
    if (busy || !authInfo?.isDemo) return;
    setBusy(true);
    ++counter.current;
    try {
      const current = await estateApi(
        '/session?view=estate',
        postEstate({ role: canManage ? 'tenant' : 'manager' }),
      );
      setTown('all');
      setBlock('all');
      setData(null);
      setRole(current.role);
      setAuthInfo({ isDemo: true, role: current.role });
      startedAt.current = performance.now();
      if (page === 'estate-imports') navigate('estate');
      notify(
        current.role === 'tenant' ? 'Read-only area view: Ang Mo Kio.' : 'Estate manager demo view restored.',
      );
    } catch (error) {
      setError(error.message);
      setBusy(false);
    }
  }
  async function openOrder(order) {
    try {
      setSelected(await estateApi(`/estate/orders/${encodeURIComponent(order.id)}`));
    } catch (error) {
      notify(error.message);
    }
  }
  if (!data)
    return (
      <BootScreen
        stage={stage}
        detail={detail}
        elapsed={elapsed}
        error={error}
        onRetry={() => location.reload()}
      />
    );
  const current = navigation.find((item) => item.id === page),
    reportQuery = new URLSearchParams({ from: data.from, to: data.to, town, block });
  const showPeriod = ['estate', 'estate-reports', 'estate-blocks'].includes(page);
  const showScope = showPeriod || page === 'estate-forecast' || page === 'estate-orders';
  const scopeLabel =
    data.blocks.length +
    ' block' +
    (data.blocks.length === 1 ? '' : 's') +
    ' · ' +
    number(data.metrics.units) +
    ' units';
  const dayLabel = data.from === data.to ? date(data.to) : data.chart[0].label + ' – ' + date(data.to);
  const subtitle = {
    estate: dayLabel + ' · ' + scopeLabel,
    'estate-blocks': scopeLabel + ' · ' + data.meters.length + ' meters',
    'estate-orders': 'Track assignments, evidence and verification.',
    'estate-imports': 'Validate hourly readings before adding them to the estate.',
    'estate-reports': dayLabel + ' · ' + scopeLabel,
    'estate-sources': 'Public records, simulated operations and calculation methods.',
    'estate-forecast': 'Hourly demand, solar generation and grid imports in Singapore time.',
  }[page];
  return (
    <div className={'app-shell estate-app' + (compact ? ' compact' : '')}>
      {busy && (
        <div className="refresh-rail" role="progressbar" aria-label="Updating estate data">
          <span />
        </div>
      )}
      <a className="skip-link" href="#main-content">
        Skip to estate data
      </a>
      {navOpen && (
        <button className="nav-overlay" aria-label="Close navigation" onClick={() => setNavOpen(false)} />
      )}
      <aside
        ref={rail}
        id="estate-navigation"
        className={'sidebar' + (navOpen ? ' is-open' : '')}
        role={navOpen ? 'dialog' : undefined}
        aria-modal={navOpen || undefined}
        aria-label="Estate navigation"
      >
        <button className="icon-button nav-close" aria-label="Close menu" onClick={() => setNavOpen(false)}>
          <X size={20} />
        </button>
        <a href="#estate" aria-label="MeterWise" className="brand" onClick={() => navigate('estate')}>
          <span className="brand-mark">
            <Zap size={22} fill="currentColor" />
          </span>
          <span>MeterWise</span>
        </a>
        <nav aria-label="Estate main navigation">
          {navigation
            .filter((item) => canManage || item.id !== 'estate-imports')
            .map((item) => (
              <div key={item.id}>
                {item.group && <div className="workspace-label">{item.group}</div>}
                <button
                  aria-label={item.label}
                  title={item.label}
                  className={'nav-item ' + (page === item.id ? 'active' : '')}
                  onClick={() => navigate(item.id)}
                  aria-current={page === item.id ? 'page' : undefined}
                >
                  <item.icon size={19} strokeWidth={1.75} />
                  <span>{item.label}</span>
                  {item.id === 'estate-orders' && data.metrics.openOrders > 0 && (
                    <span className="nav-count">{data.metrics.openOrders}</span>
                  )}
                  {item.id === 'estate-imports' && data.metrics.expected > data.metrics.received && (
                    <span className="nav-count" title="Missing readings">
                      {data.metrics.expected - data.metrics.received}
                    </span>
                  )}
                </button>
              </div>
            ))}
          {authInfo?.isDemo && (
            <a
              className="nav-item demo-link"
              aria-label="Open the building demo"
              title="Open the building demo"
              href="#overview"
            >
              <Building2 size={19} />
              <span>Building demo</span>
              <ArrowUpRight size={15} />
            </a>
          )}
        </nav>
        <div className="sidebar-bottom">
          <div className="estate-skyline" aria-hidden="true" />
          <button
            className="profile"
            aria-label={authInfo?.isDemo ? 'Client sign in' : 'Manage workspace'}
            title={authInfo?.isDemo ? 'Client sign in' : 'Manage workspace'}
            onClick={() => {
              setNavOpen(false);
              setAuthOpen(true);
            }}
          >
            <span className="avatar">{authInfo?.actorName?.[0] || (canManage ? 'EM' : 'AV')}</span>
            <span>
              <strong>{authInfo?.actorName || (canManage ? 'Estate manager' : 'Area viewer')}</strong>
              <small>{authInfo?.orgName || (canManage ? 'Demo workspace' : 'Ang Mo Kio · Read only')}</small>
            </span>
            <ArrowUpRight size={16} />
          </button>
        </div>
      </aside>
      <main className="main" id="main-content" tabIndex={-1} aria-busy={busy} inert={navOpen || undefined}>
        <header className="topbar">
          <div className="workspace-name">
            <button
              ref={navTrigger}
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              aria-controls="estate-navigation"
              aria-expanded={navOpen}
              onClick={() => setNavOpen(true)}
            >
              <Menu size={21} />
            </button>
            <button
              className="icon-button collapse-nav"
              aria-controls="estate-navigation"
              aria-expanded={!compact}
              aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => setCompact((v) => !v)}
            >
              <PanelLeft size={19} />
            </button>
            <strong>{authInfo?.orgName || 'Singapore estates'}</strong>
            <button
              className="demo-status"
              aria-label="About this pilot"
              title="Public HDB buildings with simulated meter and maintenance data"
              onClick={() => navigate('estate-sources')}
            >
              <b>MeterWise</b>
              <i />
              Simulated data
            </button>
          </div>
          <div className="top-actions">
            <button
              className="role-button"
              aria-label="Refresh estate data"
              title="Refresh estate data"
              disabled={busy || invalidRange}
              onClick={() => void refresh()}
            >
              <RefreshCw size={16} className={busy ? 'spin' : ''} />
            </button>
            <button
              className="role-button"
              aria-label="Quick guide"
              title="Quick guide"
              aria-expanded={guideOpen}
              onClick={() => {
                setGuideOpen((v) => !v);
                window.scrollTo(0, 0);
              }}
            >
              <CircleHelp size={18} />
              <span>Quick guide</span>
            </button>
            {authInfo?.isDemo && (
              <button
                className="role-button"
                aria-pressed={!canManage}
                aria-label={canManage ? 'Preview area viewer' : 'Back to manager'}
                title={canManage ? 'Preview area viewer' : 'Back to manager'}
                disabled={busy || invalidRange}
                onClick={() => void switchRole()}
              >
                <Eye size={17} />
                <span>{canManage ? 'Viewer mode' : 'Back to manager'}</span>
              </button>
            )}
            <button
              className="role-button login"
              aria-label={authInfo?.isDemo ? 'Sign in' : 'Account settings'}
              title={authInfo?.isDemo ? 'Sign in' : 'Account settings'}
              onClick={() => setAuthOpen(true)}
            >
              {authInfo?.isDemo ? <LogIn size={16} /> : <UserRound size={16} />}
              <span>{authInfo?.isDemo ? 'Sign in' : 'Account'}</span>
            </button>
          </div>
        </header>
        <div className="page-content">
          <div className="dashboard-head">
            <div className="page-title">
              <h1 tabIndex={-1}>{current.label}</h1>
              <p>{subtitle}</p>
            </div>
            {showScope && (
              <div className="scope-bar">
                <Filter
                  icon={MapPin}
                  label="Estate town"
                  value={town}
                  onChange={(event) => {
                    setTown(event.target.value);
                    setBlock('all');
                  }}
                >
                  <option value="all">All towns</option>
                  {[...new Set(data.catalogue.map((item) => item.town))].map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </Filter>
                <Filter
                  icon={Building2}
                  label="Estate block"
                  value={block}
                  onChange={(event) => setBlock(event.target.value)}
                >
                  <option value="all">All blocks</option>
                  {data.catalogue
                    .filter((item) => town === 'all' || item.town === town)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        Blk {item.block} · {item.street}
                      </option>
                    ))}
                </Filter>
                {showPeriod && (
                  <Filter
                    icon={CalendarDays}
                    label="Estate reporting period"
                    value={period}
                    onChange={(event) => {
                      const value = event.target.value;
                      if (value === 'custom') {
                        setFrom(data.from);
                        setTo(data.to);
                      }
                      setPeriod(value);
                    }}
                  >
                    <option value="7">Last 7 days</option>
                    <option value="14">Last 14 days</option>
                    <option value="custom">Custom dates</option>
                  </Filter>
                )}
                {showPeriod && page !== 'estate-reports' && (
                  <a
                    aria-label="Export report"
                    title="Export report as CSV"
                    className={'button primary export-btn ' + (!ready ? 'disabled' : '')}
                    aria-disabled={!ready}
                    tabIndex={ready ? 0 : -1}
                    href={ready ? '/api/estate/report.csv?' + reportQuery : undefined}
                  >
                    <Download size={17} />
                    <span>Export report</span>
                  </a>
                )}
              </div>
            )}
          </div>
          {period === 'custom' && (showPeriod || invalidRange) && (
            <DateRange data={data} from={from} to={to} setFrom={setFrom} setTo={setTo} />
          )}
          {guideOpen && (
            <section className="workspace-guide" aria-label="How to use MeterWise">
              <div className="guide-heading">
                <div>
                  <Compass size={19} />
                  <h2>Your estate, in three steps</h2>
                </div>
                <button
                  className="icon-button"
                  aria-label="Close quick guide"
                  onClick={() => setGuideOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>
              <div className="guide-steps">
                {[
                  {
                    id: 'estate',
                    title: 'Understand your energy',
                    text: 'Choose a town and period. Compare demand, solar and coverage.',
                  },
                  {
                    id: 'estate-imports',
                    title: 'Check the evidence',
                    text: 'Review missing readings before relying on grid and cost totals.',
                  },
                  {
                    id: 'estate-orders',
                    title: 'Take the next step',
                    text: 'Create an inspection, assign a team and track the outcome.',
                  },
                ]
                  .filter((item) => canManage || item.id !== 'estate-imports')
                  .map((item, index) => (
                    <button
                      key={item.id}
                      onClick={() => {
                        navigate(item.id);
                        setGuideOpen(false);
                      }}
                    >
                      <span>{String(index + 1).padStart(2, '0')}</span>
                      <div>
                        <strong>{item.title}</strong>
                        <p>{item.text}</p>
                      </div>
                      <ArrowUpRight size={17} />
                    </button>
                  ))}
              </div>
            </section>
          )}

          {error && (
            <div className="estate-notice error" role="alert">
              <TriangleAlert size={19} />
              <span>{error} Showing the last valid results. Exports are paused.</span>
              <button
                className="button secondary"
                onClick={() => {
                  if (invalidRange) setPeriod('7');
                  else void refresh();
                }}
              >
                {invalidRange ? 'Reset dates' : 'Try again'}
              </button>
            </div>
          )}
          {busy && (
            <span className="sr-only" role="status">
              Updating your selection…
            </span>
          )}
          {!data.metrics.complete && ['estate-reports', 'estate-imports', 'estate-blocks'].includes(page) && (
            <div className="estate-notice">
              <TriangleAlert size={18} />
              <div>
                <strong>
                  {data.metrics.expected
                    ? data.metrics.expected -
                      data.metrics.received +
                      ' missing hourly reading' +
                      (data.metrics.expected - data.metrics.received === 1 ? '' : 's')
                    : 'No meters registered'}
                </strong>
                <span>Grid totals, costs, emissions and comparisons need complete data for {dayLabel}.</span>
              </div>
              {canManage && page !== 'estate-imports' && data.metrics.expected > 0 && (
                <button className="button secondary" onClick={() => navigate('estate-imports')}>
                  Repair data <ArrowRight size={16} />
                </button>
              )}
            </div>
          )}
          {page === 'estate' && (
            <Overview
              data={data}
              onChoose={(id) => {
                setBlock(id);
                window.scrollTo(0, 0);
              }}
              anomalies={anomalies}
              anomaliesLoading={anomaliesLoading}
              anomaliesDegraded={anomaliesDegraded}
              anomalyReason={anomalyReason}
              onBlocks={() => navigate('estate-blocks')}
              onIssue={(issue) => setNewIssue(issue)}
              onOrders={() => navigate('estate-orders')}
              onForecast={() => navigate('estate-forecast')}
              onQuality={() => navigate('estate-imports')}
              canWrite={canManage && ready}
            />
          )}
          <Suspense
            fallback={
              <div className="data-status" role="status">
                Opening {current.label.toLowerCase()}…
              </div>
            }
          >
            {page === 'estate-forecast' && (
              <Suspense
                fallback={
                  <div className="data-status" role="status">
                    <LoaderCircle size={18} className="spin" /> Loading ML forecast…
                  </div>
                }
              >
                <MLForecastView town={town} block={block} catalogue={data.catalogue} policy={data.policy} />
              </Suspense>
            )}
            {page === 'estate-blocks' && (
              <BlocksPage
                data={data}
                onChoose={(id) => {
                  setBlock(id);
                  navigate('estate');
                }}
                canWrite={canManage && ready}
                onRefresh={refresh}
              />
            )}
            {page === 'estate-imports' && canManage && (
              <EstateImports
                onSaved={async () => {
                  notify('Estate readings saved. Recalculating the selected period.');
                  await refresh();
                }}
              />
            )}
            {page === 'estate-orders' && (
              <OrdersPage
                data={data}
                onNew={() => setNewIssue('manual')}
                onOpen={(order) => void openOrder(order)}
                canWrite={canManage && ready}
              />
            )}
            {page === 'estate-reports' && (
              <ReportsPage
                data={data}
                reportQuery={reportQuery.toString()}
                ready={ready}
                canWrite={canManage && ready}
                onRefresh={refresh}
              />
            )}
            {page === 'estate-sources' && <SourcesPage data={data} />}
          </Suspense>
          <footer className="page-footer">
            <ShieldCheck size={15} /> Independent pilot · Public HDB inventory · Simulated operations · SGT
            (UTC+8)
          </footer>
        </div>
      </main>
      <nav className="mobile-dock" aria-label="Quick navigation" inert={navOpen || undefined}>
        {[
          { id: 'estate', label: 'Overview', icon: LayoutDashboard },
          { id: 'estate-forecast', label: 'Forecasts', icon: ChartNoAxesCombined },
          { id: 'estate-blocks', label: 'Assets', icon: Building2 },
          { id: 'estate-orders', label: 'Work orders', icon: ClipboardCheck },
        ].map((item) => (
          <button
            key={item.id}
            aria-current={page === item.id ? 'page' : undefined}
            onClick={() => navigate(item.id)}
          >
            <item.icon size={20} />
            <span>{item.label}</span>
          </button>
        ))}
        <button aria-label="More navigation" aria-expanded={navOpen} onClick={() => setNavOpen(true)}>
          <Menu size={20} />
          <span>More</span>
        </button>
      </nav>
      {notice && (
        <div className="toast" role="status">
          <CheckCircle2 size={18} />
          {notice}
          <button className="icon-button" aria-label="Dismiss notification" onClick={() => setNotice('')}>
            <X size={15} />
          </button>
        </div>
      )}
      <Suspense
        fallback={
          <div className="toast" role="status">
            Opening inspection…
          </div>
        }
      >
        {newIssue && (
          <NewOrderDialog
            data={data}
            issue={newIssue}
            onClose={() => setNewIssue(null)}
            onSaved={async () => {
              setNewIssue(null);
              navigate('estate-orders');
              notify('Work order created with an initial audit entry.');
              await refresh();
            }}
          />
        )}
        {selected && (
          <OrderDialog
            order={selected}
            teams={data?.teams}
            canWrite={canManage}
            onClose={() => setSelected(null)}
            onSaved={async () => {
              const current = await estateApi(`/estate/orders/${encodeURIComponent(selected.id)}`);
              setSelected(current);
              notify('Work order updated and evidence recorded.');
              await refresh();
            }}
          />
        )}
      </Suspense>
      {authOpen && (
        <Suspense
          fallback={
            <div className="toast" role="status">
              Opening sign in…
            </div>
          }
        >
          <AuthModal
            open={authOpen}
            onClose={() => setAuthOpen(false)}
            authInfo={authInfo}
            onAuthenticated={changeWorkspace}
            onLogout={changeWorkspace}
          />
        </Suspense>
      )}
    </div>
  );
}
