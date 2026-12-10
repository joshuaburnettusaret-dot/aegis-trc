import { Info } from 'lucide-react';

/** Marks a screen that still shows built-in sample content rather than this tenant's data. */
export function SampleDataNotice({ what = 'This section' }: { what?: string }) {
  return (
    <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm text-amber-200">
      <Info className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{what} shows sample content and is not yet connected to your organisation's data.</span>
    </div>
  );
}

export function EmptyState({ title, body }: { title: string; body?: string }) {
  return (
    <div className="rounded-md border border-dashed border-slate-600 p-8 text-center text-slate-400">
      <p className="font-medium text-slate-200">{title}</p>
      {body && <p className="mt-1 text-sm">{body}</p>}
    </div>
  );
}
