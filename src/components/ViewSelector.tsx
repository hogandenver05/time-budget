
import type { DefaultView } from '../firebase/firestore';
import type { ReactNode } from 'react';

interface ViewSelectorProps {
  value: DefaultView;
  onChange: (view: DefaultView) => void;
}

const views: {
  value: DefaultView;
  label: string;
  icon: ReactNode;
}[] = [
  {
    value: 'pie',
    label: 'Pie view',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M12 3v9h9A9 9 0 1 1 12 3Z" />
        <path d="M15 3.5A9 9 0 0 1 20.5 9H15V3.5Z" />
      </svg>
    ),
  },
  {
    value: 'bar',
    label: 'Bar view',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M4 20V10h4v10M10 20V4h4v16M16 20v-7h4v7" />
      </svg>
    ),
  },
  {
    value: 'timeline',
    label: 'Timeline view',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    ),
  },
];

export function ViewSelector({ value, onChange }: ViewSelectorProps) {
  return (
    <div
      className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white p-1 dark:border-gray-700 dark:bg-gray-800"
      role="group"
      aria-label="Choose day view"
    >
      {views.map((view) => {
        const selected = value === view.value;

        return (
          <button
            key={view.value}
            type="button"
            onClick={() => onChange(view.value)}
            aria-label={view.label}
            aria-pressed={selected}
            title={view.label}
            className={[
              'flex h-9 w-9 items-center justify-center rounded-md transition-colors',
              selected
                ? 'bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-200'
                : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-white',
            ].join(' ')}
          >
            <span className="h-5 w-5">{view.icon}</span>
          </button>
        );
      })}
    </div>
  );
}
