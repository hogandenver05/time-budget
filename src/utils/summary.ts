import type { Activity } from '../types/activity';
import type { Category } from '../types/category';
import { getCurrentWeekRange, getDateForWeekday } from './week';

export interface WeeklySummary {
  totalNeedHours: number;
  totalWantHours: number;
  totalFreeTimeHours: number;
  freeTimePercentage: number;
  biggestCategory: {
    name: string;
    color: string;
    hours: number;
  } | null;
}

/**
 * Calculates weekly totals from recurring and date-specific activities.
 */
export function calculateWeeklySummary(
  activities: (Activity & { id: string })[],
  categories: Map<string, Category & { id: string }>,
  weekStartDateLocal: string = getCurrentWeekRange().startDateLocal
): WeeklySummary {
  const totalWeeklyMinutes = 7 * 24 * 60;
  const weekDateKeys = new Set(
    Array.from({ length: 7 }, (_, day) =>
      getDateForWeekday(weekStartDateLocal, day)
    )
  );

  let totalNeedMinutes = 0;
  let totalWantMinutes = 0;
  const categoryMinutes = new Map<string, number>();

  for (const entry of activities) {
    if (!categories.has(entry.categoryId)) {
      continue;
    }

    const occurrenceCount = entry.scheduledDateLocal
      ? Number(weekDateKeys.has(entry.scheduledDateLocal))
      : entry.daysOfWeek.length;
    const entryTotalMinutes = entry.minutesPerDay * occurrenceCount;

    if (entry.priority === 'need') {
      totalNeedMinutes += entryTotalMinutes;
    } else {
      totalWantMinutes += entryTotalMinutes;
    }

    const currentMinutes = categoryMinutes.get(entry.categoryId) || 0;
    categoryMinutes.set(
      entry.categoryId,
      currentMinutes + entryTotalMinutes
    );
  }

  let biggestCategory: WeeklySummary['biggestCategory'] = null;
  let maxMinutes = 0;

  for (const [categoryId, minutes] of categoryMinutes.entries()) {
    if (minutes <= maxMinutes) {
      continue;
    }

    const category = categories.get(categoryId);
    if (!category) {
      continue;
    }

    maxMinutes = minutes;
    biggestCategory = {
      name: category.name,
      color: category.color,
      hours: minutes / 60,
    };
  }

  const totalPlannedMinutes = totalNeedMinutes + totalWantMinutes;
  const totalFreeTimeMinutes = Math.max(
    0,
    totalWeeklyMinutes - totalPlannedMinutes
  );

  return {
    totalNeedHours: totalNeedMinutes / 60,
    totalWantHours: totalWantMinutes / 60,
    totalFreeTimeHours: totalFreeTimeMinutes / 60,
    freeTimePercentage: (totalFreeTimeMinutes / totalWeeklyMinutes) * 100,
    biggestCategory,
  };
}
