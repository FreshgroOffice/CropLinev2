# Cropline

A field operations KPI log for horticulture. Record **rotary hoe**, **harvest**,
and **spraying** runs, and get a dashboard that builds up trends and
automatically calculated metrics as you log work.

Built with React, Vite, [Recharts](https://recharts.org) and
[lucide-react](https://lucide.dev).

## Features

- **Log work** — pick an operation, enter the date, start/finish times and the
  relevant figures. Calculated values update live as you type, before you save.
- **Dashboard** — one card per metric, grouped by operation, each showing the
  latest value, the change since the previous run, and a sparkline. Tap a card
  for a full trend chart with min / max / average and an optional target line.
- **Targets** — set a goal on any metric and see it as a reference line on the
  charts.
- **Persistence** — your data is saved to the browser's `localStorage`, so it
  stays put between sessions. (When embedded in Claude, it uses Claude's
  artifact storage instead.)

## Operations & metrics

### Rotary Hoe
| Metric | Source |
| --- | --- |
| Hoeing duration | finish − start |
| Travel speed (km/h) | entered |
| Meters hoed (m) | entered |
| Blocks hoed | entered |

### Harvest
| Metric | Source |
| --- | --- |
| Harvest duration | finish − start |
| KG harvested | entered |
| KG per hour | kg ÷ duration *(auto)* |
| Cost per kg | (duration × units of labour × hourly cost per unit) ÷ kg *(auto)* |

### Spraying
| Metric | Source |
| --- | --- |
| Spraying duration | finish − start |
| Litres sprayed | entered |
| Litres per hour | litres ÷ duration *(auto)* |

Durations that run past midnight are handled by rolling the finish time into the
next day.

## Getting started

Requires [Node.js](https://nodejs.org) 18 or newer.

```bash
npm install
npm run dev
```

Then open the local URL Vite prints (usually http://localhost:5173).

To create a production build:

```bash
npm run build
npm run preview
```

## Project structure

```
cropline/
├── index.html            # Vite entry document
├── package.json
├── vite.config.js
└── src/
    ├── main.jsx          # React entry point
    ├── index.css         # global resets
    └── Cropline.jsx      # the whole app (component, calcs, styles)
```

## License

MIT — see [LICENSE](LICENSE).
