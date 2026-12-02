// LoanScope loan catalogue: the single source for supabase/seed.sql.
// Run `pnpm seed:generate` after editing, then `supabase db reset`.
//
// All copy below is original, written for LoanScope. Scheme names (Mudra,
// PMEGP, CGTMSE) are public Government of India programmes; descriptions are
// indicative and point users to the official guidelines.

import {
  business,
  car,
  CRORE,
  education,
  gold,
  home,
  LAKH,
  lap,
  lowCibil,
  micro,
  personal,
  twoWheeler,
  withAmountCap,
  type ProductRules,
} from "./rules.ts";

export type Group = "overview" | "by_amount" | "by_type" | "by_need" | "by_schemes" | "by_profession";

export type Faq = { q: string; a: string };

export type ProductContent = {
  tagline: string;
  highlights: string[];
  ideal_for: string;
  documents: string[];
  faqs: Faq[];
};

export type Product = {
  slug: string;
  name: string;
  group: Group;
  kind: "product" | "guide";
  parent?: string;
  description: string;
  rules: ProductRules | Record<string, never>;
  content: ProductContent;
};

export type Category = {
  slug: string;
  name: string;
  icon: string;
  tagline: string;
  description: string;
  products: Product[];
};

// ---------------------------------------------------------------------------
// Shared document lists and FAQs per family
// ---------------------------------------------------------------------------
const DOCS_SALARIED = [
  "PAN card",
  "Aadhaar or another address proof",
  "Last 3 months' salary slips",
  "Last 6 months' bank statement (salary account)",
];
const DOCS_SELF_EMPLOYED = [
  "PAN card (individual and business)",
  "Aadhaar or another address proof",
  "Last 2 years' ITR with computation of income",
  "Last 12 months' business bank statement",
  "Business registration proof (GST, Udyam or shop licence)",
];
const DOCS_PROPERTY = [
  ...DOCS_SALARIED,
  "Property title documents and approved building plan",
  "Sale agreement or allotment letter",
  "Encumbrance certificate",
];

const FAQ_PERSONAL: Faq[] = [
  {
    q: "Do I need collateral for a personal loan?",
    a: "No. Personal loans are unsecured, which is why the credit score, income and existing EMIs matter so much to the decision.",
  },
  {
    q: "Why does LoanScope ask for my credit report first?",
    a: "Your report shows repayment history, existing loans and enquiries. Without it any eligibility number would be a guess, so LoanScope only shows eligibility after it has read a valid report.",
  },
];
const FAQ_BUSINESS: Faq[] = [
  {
    q: "Is my personal credit score checked for a business loan?",
    a: "Yes. For proprietors and small firms, lenders look at the owner's personal score along with business turnover, banking and tax filings.",
  },
  {
    q: "How long should my business have been running?",
    a: "Most lenders prefer at least two years of business vintage, shown through tax returns or registration documents.",
  },
];
const FAQ_HOME: Faq[] = [
  {
    q: "How much of the property value can be financed?",
    a: "RBI caps the loan-to-value ratio at 90% for loans up to ₹30 Lakh, 80% up to ₹75 Lakh and 75% above that. The rest is your down payment.",
  },
  {
    q: "Fixed or floating rate: which is better?",
    a: "Floating rates move with the lender's benchmark and usually start lower; fixed rates give predictable EMIs. Try the Fixed vs Floating comparator to see how a 1–2% change affects you.",
  },
];

const salariedPersonal = (tagline: string, highlights: string[], ideal_for: string, faqs: Faq[] = []) => ({
  tagline,
  highlights,
  ideal_for,
  documents: DOCS_SALARIED,
  faqs: [...faqs, ...FAQ_PERSONAL],
});

// ---------------------------------------------------------------------------
// Personal Loan
// ---------------------------------------------------------------------------
const plAmount = (lakh: number): Product => ({
  slug: `personal-loan-${lakh}-lakh`,
  name: `${lakh} Lakh Personal Loan`,
  group: "by_amount",
  kind: "product",
  description: `A personal loan of up to ₹${lakh} Lakh, sized so the EMI stays within a safe share of your monthly income.`,
  rules: withAmountCap(
    { ...personal, min_monthly_income: Math.max(25_000, Math.round((lakh * LAKH) / 40 / 1000) * 1000) },
    lakh * LAKH,
  ),
  content: salariedPersonal(
    `Borrow up to ₹${lakh} Lakh`,
    [
      `Amounts up to ₹${lakh} Lakh`,
      "Tenure from 1 to 5 years",
      "See the EMI and safe amount before you apply",
    ],
    `Borrowers who know they need around ₹${lakh} Lakh and want to check affordability first.`,
  ),
});

