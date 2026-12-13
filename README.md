# Project Setup

1. Run `npm install` to install all necessary dependencies.
2. Configure the database settings in `.env` file.
3. Run `node seed.js` to seed the database with initial data.
4. Start the server with `npm start`.

## Staff access

Select your name in the top bar to edit your full name or change your password. Enter your current password to save. New passwords must be 8–256 characters. Changing or resetting a password ends all sessions for that account. Disabling an account or changing its role also ends existing sessions.

| Role | Access |
| --- | --- |
| Worker | Checkout, personal sales overview, inventory lookup and stock receipt |
| Manager | Checkout, store sales reports, products, categories, suppliers, inventory and locations |
| Admin | Manager capabilities plus account management and the admin audit log |

Confirm sensitive changes with your own password. Confirmation lasts five minutes for the selected area. Sessions expire after one hour of inactivity. Five consecutive incorrect password attempts pause sign-in and password confirmation for 15 minutes.

Startup adds account fields for session revocation and failed password attempts. Existing installations do not need to run the seed script again. Change the demo passwords below before using the system with real staff.

## Inventory and waste

The inventory list groups deliveries by product. **Available** excludes expired stock and inactive products. **Expired** counts expired units still physically on hand. A location filter limits the quantities to that location. **Edit** sets the product's restock threshold across batches.

- Use **Stock In** to receive a delivery. Enter its actual expiry date. Matching dates and locations reuse the selected batch when possible.
- Open **View Batches** to see each batch number, location, quantity and expiry. Workers can record waste. Managers and admins can also transfer units between locations or correct a batch count. Enter a reason for each movement.
- Open **Movements & waste** for monthly history. Expand the waste summary to see today's units, monthly units and affected products. Amounts use the retail price at the time of disposal, not production cost. Dates use Manila time.
- History starts when the stock movement table is installed. Older inventory stays intact. A sale reduces stock, a void restores it, and a refund without returned stock creates no stock movement.

## Checkout and inventory

1. Press **F2** to search by name or SKU. A keyboard-style scanner can enter an exact SKU followed by Enter. Use **Frequently bought** for the 12 products appearing on the most distinct non-reversed orders. Admins and managers can upload photos through **Product photos**.
2. Use **F4** to hold the current unpaid order. **F6** opens the cashier's held orders in this browser. Held orders do not reserve stock. Resume into an empty cart and check current prices and quantities.
3. Press **F8** to review checkout. Admins and managers can select a 5%, 10%, or 15% promotion or the existing 20% senior/PWD option. Cash buttons set the amount tendered. Confirm external payments before completing the sale.
4. Open **Transactions** and search by receipt number to view or print a receipt. Workers see their own sales. Older receipts may lack payment details and use current product names.
5. For a full refund or void, enter a reason and have a manager or administrator enter their credentials. A refund does not restock food. Only void unfulfilled orders with recorded original batches. Both actions preserve history and exclude the order from sales totals for its original date. Return money separately through the original payment method.

The server creates the InnoDB table `checkout_payments` on startup. It links each new sale to its payment method, amount paid, change, discount, and unique checkout ID. Existing receipts remain unchanged. Card and GCash entries record payments handled outside the app.

- The POS lists active or available products. It excludes expired stock and uses the earliest expiration first. The expiration day counts as sellable through the end of that day in Manila. Undated stock is used last.
- To replenish expired stock, use **Add Stock** and enter the fresh delivery's expiration date. A different date or location creates a separate inventory row.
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
