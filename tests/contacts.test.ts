import { describe, expect, it } from "vitest";
import { COMPANIES, contactFor, nextStepFor, ownPages } from "@/domain/contacts";
import type { TaskCategory } from "@/domain/policyEngine";
import { APOLLO_RESULTS, INVENTED_CLINIC, INVENTED_CLINIC_RESULTS } from "./fixtures/searchResults";

/** Who a complaint goes to. A wrong address costs somebody their money or their data, so nothing here may be a guess. */

describe("Companies that KalNahi knows", () => {
  it("finds a company however its name was typed", () => {
    for (const typed of ["Swiggy", "SWIGGY", " swiggy ", "Swiggy Instamart", "स्विगी"]) expect(contactFor(typed)?.name, typed).toBe("Swiggy");
    for (const typed of ["IndiGo", "Indigo Airlines", "InterGlobe Aviation Ltd."]) expect(contactFor(typed)?.name, typed).toBe("IndiGo");
    for (const typed of ["Airtel", "Bharti Airtel", "Airtel Broadband"]) expect(contactFor(typed)?.name, typed).toBe("Airtel");
    for (const typed of ["Air India", "Air India Ltd"]) expect(contactFor(typed)?.name, typed).toBe("Air India");
  });

  it("doesn't take another company for one it knows", () => {
    for (const other of ["Apollo Tyres", "Apollo Pharmacy", "Apollo 24|7", "Apollo Clinic / Dr. Kulkarni", "Swiggy Restaurant Partner", "Airtel Payments Bank", "Air", "In"]) {
      expect(contactFor(other), other).toBeNull();
    }
  });

  it("knows the company of the sample bill", () => {
    expect(contactFor("Apollo Multispeciality Hospital")?.name).toBe("Apollo Hospitals");
  });

  it("has nothing to say without a name", () => {
    for (const none of [null, "", " / ", "…"]) expect(contactFor(none)).toBeNull();
  });

  it("gives Swiggy's address as Swiggy's own terms print it, not the one that complaint sites pass around", () => {
    const swiggy = contactFor("Swiggy")!;
    expect(swiggy.email).toBe("support@swiggy.in");
    expect(swiggy.page).toBe("https://www.swiggy.com/terms-and-conditions");
  });
});

describe("What the companies say about their own numbers", () => {
  it("has the number for complaints, and not the one that costs money", () => {
    expect(contactFor("Airtel")).toMatchObject({ phone: "198", page: "https://www.airtel.in/contact-us" });
    expect(contactFor("BESCOM")).toMatchObject({ phone: "1912", page: "https://ipgrs.karnataka.gov.in/" });
  });

  it("gives no number where the next desk wants to see a letter", () => {
    for (const company of COMPANIES.filter((c) => c.sector === "bank" || c.sector === "insurer")) {
      expect(company.phone, company.name).toBeUndefined();
      expect(company.how ?? "", company.name).not.toMatch(/\bcall\b/i);
    }
  });
});

describe("Every entry of the list", () => {
  const label = (host: string) => host.replace(/^www\./, "").split(".")[0]!;

  it("has a name of its own", () => {
    const names = COMPANIES.flatMap((c) => [c.name, ...c.alsoCalled]).map((n) => n.toLowerCase());
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });

  it.each(COMPANIES.map((c) => [c.name, c] as const))("%s: links to a safe page, and has no address that nobody has seen on it", (_name, company) => {
    expect(new URL(company.page).protocol).toBe("https:");
    if (company.email || company.phone || company.how) expect(company.checkedOn).toMatch(/^2026-\d\d-\d\d$/);
    // Its own site, by the same rule that the search has to pass, or a government's.
    if (!new URL(company.page).hostname.endsWith(".gov.in")) expect(ownPages(company.name, [company.page], [company.page])).toEqual([company.page]);
    // An address on somebody else's domain, or on a free one, would be a mistake.
    if (company.email) expect(new URL(company.page).hostname).toContain(label(company.email.split("@")[1]!));
  });
});