const personalCategory: Category = {
  slug: "personal-loan",
  name: "Personal Loan",
  icon: "wallet",
  tagline: "Unsecured loans for planned and unplanned expenses",
  description:
    "Personal loans need no collateral. Approval depends on your credit history, income and existing EMIs, so LoanScope checks all three before showing what you can safely borrow.",
  products: [
    {
      slug: "personal-loan",
      name: "Personal Loan",
      group: "overview",
      kind: "product",
      description:
        "An unsecured loan for almost any personal need, repaid in fixed monthly EMIs over one to five years.",
      rules: personal,
      content: salariedPersonal(
        "Collateral-free funds for any personal need",
        ["No collateral or guarantor", "Fixed EMIs over 12–60 months", "Amounts from ₹50,000 to ₹40 Lakh"],
        "Salaried and self-employed borrowers with a steady income and a healthy credit score.",
      ),
    },
    {
      slug: "pre-approved-personal-loan",
      name: "Pre-Approved Personal Loan",
      group: "overview",
      kind: "product",
      description:
        "An offer for borrowers with a strong credit profile, where most checks are already satisfied and paperwork is minimal.",
      rules: { ...personal, min_credit_score: 750, max_foir: 0.45, base_rate_min: 10.25, base_rate_max: 16 },
      content: salariedPersonal(
        "Faster decisions for strong credit profiles",
        ["Built for scores of 750 and above", "Lower rate band", "Minimal paperwork"],
        "Borrowers with a long, clean repayment history.",
      ),
    },
    {
      slug: "personal-loan-interest-rates",
      name: "Personal Loan Interest Rates",
      group: "overview",
      kind: "guide",
      parent: "personal-loan",
      description:
        "How personal loan rates are set, what moves your rate up or down, and how to compare offers using APR rather than the headline rate.",
      rules: {},
      content: salariedPersonal(
        "Understand what drives your personal loan rate",
        [
          "Typical range: 10.5% to 24% a year",
          "Your score, income and employer affect the rate",
          "Compare offers by APR, including fees",
        ],
        "Anyone comparing personal loan offers.",
      ),
    },
    {
      slug: "personal-loan-app",
      name: "Personal Loan App",
      group: "overview",
      kind: "guide",
      parent: "personal-loan",
      description:
        "A safety guide to borrowing through apps: how to check that an app is linked to an RBI-regulated lender and the warning signs of illegal lending apps.",
      rules: {},
      content: salariedPersonal(
        "Borrow through apps safely",
        [
          "Check the lender's name in the app and on the RBI website",
          "Never grant access to contacts or photos",
          "Read the Key Fact Statement before you accept",
        ],
        "Anyone considering an instant-loan app.",
      ),
    },
    {
      slug: "personal-loan-low-cibil-score",
      name: "Personal Loan for Low CIBIL Score",
      group: "overview",
      kind: "product",
      description:
        "A smaller personal loan at a higher rate for borrowers with scores from 600, with a clear plan to improve the score over time.",
      rules: lowCibil(personal, 4),
      content: salariedPersonal(
        "Options for scores from 600",
        ["Accepts scores from 600 and thin files", "Lower limits, higher rates", "Comes with a score improvement plan"],
        "Borrowers rebuilding their credit history.",
      ),
    },
    {
      slug: "personal-loan-balance-transfer",
      name: "Personal Loan Balance Transfer",
      group: "overview",
      kind: "product",
      description:
        "Move an existing high-interest personal loan to a lower rate. LoanScope shows the savings after the new lender's fees.",
      rules: { ...personal, min_credit_score: 720, processing_fee_pct: 1, special_flags: ["requires_existing_loan_12m"] },
      content: salariedPersonal(
        "Switch to a lower rate",
        ["Savings shown after fees", "Optional top-up", "Best after 12 months of on-time EMIs"],
        "Borrowers paying a noticeably higher rate than they qualify for today.",
      ),
    },
    {
      slug: "loan-on-credit-card",
      name: "Loan on Credit Card",
      group: "overview",
      kind: "product",
      description:
        "A loan against the unused limit of your credit card, repaid in EMIs. Quick, but compare its rate with a regular personal loan.",
      rules: {
        ...personal,
        min_monthly_income: 20_000,
        min_amount: 10_000,
        max_amount: 5 * LAKH,
        min_tenure_months: 6,
        max_tenure_months: 48,
        base_rate_min: 13,
        base_rate_max: 24,
        processing_fee_pct: 1.5,
        special_flags: ["requires_active_credit_card"],
      },
      content: salariedPersonal(
        "Turn your unused card limit into EMIs",
        ["No new documents for existing cardholders", "Tenure from 6 to 48 months", "Rate depends on your card issuer"],
        "Cardholders with unused credit limit who need funds quickly.",
      ),
    },
    plAmount(5),
    plAmount(10),
    plAmount(20),
    plAmount(30),
    plAmount(40),
    plAmount(50),
    {
      slug: "personal-loan-for-salaried",
      name: "Personal Loan for Salaried",
      group: "by_type",
      kind: "product",
      description: "Personal loans for salaried employees, priced on your income, employer and credit history.",
      rules: { ...personal, allowed_employment_types: ["salaried"] },
      content: salariedPersonal(
        "Built around your monthly salary",
        ["Salary slips and bank statement are enough", "Employer category can improve the rate", "Tenure up to 5 years"],
        "Salaried employees with at least one year in their current job.",
      ),
    },
    {
      slug: "personal-loan-for-self-employed",
      name: "Personal Loan for Self-Employed",
      group: "by_type",
      kind: "product",
      description: "Personal loans assessed on business income shown in tax returns and bank statements.",
      rules: {
        ...personal,
        allowed_employment_types: ["self_employed_professional", "self_employed_business"],
        min_monthly_income: 30_000,
        base_rate_min: 11.5,
      },
      content: {
        tagline: "Personal loans for business owners and professionals",
        highlights: ["Income assessed from ITR and banking", "No collateral", "Tenure up to 5 years"],
        ideal_for: "Self-employed borrowers with two years of tax returns.",
        documents: DOCS_SELF_EMPLOYED,
        faqs: FAQ_PERSONAL,
      },
    },
    {
      slug: "personal-loan-for-senior-citizens",
      name: "Personal Loan for Senior Citizens",
      group: "by_type",
      kind: "product",
      description:
        "Smaller personal loans for pensioners and senior citizens, with tenure kept within the maturity age limit.",
      rules: {
        ...personal,
        min_age: 58,
        max_age_at_maturity: 75,
        min_monthly_income: 15_000,
        allowed_employment_types: ["retired", "salaried", "self_employed_professional"],
        max_amount: 10 * LAKH,
        max_foir: 0.45,
        special_flags: ["senior_citizen"],
      },
      content: {
        tagline: "Loans for pensioners and senior citizens",
        highlights: ["Pension counts as income", "Amounts up to ₹10 Lakh", "Tenure ends by age 75"],
        ideal_for: "Pensioners with a regular pension credit.",
        documents: ["PAN card", "Aadhaar", "Pension payment order", "Last 6 months' pension account statement"],
        faqs: FAQ_PERSONAL,
      },
    },
    {
      slug: "personal-loan-for-students",
      name: "Personal Loan for Students",
      group: "by_type",
      kind: "product",
      description:
        "Small loans for students' short-term needs, with an earning parent or guardian as co-applicant.",
      rules: {
        ...personal,
        min_age: 18,
        min_monthly_income: 0,
        allowed_employment_types: ["student"],
        min_credit_score: null,
        allow_thin_file: true,
        max_amount: 2 * LAKH,
        max_tenure_months: 36,
        base_rate_min: 12,
        special_flags: ["student_co_applicant_required"],
      },
      content: {
        tagline: "Small loans for students, with a co-applicant",
        highlights: ["Thin credit files accepted", "Co-applicant income is assessed", "Amounts up to ₹2 Lakh"],
        ideal_for: "Students aged 18+ with an earning parent or guardian.",
        documents: ["Student's PAN and Aadhaar", "College ID or admission letter", "Co-applicant's income proof"],
        faqs: FAQ_PERSONAL,
      },
    },
    {
      slug: "personal-loan-for-doctors",
      name: "Personal Loan for Doctors",
      group: "by_type",
      kind: "product",
      description: "Personal loans for practising and salaried doctors, with higher limits that reflect stable professional income.",
      rules: {
        ...personal,
        max_amount: 50 * LAKH,
        base_rate_min: 10.25,
        allowed_employment_types: ["salaried", "self_employed_professional"],
        special_flags: ["profession_doctor"],
      },
      content: salariedPersonal(
        "Higher limits for medical professionals",
        ["Registration certificate supports the application", "Limits up to ₹50 Lakh", "For salaried and practising doctors"],
        "MBBS, MD, MS and BDS doctors in practice or employment.",
      ),
    },
    {
      slug: "personal-loan-for-women",
      name: "Personal Loan for Women",
      group: "by_type",
      kind: "product",
      description:
        "Personal loans where some lenders offer a small rate concession for women borrowers. Eligibility is assessed exactly as for any other borrower.",
      rules: { ...personal, special_flags: ["women_rate_concession"] },
      content: salariedPersonal(
        "Personal loans with a possible rate concession",
        ["Some lenders offer 0.25–0.5% off", "Same eligibility checks as any applicant", "No collateral"],
        "Women borrowers comparing offers.",
      ),
    },
    {
      slug: "medical-loan",
      name: "Medical Loan",
      group: "by_need",
      kind: "product",
      description: "Funds for planned or emergency treatment, with quick decisions and flexible tenure.",
      rules: { ...personal, min_amount: 25_000, max_amount: 20 * LAKH },
      content: salariedPersonal(
        "Pay for treatment without draining savings",
        ["Use for hospital bills or planned procedures", "Amounts from ₹25,000", "Tenure up to 5 years"],
        "Families facing planned or emergency medical costs.",
      ),
    },
    {
      slug: "travel-loan",
      name: "Travel Loan",
      group: "by_need",
      kind: "product",
      description: "A personal loan for domestic or international travel, best kept small and short.",
      rules: { ...personal, max_amount: 10 * LAKH, max_tenure_months: 48 },
      content: salariedPersonal(
        "Travel now, repay in planned EMIs",
        ["Amounts up to ₹10 Lakh", "Short tenures keep interest low", "Use for tickets, stays and visas"],
        "Planned holidays where you prefer EMIs over a large one-time spend.",
      ),
    },
    {
      slug: "debt-consolidation-loan",
      name: "Debt Consolidation Loan",
      group: "by_need",
      kind: "product",
      description:
        "Combine several card balances and loans into one EMI at a lower rate. LoanScope checks that the new EMI actually reduces your outgo.",
      rules: { ...personal, max_foir: 0.6, special_flags: ["closes_existing_debts"] },
      content: salariedPersonal(
        "One EMI instead of many",
        ["Pays off high-interest card dues", "One date, one EMI", "FOIR assessed after consolidation"],
        "Borrowers juggling several credit cards or small loans.",
      ),
    },
    {
      slug: "wedding-loan",
      name: "Wedding Loan",
      group: "by_need",
      kind: "product",
      description: "A personal loan for wedding expenses, sized to what your budget can carry after the celebrations.",
      rules: { ...personal, max_amount: 30 * LAKH },
      content: salariedPersonal(
        "Plan the wedding, and the EMIs",
        ["Amounts up to ₹30 Lakh", "Tenure up to 5 years", "Check the safe EMI before booking vendors"],
        "Families planning wedding expenses in advance.",
      ),
    },
    {
      slug: "personal-overdraft",
      name: "Personal Overdraft",
      group: "by_need",
      kind: "product",
      description:
        "A credit line you draw from when needed and pay interest only on the amount used.",
      rules: {
        ...personal,
        min_credit_score: 720,
        max_amount: 25 * LAKH,
        min_tenure_months: 12,
        max_tenure_months: 36,
        special_flags: ["interest_on_utilised_amount"],
      },
      content: salariedPersonal(
        "Interest only on what you use",
        ["Withdraw and repay any time", "Limit reviewed yearly", "Good for irregular expenses"],
        "Borrowers with uneven, recurring expenses.",
      ),
    },
    {
      slug: "flexi-personal-loan",
      name: "Flexi Personal Loan",
      group: "by_need",
      kind: "product",
      description:
        "A sanctioned limit with interest-only EMIs in the early months and the freedom to part-prepay without charges.",
      rules: { ...personal, min_credit_score: 720, special_flags: ["interest_only_initial_period", "free_part_prepayment"] },
      content: salariedPersonal(
        "Draw down and prepay freely",
        ["Interest-only EMIs at the start", "Free part-prepayment", "Interest only on the amount drawn"],
        "Borrowers expecting bonuses or irregular inflows.",
      ),
    },
    {
      slug: "short-term-personal-loan",
      name: "Short Term Personal Loan",
      group: "by_need",
      kind: "product",
      description: "A small loan repaid within 3 to 12 months for a gap between expenses and income.",
      rules: { ...personal, min_amount: 10_000, max_amount: 3 * LAKH, min_tenure_months: 3, max_tenure_months: 12 },
      content: salariedPersonal(
        "Small amounts, short tenure",
        ["Repay in 3 to 12 months", "Amounts up to ₹3 Lakh", "Low total interest"],
        "Short gaps between expenses and income.",
      ),
    },
    {
      slug: "personal-term-loan",
      name: "Personal Term Loan",
      group: "by_need",
      kind: "product",
      description: "A classic loan for a fixed amount and tenure with equal monthly instalments.",
      rules: personal,
      content: salariedPersonal(
        "Fixed amount, fixed tenure, fixed EMI",
        ["Predictable monthly instalments", "Tenure from 1 to 5 years", "Full amortisation schedule upfront"],
        "Borrowers who prefer predictability.",
      ),
    },
  ],
};

