import { whose } from "@/lib/utils";
import { otherSideName } from "./callScripts";
import { redactSensitiveText } from "./redactor";
import { companyKey } from "./sameCompany";

/**
 * Who a message goes to, and where to go when they don't answer.
 *
 * Every address and number here was read on the company's own page or on a government's, on the day it says. None ever
 * comes from a model or a web search: complaint sites pass around addresses that are old or false, and people send their
 * order number and their phone number there. A search may only find a page to open (`ownPages`).
 */

type Sector = "shop" | "bank" | "insurer" | "airline" | "telecom" | "government" | "other";

export interface CompanyContact {
  name: string;
  /** Whole names, in small letters. Never a part of one: Apollo Tyres isn't Apollo Hospitals. */
  alsoCalled: readonly string[];
  sector: Sector;
  /** Who reads it there. The job and not the person, because people change jobs. */
  reader?: string;
  email?: string;
  /** For a company that takes complaints by phone. */
  phone?: string;
  /** Where the message goes in, when that has a name of its own, such as an app. */
  place?: string;
  /** What to do there, in whole sentences. */
  how?: string;
  /** Where all of this was read, and where the message can go in when there is no address or number. */
  page: string;
  /** The day it was read there. Null when only the link is known, because the site turns away automatic visits. */
  checkedOn: string | null;
}

const CHECKED = "2026-12-27";

export const COMPANIES: readonly CompanyContact[] = [
  {
    name: "Swiggy",
    alsoCalled: ["swiggy instamart", "instamart", "bundl technologies", "स्विगी"],
    sector: "shop",
    reader: "grievance officer",
    email: "support@swiggy.in",
    page: "https://www.swiggy.com/terms-and-conditions",
    checkedOn: CHECKED,
  },
  {
    name: "Rapido",
    alsoCalled: ["rapido bike taxi", "roppen transportation", "roppen transportation services"],
    sector: "shop",
    reader: "grievance officer",
    email: "nodalofficer@rapido.bike",
    page: "https://www.rapido.bike/CustomerTerms",
    checkedOn: CHECKED,
  },
  {
    name: "Airtel",
    alsoCalled: ["bharti airtel", "airtel broadband", "airtel xstream", "airtel xstream fiber", "airtel postpaid", "airtel prepaid", "एयरटेल"],
    sector: "telecom",
    phone: "198",
    how: "Calling is free from an Airtel mobile. For broadband, call 121 from your landline.",
    page: "https://www.airtel.in/contact-us",
    checkedOn: CHECKED,
  },
  {
    name: "PhonePe",
    alsoCalled: ["phone pe"],
    sector: "bank",
    // The page has a number too, but the RBI Ombudsman asks for proof in writing.
    place: "The PhonePe app",
    how: "Tap the ? icon on its home screen, pick the topic and paste the message there.",
    page: "https://www.phonepe.com/contact-us/",
    checkedOn: CHECKED,
  },
  {
    name: "Indian Railways",
    alsoCalled: ["indian railway", "railways", "railmadad", "rail madad"],
    sector: "government",
    place: "Rail Madad",
    how: "Paste the message into the form there, or call 139. The form takes no commas and no signs such as ₹.",
    page: "https://railmadad.indianrailways.gov.in/",
    checkedOn: CHECKED,
  },
  {
    name: "BESCOM",
    alsoCalled: ["bangalore electricity supply company", "bengaluru electricity supply company"],
    sector: "other",
    phone: "1912",
    // The state's site for complaints lists the number.
    page: "https://ipgrs.karnataka.gov.in/",
    checkedOn: CHECKED,
  },
  { name: "IndiGo", alsoCalled: ["indigo airlines", "interglobe aviation", "इंडिगो"], sector: "airline", page: "https://www.goindigo.in/contact-us/feedback.html", checkedOn: null },
  { name: "Air India", alsoCalled: ["एयर इंडिया"], sector: "airline", page: "https://www.airindia.com/in/en/contact-us/grievance-resolution.html", checkedOn: null },
  { name: "Flipkart", alsoCalled: ["flipkart internet", "फ्लिपकार्ट"], sector: "shop", page: "https://www.flipkart.com/pages/grievance-redressal-mechanism", checkedOn: null },
  { name: "Myntra", alsoCalled: ["myntra designs"], sector: "shop", page: "https://www.myntra.com/grievanceredressal", checkedOn: null },
  { name: "Uber", alsoCalled: ["uber india systems"], sector: "shop", page: "https://help.uber.com/en/riders/article/grievance-redressal?nodeId=c04af4d0-930c-4098-b099-5f6f2a2fff84", checkedOn: null },
  { name: "HDFC Bank", alsoCalled: ["hdfc", "hdfc bank credit card", "hdfc credit card"], sector: "bank", page: "https://www.hdfc.bank.in/need-help/grievance-redressal", checkedOn: null },
  { name: "Jio", alsoCalled: ["reliance jio", "reliance jio infocomm", "jio fiber", "jiofiber"], sector: "telecom", page: "https://www.jio.com/help/contact-us", checkedOn: null },
  {
    name: "Apollo Hospitals",
    alsoCalled: ["apollo hospital", "apollo multispeciality hospital", "apollo multispeciality hospitals", "apollo multispecialty hospital", "apollo multispecialty hospitals"],
    sector: "other",
    page: "https://www.apollohospitals.com/contact-us",
    checkedOn: null,
  },
];

