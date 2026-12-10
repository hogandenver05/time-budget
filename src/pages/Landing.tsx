import { useNavigate } from 'react-router-dom';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';

const chartDataBudget = [
  { name: 'Rent', value: 55, fill: '#3b82f6' },
  { name: 'Groceries', value: 20, fill: '#22c55e' },
  { name: 'Gas', value: 10, fill: '#f59e0b' },
  { name: 'Entertainment', value: 10, fill: '#8b5cf6' },
  { name: 'Leftovers', value: 5, fill: '#9ca3af' },
];

const chartDataTime = [
  { name: 'Sleep', value: 50, fill: '#3b82f6' },
  { name: 'Work', value: 20, fill: '#22c55e' },
  { name: 'Homework', value: 10, fill: '#f59e0b' },
  { name: 'Gym', value: 15, fill: '#8b5cf6' },
  { name: 'Free Time', value: 10, fill: '#9ca3af' },
];

const chartExamples = [
  {
    title: 'A weekly budget',
    description: 'Give every dollar a purpose.',
    data: chartDataBudget,
  },
  {
    title: 'A weekly time budget',
    description: 'See where your hours are going.',
    data: chartDataTime,
  },
];

export function Landing() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 transition-colors dark:bg-gray-900 dark:text-white">
      <header className="border-b border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <span className="text-xl font-bold">Time Budget</span>
          <button
            type="button"
            onClick={() => navigate('/auth')}
            className="rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 dark:focus:ring-offset-gray-800"
          >
            Log in / Sign up
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-12 px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        <section className="max-w-3xl space-y-5">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary-700 dark:text-primary-300">
            Make the most of what you have
          </p>
          <h1 className="text-4xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-5xl">
            Imagine your time is a wallet.
          </h1>
          <p className="max-w-2xl text-lg leading-8 text-gray-600 dark:text-gray-300">
            You have 168 hours every week. Like a budget, your time has essential
            expenses, things you choose to invest in, and time left to spend
            freely.
          </p>
          <ul className="space-y-2 text-gray-700 dark:text-gray-300">
            <li>
              <span className="font-semibold text-gray-900 dark:text-white">Needs</span>
              {' — '}your essential commitments.
            </li>
            <li>
              <span className="font-semibold text-gray-900 dark:text-white">Wants</span>
              {' — '}the things you choose to invest in.
            </li>
            <li>
              <span className="font-semibold text-gray-900 dark:text-white">Free time</span>
              {' — '}the time you have not spent yet.
            </li>
          </ul>
        </section>

        <section
          aria-label="Budget examples"
          className="grid gap-6 md:grid-cols-2"
        >
          {chartExamples.map(({ title, description, data }) => (
            <article
              key={title}
              className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-700 dark:bg-gray-800 sm:p-6"
            >
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                {title}
              </h2>
              <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
                {description}
              </p>

              <div className="mt-4 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius="78%"
                    >
                      {data.map((entry) => (
                        <Cell key={entry.name} fill={entry.fill} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <ul className="grid grid-cols-2 gap-x-4 gap-y-2">
                {data.map((entry) => (
                  <li
                    key={entry.name}
                    className="flex min-w-0 items-center gap-2 text-sm text-gray-700 dark:text-gray-300"
                  >
                    <span
                      aria-hidden="true"
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: entry.fill }}
                    />
                    <span className="truncate">{entry.name}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </section>

        <section className="rounded-2xl border border-primary-100 bg-primary-50 p-6 dark:border-gray-700 dark:bg-gray-800 sm:p-8">
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
            You only have 168 hours in a week, how will you make the most of it?
          </h2>
          <div className="mt-4 max-w-3xl space-y-4 leading-7 text-gray-700 dark:text-gray-300">
            <p>
              If you had 10 extra dollars to spend this week, where would you
              put them? Sleep? Exercise? Friends? Hobbies? Studying? Time Budget
              helps you see where your time goes before the week begins.
            </p>
            <p>
              You only have 168 hours in a week. Plan how you want to spend
              them—on sleep, work, classes, and the other things that matter to
              you.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}

export default Landing;