// ---------------------------------------------------------------------------
// Business Loan
// ---------------------------------------------------------------------------
const businessContent = (tagline: string, highlights: string[], ideal_for: string, faqs: Faq[] = []): ProductContent => ({
  tagline,
  highlights,
  ideal_for,
  documents: DOCS_SELF_EMPLOYED,
  faqs: [...faqs, ...FAQ_BUSINESS],
});

const SCHEME_NOTE =
  "Scheme limits, subsidies and eligibility are set by the Government of India and can change; LoanScope shows indicative figures, so check the official guidelines before applying.";

const businessCategory: Category = {
  slug: "business-loan",
  name: "Business Loan",
  icon: "briefcase-business",
  tagline: "Funding for shops, MSMEs, farms and professionals",
  description:
    "Business loans fund working capital, equipment and growth. Lenders look at business vintage, turnover, banking and the owner's credit history, and government schemes can reduce collateral or cost.",
  products: [
    {
      slug: "business-loan",
      name: "Business Loan",
      group: "overview",
      kind: "product",
      description: "An unsecured term loan for business needs such as stock, equipment, marketing or expansion.",
      rules: business,
      content: businessContent(
        "Grow your business without collateral",
        ["Amounts from ₹1 Lakh to ₹75 Lakh", "Tenure up to 5 years", "For proprietors, partnerships and companies"],
        "Businesses with two years of vintage and filed tax returns.",
      ),
    },
    {
      slug: "business-loan-interest-rates",
      name: "Business Loan Interest Rates",
      group: "overview",
      kind: "guide",
      parent: "business-loan",
      description: "What sets business loan pricing, from turnover and vintage to banking behaviour, and how to compare offers.",
      rules: {},
      content: businessContent(
        "Understand business loan pricing",
        ["Typical range: 14% to 26% a year", "Secured and scheme loans cost less", "Compare by APR, not headline rate"],
        "Business owners comparing offers.",
      ),
    },
    {
      slug: "business-loan-low-cibil-score",
      name: "Business Loan for Low CIBIL Score",
      group: "overview",
      kind: "product",
      description: "Smaller business loans for owners with scores from 600, priced higher to reflect the risk.",
      rules: lowCibil(business, 4),
      content: businessContent(
        "Options for owners rebuilding credit",
        ["Accepts scores from 600", "Lower limits, higher rates", "Strong banking can offset a lower score"],
        "Businesses with good turnover but a dented personal score.",
      ),
    },
    {
      slug: "msme-loan",
      name: "MSME Loan",
      group: "overview",
      kind: "product",
      description: "Loans for Udyam-registered micro, small and medium enterprises, often eligible for priority-sector benefits.",
      rules: { ...business, max_amount: 2 * CRORE, max_tenure_months: 84, special_flags: ["udyam_registration"] },
      content: businessContent(
        "Funding for Udyam-registered enterprises",
        ["Amounts up to ₹2 Crore", "Priority-sector lending benefits", "Term loans and working capital"],
        "Udyam-registered MSMEs.",
      ),
    },
    {
      slug: "dairy-farming-loan",
      name: "Dairy Farming Loan",
      group: "by_schemes",
      kind: "product",
      description: "Loans to buy cattle, build sheds and buy equipment for dairy units, often linked to NABARD-supported schemes.",
      rules: {
        ...business,
        min_age: 18,
        min_monthly_income: 15_000,
        min_credit_score: 650,
        allow_thin_file: true,
        max_amount: 30 * LAKH,
        max_tenure_months: 84,
        base_rate_min: 9,
        base_rate_max: 14,
        special_flags: ["agri_allied", "government_scheme"],
      },
      content: businessContent(
        "Start or expand a dairy unit",
        ["Cattle, shed and equipment financing", "Repayment aligned to milk income", SCHEME_NOTE],
        "Farmers and dairy entrepreneurs.",
      ),
    },
    {
      slug: "small-business-loan",
      name: "Small Business Loan",
      group: "by_schemes",
      kind: "product",
      description: "Smaller loans for shops and service businesses with simple documentation.",
      rules: { ...business, min_monthly_income: 25_000, max_amount: 25 * LAKH, special_flags: [] },
      content: businessContent(
        "Funding sized for small shops and services",
        ["Amounts up to ₹25 Lakh", "Simple documents", "Tenure up to 5 years"],
        "Shops, traders and small service providers.",
      ),
    },
    {
      slug: "goat-farming-loan",
      name: "Goat Farming Loan",
      group: "by_schemes",
      kind: "product",
      description: "Loans for buying goats, building sheds and feed, often available under livestock development schemes.",
      rules: {
        ...business,
        min_age: 18,
        min_monthly_income: 10_000,
        min_credit_score: 650,
        allow_thin_file: true,
        max_amount: 15 * LAKH,
        max_tenure_months: 72,
        base_rate_min: 9,
        base_rate_max: 14,
        special_flags: ["agri_allied", "government_scheme"],
      },
      content: businessContent(
        "Finance for goat-rearing units",
        ["Livestock, shed and feed costs", "Subsidies may apply", SCHEME_NOTE],
        "Rural entrepreneurs starting or expanding goat farming.",
      ),
    },
    {
      slug: "startup-loan",
      name: "Startup Loan",
      group: "by_schemes",
      kind: "product",
      description:
        "Loans for early-stage businesses, often using government credit guarantees because there is little operating history.",
      rules: {
        ...business,
        min_age: 21,
        min_monthly_income: 25_000,
        min_credit_score: 700,
        max_amount: 50 * LAKH,
        special_flags: ["early_stage", "government_scheme"],
      },
      content: businessContent(
        "Early funding for new ventures",
        ["Credit guarantee schemes can replace collateral", "Business plan is assessed", SCHEME_NOTE],
        "Founders of DPIIT-recognised or early-stage startups.",
      ),
    },
    {
      slug: "poultry-farm-loan",
      name: "Poultry Farm Loan",
      group: "by_schemes",
      kind: "product",
      description: "Loans for poultry sheds, birds, feed and equipment, available from banks and through livestock schemes.",
      rules: {
        ...business,
        min_age: 18,
        min_monthly_income: 15_000,
        min_credit_score: 650,
        allow_thin_file: true,
        max_amount: 30 * LAKH,
        max_tenure_months: 84,
        base_rate_min: 9,
        base_rate_max: 14,
        special_flags: ["agri_allied", "government_scheme"],
      },
      content: businessContent(
        "Set up or scale a poultry farm",
        ["Sheds, birds, feed and equipment", "Repayment can follow production cycles", SCHEME_NOTE],
        "Poultry farmers and rural entrepreneurs.",
      ),
    },
    {
      slug: "professional-loan",
      name: "Professional Loan",
      group: "by_schemes",
      kind: "product",
      description: "Loans for self-employed professionals to set up or upgrade a practice, office or equipment.",
      rules: {
        ...business,
        allowed_employment_types: ["self_employed_professional"],
        min_credit_score: 700,
        max_amount: 75 * LAKH,
        base_rate_min: 12,
        special_flags: ["professional_degree_required"],
      },
      content: businessContent(
        "For doctors, CAs, architects and other professionals",
        ["Practice set-up and expansion", "Limits up to ₹75 Lakh", "Degree and registration support the application"],
        "Self-employed professionals with a recognised qualification.",
      ),
    },
    {
      slug: "mudra-loan",
      name: "Mudra Loan",
      group: "by_need",
      kind: "product",
      description:
        "Collateral-free loans under the Pradhan Mantri Mudra Yojana for non-farm micro enterprises, in Shishu, Kishore, Tarun and Tarun Plus tiers.",
      rules: {
        ...business,
        min_age: 18,
        min_monthly_income: 10_000,
        min_credit_score: 650,
        allow_thin_file: true,
        min_amount: 10_000,
        max_amount: 20 * LAKH,
        max_tenure_months: 84,
        base_rate_min: 9,
        base_rate_max: 16,
        processing_fee_pct: 0,
        special_flags: ["government_scheme", "collateral_free"],
      },
      content: businessContent(
        "Collateral-free micro-enterprise funding",
        ["Shishu, Kishore, Tarun and Tarun Plus tiers", "No collateral for eligible borrowers", SCHEME_NOTE],
        "Non-farm micro enterprises in manufacturing, trading and services.",
      ),
    },
    {
      slug: "pmegp-loan",
      name: "PMEGP Loan",
      group: "by_need",
      kind: "product",
      description:
        "The Prime Minister's Employment Generation Programme supports new micro enterprises with a margin-money subsidy on the project cost.",
      rules: {
        ...business,
        min_age: 18,
        min_monthly_income: 0,
        allowed_employment_types: ["self_employed_business", "salaried", "student", "homemaker"],
        min_credit_score: 650,
        allow_thin_file: true,
        max_amount: 50 * LAKH,
        max_tenure_months: 84,
        base_rate_min: 9,
        base_rate_max: 14,
        processing_fee_pct: 0,
        special_flags: ["government_scheme", "new_enterprise", "margin_money_subsidy"],
      },
      content: businessContent(
        "Subsidised loans for new enterprises",
        ["Margin-money subsidy on project cost", "For new manufacturing and service units", SCHEME_NOTE],
        "First-time entrepreneurs setting up a new unit.",
      ),
    },
    {
      slug: "letter-of-credit",
      name: "Letter of Credit",
      group: "by_need",
      kind: "product",
      description:
        "A bank's guarantee of payment to your supplier, used in domestic and import trade. Assessed like a working-capital limit.",
      rules: {
        ...business,
        min_monthly_income: 1 * LAKH,
        min_credit_score: 700,
        min_amount: 5 * LAKH,
        max_amount: 5 * CRORE,
        min_tenure_months: 1,
        max_tenure_months: 12,
        base_rate_min: 1,
        base_rate_max: 3,
        processing_fee_pct: 0.5,
        secured: true,
        max_ltv: 0.75,
        collateral_type: "margin_money_or_property",
        special_flags: ["non_fund_based", "commission_pricing"],
      },
      content: businessContent(
        "Assure suppliers you will pay",
        ["Domestic and import LCs", "Priced as a commission", "Usually needs margin money or collateral"],
        "Traders and manufacturers buying on credit.",
      ),
    },
    {
      slug: "cgtmse-loan",
      name: "CGTMSE Loan",
      group: "by_need",
      kind: "product",
      description:
        "Collateral-free MSME credit backed by the Credit Guarantee Fund Trust for Micro and Small Enterprises.",
      rules: {
        ...business,
        max_amount: 5 * CRORE,
        max_tenure_months: 84,
        base_rate_min: 10,
        base_rate_max: 16,
        special_flags: ["government_scheme", "credit_guarantee", "udyam_registration"],
      },
      content: businessContent(
        "MSME credit without collateral",
        ["Guarantee cover replaces collateral", "Term loans and working capital", SCHEME_NOTE],
        "Micro and small enterprises without property to pledge.",
      ),
    },
    {
      slug: "business-overdraft",
      name: "Business Overdraft",
      group: "by_need",
      kind: "product",
      description: "A revolving limit on your current account; interest is charged only on the amount used.",
      rules: {
        ...business,
        min_amount: 2 * LAKH,
        max_amount: 1 * CRORE,
        min_tenure_months: 12,
        max_tenure_months: 12,
        special_flags: ["interest_on_utilised_amount", "annual_renewal"],
      },
      content: businessContent(
        "Flexible funds for day-to-day operations",
        ["Interest only on the amount used", "Renewed every year", "Linked to your current account"],
        "Businesses with seasonal or uneven cash flows.",
      ),
    },
    {
      slug: "working-capital-loan",
      name: "Working Capital Loan",
      group: "by_need",
      kind: "product",
      description: "Short-term funding for inventory, receivables and payroll, sized from your operating cycle.",
      rules: { ...business, max_amount: 2 * CRORE, min_tenure_months: 6, max_tenure_months: 36 },
      content: businessContent(
        "Keep operations funded",
        ["Inventory, receivables and payroll", "Sized from turnover", "Tenure up to 3 years"],
        "Businesses with a long cash conversion cycle.",
      ),
    },
    {
      slug: "business-loan-for-ca",
      name: "Business Loan for CA",
      group: "by_profession",
      kind: "product",
      description: "Loans for practising Chartered Accountants to set up or expand their firm.",
      rules: {
        ...business,
        allowed_employment_types: ["self_employed_professional", "salaried"],
        min_credit_score: 700,
        base_rate_min: 11.5,
        special_flags: ["profession_ca"],
      },
      content: businessContent(
        "For practising Chartered Accountants",
        ["ICAI certificate of practice supports the case", "Office, staff and technology costs", "Limits up to ₹75 Lakh"],
        "Chartered Accountants in practice.",
      ),
    },
    {
      slug: "business-loan-for-doctors",
      name: "Business Loan for Doctors",
      group: "by_profession",
      kind: "product",
      description: "Loans to set up or expand a clinic, buy medical equipment or open a diagnostic centre.",
      rules: {
        ...business,
        allowed_employment_types: ["self_employed_professional", "salaried"],
        min_credit_score: 700,
        max_amount: 2 * CRORE,
        max_tenure_months: 84,
        base_rate_min: 11,
        special_flags: ["profession_doctor"],
      },
      content: businessContent(
        "Clinic and equipment finance for doctors",
        ["Clinic set-up and equipment", "Limits up to ₹2 Crore", "Medical registration supports the case"],
        "Doctors setting up or expanding a practice.",
      ),
    },
  ],
};

