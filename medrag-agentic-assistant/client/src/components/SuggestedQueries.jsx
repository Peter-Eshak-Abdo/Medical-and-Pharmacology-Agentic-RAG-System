import { Sparkles } from 'lucide-react';

export const SUGGESTED_QUERIES = [
  'What are the contraindications of metformin, especially in renal impairment?',
  'Does warfarin have documented interactions with ciprofloxacin or azithromycin?',
  'What does the boxed warning for levofloxacin say?',
  'Compare the first-line antihypertensive drug classes and BP targets.',
  'What is the recommended dosage of apixaban for nonvalvular atrial fibrillation, and when is it reduced?',
  'ما هي موانع استعمال الإيبوبروفين (Ibuprofen)؟',
  'Which anticoagulant and antiplatelet drugs are in the knowledge base?',
  'What renal dose adjustments apply to gabapentin?',
];

export default function SuggestedQueries({ onPick, disabled }) {
  return (
    <div className="mx-auto w-full max-w-3xl">
      <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
        <Sparkles size={13} className="text-teal-400" /> Suggested clinical queries
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {SUGGESTED_QUERIES.map((q) => (
          <button
            key={q}
            type="button"
            disabled={disabled}
            onClick={() => onPick(q)}
            dir="auto"
            className="rounded-lg border border-ink-700 bg-ink-850 px-3 py-2.5 text-start text-sm text-slate-300 transition hover:border-teal-500/50 hover:bg-ink-800 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}
