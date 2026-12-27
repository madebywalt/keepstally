// Gap 8: starting layouts for a fund's classes and steps. These are
// shapes only: every rate, share and price starts empty and must come from the fund's own agreement. No AppFolio layouts.
export const TEMPLATES = {
  // A common layout: two preferred classes, one common class and the GP.
  four_class: {
    name: "Preferred, common and GP (four classes)",
    classes: [
      { code: "A", name: "Class A", kind: "preferred", pref_rate: null, pref_compound: false, pref_schedule: "quarterly" },
      { code: "A+", name: "Class A+", kind: "preferred", pref_rate: null, pref_compound: false, pref_schedule: "gp" },
      { code: "B", name: "Class B", kind: "common" },
      { code: "GP", name: "GP", kind: "gp" },
    ],
    tiers: [
      { type: "pref", classes: ["A", "A+"] }, { type: "capital", classes: ["A", "A+"] }, { type: "hold", classes: ["A", "A+"] },
      { type: "hurdle", classes: ["B"], irr: null }, { type: "split", classes: ["B"], lp_share: null, until_irr: null },
    ],
  },
  // One investor class with a preferred return, then a split with the GP.
  pref_split: {
    name: "Preferred return, then a split with the GP",
    classes: [
      { code: "LP", name: "Investors", kind: "preferred", pref_rate: null, pref_compound: false, pref_schedule: "gp" },
      { code: "GP", name: "GP", kind: "gp" },
    ],
    tiers: [
      { type: "pref", classes: ["LP"] }, { type: "capital", classes: ["LP"] }, { type: "hold", classes: ["LP"] },
      { type: "split", classes: ["LP"], lp_share: null, until_irr: null },
    ],
  },
};
