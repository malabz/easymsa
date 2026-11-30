import { useId } from "react";
import { useLanguage } from "../../lib/i18n/useLanguage";
import { workspaceText } from "../../lib/i18n/workspace";

export function GzipUploadOption({ enabled, skip, onChange }: {
  enabled: boolean;
  skip: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const { locale } = useLanguage();
  const t = workspaceText[locale];
  const hint = useId();
  return <div className="mt-3">
    <label className="inline-flex min-h-8 items-center gap-2 text-sm font-medium text-slate-800">
      <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={enabled && !skip} disabled={skip}
        aria-describedby={hint} onChange={event => onChange(event.target.checked)} />
      {t.gzipLabel}
    </label>
    <p className="work-hint" id={hint}>{skip ? t.gzipSkip : t.gzipHint}</p>
  </div>;
}
