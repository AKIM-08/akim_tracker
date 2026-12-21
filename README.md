# 1% better

A personal life tracker in one page: vision, habits, to-dos, goals, life balance and money. It
syncs across your devices and works offline.

![Dashboard](docs/screenshots/vision.png)

## Features

- **Vision dashboard.** Your statement, yearly numbers, this week's tasks and habits, energy, goals
  and a life-balance chart. Everything on it is calculated from what you do.
- **A tree that grows with you.** Every full day of habits makes it bigger, and it never shrinks. Its
  leaves follow your last two weeks.
- **Weekly review.** Every Sunday: how the week went, your best day, and one habit to adjust. A curve
  shows what your 1% days add up to.
- **Backups.** The server keeps a copy for each of the last 30 days you made changes, and one before
  every import, restore or wipe. Importing first shows what's in the file next to what you have.
- **Habits.**
  - Yes/no habits, or amounts like "2,000 ml of water" or "10 pages".
  - Habits can be daily, on certain weekdays, or a number of times per week.
  - A 28-day grid, streaks and yearly totals.
- **To-do.** A week view with a task list for each day.
- **Goals.** Progress comes from milestones or counters. A counter can count from a habit or from
  money, e.g. "Save 6,000" fills up as you save.
- **Money.**
  - Income and expenses, with categories and notes.
  - Monthly budgets per category, the savings rate, and a six-month chart.
  - Any currency, written before or after the amount.
- **Two themes:** *Sage* (dark) and *Blush* (light).
- **Phones.** A bottom menu and touch-sized controls. It can be installed on the Home Screen and
  works offline.
- **Sync.** Each person has their own account and data. Every device keeps a copy, and offline
  edits are merged item by item when the device reconnects.

| Habits | Money |
|---|---|
| ![Habits](docs/screenshots/habits.png) | ![Money](docs/screenshots/money.png) |

| Goals | Blush theme |
|---|---|
| ![Goals](docs/screenshots/goals.png) | ![Blush theme](docs/screenshots/vision-blush.png) |

![On a phone](docs/screenshots/phones.png)

## How it's built

| Part | What it is |
|---|---|
| [index.html](index.html) | The whole app: plain HTML, CSS and JavaScript, with no build step and no dependencies. Data lives in `localStorage`. |
| [sw.js](sw.js), [manifest.webmanifest](manifest.webmanifest), [icons/](icons/) | Offline support and installing as an app. |
| [worker/](worker/) | A Cloudflare Worker that serves the app and the sync API (`/api/login`, `/api/state`, `/api/backups`, `/api/password`, `/api/logout`). |
| [schema.sql](schema.sql) | The Cloudflare D1 database: users, sessions, each person's tracker, and its backups. |
| [deploy.py](deploy.py), [add-user.py](add-user.py), [cf.py](cf.py) | Deploying and adding accounts through the Cloudflare API. Python standard library only, no Node needed. |
| [start.sh](start.sh), [autostart.sh](autostart.sh) | Running it locally (without sync). |

How sync stays safe:
- **Saving:** every save carries a revision number. If another device saved first, the server
  refuses the save, and the app merges both versions and tries again.
- **Passwords:** stored only as salted PBKDF2-SHA256 hashes.
- **Guessing:** after 8 wrong passwords, the account is locked for 15 minutes.

## Running it

- **Locally:** run `./start.sh` and open http://localhost:8000. Your data stays in that browser.
- **Online, with sync:** see [CLOUDFLARE.md](CLOUDFLARE.md). In short: create a Cloudflare API
  token, then run `./deploy.py`, then run `./add-user.py` once for each person.
