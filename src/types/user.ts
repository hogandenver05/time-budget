export interface User {
  displayName: string;
  email: string;
  timeZone: string;
  createdAt: Date;
  updatedAt: Date;
  defaultView: 'pie' | 'bar' | 'timeline';
}

