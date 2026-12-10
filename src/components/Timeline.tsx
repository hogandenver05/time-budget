import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Activity } from '../types/activity';
import type { Category } from '../types/category';
import { formatTo12Hour } from './FormatTo12Hour';
import type { DayBreakdown } from '../utils/aggregation';

interface TimelineProps {
  dayName: string;
  dateLabel?: string;
  showHeader?: boolean;
  entries: (Activity & { id: string })[];
  categories: Map<string, Category & { id: string }>;
  dayBreakdown: DayBreakdown;
  onClick?: () => void;
}

interface TimelineItem {
  id: string;
  label: string;
  categoryName: string;
  color: string;
  start: number;
  duration: number;
  startTime: string;
  endTime: string;
  durationMinutes: number;
}

interface TimelineSegment {
  key: string;
  label: string;
  color: string;
  minutes: number;
  item?: TimelineItem;
}

interface TimelineTooltipProps {
  active?: boolean;
  payload?: Array<{ dataKey?: string }>;
  segments: TimelineSegment[];
}

function parseTime(time: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours === 0) return `${remainingMinutes}m`;
  if (remainingMinutes === 0) return `${hours}h`;
  return `${hours}h ${remainingMinutes}m`;
}

function formatClockTick(minutes: number): string {
  if (minutes === 1440) return '12 AM';
  return formatTo12Hour(
    `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
  );
}

function TimelineTooltip({ active, payload, segments }: TimelineTooltipProps) {
  if (!active) return null;
  const segment = segments.find((item) => item.key === payload?.[0]?.dataKey);
  if (!segment?.item) return null;

  const { item } = segment;
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3 shadow-lg dark:border-gray-700 dark:bg-gray-800">
      <p className="m-0 font-semibold text-gray-900 dark:text-white">{item.label}</p>
      <p className="m-0 text-sm text-gray-600 dark:text-gray-400">{item.categoryName}</p>
      <p className="m-0 text-sm text-gray-600 dark:text-gray-400">
        {formatTo12Hour(item.startTime)} – {formatTo12Hour(item.endTime)} ({formatMinutes(item.durationMinutes)})
      </p>
    </div>
  );
}

export function Timeline({
  dayName,
  dateLabel,
  showHeader = true,
  entries,
  categories,
  dayBreakdown,
  onClick
}: TimelineProps) {
  const items = entries
    .flatMap((entry): TimelineItem[] => {
      if (!entry.startTimeLocal || !entry.endTimeLocal) return [];

      const start = parseTime(entry.startTimeLocal);
      const end = parseTime(entry.endTimeLocal);
      if (start === null || end === null) return [];

      const durationMinutes = (end - start + 1440) % 1440 || entry.minutesPerDay;
      const duration = Math.min(durationMinutes, 1440 - start);
      if (duration <= 0) return [];

      const category = categories.get(entry.categoryId);
      const categoryName = category?.name ?? 'Unknown';
      return [{
        id: entry.id,
        label: entry.label || categoryName,
        categoryName,
        color: category?.color ?? '#999999',
        start,
        duration,
        startTime: entry.startTimeLocal,
        endTime: entry.endTimeLocal,
        durationMinutes,
      }];
    })
    .sort((a, b) => a.start - b.start || a.label.localeCompare(b.label));

  const segments: TimelineSegment[] = [];
  let cursor = 0;
  items.forEach((item, index) => {
    const visibleStart = Math.max(cursor, item.start);
    if (visibleStart > cursor) {
      segments.push({
        key: `gap-${index}`,
        label: 'Free time',
        color: 'transparent',
        minutes: visibleStart - cursor,
      });
    }

    const visibleEnd = Math.min(1440, item.start + item.duration);
    if (visibleEnd > visibleStart) {
      segments.push({
        key: `activity-${item.id}`,
        label: item.label,
        color: item.color,
        minutes: visibleEnd - visibleStart,
        item,
      });
      cursor = visibleEnd;
    }
  });
  if (cursor < 1440) {
    segments.push({
      key: 'free-time-end',
      label: 'Free time',
      color: 'transparent',
      minutes: 1440 - cursor,
    });
  }

  const stackedData = segments.reduce<Record<string, string | number>>(
    (row, segment) => {
      row[segment.key] = segment.minutes;
      return row;
    },
    { name: dayName },
  );
  const unscheduledCount = entries.filter(
    (entry) => !entry.startTimeLocal || !entry.endTimeLocal,
  ).length;

  const categoryTotals = dayBreakdown.categoryTotals;

  const totalMinutes = categoryTotals.reduce(
    (sum, category) => sum + category.minutes,
    0
  );

  const overageSeverity =
    totalMinutes <= 1440
      ? 'none'
      : totalMinutes <= 1440 * 1.25
        ? 'warning'
        : 'danger';

  const overageStyles: Record<typeof overageSeverity, string> = {
    none: '',
    warning: 'ring-2 ring-orange-400 shadow-[0_0_12px_rgba(251,146,60,0.5)]',
    danger: 'ring-2 ring-red-500 shadow-[0_0_14px_rgba(239,68,68,0.6)]',
  };

  return (
    <div
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onClick();
            }
          }
          : undefined
      }
      className={[
        'h-full min-h-[360px] p-4 sm:p-6 border border-gray-200 dark:border-gray-700 rounded-xl',
        'bg-white dark:bg-gray-800 shadow-sm transition-all duration-200',
        'flex flex-col',
        onClick ? 'cursor-pointer' : '',
        overageStyles[overageSeverity],
      ].join(' ')}>
      {showHeader && (
        <div className="text-center mb-4">
          <h3 className="flex items-center justify-center gap-2 text-lg font-semibold text-gray-900 dark:text-white">
            {dayName}
          </h3>
          {dateLabel && (
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              {dateLabel}
            </p>
          )}
        </div>
      )}
      {items.length > 0 ? (
        <div className="h-28 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={[stackedData]}
              layout="vertical"
              margin={{ top: 8, right: 12, left: 4, bottom: 8 }}
            >
              <XAxis
                type="number"
                domain={[0, 1440]}
                ticks={[0, 360, 720, 1080, 1440]}
                tickFormatter={formatClockTick}
                tick={{ fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />

              <YAxis type="category" dataKey="name" hide />

              <Tooltip
                shared={false}
                content={<TimelineTooltip segments={segments} />}
              />
              {segments.map((segment) => (
                <Bar
                  key={segment.key}
                  dataKey={segment.key}
                  name={segment.label}
                  stackId="timeline"
                  fill={segment.color}
                  isAnimationActive={Boolean(segment.item)}
                  animationDuration={500}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="text-center text-sm text-gray-600 dark:text-gray-400">
          No activities have specific start and end times for {dayName}.
        </p>
      )}
      {unscheduledCount > 0 && items.length > 0 && (
        <p className="text-center text-sm text-gray-600 dark:text-gray-400 mb-4">
          {unscheduledCount} {unscheduledCount === 1 ? 'activity with no specific times is' : 'activities with no specific times are'} omitted.
        </p>
      )}
      {categoryTotals.map((category) => (
        <div
          key={category.categoryId}
          className="flex items-center justify-between text-xs space-y-1"
        >
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <div
              className="w-3 h-3 rounded-full flex-shrink-0"
              style={{ backgroundColor: category.categoryColor }}
            />

            <span className="text-gray-700 dark:text-gray-300 truncate">
              {category.categoryName}
            </span>
          </div>

          <span className="text-gray-600 dark:text-gray-400 ml-2 flex-shrink-0">
            {formatMinutes(category.minutes)}
          </span>
        </div>
      ))}
    </div>
  );
}
