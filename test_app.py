"""Run with: python -m unittest -v"""
import os
import tempfile
import unittest
from pathlib import Path

_temporary = tempfile.TemporaryDirectory()
os.environ["STOCKWISE_DB"] = str(Path(_temporary.name) / "test.sqlite3")
import app as stock


class StockWiseTests(unittest.TestCase):
    def setUp(self):
        self.client = stock.app.test_client()

    def test_dashboard(self):
        response = self.client.get("/api/dashboard")
        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertEqual(len(data["chart"]), 7)
        self.assertTrue(data["products"])
        self.assertIn("suggested", data["products"][0])

    def test_forecast(self):
        result = stock.forecast({"lead_days": 4, "buffer": 2, "stock": 2}, 70, 70)
        self.assertEqual(result["daily"], 10)
        self.assertEqual(result["risk"], "Reorder soon")
        self.assertEqual(result["suggested"], 128)

    def test_sale_updates_stock_and_receipt(self):
        product = self.client.get("/api/dashboard").get_json()["products"][0]
        response = self.client.post("/api/checkout", json={
            "customer": "Test shopper", "lines": [{"product_id": product["id"], "quantity": 1}]})
        self.assertEqual(response.status_code, 201)
        receipt = response.get_json()
        self.assertEqual(receipt["total"], product["price"])
        self.assertEqual(self.client.get(f'/api/bills/{receipt["id"]}').status_code, 200)
        updated = next(p for p in self.client.get("/api/dashboard").get_json()["products"]
                       if p["id"] == product["id"])
        self.assertEqual(updated["stock"], product["stock"] - 1)

    def test_insufficient_stock_does_not_create_sale(self):
        product = self.client.get("/api/dashboard").get_json()["products"][0]
        response = self.client.post("/api/checkout", json={
            "lines": [{"product_id": product["id"], "quantity": product["stock"] + 1}]})
        self.assertEqual(response.status_code, 409)

    def test_product_and_restock(self):
        response = self.client.post("/api/products", json={
            "name": "Test product", "category": "Pantry", "cost": "2.00", "price": "3.00",
            "stock": 2, "lead_days": 3, "buffer": 2})
        self.assertEqual(response.status_code, 201)
        pid = response.get_json()["id"]
        self.assertEqual(self.client.post("/api/restock", json={
            "product_id": pid, "quantity": 2, "cost": "4.00"}).status_code, 200)
        product = next(p for p in self.client.get("/api/dashboard").get_json()["products"] if p["id"] == pid)
        self.assertEqual(product["stock"], 4)
        self.assertEqual(product["cost"], 300)

    def test_invalid_bill(self):
        self.assertEqual(self.client.post("/api/checkout", json={"lines": []}).status_code, 400)
        self.assertEqual(self.client.post("/api/restock", json={
            "product_id": 1, "quantity": -1, "cost": 2}).status_code, 400)


if __name__ == "__main__":
    unittest.main()
