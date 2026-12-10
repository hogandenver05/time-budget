import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Activity } from '../types/activity';
import type { Category } from '../types/category';
import { formatTo12Hour } from './FormatTo12Hour';

interface TimelineProps {
  dayName: string;
  entries: (Activity & { id: string })[];
  categories: Map<string, Category & { id: string }>;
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

export function Timeline({ dayName, entries, categories }: TimelineProps) {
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

  return (
    <div className={[
        'p-4 sm:p-6 border border-gray-200 dark:border-gray-700 rounded-xl',
        'bg-white dark:bg-gray-800 shadow-sm transition-all duration-200'
      ].join(' ')}>
      <h2 className="text-center text-lg font-semibold text-gray-900 dark:text-white">
        {dayName} Timeline
      </h2>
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
        <p className="text-center text-sm text-gray-600 dark:text-gray-400">
          {unscheduledCount} {unscheduledCount === 1 ? 'activity is' : 'activities are'} omitted because no specific times are set.
        </p>
      )}
    </div>
  );
}