const BY_NAME = new Map(COMPANIES.flatMap((c) => [c.name, ...c.alsoCalled].map((name) => [companyKey(name), c] as const)));

/** The company as it is on the list, if KalNahi knows it. */
export function contactFor(vendorName: string | null): CompanyContact | null {
  const typed = companyKey(vendorName);
  const plain = typed.replace(/( (?:pvt|private|ltd|limited|llp))+$/, "");
  return BY_NAME.get(typed) ?? BY_NAME.get(plain) ?? BY_NAME.get(plain.replace(/ india$/, "")) ?? null;
}

/** Where the message about this task goes, if KalNahi knows. */
export function recipientFor(task: { vendorName: string | null; category: string }): CompanyContact | null {
  // The list is about complaints. Nobody moves an appointment through a grievance officer.
  return task.category === "booking_followup" ? null : contactFor(task.vendorName);
}

/** For the demo and for a site without credits alike. */
export const CANT_SEARCH = "KalNahi can't search the web right now. Look for a contact on your bill, or on the company's own website.";

/** What a search is about. This is all that leaves KalNahi. */
export interface CompanyQuestion {
  company: string;
  purpose: "complaint" | "booking";
}

export type CompanySearch =
  | { status: "searching" }
  /** The day it was found, so that people know how old it is. */
  | { status: "found"; pages: string[]; checkedOn: string }
  | { status: "nothing"; checkedOn: string };

/** What KalNahi would have to look up for this task. Null when it knows already, or when there is no company. */
export function questionAbout(task: { vendorName: string | null; category: string }): CompanyQuestion | null {
  const company = redactSensitiveText((otherSideName(task.vendorName) ?? "").replace(/\s+/g, " ")).slice(0, 80);
  if (!companyKey(company) || recipientFor(task)) return null;
  return { company, purpose: task.category === "booking_followup" ? "booking" : "complaint" };
}

export interface NextStep {
  name: string;
  /** Why it's worth going there. */
  about: string;
  page: string;
  phone?: string;
  /** How many days the company gets first. */
  waitDays: number;
  /** The rule that gives them so long. Null when the wait is only KalNahi's advice. */
  rule: string | null;
  /** They only take it up after a written complaint. A call to the company doesn't count. */
  inWriting?: true;
}

/** All of it read on the pages of the bodies themselves on 27 December 2026. */
const HELPLINE = { name: "National Consumer Helpline", about: "It's free, and they pass your complaint on to the company.", page: "https://consumerhelpline.gov.in/public/", phone: "1915" };