// ---------------------------------------------------------------------------
// Home Loan
// ---------------------------------------------------------------------------
const homeContent = (tagline: string, highlights: string[], ideal_for: string, faqs: Faq[] = []): ProductContent => ({
  tagline,
  highlights,
  ideal_for,
  documents: DOCS_PROPERTY,
  faqs: [...faqs, ...FAQ_HOME],
});

const hlAmount = (label: string, amount: number, slug: string): Product => ({
  slug,
  name: `${label} Home Loan`,
  group: "by_amount",
  kind: "product",
  description: `A home loan of up to ₹${label}. LoanScope checks the EMI against your income and the loan-to-value limit for this size.`,
  rules: {
    ...withAmountCap(home, amount),
    min_monthly_income: Math.max(25_000, Math.round(amount / 90 / 1000) * 1000),
  },
  content: homeContent(
    `Home loans up to ₹${label}`,
    [`Loan amount up to ₹${label}`, "Tenure up to 30 years", "LTV limit applied automatically"],
    `Buyers whose property needs financing of around ₹${label}.`,
  ),
});

const homeCategory: Category = {
  slug: "home-loan",
  name: "Home Loan",
  icon: "house",
  tagline: "Buy, build, extend or renovate your home",
  description:
    "Home loans are secured by the property and run for up to 30 years. The loan amount depends on your income, existing EMIs and the RBI loan-to-value limit.",
  products: [
    {
      slug: "home-loan",
      name: "Home Loan",
      group: "overview",
      kind: "product",
      description: "A long-tenure loan to buy a ready or under-construction home, secured by the property.",
      rules: home,
      content: homeContent(
        "Finance your home over up to 30 years",
        ["Tenure up to 30 years", "Floating or fixed rates", "Tax benefits under Sec 24(b) and 80C"],
        "Salaried and self-employed home buyers.",
      ),
    },
    {
      slug: "home-loan-interest-rates",
      name: "Home Loan Interest Rates",
      group: "overview",
      kind: "guide",
      parent: "home-loan",
      description: "How home loan rates link to external benchmarks, why your score matters, and how rate resets affect EMI or tenure.",
      rules: {},
      content: homeContent(
        "Understand home loan pricing",
        ["Typical range: 8.25% to 10.75% a year", "Floating rates follow an external benchmark", "A higher score usually gets a lower spread"],
        "Home buyers comparing offers.",
      ),
    },
    {
      slug: "home-loan-balance-transfer",
      name: "Home Loan Balance Transfer",
      group: "overview",
      kind: "product",
      description: "Move your home loan to a lower rate and see the total saving after transfer costs.",
      rules: { ...home, min_credit_score: 720, special_flags: ["requires_existing_loan_12m"] },
      content: homeContent(
        "Cut your rate, keep your home",
        ["Savings calculated after fees", "Optional top-up", "Best with 12 months of clean repayments"],
        "Borrowers paying well above current rates.",
      ),
    },
    {
      slug: "home-loan-low-cibil-score",
      name: "Home Loan for Low CIBIL Score",
      group: "overview",
      kind: "product",
      description: "Home loans for scores from 600 with a lower loan-to-value and higher rate.",
      rules: { ...lowCibil(home, 1.5), max_ltv: 0.75, ltv_slabs: [{ up_to: null, max_ltv: 0.75 }] },
      content: homeContent(
        "Home finance while you rebuild credit",
        ["Accepts scores from 600", "Higher down payment needed", "Refinance later as your score improves"],
        "Buyers with a stable income but a lower score.",
      ),
    },
    hlAmount("20 Lakh", 20 * LAKH, "home-loan-20-lakh"),
    hlAmount("40 Lakh", 40 * LAKH, "home-loan-40-lakh"),
    hlAmount("60 Lakh", 60 * LAKH, "home-loan-60-lakh"),
    hlAmount("1 Crore", 1 * CRORE, "home-loan-1-crore"),
    hlAmount("2 Crore", 2 * CRORE, "home-loan-2-crore"),
    hlAmount("5 Crore", 5 * CRORE, "home-loan-5-crore"),
    {
      slug: "home-renovation-loan",
      name: "Home Renovation Loan",
      group: "by_schemes",
      kind: "product",
      description: "Funds for repairs, interiors, waterproofing or upgrades to a home you already own.",
      rules: { ...home, min_amount: 1 * LAKH, max_amount: 50 * LAKH, min_tenure_months: 12, max_tenure_months: 180 },
      content: homeContent(
        "Upgrade the home you own",
        ["Repairs, interiors and upgrades", "Tenure up to 15 years", "Lower rate than a personal loan"],
        "Home owners planning renovation work.",
      ),
    },
    {
      slug: "plot-loan",
      name: "Plot Loan",
      group: "by_schemes",
      kind: "product",
      description: "Finance to buy a residential plot, usually with a lower loan-to-value than a home loan.",
      rules: { ...home, max_ltv: 0.7, ltv_slabs: [{ up_to: null, max_ltv: 0.7 }], max_tenure_months: 180, base_rate_min: 8.75 },
      content: homeContent(
        "Buy the plot now, build later",
        ["Up to 70% of plot value", "Tenure up to 15 years", "Can combine with a construction loan"],
        "Buyers of residential plots in approved layouts.",
      ),
    },
    {
      slug: "home-loan-top-up",
      name: "Home Loan Top-up",
      group: "by_schemes",
      kind: "product",
      description: "An additional loan on your existing home loan, at a rate close to the home loan rate.",
      rules: { ...home, min_amount: 1 * LAKH, max_amount: 50 * LAKH, max_tenure_months: 180, special_flags: ["requires_existing_home_loan"] },
      content: homeContent(
        "Extra funds on your current home loan",
        ["Rate close to your home loan", "Use for any personal need", "Simple paperwork for existing borrowers"],
        "Existing home loan borrowers with a good repayment record.",
      ),
    },
    {
      slug: "home-construction-loan",
      name: "Home Construction Loan",
      group: "by_schemes",
      kind: "product",
      description: "Funds released in stages as construction progresses on land you own.",
      rules: { ...home, special_flags: ["staged_disbursement"] },
      content: homeContent(
        "Build on your own land",
        ["Disbursed in construction stages", "Interest only on amounts released", "Approved plan required"],
        "Plot owners building a home.",
      ),
    },
    {
      slug: "nri-home-loan",
      name: "NRI Home Loan",
      group: "by_schemes",
      kind: "product",
      description: "Home loans for Non-Resident Indians buying property in India, repaid from NRE/NRO accounts.",
      rules: {
        ...home,
        min_monthly_income: 50_000,
        max_tenure_months: 240,
        special_flags: ["nri", "power_of_attorney_needed"],
      },
      content: homeContent(
        "Buy a home in India from abroad",
        ["Repay from NRE or NRO accounts", "Tenure up to 20 years", "Power of attorney simplifies the process"],
        "NRIs with stable overseas income.",
      ),
    },
    {
      slug: "home-extension-loan",
      name: "Home Extension Loan",
      group: "by_schemes",
      kind: "product",
      description: "Finance to add a room, floor or other space to your existing home.",
      rules: { ...home, min_amount: 1 * LAKH, max_amount: 75 * LAKH, max_tenure_months: 240 },
      content: homeContent(
        "Add space to your home",
        ["New rooms or an extra floor", "Tenure up to 20 years", "Approved plan required"],
        "Home owners who need more space.",
      ),
    },
    {
      slug: "home-loan-for-self-employed",
      name: "Home Loan for Self-Employed",
      group: "by_profession",
      kind: "product",
      description: "Home loans assessed on business income from tax returns and banking.",
      rules: {
        ...home,
        allowed_employment_types: ["self_employed_professional", "self_employed_business"],
        min_monthly_income: 35_000,
        base_rate_min: 8.5,
      },
      content: {
        tagline: "Home loans for business owners and professionals",
        highlights: ["Income from ITR and business banking", "Tenure up to 30 years", "Floating or fixed rates"],
        ideal_for: "Self-employed buyers with two years of tax returns.",
        documents: [...DOCS_SELF_EMPLOYED, "Property title documents and approved building plan"],
        faqs: FAQ_HOME,
      },
    },
    {
      slug: "home-loan-for-women",
      name: "Home Loan for Women",
      group: "by_profession",
      kind: "product",
      description:
        "Home loans where women borrowers or co-owners may get a small rate concession and lower stamp duty in some states. Eligibility is assessed like any other applicant.",
      rules: { ...home, special_flags: ["women_rate_concession"] },
      content: homeContent(
        "Possible rate and stamp-duty benefits",
        ["Some lenders offer a 0.05–0.1% concession", "Lower stamp duty in several states", "Same eligibility checks as any applicant"],
        "Women buying a home alone or as a co-owner.",
      ),
    },
  ],
};

