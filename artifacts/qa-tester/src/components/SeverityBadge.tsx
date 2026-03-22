import type { BugFindingSeverity } from "@workspace/api-client-react";

export function SeverityBadge({ severity }: { severity: BugFindingSeverity | string }) {
  switch (severity) {
    case 'critical':
      return <span className="inline-flex items-center px-2 py-1 rounded-md text-xs font-semibold bg-red-500/10 text-red-400 border border-red-500/20">Critical</span>;
    case 'high':
      return <span className="inline-flex items-center px-2 py-1 rounded-md text-xs font-semibold bg-orange-500/10 text-orange-400 border border-orange-500/20">High</span>;
    case 'medium':
      return <span className="inline-flex items-center px-2 py-1 rounded-md text-xs font-semibold bg-yellow-500/10 text-yellow-400 border border-yellow-500/20">Medium</span>;
    case 'low':
      return <span className="inline-flex items-center px-2 py-1 rounded-md text-xs font-semibold bg-blue-500/10 text-blue-400 border border-blue-500/20">Low</span>;
    case 'info':
      return <span className="inline-flex items-center px-2 py-1 rounded-md text-xs font-semibold bg-zinc-500/10 text-zinc-400 border border-zinc-500/20">Info</span>;
    default:
      return <span className="inline-flex items-center px-2 py-1 rounded-md text-xs font-semibold bg-zinc-500/10 text-zinc-400 border border-zinc-500/20">{severity}</span>;
  }
}
