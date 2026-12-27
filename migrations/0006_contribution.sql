-- What the building was bought for, and when and at what value it went into the fund.
-- Fund numbers (cost basis, yield on cost, value created) start from the fund value; the purchase is kept as history.
-- A building the fund buys directly has the same date and value in both.
ALTER TABLE buildings ADD COLUMN purchase_price REAL;
ALTER TABLE buildings ADD COLUMN contributed_on TEXT;
ALTER TABLE buildings ADD COLUMN contributed_value REAL;
