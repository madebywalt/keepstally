// Keeps Tally price: the ONE setting. Stripe TEST mode only.
// $149 a month for the first fund, $79 a month for each extra fund. The first fund is free when the same company in
// Keeps Watch also has a PAID Keeps House bill; if that bill stops being paid, the first fund is charged again from the
// next period (never back-billed). Up to 50 investors per fund; above that the app says "write to us", no auto-charge.
// Offers (half the first month through Jan 31, 2027; a free month for both sides of a paid referral) live in the shared
// sign-up service, which sends Tally the final amount. Tally never charges anyone itself.
export const PRICE = { first_fund_cents: 14900, extra_fund_cents: 7900, investors_per_fund: 50, currency: "usd" };

// The list price before offers. funds: how many funds the company runs. housePaid: the same company has a paid Keeps House bill.
export function monthlyCents(funds, housePaid = false) {
  const n = Math.max(0, Math.floor(Number(funds) || 0));
  if (!n) return 0;
  return (housePaid ? 0 : PRICE.first_fund_cents) + (n - 1) * PRICE.extra_fund_cents;
}
export const OVER_LIMIT = `Keeps Tally fits up to ${PRICE.investors_per_fund} investors in a fund. For more, write to us at hello@keepstally.com.`;
