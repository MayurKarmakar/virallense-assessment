import { makePdf } from "../test/fixtures/make-pdf.ts";

/** Synthetic documents written for the eval: a table-heavy PDF and a prose handbook. */
export async function buildCorpus() {
  const regions = ["North", "South", "West"];
  const plans = Array.from({ length: 45 }, (_, i) => [
    `PL-${String(100 + i)}`,
    `${["Basic", "Plus", "Pro"][i % 3] ?? "Basic"} ${String(Math.floor(i / 3) + 1)}`,
    regions[i % 3] ?? "North",
    `${String(19 + i * 4)}.00`,
  ]);
  const pricing = await makePdf({
    footer: "Northwind Telecom - Tariff sheet - page {n}",
    pages: [
      {
        items: [
          { kind: "heading", text: "Northwind Telecom Tariff Sheet 2026", size: 20 },
          {
            kind: "para",
            lines: [
              "This tariff sheet lists the monthly price of every broadband plan sold by Northwind",
              "Telecom from 1 January 2026. Prices include VAT. Installation costs 49 euros and is",
              "waived for contracts of 24 months or longer.",
            ],
          },
          { kind: "heading", text: "Early termination", size: 14 },
          {
            kind: "para",
            lines: [
              "Customers who cancel before the end of the minimum term pay 50 per cent of the",
              "remaining monthly fees. Cancelling within 14 days of activation is free of charge.",
            ],
          },
          { kind: "heading", text: "Monthly prices by plan", size: 14 },
          {
            kind: "table",
            rows: [["Code", "Plan", "Region", "Price (EUR)"], ...plans.slice(0, 26)],
            colX: [72, 150, 290, 420],
            align: ["left", "left", "left", "right"],
          },
        ],
      },
      {
        items: [
          {
            kind: "table",
            rows: [["Code", "Plan", "Region", "Price (EUR)"], ...plans.slice(26)],
            colX: [72, 150, 290, 420],
            align: ["left", "left", "left", "right"],
          },
          { kind: "heading", text: "Speed guarantee", size: 14 },
          {
            kind: "para",
            lines: [
              "If the measured download speed falls below 70 per cent of the advertised speed for",
              "three consecutive days, the customer may claim a 20 per cent credit on that month.",
            ],
          },
        ],
      },
    ],
  });

  const handbook = `# Brightline Studio Employee Handbook

## Working hours
Core hours are 10:00 to 16:00, Monday to Friday. Outside core hours, staff choose when they work as long as they complete 37.5 hours per week.

## Annual leave
Full-time employees receive 27 days of paid annual leave per year, plus public holidays. Up to five unused days can be carried over to the following year and must be used by 31 March.
Leave requests of more than ten consecutive working days need approval from a director at least six weeks in advance.

## Remote work
Employees may work remotely up to three days per week. Working from another country is allowed for at most 30 days in any twelve-month period and requires approval from People Operations.

## Expenses
Meals during business travel are reimbursed up to 45 euros per day. Hotel stays are capped at 160 euros per night, or 220 euros per night in London, Paris and Zurich.
Claims must be submitted within 60 days with itemised receipts.

| Item | Limit |
| --- | --- |
| Home office equipment | 400 euros every two years |
| Professional books | 150 euros per year |
| Conference tickets | Approved case by case |

## Security
Laptops must use full-disk encryption and lock after five minutes of inactivity. Lost or stolen devices must be reported to it-security@brightline.example within one hour.
`;
  return [
    { name: "Northwind tariff sheet.pdf", bytes: pricing },
    { name: "Brightline handbook.md", bytes: Buffer.from(handbook) },
  ];
}

export interface EvalQuestion {
  q: string;
  /** Text that must appear in a retrieved passage (and the answer) for a correct result; null = not answerable. */
  expect: string | null;
}

export const QUESTIONS: EvalQuestion[] = [
  { q: "How much does plan PL-137 cost per month?", expect: "167.00" },
  { q: "What is the monthly price of the Pro 4 plan in the West region?", expect: "63.00" },
  { q: "Is there a fee for installation?", expect: "49 euros" },
  { q: "What happens if I cancel my broadband contract early?", expect: "50 per cent" },
  { q: "Can I cancel for free right after activation?", expect: "14 days" },
  { q: "What compensation do I get if my internet is slow?", expect: "20 per cent credit" },
  { q: "How many vacation days do full-time staff get?", expect: "27 days" },
  { q: "Can unused leave be carried over?", expect: "five unused days" },
  { q: "How many days a week can I work from home?", expect: "three days per week" },
  { q: "Can I work from abroad, and for how long?", expect: "30 days" },
  { q: "What is the hotel limit in Paris?", expect: "220 euros" },
  { q: "How much can I spend on food when travelling for work?", expect: "45 euros" },
  { q: "What's the budget for home office equipment?", expect: "400 euros" },
  { q: "When are the core working hours?", expect: "10:00 to 16:00" },
  { q: "Who do I tell if my laptop is stolen?", expect: "it-security@brightline.example" },
  { q: "What is the deadline for submitting expense claims?", expect: "60 days" },
  { q: "What is the parental leave policy?", expect: null },
  { q: "How much does a mobile phone contract cost at Northwind?", expect: null },
  { q: "What is the company's revenue?", expect: null },
  { q: "Who is the CEO of Brightline Studio?", expect: null },
  { q: "What is the capital of Australia?", expect: null },
  { q: "Does Northwind offer TV packages?", expect: null },
  { q: "What is the sick pay policy?", expect: null },
  { q: "Are pets allowed in the office?", expect: null },
];
