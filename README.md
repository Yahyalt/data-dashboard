# Monthly Responses Dashboard

Reads an `.xlsx`, `.xls`, or `.csv` file and charts the number of responses per month. A monthly detail section lets you pick a month (from the dropdown or by clicking a bar) to see:

- Responses, average satisfaction, and Unsafe Action / Unsafe Condition counts for that month
- Breakdown charts for Temuan, Lokasi kerja, Division, and Satisfaction
- A table of responses for that month

## Expected columns

| Column | Notes |
| --- | --- |
| `Timestamp` | Required. Used to group responses by month. Other date-like header names are detected as a fallback. |
| `Name` | Optional |
| `Division` | Optional |
| `Satisfaction` | Optional numeric rating |
| `Feedback` | Optional |
| `Temuan` | Optional, e.g. `Unsafe Action`, `Unsafe Condition` |
| `Lokasi kerja` | Optional, e.g. `Fuel Terminal`, `Integrated Terminal`, `Kantor Unit` |

Column matching is case-insensitive and tolerant of extra spaces/underscores. Missing optional columns are reported in the status message after upload.

## Run

Do not open `index.html` directly by double-clicking it or through a plain static server. The app uses bare ES module imports (`xlsx`, `echarts`), which the browser can only resolve through Vite.

```bash
npm install
npm run dev
```

Then open the URL Vite prints (default `http://localhost:5173`).

To verify a production build:

```bash
npm run build
npm run preview
```
