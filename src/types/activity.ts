export type Priority = 'need' | 'want';
export type ActivitySource = 'google-calendar';

export interface Activity {
  categoryId: string;
  label?: string;
  priority: Priority;
  daysOfWeek: number[];
  minutesPerDay: number;
  startTimeLocal?: string | null;
  endTimeLocal?: string | null;
  createdAt: Date;
  updatedAt: Date;
  scheduledDateLocal?: string | null;
  source?: ActivitySource | null;
  sourceEventId?: string | null;
}