describe("What to do if they don't answer", () => {
  const next = (vendorName: string | null, category: TaskCategory, amountInr: number | null = null) => nextStepFor({ vendorName, category, amountInr });

  it.each([
    // The rule says a month. With 31 days, nobody is sent off too early.
    ["Swiggy", "refund_dispute", "National Consumer Helpline", 31],
    ["HDFC Bank", "refund_dispute", "RBI Ombudsman", 30],
    ["Kotak Mahindra Bank", "general", "RBI Ombudsman", 30],
    ["PhonePe", "refund_dispute", "RBI Ombudsman", 30],
    ["Star Health Insurance", "health_admin", "Bima Bharosa", 15],
    ["SBI Life Insurance", "general", "Bima Bharosa", 15],
  ] as const)("%s (%s): %s after %i days, because the rules give them that long", (company, category, name, days) => {
    const step = next(company, category)!;
    expect(step.name).toBe(name);
    expect(step.waitDays).toBe(days);
    expect(step.rule).toBeTruthy();
  });

  // "Airtel broadband 3 din se band hai" got the four weeks that they have for a bill. 105B files such a note under refunds now and then.
  it("doesn't let a dead line wait as long as a wrong bill", () => {
    const wrongBill = next("Airtel", "refund_dispute", 798)!;
    expect(wrongBill).toMatchObject({ name: "Airtel's appeal desk", waitDays: 28 });
    expect(wrongBill.rule).toBe("A phone or internet company has 3 days to repair a fault, 7 days for most other complaints, and 4 weeks for one about a bill.");
    expect(next("ACT Broadband", "notice_decoder", 1180)).toMatchObject({ name: "The company's appeal desk", waitDays: 28 });
    for (const [category, amount] of [["general", null], ["refund_dispute", null], ["general", 999]] as const) {
      expect(next("Airtel", category, amount), `${category} ${amount}`).toEqual({ ...wrongBill, waitDays: 7 });
    }
  });

  it.each([
    ["IndiGo", "refund_dispute", "AirSewa"],
    ["Akasa Airlines", "general", "AirSewa"],
    ["Apollo Hospitals", "health_admin", "National Consumer Helpline"],
    ["Zyntavora Dental Clinic", "health_admin", "National Consumer Helpline"],
    ["Tata Play", "refund_dispute", "National Consumer Helpline"],
    ["Bengaluru Municipal Corporation", "notice_decoder", "CPGRAMS"],
    ["Income Tax Department", "notice_decoder", "CPGRAMS"],
  ] as const)("%s (%s): %s, and it doesn't claim a rule about the wait", (company, category, name) => {
    const step = next(company, category)!;
    expect(step.name).toBe(name);
    expect(step.waitDays).toBe(7);
    expect(step.rule).toBeNull();
  });

  it("doesn't send anybody to a helpline over a booking", () => {
    expect(next("Apollo Clinic / Dr. Kulkarni", "booking_followup")).toBeNull();
    expect(next("IndiGo", "booking_followup")).toBeNull();
  });

  it("stays quiet when it can't tell what kind of company it is", () => {
    expect(next("Ramesh Kumar", "general")).toBeNull();
    expect(next("Green Park Society", "notice_decoder")).toBeNull();
    expect(next(null, "refund_dispute")).toBeNull();
  });

  it("isn't fooled by a bank that holds no money", () => {
    expect(next("Red Cross Blood Bank", "health_admin")?.name).toBe("National Consumer Helpline");
    expect(next("Mi Power Bank", "refund_dispute")?.name).toBe("National Consumer Helpline");
  });
});

