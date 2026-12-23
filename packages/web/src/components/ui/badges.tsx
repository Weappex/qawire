export function getMethodBadgeClass(method: string): string {
  switch ((method || '').toUpperCase()) {
    case 'GET':
      return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/10 dark:text-sky-400 dark:border-sky-500/20';
    case 'POST':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20';
    case 'PUT':
      return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20';
    case 'PATCH':
      return 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:border-violet-500/20';
    case 'DELETE':
      return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
}

export function getCategoryBadgeClass(cat: string): string {
  switch (cat) {
    case 'happy':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/[0.08] dark:text-emerald-400 dark:border-emerald-500/20';
    case 'validation':
      return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700/80';
    case 'security':
      return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/[0.08] dark:text-rose-400 dark:border-rose-500/20';
    case 'business':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-slate-800/80 dark:text-slate-200 dark:border-slate-700/80';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-900 dark:text-slate-400 dark:border-slate-800';
  }
}

export function getPrecedenceBadgeClass(rank: number): string {
  switch (rank) {
    case 1:
      return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-700/80';
    case 5:
      return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-slate-900 dark:text-rose-300/90 dark:border-rose-500/20';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-900 dark:text-slate-400 dark:border-slate-800';
  }
}
