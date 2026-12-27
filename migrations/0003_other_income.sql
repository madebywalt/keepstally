-- Income besides rent (laundry, fees, parking). Optional: an empty month is not recorded, never zero, and does not hold back NOI.
ALTER TABLE actuals ADD COLUMN other_income REAL;