describe("Links from a web search", () => {
  const only = (company: string, url: string) => ownPages(company, [url], [url]);

  it("keeps the company's own pages, and no site that only writes about them", () => {
    expect(ownPages("Apollo Hospitals", APOLLO_RESULTS, APOLLO_RESULTS)).toEqual([
      "https://www.apollohospitalsbangalore.com/index.php/contact-us.html",
      "https://www.apollohospitals.com/contact-us",
    ]);
  });

  it("finds nothing for a company that isn't there, although other names look like it", () => {
    expect(ownPages(INVENTED_CLINIC, INVENTED_CLINIC_RESULTS, INVENTED_CLINIC_RESULTS)).toEqual([]);
  });

  it("never opens an address that wasn't among the results", () => {
    expect(ownPages("Tata Play", ["https://www.tataplay.com/refund-now"], ["https://www.tataplay.com/contact-us"])).toEqual([]);
  });

  it("takes the address from the results, not from the agent's copy", () => {
    expect(ownPages("Tata Play", ["HTTPS://TataPlay.com/contact-us/"], ["https://www.tataplay.com/contact-us"])).toEqual(["https://www.tataplay.com/contact-us"]);
  });

  it("recognises a company by the start of its name, its initials or its short form", () => {
    for (const [company, url] of [
      ["Tata Play", "https://www.tataplay.com/contact-us"],
      ["Make My Trip", "https://www.makemytrip.com/support/"],
      ["Café Coffee Day", "https://www.cafecoffeeday.com/contact"],
      ["Dr. Lal PathLabs", "https://www.lalpathlabs.com/contact-us"],
      ["McDonald's India", "https://mcdonalds.co.in/feedback"],
      ["State Bank of India", "https://sbi.bank.in/web/customer-care"],
      ["Life Insurance Corporation of India", "https://licindia.in/grievances"],
      ["Indian Bank", "https://www.indianbank.in/departments/grievance"],
      ["LG", "https://www.lg.com/in/support/"],
      ["Ola", "https://help.olacabs.com/support"],
      ["BESCOM", "https://bescom.karnataka.gov.in/english"],
    ] as const) {
      expect(only(company, url), company).toEqual([url]);
    }
  });

  it.each([
    ["no encryption", "http://www.tataplay.com/contact-us"],
    ["a script instead of a page", "javascript:alert('tataplay')"],
    ["a name and password in front", "https://tataplay.com@evil.example/contact"],
    ["a bare number", "https://103.21.58.10/tataplay"],
    ["a different port", "https://www.tataplay.com:8443/contact"],
    ["letters that only look Latin", "https://www.tаtaplay.com/contact"],
    ["a free page with the company's name in front", "https://tataplay.blogspot.com/2026/contact"],
    ["a free app address", "https://tataplay-refund.vercel.app/"],
    ["the company's name in front of somebody else's domain", "https://www.tataplay.com.contact-form.in/"],
    ["a false government address", "https://tataplay.gov.in.evil.com/"],
    ["the company's name only in the path", "https://www.consumercomplaints.in/tataplay"],
    ["a made-up customer care site", "https://tataplaycustomercare.in/"],
    ["a made-up helpline", "https://www.tataplay-helpline-number.com/"],
    ["a made-up refund desk", "https://tataplay-refund.in/"],
    ["a made-up support desk", "https://tataplaysupport.co.in/"],
  ])("refuses %s", (_why, url) => {
    expect(only("Tata Play", url)).toEqual([]);
  });

  it("doesn't match on a word that any company could have", () => {
    for (const [company, url] of [
      ["City Hospital", "https://www.fortishospital.com/contact"],
      ["Sunrise Dental Clinic", "https://www.clovedental.in/contact"],
      ["Kotak Mahindra Bank", "https://www.axisbank.com/support"],
      ["Ola", "https://www.motorola.in/support"],
      ["ACT", "https://www.practo.com/contact"],
    ] as const) {
      expect(only(company, url), company).toEqual([]);
    }
  });

  // The agent picked Tata Play's privacy policy once. The officer named there only deals with personal data.
  it("leaves out pages of the company that aren't for its customers", () => {
    const site = "https://www.tataplay.com";
    const picked = [`${site}/dth/privacy-policy`, `${site}/dth/help`];
    expect(ownPages("Tata Play", picked, picked)).toEqual([`${site}/dth/help`]);
    for (const other of [`${site}/investor-relations/queries`, `${site}/careers`, "https://careers.tataplay.com/", "https://seller.tataplay.com/help", `${site}/newsroom/contact`, `${site}/Privacy_Policy.pdf`]) {
      expect(only("Tata Play", other), other).toEqual([]);
    }
    // These only sound like it.
    for (const fine of [`${site}/newspapers-refund`, `${site}/partnership-complaint-form`]) expect(only("Tata Play", fine), fine).toEqual([fine]);
  });

  it("copes with whatever an agent sends", () => {
    for (const odd of ["", "not a link", "//tataplay.com", "https://", "https://.."]) expect(only("Tata Play", odd)).toEqual([]);
    expect(only("", "https://www.tataplay.com/")).toEqual([]);
    expect(only("स्विगी", "https://www.swiggy.com/")).toEqual([]);
  });
});
