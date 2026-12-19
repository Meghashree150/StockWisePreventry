# StockWise Preventry

A beginner-friendly electronics inventory and billing dashboard that forecasts demand and helps prevent stock shortages. Built with Python, Flask, SQLite, HTML, CSS and JavaScript.

## Explore the three roles

| Role | Workspace |
| --- | --- |
| User | Search and filter electronics, sort by price, save favorites, create bills and view receipts created in this browser. |
| Shop owner | Review sales and gross profit, add or edit products, restock, reconcile physical counts, record bills and review stock activity. |
| Admin | Review financial summaries, inventory value, product trends, stock health and recent bills. Export sales and inventory CSV files. |

The sales chart is a line chart with revenue, gross profit and units sold views over 7, 14 or 30 days.

The welcome screen accepts sample username, email and password fields. This is a **shared demonstration**. Passwords and emails are discarded, and the role selector is open to everyone. It has no account verification or private user accounts. Use sample details only. Do not use it for real customer information or business transactions.

## Run on Windows

Install Python 3.11 or newer, then open PowerShell in this folder.

~~~powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
~~~

Open **http://127.0.0.1:5000**. Enter sample details and choose a role. Press Ctrl+C in PowerShell to stop the server.

On macOS or Linux, use `python3 -m venv .venv` and then `.venv/bin/python` for the two commands.

The app creates `stockwise.sqlite3` on first startup and fills it with illustrative electronics and 21 days of synthetic sales. Stock quantities represent the opening balance after that historical period. An untouched older sample catalog is converted to electronics on startup. Existing records with recorded activity are preserved. To start the demo again, stop the app and remove its database file yourself. This permanently removes its records.

## How the forecast works

The local predictive model uses a weighted moving average of daily units sold. The most recent seven days receive 70% weight and the preceding seven days receive 30%. The reorder threshold is estimated daily demand multiplied by lead time plus buffer days. The suggested order adds a further seven days of coverage. A product with no stock is marked out of stock. Products with no sales history have no estimated demand, so use your judgment when setting initial stock.

Trending products are ranked by the change in units sold between the latest and previous seven-day windows. Gross profit is sales revenue minus the recorded cost of goods sold. It excludes rent, tax, fees and other expenses. Restocking updates unit cost using a weighted average, and completed bills retain their original cost and price. All amounts are in USD and stored as integer cents.

## Try a full workflow

1. Enter as shop owner and open Inventory to inspect suggested orders.
2. Restock a product or add a new one.
3. Open Billing, enter quantities and complete a sale. Print the receipt if desired.
4. Return to Overview to see the updated sales, profit and stock.
5. Switch to Admin to inspect trends or User to browse and create a bill.

## Tests

~~~powershell
.\.venv\Scripts\python.exe -m unittest -v
~~~

Tests use a temporary database and cover forecasting, sales, receipts, insufficient stock, product creation and restocking.

An optional JavaScript view smoke test runs with `node test_ui.cjs` when Node.js is installed.

## Deploy a public demo on Render

The included `render.yaml` describes a free demo web service. Create a Git repository containing this folder's contents and connect it to Render. In Render, create a Blueprint from the repository or create a Python web service manually using these settings.

| Setting | Value |
| --- | --- |
| Build command | `pip install -r requirements.txt` |
| Start command | `waitress-serve --listen=0.0.0.0:$PORT app:app` |
| Health check | `/health` |

Render provides a public URL after a successful deploy. Free instances have ephemeral local files, so changes to SQLite can disappear on restart or redeploy. For persistent SQLite, use a paid service with a persistent disk mounted at `/var/data` and set `STOCKWISE_DB=/var/data/stockwise.sqlite3`. The disk incurs charges. Use only one service instance with this SQLite setup.

See [Render's Flask deployment guide](https://render.com/docs/deploy-flask) and [persistent disk documentation](https://render.com/docs/disks). A hosting account and a connected repository are required. No public deployment is created merely by running the app locally.

## Files

- `app.py` — Flask routes, SQLite data, billing and forecasting.
- `templates/index.html` — welcome screen and application shell.
- `static/style.css` — responsive interface.
- `static/app.js` — role views, charts, forms and receipts.
- `test_app.py` — automated tests.
- `render.yaml` — hosting configuration for the demo.
