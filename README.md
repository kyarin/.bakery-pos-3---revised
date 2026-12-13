# Project Setup

1. Run `npm install` to install all necessary dependencies.
2. Configure the database settings in `.env` file.
3. Run `node seed.js` to seed the database with initial data.
4. Start the server with `npm start`.

## Checkout and inventory

The server creates the InnoDB table `checkout_payments` on startup. It links each new sale to its payment method, amount paid, change, discount, and unique checkout ID. Existing receipts remain unchanged. Card and GCash entries record payments handled outside the app.

- The POS lists active or available products. It excludes expired stock and uses the earliest expiration first. The expiration day counts as sellable through the end of that day in Manila. Undated stock is used last.
- To replenish expired stock, use **Add Stock** as an admin and enter the fresh delivery's expiration date. A different date or location creates a separate inventory row.
- If the connection drops during checkout, keep the same tab and retry **Complete** with the same cart and payment details. The server returns the original receipt if it already saved the order. After a reload, check sales history before entering the order again.
- All POS roles use `welcome/assets/js/pos.js`. Checkout goes through `POST /api/sales`. The server checks the submitted prices and total against the catalog. Direct edits to sales and line items are disabled.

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
