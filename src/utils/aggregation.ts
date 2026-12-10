import type { Activity } from '../types/activity';
import type { Category } from '../types/category';
import { activityOccursOnDate, getCurrentWeekRange, getDateForWeekday } from './week';

export interface DayCategoryTotal {
  categoryId: string;
  categoryName: string;
  categoryColor: string;
  minutes: number;
}

export interface DayBreakdown {
  dayOfWeek: number;
  categoryTotals: DayCategoryTotal[];
  freeTimeMinutes: number;
}

/**
 * Aggregates recurring activities and date-specific activities into a Sunday-starting week.
 */
export function aggregateActivities(
  activities: (Activity & { id: string })[],
  categories: Map<string, Category & { id: string }>,
  weekStartDateLocal: string = getCurrentWeekRange().startDateLocal
): DayBreakdown[] {
  const dayBreakdowns: DayBreakdown[] = [];

  for (let day = 0; day < 7; day++) {
    const dateLocal = getDateForWeekday(weekStartDateLocal, day);
    const categoryMinutes = new Map<string, number>();

    for (const entry of activities) {
      if (!activityOccursOnDate(entry, dateLocal)) {
        continue;
      }

      if (!categories.has(entry.categoryId)) {
        continue;
      }

      const currentMinutes = categoryMinutes.get(entry.categoryId) || 0;
      categoryMinutes.set(
        entry.categoryId,
        currentMinutes + entry.minutesPerDay
      );
    }

    const categoryTotals: DayCategoryTotal[] = [];
    let totalPlannedMinutes = 0;

    for (const [categoryId, minutes] of categoryMinutes.entries()) {
      const category = categories.get(categoryId);
      if (!category) {
        continue;
      }

      categoryTotals.push({
        categoryId,
        categoryName: category.name,
        categoryColor: category.color,
        minutes,
      });

      totalPlannedMinutes += minutes;
    }

    categoryTotals.sort((first, second) => second.minutes - first.minutes);

    const freeTimeMinutes = Math.max(0, 1440 - totalPlannedMinutes);

    if (freeTimeMinutes > 0) {
      categoryTotals.push({
        categoryId: 'free-time',
        categoryName: 'Free time',
        categoryColor: '#e5e7eb',
        minutes: freeTimeMinutes,
      });
    }

    dayBreakdowns.push({
      dayOfWeek: day,
      categoryTotals,
      freeTimeMinutes,
    });
  }

  return dayBreakdowns;
}
