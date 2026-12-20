"""Create deterministic sample datasets for trying the platform.

Run:  python backend/scripts/generate_sample_data.py
Output: sample_data/*.csv
"""
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2] / "sample_data"
ROOT.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(42)


def inject_missing_and_duplicates(df: pd.DataFrame, missing_plan: dict[str, int], duplicates: int) -> pd.DataFrame:
    out = df.copy()
    for col, count in missing_plan.items():
        if count > 0:
            idx = rng.choice(out.index.to_numpy(), size=min(count, len(out)), replace=False)
            out.loc[idx, col] = np.nan
    if duplicates > 0:
        extra = out.sample(n=min(duplicates, len(out)), random_state=7)
        out = pd.concat([out, extra], ignore_index=True)
    return out


# ---------------------------------------------------------------------------
# 1. House prices — regression
# ---------------------------------------------------------------------------
n = 650
area = np.clip(rng.normal(1850, 520, n), 480, 4400).round(0)
bedrooms = rng.integers(1, 6, n)
bathrooms = np.clip((bedrooms + rng.integers(0, 2, n)), 1, 5)
age = rng.integers(0, 61, n)
location = rng.choice(["urban", "suburban", "rural"], n, p=[0.33, 0.46, 0.21])
garage = rng.binomial(1, 0.62, n)
distance = np.clip(rng.gamma(2.0, 5.0, n), 0.5, 45).round(1)
loc_effect = pd.Series(location).map({"urban": 52000, "suburban": 18000, "rural": -8000}).to_numpy()
price = (
    480 * area
    + 11500 * bedrooms
    + 16500 * bathrooms
    + 18500 * garage
    - 1550 * age
    - 1250 * distance
    + loc_effect
    + 26000
    + rng.normal(0, 32000, n)
)
price = np.clip(price, 55000, None).round(2)
houses = pd.DataFrame(
    {
        "area_sqft": area,
        "bedrooms": bedrooms,
        "bathrooms": bathrooms,
        "age_years": age,
        "location": location,
        "garage": garage,
        "distance_to_city_km": distance,
        "price": price,
    }
)
houses["property_id"] = [f"H-{1000 + i}" for i in range(n)]
houses = houses[["property_id", "area_sqft", "bedrooms", "bathrooms", "age_years", "location", "garage", "distance_to_city_km", "price"]]
houses = inject_missing_and_duplicates(houses, {"area_sqft": 14, "bedrooms": 8, "location": 7, "bathrooms": 5}, 9)
houses.to_csv(ROOT / "house_prices.csv", index=False)

new_houses = pd.DataFrame(
    {
        "area_sqft": [1250, 1780, 2450, 3100, 900],
        "bedrooms": [2, 3, 4, 5, 1],
        "bathrooms": [1, 2, 3, 4, 1],
        "age_years": [22, 8, 2, 15, 35],
        "location": ["rural", "suburban", "urban", "urban", "rural"],
        "garage": [0, 1, 1, 1, 0],
        "distance_to_city_km": [24.0, 11.5, 3.0, 6.5, 31.0],
    }
)
# Add true prices for the "compare with actual" workflow.
new_houses["price"] = (
    480 * new_houses["area_sqft"] + 11500 * new_houses["bedrooms"] + 16500 * new_houses["bathrooms"]
    + 18500 * new_houses["garage"] - 1550 * new_houses["age_years"] - 1250 * new_houses["distance_to_city_km"]
    + new_houses["location"].map({"urban": 52000, "suburban": 18000, "rural": -8000}) + 26000
    + rng.normal(0, 14000, len(new_houses))
).round(2)
new_houses.to_csv(ROOT / "batch_house_predictions.csv", index=False)

