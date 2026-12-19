"""StockWise Preventry: inventory, billing and demand forecasting."""
from contextlib import contextmanager
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path
import math
import os
import sqlite3

from flask import Flask, jsonify, render_template, request

app = Flask(__name__)
DB = Path(os.environ.get("STOCKWISE_DB", str(Path(__file__).with_name("stockwise.sqlite3"))))

ELECTRONICS = [
    ("Wireless Earbuds", "Audio", 1800, 3499, 12, 4, 4),
    ("USB-C Charger 65W", "Power", 1450, 2499, 28, 5, 3),
    ("Mechanical Keyboard", "Peripherals", 3600, 5999, 8, 2, 2),
    ("Wireless Mouse", "Peripherals", 1200, 2199, 42, 3, 3),
    ("Portable SSD 1TB", "Storage", 5400, 8499, 35, 5, 3),
    ("USB-C Hub", "Accessories", 2100, 3899, 19, 4, 3),
    ("HD Webcam", "Computing", 2800, 4750, 16, 2, 2),
    ("Bluetooth Speaker", "Audio", 3900, 6499, 48, 4, 3),
]
LEGACY_NAMES = ["Oat Milk", "Arabica Coffee", "Sourdough Loaf", "Greek Yogurt",
                "Green Tea", "Granola Mix", "Blueberries", "Dark Chocolate"]


def migrate_catalog(db):
    """Replace untouched sample catalog entries while preserving real records."""
    if db.execute("SELECT 1 FROM settings WHERE key='electronics_catalog'").fetchone():
        return
    originals = [db.execute("SELECT * FROM products WHERE id=?", (i,)).fetchone()
                 for i in range(1, 9)]
    untouched = (all(p and p["name"] == name for p, name in zip(originals, LEGACY_NAMES))
                 and not db.execute("SELECT 1 FROM sales WHERE customer != 'Demo customer' LIMIT 1").fetchone()
                 and not db.execute("SELECT 1 FROM movements WHERE kind NOT IN ('Opening stock') LIMIT 1").fetchone())
    if untouched:
        for i, p in enumerate(ELECTRONICS, 1):
            db.execute("UPDATE products SET name=?,category=?,cost=?,price=?,stock=?,lead_days=?,buffer=? WHERE id=?",
                       (*p, i))
            db.execute("UPDATE movements SET quantity=? WHERE product_id=? AND kind='Opening stock'", (p[4], i))
            db.execute("UPDATE sale_lines SET unit_cost=?,unit_price=? WHERE product_id=?", (p[2], p[3], i))
            db.execute("UPDATE sale_lines SET product_name=? WHERE product_id=?", (p[0], i))
        db.execute("""UPDATE sales SET
          total=(SELECT COALESCE(SUM(quantity*unit_price),0) FROM sale_lines WHERE sale_id=sales.id),
          cost=(SELECT COALESCE(SUM(quantity*unit_cost),0) FROM sale_lines WHERE sale_id=sales.id)
          WHERE customer='Demo customer'""")
    elif any(p and p["name"] == name for p, name in zip(originals, LEGACY_NAMES)):
        for p in ELECTRONICS:
            db.execute("INSERT INTO products(name,category,cost,price,stock,lead_days,buffer) VALUES (?,?,?,?,?,?,?)", p)
    db.execute("INSERT INTO settings VALUES ('electronics_catalog','1')")


