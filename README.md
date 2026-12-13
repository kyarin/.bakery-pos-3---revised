# Golden Crumb Bakery

The React and TypeScript frontend runs on the same Express server as the API. Vite builds the browser files into `frontend/dist`. React Router keeps the existing role URLs and TanStack Query refreshes active pages when the server broadcasts a change.

## Run an existing installation

Start MySQL. In VS Code, open **Terminal → New Terminal** in the project root, the folder containing `backend`, `frontend`, and `package.json`. The commands below use Windows PowerShell. On macOS or Linux, replace `npm.cmd` with `npm`.

```powershell
npm.cmd start
```

When the terminal shows `Server running on http://localhost:3000`, open [Staff login](http://localhost:3000/login.html). Keep the terminal open while using the app. Press **Ctrl+C** to stop it.

**First time switching to the React branch?** Run `npm.cmd install` before starting the server. Keep your existing `.env` and database. **Skip the seed script** if you already have bakery records.

## First-time setup on a new computer

### 1. Check the prerequisites

Install Node.js 22.12 or newer with npm, and start MySQL Server. Verify both Node.js and npm in a new terminal.

```powershell
node --version
npm.cmd --version
```

### 2. Install dependencies and build React

Run this in the project root.

```powershell
npm.cmd install
```

The postinstall script installs the frontend dependencies, checks TypeScript, and builds React into `frontend/dist`. Express serves both the website and API on one port.

### 3. Configure MySQL

Create a file named `.env` beside the root `package.json`. For a fresh local demo, use the following example. Replace the user and password with your MySQL credentials. Keep this file private.

```dotenv
USE_MYSQL=1
DB_HOST=localhost
DB_PORT=3306
DB_USER=your_mysql_user
DB_PASSWORD="your_mysql_password"
DB_NAME=bakery_pos_demo
PORT=3000
```

The MySQL account needs permission to create the configured database and tables, update the schema, and read and write records. If you're connecting to an existing installation, use its database name and skip step 4.

### 4. Initialize a fresh demo database once

Check that `DB_NAME` points to a new demo database before running this command. It creates the tables and adds sample staff, products, inventory, and sales.

```powershell
npm.cmd run seed
```

### 5. Start the app

```powershell
npm.cmd start
```

Open [Staff login](http://localhost:3000/login.html) and use a [demo account](#login-credentials). If you changed `PORT`, use that port in the address. On future runs, follow [Run an existing installation](#run-an-existing-installation).

## Where to make changes

| Folder | Contents |
| --- | --- |
| `frontend/src/pages/` | React screens shared across staff roles |
| `frontend/src/` | App entry point, navigation, shared components, API client, and styles |
| `frontend/assets/` | Bakery images and stylesheets shared with the original interface |
| `backend/` | Express server, database access, authentication, and business logic |
| `backend/data/` | Demo JSON files used by the seed script |
| `tests/` and `frontend/tests/` | Backend and browser tests |
| `legacy/` | Original HTML screens for fallback mode |

Run npm commands from the project root. The root package manages the server and project scripts. The frontend package manages React and build tools. VS Code hides generated `node_modules` and `frontend/dist` folders in the Explorer. You can change this in `.vscode/settings.json`.

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| PowerShell cannot find `node` or `npm.cmd` | Close all VS Code windows and reopen VS Code. If Node.js is installed in the default Windows folder, run `$env:Path = "C:\Program Files\nodejs;$env:Path"` in the current terminal and retry the version checks. |
| MySQL adapter is disabled | Check that the file is named `.env` rather than `.env.txt`, set `USE_MYSQL=1`, and restart the server. |
| `ECONNREFUSED` or MySQL access denied | Check that MySQL is running and verify the host, port, username, password, and database permissions. |
| `EADDRINUSE` | Check whether the app is already running at [localhost:3000](http://localhost:3000). Stop the previous server with **Ctrl+C** or choose another `PORT`. |
| The original HTML screens appear | Stop the server, clear `LEGACY_UI` if set, run `npm.cmd run build`, then run `npm.cmd start`. |

## Development and testing

| Command | Purpose |
| --- | --- |
| `npm.cmd run build` | Check TypeScript and rebuild React after frontend changes. |
| `npm.cmd run watch:client` | Rebuild on save in a second terminal while Express runs. Refresh the browser after each rebuild. |
| `npm.cmd test` | Run backend tests against temporary MySQL databases. |
| `npm.cmd run test:browser` | Build React and test all three roles in headless Chrome. Requires Chrome. |

Both test commands require a MySQL account that can create and drop temporary databases.

Express chooses the UI at startup and falls back to the original HTML pages if the build is missing. To use those pages temporarily, stop the server, run `$env:LEGACY_UI="1"` in PowerShell, then run `npm.cmd start`. To return to React, stop the server, run `Remove-Item Env:LEGACY_UI`, and start it again.

## Staff access

Select your name in the top bar to edit your full name or change your password. Enter your current password to save. New passwords must be 8–256 characters. Changing or resetting a password ends all sessions for that account. Disabling an account or changing its role also ends existing sessions.

| Role | Access |
| --- | --- |
| Worker | Checkout, personal sales overview, inventory lookup and stock receipt |
| Manager | Checkout, store sales reports, products, categories, suppliers, inventory and locations |
| Admin | Manager capabilities plus account management and the admin audit log |

Confirm sensitive changes with your own password. Confirmation lasts five minutes for the selected area. Sessions expire after one hour of inactivity. Five consecutive incorrect password attempts pause sign-in and password confirmation for 15 minutes.

Startup adds account fields for session revocation and failed password attempts. Existing installations do not need to run the seed script again. Change the demo passwords below before using the system with real staff.

## Using the workspace

- Select the bell beside the clock to see products with low stock, expired units, or batches expiring within seven days. The count is the number of affected products. Open **View inventory** to investigate.
- The connection indicator turns amber while live updates reconnect. Check the connection before making changes.
- Searches and filters stay in place when switching tabs. Reloading the page or signing out resets them. Select a column heading with arrows to sort, then select it again to reverse the order. Long management tables show ten rows per page.
- Close an edited form with **×**, Escape, or a click outside. Select **Cancel** to keep editing or **Discard changes** to close. If a record changed while you were editing, reopen it and review the latest values before trying again.

## Inventory and waste

To record disposal of whole expired batches, filter Inventory by product or location and select **Dispose expired stock**. Check the batch dates and quantities before using **Select all**. Enter the disposal reason, select **Review disposal**, then **Confirm disposal**. The displayed estimate uses retail prices. Each selected batch is reduced to zero and recorded separately in **Stock movements & waste**. For part of a batch, use **Batches → Record movement → Expired** instead.

The inventory list groups deliveries by product. **Available** excludes expired stock and inactive products. **Expired** counts expired units still physically on hand. A location filter limits the quantities to that location. **Edit** sets the product's restock threshold across batches.

- Use **Stock In** to receive a delivery. Enter its actual expiry date. Matching dates and locations reuse the selected batch when possible.
- Open **Batches** to see each batch number, location, quantity and expiry. Workers can record waste. Managers and admins can also transfer units between locations or correct a batch count. Enter a reason for each movement.
- Scroll to **Stock movements & waste** for monthly history. Read the waste summary to see today's units, monthly units and affected products. Amounts use the retail price at the time of disposal, not production cost. Dates use Manila time.
- History starts when the stock movement table is installed. Older inventory stays intact. A sale reduces stock, a void restores it, and a refund without returned stock creates no stock movement.

## Checkout and inventory

1. Press **F2** to search by name or SKU. A keyboard-style scanner can enter an exact SKU followed by Enter. Use **Frequently bought** for the 12 products appearing on the most distinct non-reversed orders. Admins and managers can upload photos through **Product photos**.
2. Use **F4** to hold the current unpaid order. **F6** opens the cashier's held orders in this browser. Held orders do not reserve stock. Resume into an empty cart and check current prices and quantities.
3. Press **F8** to review checkout. Admins and managers can select a 5%, 10%, or 15% promotion or the existing 20% senior/PWD option. Cash buttons set the amount tendered. Confirm external payments before completing the sale.
4. Open **Transactions** and search by receipt number to view or print a receipt. Workers see their own sales. Older receipts may lack payment details and use current product names.
5. For a full refund or void, enter a reason and have a manager or administrator enter their credentials. A refund does not restock food. Only void unfulfilled orders with recorded original batches. Both actions preserve history and exclude the order from sales totals for its original date. Return money separately through the original payment method.

The server creates the InnoDB table `checkout_payments` on startup. It links each new sale to its payment method, amount paid, change, discount, and unique checkout ID. Existing receipts remain unchanged. Card and GCash entries record payments handled outside the app.

- The POS lists active or available products. It excludes expired stock and uses the earliest expiration first. The expiration day counts as sellable through the end of that day in Manila. Undated stock is used last.
- To replenish expired stock, use **Stock In** and enter the fresh delivery's expiration date. A different date or location creates a separate inventory row.
- If the connection drops during checkout, keep the same tab and retry **Complete** with the same cart and payment details. The server returns the original receipt if it already saved the order. After a reload, check sales history before entering the order again.
- All POS roles use `frontend/src/pages/POS.tsx`. Checkout goes through `POST /api/sales`. The server checks the submitted prices and total against the catalog. Direct edits to sales and line items are disabled.

Run `npm test` with a local MySQL account that can create and drop a temporary database. The integration suite creates a randomly named test database, seeds it, runs a separate server, and removes the test database afterward. The rollback test deliberately triggers a database error.

# Login Credentials

## Default Admin User

- Username: admin
- Password: admin123

## Default Worker User

- Username: worker1
- Password: worker123

## Default Manager User

- Username: manager
- Password: manager123