const NEXT_STEPS: Record<Sector, NextStep> = {
  // No month is longer than 31 days, so nobody goes there too early.
  shop: { ...HELPLINE, waitDays: 31, rule: "Online shops and apps have a month to settle a complaint." },
  other: { ...HELPLINE, waitDays: 7, rule: null },
  bank: {
    name: "RBI Ombudsman",
    about: "It's free. They ask for proof that you wrote to the bank or wallet first, and you have 90 days to go there.",
    page: "https://cms.rbi.org.in/",
    waitDays: 30,
    rule: "A bank or a wallet has 30 days to answer.",
    inWriting: true,
  },
  insurer: {
    name: "Bima Bharosa",
    about: "It's the insurance regulator's own desk. It's free, and nobody there will ask you for a payment.",
    page: "https://bimabharosa.irdai.gov.in/",
    phone: "155255",
    waitDays: 15,
    rule: "An insurer has 15 days to settle a written complaint.",
    inWriting: true,
  },
  telecom: {
    name: "The company's appeal desk",
    about: "It's free, and you have 30 days to go there. The telecom regulator lists the desk for every company and state.",
    page: "https://www.trai.gov.in/consumer-info/cgr/appellate-authority",
    waitDays: 7,
    rule: "A phone or internet company has 3 days to repair a fault, 7 days for most other complaints, and 4 weeks for one about a bill.",
  },
  airline: { name: "AirSewa", about: "It's the aviation ministry's own desk for passengers.", page: "https://airsewa.gov.in/", waitDays: 7, rule: null },
  government: { name: "CPGRAMS", about: "It's the government's own site for complaints about its offices.", page: "https://pgportal.gov.in/", waitDays: 7, rule: null },
};

/** What a name says about the kind of company. The first match counts: "SBI Life Insurance" is no bank. */
const SECTOR_WORDS: ReadonlyArray<readonly [Sector, RegExp]> = [
  ["insurer", /\b(?:insurance|assurance|lic|lombard|(?:hdfc|sbi|max|kotak|aia|birla|pnb) life)\b/],
  ["bank", /(?<!\b(?:blood|eye|milk|food|power) )\bbank\b|\b(?:sbi|hdfc|icici|credit card|paytm)\b/],
  ["airline", /\b(?:airlines?|airways|spicejet|akasa air)\b/],
  ["telecom", /\b(?:broadband|telecom|fibernet|jio|airtel|vodafone|bsnl|mtnl)\b/],
  ["government", /\b(?:municipal|municipality|nagar nigam|panchayat|rto|passport|income tax|gst|epfo|uidai|ministry|government)\b/],
];

function sectorOf(vendorName: string, category: string): Sector | null {
  const known = contactFor(vendorName);
  if (known) return known.sector;
  const name = companyKey(vendorName);
  const named = SECTOR_WORDS.find(([, words]) => words.test(name))?.[0];
  if (named) return named;
  // A landlord or an office of one's own is no matter for a consumer helpline.
  return category === "refund_dispute" || category === "health_admin" ? "other" : null;
}

export interface Complaint {
  vendorName: string | null;
  category: string;
  amountInr: number | null;
}

/** Where to go when they don't answer. Null when KalNahi can't say, and for a booking, which is no complaint. */
export function nextStepFor({ vendorName, category, amountInr }: Complaint): NextStep | null {
  if (category === "booking_followup" || !vendorName || !companyKey(vendorName)) return null;
  const sector = sectorOf(vendorName, category);
  if (!sector) return null;
  const step = NEXT_STEPS[sector];
  if (sector !== "telecom") return step;
  // 105B files a dead line under refunds now and then. Only with an amount is it about a bill.
  const aboutABill = amountInr !== null && (category === "refund_dispute" || category === "notice_decoder");
  const known = contactFor(vendorName);
  return { ...step, waitDays: aboutABill ? 28 : step.waitDays, name: known ? `${whose(known.name)} appeal desk` : step.name };
}