@contextmanager
def database():
    connection = sqlite3.connect(DB, timeout=15)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys=ON")
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def initialize():
    DB.parent.mkdir(parents=True, exist_ok=True)
    with database() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS products (
          id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL,
          cost INTEGER NOT NULL, price INTEGER NOT NULL, stock INTEGER NOT NULL,
          lead_days INTEGER NOT NULL, buffer INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS sales (
          id INTEGER PRIMARY KEY, day TEXT NOT NULL, customer TEXT NOT NULL,
          total INTEGER NOT NULL, cost INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS sale_lines (
          id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id),
          product_id INTEGER NOT NULL REFERENCES products(id), quantity INTEGER NOT NULL,
          unit_price INTEGER NOT NULL, unit_cost INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS movements (
          id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id),
          quantity INTEGER NOT NULL, kind TEXT NOT NULL, day TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        """)
        if "product_name" not in {r["name"] for r in db.execute("PRAGMA table_info(sale_lines)")}:
            db.execute("ALTER TABLE sale_lines ADD COLUMN product_name TEXT")
        db.execute("""UPDATE sale_lines SET product_name=(SELECT name FROM products WHERE id=product_id)
          WHERE product_name IS NULL""")
        if db.execute("SELECT 1 FROM settings WHERE key='seeded'").fetchone():
            migrate_catalog(db)
            return
        products = ELECTRONICS
        db.executemany("INSERT INTO products(name,category,cost,price,stock,lead_days,buffer) VALUES (?,?,?,?,?,?,?)", products)
        # Synthetic historical bills give the forecast and trend panels a useful starting point.
        for ago in range(20, -1, -1):
            day = (date.today() - timedelta(days=ago)).isoformat()
            for index, product in enumerate(products, 1):
                _, _, cost, price, _, _, _ = product
                quantity = 1 + ((ago * (index + 2) + index) % 4)
                if index in (1, 3) and ago <= 7:
                    quantity += 3
                sale = db.execute("INSERT INTO sales(day,customer,total,cost) VALUES (?,?,?,?)",
                                  (day, "Demo customer", quantity * price, quantity * cost)).lastrowid
                db.execute("INSERT INTO sale_lines(sale_id,product_id,quantity,unit_price,unit_cost,product_name) VALUES (?,?,?,?,?,?)",
                           (sale, index, quantity, price, cost, product[0]))
        for index, product in enumerate(products, 1):
            db.execute("INSERT INTO movements(product_id,quantity,kind,day) VALUES (?,?,?,?)",
                       (index, product[4], "Opening stock", date.today().isoformat()))
        db.execute("INSERT INTO settings VALUES ('seeded','1')")
        db.execute("INSERT INTO settings VALUES ('electronics_catalog','1')")


def money(value):
    try:
        amount = Decimal(str(value))
        if not amount.is_finite() or amount < 0 or amount > 1000000:
            raise ValueError()
        return int((amount * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    except (InvalidOperation, TypeError, ValueError):
        raise ValueError("Enter a valid nonnegative amount.")


def integer(value, low, high):
    try:
        number = int(str(value))
        if not low <= number <= high:
            raise ValueError()
        return number
    except (TypeError, ValueError):
        raise ValueError(f"Enter a whole number from {low} to {high}.")


def label(value, limit=80):
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > limit:
        raise ValueError(f"Enter a name of up to {limit} characters.")
    return value.strip()


def forecast(product, recent, previous):
    # Weighted moving average of daily unit sales over two seven-day windows.
    daily = (0.7 * recent + 0.3 * previous) / 7
    target = math.ceil(daily * (product["lead_days"] + product["buffer"] + 7))
    threshold = math.ceil(daily * (product["lead_days"] + product["buffer"]))
    stock = product["stock"]
    risk = "Out of stock" if stock == 0 else "Reorder soon" if stock <= threshold else "Healthy"
    return {"daily": round(daily, 2), "days_left": round(stock / daily, 1) if daily else None,
            "suggested": max(0, target - stock), "risk": risk,
            "recent": recent, "previous": previous, "trend": recent - previous}


@app.get("/")
def home():
    return render_template("index.html")

@app.get("/health")
def health():
    return jsonify(status="ok")


@app.get("/api/dashboard")
def dashboard():
    today = date.today()
    try:
        days = int(request.args.get("days", 7))
    except ValueError:
        days = 7
    days = days if days in (7, 14, 30) else 7
    start = (today - timedelta(days=6)).isoformat()
    prior = (today - timedelta(days=13)).isoformat()
    with database() as db:
        products = [dict(p) for p in db.execute("SELECT * FROM products ORDER BY name")]
        counts = {}
        for row in db.execute("""
            SELECT l.product_id, SUM(CASE WHEN s.day >= ? THEN l.quantity ELSE 0 END) AS recent,
            SUM(CASE WHEN s.day < ? THEN l.quantity ELSE 0 END) AS previous
            FROM sale_lines l JOIN sales s ON s.id=l.sale_id
            WHERE s.day >= ? AND s.day <= ? GROUP BY l.product_id
        """, (start, start, prior, today.isoformat())):
            counts[row["product_id"]] = (row["recent"], row["previous"])
        for product in products:
            product.update(forecast(product, *counts.get(product["id"], (0, 0))))
        chart = []
        for offset in range(days - 1, -1, -1):
            day = (today - timedelta(days=offset)).isoformat()
            row = db.execute("SELECT COALESCE(SUM(total),0), COALESCE(SUM(cost),0), COUNT(*) FROM sales WHERE day=?", (day,)).fetchone()
            units = db.execute("""SELECT COALESCE(SUM(l.quantity),0) FROM sale_lines l
              JOIN sales s ON s.id=l.sale_id WHERE s.day=?""", (day,)).fetchone()[0]
            chart.append({"day": day, "revenue": row[0], "cost": row[1], "bills": row[2], "units": units})
        bills = [dict(r) for r in db.execute("SELECT * FROM sales ORDER BY id DESC LIMIT 30")]
        movements = [dict(r) for r in db.execute("""SELECT m.*, p.name FROM movements m
          JOIN products p ON p.id=m.product_id ORDER BY m.id DESC LIMIT 20""")]
        return jsonify(products=products, chart=chart, bills=bills, movements=movements,
                       today=today.isoformat(), days=days)


@app.post("/api/products/<int:product_id>/update")
def update_product(product_id):
    data = request.get_json(silent=True) or {}
    try:
        name, category = label(data.get("name")), label(data.get("category"), 40)
        cost, price = money(data.get("cost")), money(data.get("price"))
        lead, buffer = integer(data.get("lead_days"), 1, 365), integer(data.get("buffer"), 0, 365)
    except ValueError as error:
        return jsonify(error=str(error)), 400
    with database() as db:
        result = db.execute("""UPDATE products SET name=?,category=?,cost=?,price=?,lead_days=?,buffer=?
          WHERE id=?""", (name, category, cost, price, lead, buffer, product_id))
        if not result.rowcount:
            return jsonify(error="Product not found."), 404
    return jsonify(ok=True)


@app.post("/api/products/<int:product_id>/count")
def count_stock(product_id):
    data = request.get_json(silent=True) or {}
    try:
        count = integer(data.get("stock"), 0, 1000000)
    except ValueError as error:
        return jsonify(error=str(error)), 400
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        product = db.execute("SELECT stock FROM products WHERE id=?", (product_id,)).fetchone()
        if not product:
            return jsonify(error="Product not found."), 404
        difference = count - product["stock"]
        db.execute("UPDATE products SET stock=? WHERE id=?", (count, product_id))
        db.execute("INSERT INTO movements(product_id,quantity,kind,day) VALUES (?,?,?,?)",
                   (product_id, difference, "Stock count", date.today().isoformat()))
    return jsonify(ok=True)


@app.post("/api/products")
def create_product():
    data = request.get_json(silent=True) or {}
    try:
        name, category = label(data.get("name")), label(data.get("category"), 40)
        cost, price = money(data.get("cost")), money(data.get("price"))
        stock = integer(data.get("stock"), 0, 1000000)
        lead, buffer = integer(data.get("lead_days"), 1, 365), integer(data.get("buffer"), 0, 365)
    except ValueError as error:
        return jsonify(error=str(error)), 400
    with database() as db:
        product_id = db.execute("""INSERT INTO products(name,category,cost,price,stock,lead_days,buffer)
          VALUES (?,?,?,?,?,?,?)""", (name, category, cost, price, stock, lead, buffer)).lastrowid
        db.execute("INSERT INTO movements(product_id,quantity,kind,day) VALUES (?,?,?,?)",
                   (product_id, stock, "Opening stock", date.today().isoformat()))
    return jsonify(id=product_id), 201


@app.post("/api/restock")
def restock():
    data = request.get_json(silent=True) or {}
    try:
        product_id = integer(data.get("product_id"), 1, 100000000)
        quantity = integer(data.get("quantity"), 1, 1000000)
        unit_cost = money(data.get("cost"))
    except ValueError as error:
        return jsonify(error=str(error)), 400
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        product = db.execute("SELECT * FROM products WHERE id=?", (product_id,)).fetchone()
        if not product:
            return jsonify(error="Product not found."), 404
        new_stock = product["stock"] + quantity
        average_cost = round((product["stock"] * product["cost"] + quantity * unit_cost) / new_stock)
        db.execute("UPDATE products SET stock=?, cost=? WHERE id=?", (new_stock, average_cost, product_id))
        db.execute("INSERT INTO movements(product_id,quantity,kind,day) VALUES (?,?,?,?)",
                   (product_id, quantity, "Restock", date.today().isoformat()))
    return jsonify(ok=True)


@app.post("/api/checkout")
def checkout():
    data = request.get_json(silent=True) or {}
    try:
        customer = label(data.get("customer") or "Walk-in customer")
        raw = data.get("lines")
        if not isinstance(raw, list) or not 1 <= len(raw) <= 100:
            raise ValueError("Add at least one product to the bill.")
        quantities = {}
        for line in raw:
            if not isinstance(line, dict):
                raise ValueError("Invalid bill line.")
            pid = integer(line.get("product_id"), 1, 100000000)
            qty = integer(line.get("quantity"), 1, 1000000)
            quantities[pid] = quantities.get(pid, 0) + qty
    except ValueError as error:
        return jsonify(error=str(error)), 400
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        lines, total, cost = [], 0, 0
        for pid, qty in quantities.items():
            product = db.execute("SELECT * FROM products WHERE id=?", (pid,)).fetchone()
            if not product or product["stock"] < qty:
                return jsonify(error="A product is unavailable or has insufficient stock."), 409
            lines.append((product, qty))
            total += product["price"] * qty
            cost += product["cost"] * qty
        day = date.today().isoformat()
        sale_id = db.execute("INSERT INTO sales(day,customer,total,cost) VALUES (?,?,?,?)",
                             (day, customer, total, cost)).lastrowid
        receipt = []
        for product, qty in lines:
            db.execute("INSERT INTO sale_lines(sale_id,product_id,quantity,unit_price,unit_cost,product_name) VALUES (?,?,?,?,?,?)",
                       (sale_id, product["id"], qty, product["price"], product["cost"], product["name"]))
            db.execute("UPDATE products SET stock=stock-? WHERE id=?", (qty, product["id"]))
            db.execute("INSERT INTO movements(product_id,quantity,kind,day) VALUES (?,?,?,?)",
                       (product["id"], -qty, "Sale", day))
            receipt.append({"name": product["name"], "quantity": qty, "price": product["price"]})
    return jsonify(id=sale_id, day=day, customer=customer, total=total, lines=receipt), 201


@app.get("/api/bills/<int:bill_id>")
def bill_detail(bill_id):
    with database() as db:
        bill = db.execute("SELECT id,day,customer,total FROM sales WHERE id=?", (bill_id,)).fetchone()
        if not bill:
            return jsonify(error="Bill not found."), 404
        lines = [dict(r) for r in db.execute("""SELECT COALESCE(l.product_name,p.name) AS name, l.quantity, l.unit_price AS price
          FROM sale_lines l JOIN products p ON p.id=l.product_id WHERE l.sale_id=?""", (bill_id,))]
    return jsonify(**dict(bill), lines=lines)


initialize()
if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", "5000")))
