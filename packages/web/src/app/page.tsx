'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import {
  Plus,
  Terminal,
  AlertCircle,
  RefreshCw,
  Search,
  LayoutGrid,
  List,
  ArrowUpRight,
  FolderGit2,
  Route,
  FlaskConical,
  Activity,
  Sparkles,
} from 'lucide-react';

export default function DashboardPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [launchingDemo, setLaunchingDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');

  const handleLaunchDemo = async () => {
    try {
      setLaunchingDemo(true);
      setError(null);
      const res = await api.launchDemoProject();
      if (res?.project?.id) {
        router.push(`/projects/${res.project.id}`);
      } else {
        await loadProjects();
      }
    } catch (err: any) {
      setError(err.message || 'Failed to launch live demo store');
    } finally {
      setLaunchingDemo(false);
    }
  };

  const loadProjects = async () => {
    try {
      setRefreshing(true);
      setError(null);
      const data = await api.getProjects();
      setProjects(data);
    } catch (err: any) {
      setError(err.message || 'Failed to connect to Argus Server');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadProjects();
  }, []);

  const safeProjects = Array.isArray(projects) ? projects : [];
  const filteredProjects = safeProjects.filter(
    (p) =>
      (p.name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (p.baseUrl || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (p.description || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  const totalEndpoints = safeProjects.reduce((acc, p) => acc + (p.endpointCount || 0), 0);
  const totalScenarios = safeProjects.reduce((acc, p) => acc + (p.scenarioCount || 0), 0);
  const scoredProjects = safeProjects.filter((p) => typeof p.lastHealthScore === 'number');
  const avgHealthScore =
    scoredProjects.length > 0
      ? Math.round(
          scoredProjects.reduce((acc, p) => acc + p.lastHealthScore, 0) / scoredProjects.length
        )
      : null;

  return (
    <div className="max-w-7xl mx-auto px-6 py-8 space-y-6 animate-fade-in">
      {/* NexusOps Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">API Control Center</h1>
          <p className="text-xs text-slate-400 mt-1">
            Connected API targets, discovered endpoints, multi-persona business flows, and live health telemetry.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            onClick={handleLaunchDemo}
            disabled={launchingDemo}
            className="btn btn-secondary text-xs"
            title="Create and scan the built-in e-commerce sandbox in 1 click"
          >
            <Sparkles className={`w-3.5 h-3.5 text-amber-400 ${launchingDemo ? 'animate-pulse' : ''}`} />
            <span>{launchingDemo ? 'Launching...' : 'Launch Live Demo'}</span>
          </button>
          <button
            onClick={loadProjects}
            disabled={refreshing}
            className="btn btn-secondary text-xs"
            title="Refresh projects"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <Link href="/projects/new" className="btn btn-cyber text-xs">
            <Plus className="w-3.5 h-3.5" />
            <span>New Project</span>
          </Link>
        </div>
      </div>

      {/* NexusOps 4-Card Bento KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bento-card glow-card-cyan p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 font-mono">
              Projects
            </span>
            <div className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <FolderGit2 className="w-4 h-4" />
            </div>
          </div>
          <div className="metric-number text-3xl mt-3">{safeProjects.length}</div>
          <div className="text-[11px] text-slate-400 mt-1.5">Configured API targets</div>
        </div>

        <div className="bento-card glow-card-cyan p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 font-mono">
              Endpoints
            </span>
            <div className="w-8 h-8 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Route className="w-4 h-4" />
            </div>
          </div>
          <div className="metric-number text-3xl mt-3">{totalEndpoints.toLocaleString()}</div>
          <div className="text-[11px] text-slate-400 mt-1.5">Grouped by controller</div>
        </div>

        <div className="bento-card glow-card-cyan p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 font-mono">
              Operations
            </span>
            <div className="w-8 h-8 rounded-xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-400">
              <FlaskConical className="w-4 h-4" />
            </div>
          </div>
          <div className="metric-number text-3xl mt-3">{totalScenarios.toLocaleString()}</div>
          <div className="text-[11px] text-slate-400 mt-1.5">Generated test scenarios</div>
        </div>

        <div className="bento-card glow-card-emerald p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 font-mono">
              Avg Health
            </span>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Activity className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2.5">
            <span className="metric-number text-3xl">
              {avgHealthScore !== null ? `${avgHealthScore}%` : '—'}
            </span>
            {avgHealthScore !== null && (
              <span
                className={`text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded-full border ${
                  avgHealthScore >= 85
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                    : avgHealthScore >= 70
                      ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                      : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                }`}
              >
                {avgHealthScore >= 85 ? 'healthy' : avgHealthScore >= 70 ? 'fair' : 'degraded'}
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-400 mt-1.5">
            {scoredProjects.length} of {safeProjects.length} tested
          </div>
        </div>
      </div>

      {/* Filter & View Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:w-96">
          <Search className="w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            placeholder="Filter projects by name or URL..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="input-field pl-9 text-xs"
          />
        </div>

        <div className="flex items-center gap-2.5 self-end sm:self-auto">
          <span className="text-xs font-mono text-slate-400">
            {filteredProjects.length} {filteredProjects.length === 1 ? 'target' : 'targets'}
          </span>
          <div className="inline-flex rounded-xl border border-slate-800/80 bg-slate-950/70 backdrop-blur-md p-1 gap-1">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`p-1.5 rounded-lg text-xs transition-all ${
                viewMode === 'table'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40 shadow-[0_0_12px_rgba(56,189,248,0.2)]'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
              title="Table view"
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-lg text-xs transition-all ${
                viewMode === 'grid'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40 shadow-[0_0_12px_rgba(56,189,248,0.2)]'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
              title="Bento grid view"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="glass-panel p-12 text-center text-xs text-slate-400 font-mono">
          Loading projects...
        </div>
      ) : error ? (
        <div className="glass-panel border-rose-500/35 bg-rose-500/10 px-5 py-4 text-xs text-rose-300 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button onClick={loadProjects} className="btn btn-danger text-xs py-1.5 px-3">
            Retry
          </button>
        </div>
      ) : filteredProjects.length === 0 ? (
        <div className="glass-panel p-12 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-200">
            {searchQuery ? 'No matching projects' : 'No projects yet'}
          </p>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            {searchQuery
              ? 'Try a different search term or clear the filter.'
              : 'Connect an API using OpenAPI, source code, Postman, GraphQL, or a base URL.'}
          </p>
          {!searchQuery && (
            <div className="pt-2">
              <Link href="/projects/new" className="btn btn-cyber text-xs">
                <Plus className="w-3.5 h-3.5" />
                <span>Create Project</span>
              </Link>
            </div>
          )}
        </div>
      ) : viewMode === 'table' ? (
        <div className="glass-panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800/80 bg-slate-950/60 text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-5 font-semibold">Project</th>
                  <th className="py-3 px-3 font-semibold">Source</th>
                  <th className="py-3 px-3 font-semibold text-right">Endpoints</th>
                  <th className="py-3 px-3 font-semibold text-right">Operations</th>
                  <th className="py-3 px-3 font-semibold">Health</th>
                  <th className="py-3 px-5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-xs">
                {filteredProjects.map((project) => {
                  const score =
                    typeof project.lastHealthScore === 'number' ? project.lastHealthScore : null;
                  return (
                    <tr
                      key={project.id}
                      className="hover:bg-sky-500/[0.04] transition-colors group"
                    >
                      <td className="py-3.5 px-5 max-w-md">
                        <Link
                          href={`/projects/${project.id}`}
                          className="font-semibold text-slate-100 group-hover:text-sky-300 transition-colors inline-flex items-center gap-1.5"
                        >
                          <span>{project.name}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-sky-400 transition-colors" />
                        </Link>
                        <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                          {project.baseUrl}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-md bg-sky-500/10 border border-sky-500/25 text-sky-300">
                          {project.sourceType}
                        </span>
                      </td>

                      <td className="py-3.5 px-3 text-right font-mono font-semibold text-slate-200 whitespace-nowrap">
                        {project.endpointCount || 0}
                      </td>

                      <td className="py-3.5 px-3 text-right font-mono text-slate-300 whitespace-nowrap">
                        {project.scenarioCount || 0}
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap">
                        {score !== null ? (
                          <div className="flex items-center gap-2.5">
                            <div className="w-16 h-1.5 rounded-full bg-slate-800/80 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  score >= 85
                                    ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                                    : score >= 70
                                      ? 'bg-gradient-to-r from-amber-500 to-yellow-400'
                                      : 'bg-gradient-to-r from-rose-500 to-red-400'
                                }`}
                                style={{ width: `${Math.min(100, Math.max(0, score))}%` }}
                              />
                            </div>
                            <span
                              className={`font-mono text-xs font-bold ${
                                score >= 85
                                  ? 'text-emerald-400'
                                  : score >= 70
                                    ? 'text-amber-400'
                                    : 'text-rose-400'
                              }`}
                            >
                              {score}%
                            </span>
                          </div>
                        ) : (
                          <span className="font-mono text-[11px] text-slate-500">Not run</span>
                        )}
                      </td>

                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            href={`/projects/${project.id}/manual`}
                            className="btn btn-ghost text-xs py-1.5 px-2.5"
                            title="Manual HTTP Console"
                          >
                            <Terminal className="w-3.5 h-3.5" />
                          </Link>
                          <Link
                            href={`/projects/${project.id}`}
                            className="btn btn-secondary text-xs py-1.5 px-3"
                          >
                            Open
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredProjects.map((project) => {
            const score =
              typeof project.lastHealthScore === 'number' ? project.lastHealthScore : null;
            return (
              <div
                key={project.id}
                className="bento-card p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      href={`/projects/${project.id}`}
                      className="text-sm font-bold text-white hover:text-sky-300 transition-colors truncate"
                    >
                      {project.name}
                    </Link>
                    {score !== null ? (
                      <span
                        className={`text-xs font-mono font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                          score >= 85
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                            : score >= 70
                              ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                              : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                        }`}
                      >
                        {score}%
                      </span>
                    ) : (
                      <span className="text-[11px] font-mono text-slate-500 shrink-0">—</span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 truncate">
                    {project.baseUrl}
                  </div>
                  {project.description && (
                    <p className="text-xs text-slate-400 line-clamp-2 pt-1">{project.description}</p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <div className="flex items-center gap-3">
                    <span className="text-slate-300">{project.endpointCount || 0} ep</span>
                    <span className="text-slate-300">{project.scenarioCount || 0} ops</span>
                    <span className="uppercase text-sky-400">{project.sourceType}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/projects/${project.id}/manual`}
                      className="text-slate-400 hover:text-sky-400 transition-colors"
                      title="Manual Console"
                    >
                      <Terminal className="w-3.5 h-3.5" />
                    </Link>
                    <Link
                      href={`/projects/${project.id}`}
                      className="text-sky-400 hover:text-sky-300 font-sans font-semibold"
                    >
                      Open
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