# ---------------------------------------------------------------------------
# 2. Customer churn — classification
# ---------------------------------------------------------------------------
n = 900
tenure = rng.integers(1, 73, n)
monthly = np.round(rng.uniform(22, 118, n), 2)
contract = rng.choice(["month-to-month", "one year", "two year"], n, p=[0.55, 0.25, 0.20])
internet = rng.choice(["fiber optic", "dsl", "none"], n, p=[0.44, 0.40, 0.16])
support_calls = np.clip(rng.poisson(1.4, n), 0, 8)
age = rng.integers(18, 81, n)
autopay = rng.choice(["yes", "no"], n, p=[0.55, 0.45])
total = np.round(tenure * monthly + rng.normal(0, 65, n), 2)
logit = (
    1.35 * (contract == "month-to-month")
    + 0.85 * (internet == "fiber optic")
    - 0.35 * (internet == "none")
    + 0.38 * support_calls
    - 0.048 * tenure
    - 0.013 * monthly
    - 0.024 * (age - 45)
    + 0.35 * (autopay == "no")
    - 0.6
)
prob = 1 / (1 + np.exp(-logit))
churn = (rng.random(n) < prob).astype(int)
churn = np.where(np.isnan(churn), 0, churn)
customers = pd.DataFrame(
    {
        "customer_id": [f"C-{2000 + i}" for i in range(n)],
        "tenure_months": tenure,
        "monthly_charges": monthly,
        "total_charges": total,
        "contract_type": contract,
        "internet_service": internet,
        "support_calls": support_calls,
        "age": age,
        "autopay": autopay,
        "churn": churn,
    }
)
customers = inject_missing_and_duplicates(customers, {"monthly_charges": 11, "support_calls": 9, "total_charges": 7, "churn": 6}, 10)
customers.to_csv(ROOT / "customer_churn.csv", index=False)

new_customers = pd.DataFrame(
    {
        "customer_id": [f"N-{i}" for i in range(1, 9)],
        "tenure_months": [2, 14, 36, 60, 5, 24, 48, 71],
        "monthly_charges": [96.5, 78.0, 64.2, 45.0, 110.0, 55.5, 39.9, 29.0],
        "total_charges": [193.0, 1092.0, 2311.2, 2700.0, 550.0, 1332.0, 1915.2, 2059.0],
        "contract_type": ["month-to-month", "month-to-month", "one year", "two year", "month-to-month", "one year", "two year", "two year"],
        "internet_service": ["fiber optic", "fiber optic", "dsl", "dsl", "fiber optic", "none", "dsl", "none"],
        "support_calls": [5, 3, 1, 0, 4, 1, 0, 0],
        "age": [24, 31, 44, 52, 21, 39, 47, 63],
        "autopay": ["no", "no", "yes", "yes", "no", "yes", "yes", "yes"],
    }
)
new_customers["churn"] = [1, 0, 0, 0, 1, 0, 0, 0]
new_customers.to_csv(ROOT / "batch_customer_predictions.csv", index=False)

# ---------------------------------------------------------------------------
# 3. Sales forecast — regression with dates (time series)
# ---------------------------------------------------------------------------
n = 540
dates = pd.date_range("2024-01-01", periods=n, freq="D")
t = np.arange(n)
promo = (rng.random(n) < 0.22).astype(int)
marketing = np.round(120 + 0.18 * t + 35 * promo + rng.normal(0, 18, n), 2)
temperature = np.round(21 + 9 * np.sin(2 * np.pi * (t - 100) / 365) + rng.normal(0, 2.6, n), 1)
weekday = dates.dayofweek.to_numpy()
weekend_boost = np.where(weekday >= 5, 45, 0)
sales = (
    380
    + 2.3 * marketing
    + 6.2 * temperature
    + 95 * promo
    + weekend_boost
    + 0.11 * t
    + 28 * np.sin(2 * np.pi * t / 30)
    + rng.normal(0, 34, n)
)
sales = np.round(np.clip(sales, 100, None), 2)
sales_df = pd.DataFrame(
    {
        "date": dates.strftime("%Y-%m-%d"),
        "marketing_spend": marketing,
        "temperature_c": temperature,
        "promotion": promo,
        "day_of_week": weekday,
        "sales": sales,
    }
)
sales_df = inject_missing_and_duplicates(sales_df, {"marketing_spend": 6, "temperature_c": 4}, 6)
sales_df.to_csv(ROOT / "sales_forecast.csv", index=False)

print("Sample files created in", ROOT)
for file in sorted(ROOT.glob("*.csv")):
    frame = pd.read_csv(file)
    print(f"  {file.name:36s} {frame.shape[0]:5d} rows x {frame.shape[1]} cols")