// ---------------------------------------------------------------------------
// Other Loans
// ---------------------------------------------------------------------------
const otherCategory: Category = {
  slug: "other-loans",
  name: "Other Loans",
  icon: "layers",
  tagline: "Secured and specialised loans",
  description:
    "Loans against property, vehicles or gold, plus education, vehicle and micro loans. Secured loans usually cost less because the lender holds collateral.",
  products: [
    {
      slug: "loan-against-property",
      name: "Loan Against Property",
      group: "overview",
      kind: "product",
      description: "A large, long-tenure loan secured by residential or commercial property you own.",
      rules: lap,
      content: homeContent(
        "Unlock the value of your property",
        ["Up to 65% of property value", "Tenure up to 15 years", "Lower rate than unsecured loans"],
        "Property owners needing a large amount.",
      ),
    },
    {
      slug: "loan-against-car",
      name: "Loan Against Car",
      group: "overview",
      kind: "product",
      description: "A loan secured by a car you already own, based on its current market value.",
      rules: { ...car, max_amount: 50 * LAKH, max_ltv: 0.7, max_tenure_months: 60, base_rate_min: 11, base_rate_max: 18 },
      content: {
        tagline: "Use your car to raise funds",
        highlights: ["Up to 70% of the car's value", "Keep driving your car", "Tenure up to 5 years"],
        ideal_for: "Owners of a car with clear title and valid insurance.",
        documents: [...DOCS_SALARIED, "Registration certificate (RC)", "Car insurance policy"],
        faqs: FAQ_PERSONAL,
      },
    },
    {
      slug: "micro-loan",
      name: "Micro Loan",
      group: "overview",
      kind: "product",
      description: "Small loans for low-income households and micro enterprises, following RBI's microfinance norms.",
      rules: micro,
      content: {
        tagline: "Small loans for households and micro businesses",
        highlights: ["Amounts from ₹10,000", "Thin credit files accepted", "Repayment capped at 50% of household income"],
        ideal_for: "Low-income households and micro entrepreneurs.",
        documents: ["Aadhaar", "PAN or another ID", "Household income declaration", "Bank account details"],
        faqs: FAQ_PERSONAL,
      },
    },
    {
      slug: "two-wheeler-loan",
      name: "Two Wheeler Loan",
      group: "overview",
      kind: "product",
      description: "Finance for a new scooter, motorcycle or electric two-wheeler, secured by the vehicle.",
      rules: twoWheeler,
      content: {
        tagline: "Ride home your two-wheeler",
        highlights: ["Up to 95% of on-road price", "Tenure up to 4 years", "Accepts first-time borrowers"],
        ideal_for: "First-time and repeat two-wheeler buyers.",
        documents: [...DOCS_SALARIED, "Dealer quotation"],
        faqs: FAQ_PERSONAL,
      },
    },
    {
      slug: "gold-loan",
      name: "Gold Loan",
      group: "overview",
      kind: "product",
      description: "A quick loan against gold jewellery, with the amount capped at 75% of the gold's value.",
      rules: gold,
      content: {
        tagline: "Quick funds against your gold",
        highlights: ["Up to 75% of gold value", "No minimum credit score", "Short tenures from 3 months"],
        ideal_for: "Anyone with gold jewellery who needs funds quickly.",
        documents: ["PAN card", "Aadhaar", "Gold jewellery for valuation"],
        faqs: [
          {
            q: "Is a credit score needed for a gold loan?",
            a: "Lenders mainly rely on the gold's value, so there is no minimum score. Your report still helps LoanScope check that the EMI fits your budget.",
          },
          ...FAQ_PERSONAL.slice(1),
        ],
      },
    },
    {
      slug: "education-loan",
      name: "Education Loan",
      group: "overview",
      kind: "product",
      description:
        "Loans for studies in India or abroad, with a parent or guardian as co-applicant and a moratorium until after the course.",
      rules: education,
      content: {
        tagline: "Fund studies in India or abroad",
        highlights: ["Co-applicant required", "Moratorium for the course plus 12 months", "Interest deductible under Sec 80E"],
        ideal_for: "Students with an admission offer and an earning co-applicant.",
        documents: [
          "Student's PAN and Aadhaar",
          "Admission letter and fee schedule",
          "Academic records",
          "Co-applicant's income proof and bank statement",
        ],
        faqs: [
          {
            q: "Why is a co-applicant required?",
            a: "Students usually have no income or credit history, so the lender assesses an earning parent, guardian or spouse alongside the student.",
          },
        ],
      },
    },
    {
      slug: "car-loan",
      name: "Car Loan",
      group: "overview",
      kind: "product",
      description: "Finance for a new or used car, secured by the car itself.",
      rules: car,
      content: {
        tagline: "Drive home your new car",
        highlights: ["Up to 90% of on-road price", "Tenure up to 7 years", "Rates from 8.75% a year"],
        ideal_for: "Salaried and self-employed car buyers.",
        documents: [...DOCS_SALARIED, "Dealer quotation or proforma invoice"],
        faqs: FAQ_PERSONAL,
      },
    },
  ],
};

export const catalogue: Category[] = [personalCategory, businessCategory, homeCategory, otherCategory];