/** Words that many companies share, so they don't tell one from another. */
const COMMON_WORDS = new Set(
  (
    "the and for dr pvt private ltd limited llp inc co company corporation corp group india indian national new city " +
    "hospital hospitals clinic clinics dental multispeciality multispecialty speciality specialty medical health healthcare care centre center " +
    "bank insurance assurance life general finance financial service services solutions technologies digital online store stores shop mart " +
    "electricity supply power water gas board telecom mobile broadband airlines airways hotel hotels restaurant travels school college express"
  ).split(" ")
);

/** Nobody's own site is called this. Sites that collect worried customers are. */
const BAIT = /customer|helpline|helpdesk|tollfree|complain|grievance|contact|support|refund|number/;

/** The company's own, but for other people. A privacy officer only deals with personal data. */
const NOT_FOR_CUSTOMERS = /(?:^|[/._-])(?:privacy|investors?|careers?|jobs?|press|media|news|newsroom|blog|sellers?|merchants?|partners?|vendors?|suppliers?)(?:$|[/._-])/i;

/** Under these, "company.co.in" is the name and not "co.in". */
const SHARED_ENDINGS = new Set(["co", "org", "net", "firm", "gen", "ind", "bank", "fin", "ac", "edu", "res"]);

/**
 * The parts of a host name that only its owner could choose. "tataplay.blogspot.com" gives "blogspot", because anybody can
 * have the part in front. A government address counts in full: nobody else gets one.
 */
function ownLabels(hostname: string): string[] {
  const labels = hostname.split(".");
  if (/\.(?:gov|nic)\.in$/.test(hostname)) return labels.slice(0, -2);
  const [name, ending] = labels.slice(-2);
  if (ending === "in" && name && SHARED_ENDINGS.has(name)) return labels.slice(-3, -2);
  return name ? [name] : [];
}

/** Does the owner's part of the address carry the company's name, its start, or its initials? */
function carriesName(label: string, company: string): boolean {
  const words = company
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .match(/[a-z0-9]+/g);
  if (!words) return false;
  const host = label.replace(/-/g, "");
  const whole = words.join("");
  if (whole.length > 5 ? host.includes(whole) : host === whole) return true;
  const initials = words.filter((w) => w !== "of" && w !== "and" && w !== "the").map((w) => w[0]).join("");
  if (initials.length > 2 && host.startsWith(initials)) return true;
  // A short word is easily found inside another: "ola" is in "motorola".
  return words.some((w) => !COMMON_WORDS.has(w) && (w.length > 3 ? host.includes(w) : w.length === 3 && host.startsWith(w)));
}

function isOwnPage(link: URL, company: string): boolean {
  if (link.protocol !== "https:" || link.port) return false;
  // "xn--" stands for letters that can look like others.
  if (link.hostname.includes("xn--")) return false;
  if (NOT_FOR_CUSTOMERS.test(link.hostname + link.pathname)) return false;
  const government = /\.(?:gov|nic)\.in$/.test(link.hostname);
  return ownLabels(link.hostname).some((label) => (government || !BAIT.test(label)) && carriesName(label, company));
}

const readLink = (address: string) => (URL.canParse(address) ? new URL(address) : null);
const sameLink = (link: URL) => `${link.hostname.replace(/^www\./, "")}${link.pathname.replace(/\/$/, "")}${link.search}`;

/**
 * The company's own pages among those that an agent picked, best first, two at most.
 *
 * The agent reads whatever the web holds, so its word isn't enough. A page counts only if it really was among the search
 * results, and if its site carries the company's name. A list of bad sites would never be complete.
 */
export function ownPages(company: string, picked: readonly string[], results: readonly string[]): string[] {
  const seen = new Map(results.map(readLink).filter((link) => link !== null).map((link) => [sameLink(link), link]));
  const own = picked.flatMap((address) => {
    const copy = readLink(address);
    const link = copy && seen.get(sameLink(copy));
    return link && isOwnPage(link, company) ? [link.href] : [];
  });
  return [...new Set(own)].slice(0, 2);
}
