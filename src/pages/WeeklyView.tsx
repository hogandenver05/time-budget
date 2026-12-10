import { useState, useEffect } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useNavigate } from 'react-router-dom';
import { getCategories, createCategory, createActivity, updateActivity } from '../firebase/firestore';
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
import { getCurrentWeekRange, getDateForWeekday } from '../utils/week';
import type { Category } from '../types/category';
import type { Activity } from '../types/activity';
import type { DayBreakdown } from '../utils/aggregation';
import type { WeeklySummary } from '../utils/summary';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function WeeklyView() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [defaultView, setDefaultView] = useState<'pie' | 'bar'>('pie');
  const [categoriesList, setCategoriesList] = useState<(Category & { id: string })[]>([]);
  const [dayBreakdowns, setDayBreakdowns] = useState<DayBreakdown[]>([]);
  const [weeklySummary, setWeeklySummary] = useState<WeeklySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showWizard, setShowWizard] = useState(false);
  const [editingEntry, setEditingEntry] = useState<(Activity & { id: string }) | null>(null);
  const weekRange = getCurrentWeekRange();

  useEffect(() => {
    if (user) {
      loadData();
    }
  }, [user]);

  const loadData = async (showLoading = true) => {
    if (!user) return;

    try {
      if (showLoading) {
        setLoading(true);
      }
      setError(null);

      // Fetch categories and plan entries in parallel
      const [categories, entries] = await Promise.all([
        getCategories(user.uid),
        getActivities(user.uid),
        getDefaultView(user.uid),
      ]);

      // Convert categories array to Map for efficient lookups
      const categoriesMap = new Map<string, Category & { id: string }>();
      categories.forEach((cat) => {
        categoriesMap.set(cat.id, cat);
      });

      setCategoriesList(categories);

      // Aggregate plan entries into daily breakdowns
      const weekStartDateLocal = getCurrentWeekRange().startDateLocal;
      const breakdowns = aggregateActivities(
        entries,
        categoriesMap,
        weekStartDateLocal
      );
      setDayBreakdowns(breakdowns);
      setDefaultView(defaultView); 

      // Calculate weekly summary
      const summary = calculateWeeklySummary(
        entries,
        categoriesMap,
        weekStartDateLocal
      );
      setWeeklySummary(summary);
    } catch (err: any) {
      setError(err.message || 'Failed to load data');
    } finally {
      if (showLoading) {
        setLoading(false);
      }
    }
  };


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
                onClick={loadData}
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

  const weekEndDate = new Date(weekRange.endExclusive);
  weekEndDate.setDate(weekEndDate.getDate() - 1);
  const weekLabel = `${formatWeekDate(weekRange.start)} to ${formatWeekDate(weekEndDate)}`;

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
      </div>

      {/* Daily Breakdown - Summary first, then 7 days = 8 cards */}

      <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-4"> Day View: </h3>
      <button onClick={() => setDefaultView('pie')} className={`px-4 py-2 rounded-lg ${defaultView === 'pie' ? 'bg-primary-600 text-white' : 'bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200'}`}>
        Pie View
      </button>

      <button onClick={() => setDefaultView('bar')} className={`px-4 py-2 rounded-lg ${defaultView === 'bar' ? 'bg-primary-600 text-white' : 'bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200'}`}>
        Bar View
      </button>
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
          {dayBreakdowns.map((breakdown, index) => 
          defaultView === 'pie' ? (
            <PieChartDay
              onClick={() => navigate(`/day/${index}`)}
              key={breakdown.dayOfWeek}
              dayBreakdown={breakdown}
              dayName={DAY_NAMES[index]}
              dateLabel={formatWeekDate(
                new Date(`${getDateForWeekday(weekRange.startDateLocal, index)}T12:00:00`)
              )}
            />
          ) : (
            <BarChartDay
              onClick={() => navigate(`/day/${index}`)}
              key={breakdown.dayOfWeek}
              dayBreakdown={breakdown}
              dayName={DAY_NAMES[index]}
            />
          ))}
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



function formatWeekDate(date: Date): string {
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
