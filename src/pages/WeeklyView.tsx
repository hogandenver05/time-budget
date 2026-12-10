import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { getActivities } from '../firebase/firestore';
import { getDefaultView } from '../firebase/firestore';
import { aggregateActivities } from '../utils/aggregation';
import { calculateWeeklySummary } from '../utils/summary';
import { PieChartDay } from '../components/PieChartDay';
import { BarChartDay } from '../components/BarChartDay';
import { WeeklySummary as WeeklySummaryComponent } from '../components/WeeklySummary';
import { AddEntryWizard, type WizardState } from '../components/AddEntryWizard/AddEntryWizard';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { Skeleton } from '../components/Skeleton';
import { ViewSelector } from '../components/ViewSelector';
import { Timeline } from '../components/Timeline';
import {
  getCategories,
  createCategory,
  createActivity,
  updateActivity,
  updateDefaultView,
} from '../firebase/firestore';
import {
  getCurrentWeekRange,
  getDateForWeekday,
  getWeekRangeFromDateKey,
  toLocalDateKey,
  activityOccursOnDate,
} from '../utils/week';
import type { Category } from '../types/category';
import type { Activity } from '../types/activity';
import type { DayBreakdown } from '../utils/aggregation';
import type { WeeklySummary } from '../utils/summary';
import type { DefaultView } from '../firebase/firestore';
import { formatWeekDate } from '../utils/formatWeekDate';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function WeeklyView() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [defaultView, setDefaultView] = useState<DefaultView>('pie');
  const [activities, setActivities] = useState<(Activity & { id: string })[]>([]);
  const [categoriesList, setCategoriesList] = useState<(Category & { id: string })[]>([]);
  const [dayBreakdowns, setDayBreakdowns] = useState<DayBreakdown[]>([]);
  const [weeklySummary, setWeeklySummary] = useState<WeeklySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showWizard, setShowWizard] = useState(false);
  const [editingEntry, setEditingEntry] = useState<(Activity & { id: string }) | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const weekRange = getWeekRangeFromDateKey(searchParams.get('week'));
  const isCurrentWeek = weekRange.startDateLocal === getCurrentWeekRange().startDateLocal;

  const loadData = useCallback(async (showLoading = true) => {
    if (!user) return;

    try {
      if (showLoading) {
        setLoading(true);
      }

      setError(null);

      const [categories, entries, savedDefaultView] = await Promise.all([
        getCategories(user.uid),
        getActivities(user.uid),
        getDefaultView(user.uid),
      ]);

      const categoriesMap = new Map<string, Category & { id: string }>();

      categories.forEach((category) => {
        categoriesMap.set(category.id, category);
      });

      setCategoriesList(categories);
      setActivities(entries);
      setDefaultView(savedDefaultView);

      const breakdowns = aggregateActivities(
        entries,
        categoriesMap,
        weekRange.startDateLocal
      );

      setDayBreakdowns(breakdowns);

      const summary = calculateWeeklySummary(
        entries,
        categoriesMap,
        weekRange.startDateLocal
      );

      setWeeklySummary(summary);
    } catch (err: any) {
      setError(err.message || 'Failed to load data');
    } finally {
      if (showLoading) {
        setLoading(false);
      }
    }
  }, [user, weekRange.startDateLocal]);

  const changeWeek = (offset: number) => {
    const nextWeekStart = new Date(
      `${weekRange.startDateLocal}T12:00:00`
    );

    nextWeekStart.setDate(nextWeekStart.getDate() + offset * 7);

    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('week', toLocalDateKey(nextWeekStart));

    setSearchParams(nextParams);
  };

  const goToCurrentWeek = () => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('week');

    setSearchParams(nextParams);
  };

  useEffect(() => {
    if (user) {
      void loadData();
    }
  }, [user, loadData]);

  const handleWizardComplete = async (wizardState: WizardState) => {
    if (!user) return;

    try {
      setError(null);

      // Step 1: Create category if it's a new one
      let categoryId = wizardState.categoryId;
      if (!categoryId && wizardState.categoryName) {
        categoryId = await createCategory(user.uid, {
          name: wizardState.categoryName,
          color: wizardState.categoryColor,
          builtIn: false,
        });
      }

      if (!categoryId) {
        throw new Error('Category is required');
      }

      if (editingEntry) {
        // Update existing entry
        await updateActivity(user.uid, editingEntry.id, {
          categoryId,
          label: wizardState.label || undefined,
          priority: wizardState.priority!,
          daysOfWeek: wizardState.daysOfWeek,
          minutesPerDay: wizardState.minutesPerDay,
          startTimeLocal: wizardState.startTimeLocal || undefined,
          endTimeLocal: wizardState.endTimeLocal || undefined,
        });
      } else {
        // Create new entry
        await createActivity(user.uid, {
          categoryId,
          label: wizardState.label || undefined,
          priority: wizardState.priority!,
          daysOfWeek: wizardState.daysOfWeek,
          minutesPerDay: wizardState.minutesPerDay,
          startTimeLocal: wizardState.startTimeLocal || undefined,
          endTimeLocal: wizardState.endTimeLocal || undefined,
        });
      }

      // Close wizard and refresh data
      setShowWizard(false);
      setEditingEntry(null);
      await loadData();
    } catch (err: any) {
      setError(err.message || `Failed to ${editingEntry ? 'update' : 'create'} activity`);
      throw err; // Re-throw so wizard can handle it
    }
  };


  const handleAddEntry = () => {
    setEditingEntry(null);
    setShowWizard(true);
  };

  const weekEndDate = new Date(weekRange.endExclusive);
  weekEndDate.setDate(weekEndDate.getDate() - 1);
  const weekLabel = `${formatWeekDate(weekRange.start)} to ${formatWeekDate(weekEndDate)}`;

  const handleViewChange = async (view: DefaultView) => {
    if (!user) return;

    try {
      await updateDefaultView(user.uid, view);
      setDefaultView(view);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to save view preference');
    }
  };

  const categoriesMap = new Map(
    categoriesList.map((category) => [category.id, category])
  );

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <LoadingSpinner size="lg" />
        <p className="text-gray-600 dark:text-gray-400">Loading your week...</p>
        <div className="w-full max-w-4xl space-y-4 mt-8">
          <Skeleton className="h-32 w-full" />
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {[1, 2, 3, 4, 5, 6, 7].map((i) => (
              <Skeleton key={i} className="h-64 w-full" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-2xl mx-auto">
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-6">
          <div className="flex items-start">
            <svg
              className="w-5 h-5 text-red-600 dark:text-red-400 mt-0.5 mr-3"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <div className="flex-1">
              <h3 className="text-lg font-medium text-red-800 dark:text-red-200 mb-1">
                Error loading data
              </h3>
              <p className="text-sm text-red-700 dark:text-red-300 mb-4">{error}</p>
              <button
                onClick={() => loadData()}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-lg transition-colors"
              >
                Try Again
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
            Your Week
          </h1>

          <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
            {weekLabel}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <ViewSelector
            value={defaultView}
            onChange={handleViewChange}
          />

          <button
            type="button"
            onClick={() => changeWeek(-1)}
            aria-label="Previous week"
            className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
          >
            &larr;
          </button>

          <button
            type="button"
            onClick={goToCurrentWeek}
            disabled={isCurrentWeek}
            className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            This week
          </button>

          <button
            type="button"
            onClick={() => changeWeek(1)}
            aria-label="Next week"
            className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
          >
            &rarr;
          </button>
        </div>
      </div>

      {/* Daily Breakdown - Summary first, then 7 days = 8 cards */}
      <div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 lg:gap-6">
          {/* Summary as first card */}
          {weeklySummary && (
            <WeeklySummaryComponent
              summary={weeklySummary}
              onAddEntry={handleAddEntry}
            />
          )}
          {/* 7 days */}
          {dayBreakdowns.map((breakdown, index) => {
            const selectedDate = getDateForWeekday(
              weekRange.startDateLocal,
              index
            );

            const dayEntries = activities.filter((activity) =>
              activityOccursOnDate(activity, selectedDate)
            );

            const openDay = () =>
              navigate(`/day/${index}?week=${weekRange.startDateLocal}`);

            if (defaultView === 'timeline') {
              return (
                <div>
                  <Timeline
                    key={breakdown.dayOfWeek}
                    dayName={DAY_NAMES[index]}
                    entries={dayEntries}
                    categories={categoriesMap}
                    onClick={openDay}
                    dayBreakdown={breakdown}
                    dateLabel={formatWeekDate(
                      new Date(`${selectedDate}T12:00:00`)
                    )}
                  />
                </div>
              );
            }

            if (defaultView === 'bar') {
              return (
                <BarChartDay
                  key={breakdown.dayOfWeek}
                  onClick={openDay}
                  dayBreakdown={breakdown}
                  dayName={DAY_NAMES[index]}
                  dateLabel={formatWeekDate(
                    new Date(`${selectedDate}T12:00:00`)
                  )}
                />
              );
            }

            return (
              <PieChartDay
                key={breakdown.dayOfWeek}
                onClick={openDay}
                dayBreakdown={breakdown}
                dayName={DAY_NAMES[index]}
                dateLabel={formatWeekDate(
                  new Date(`${selectedDate}T12:00:00`)
                )}
              />
            );
          })}
        </div>
      </div>

      {/* Wizard Modal */}
      {showWizard && (
        <AddEntryWizard
          categories={categoriesList}
          onClose={() => {
            setShowWizard(false);
            setEditingEntry(null);
          }}
          onComplete={handleWizardComplete}
          initialEntry={editingEntry}
          entryId={editingEntry?.id || null}
        />
      )}
    </div>
  );
}

export default WeeklyView;

