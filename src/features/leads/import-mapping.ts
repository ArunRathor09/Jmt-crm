import { normalizeCsvHeader } from "./csv";

export const leadImportColumnValues = [
  "custom",
  "name",
  "phone",
  "alternatePhone",
  "email",
  "company",
  "city",
  "state",
  "country",
  "description",
  "category",
  "status",
  "priority",
  "source",
  "package",
  "budget",
  "nextFollowUpAt",
] as const;

export type LeadImportColumn = (typeof leadImportColumnValues)[number];
export type LeadImportTarget = Exclude<LeadImportColumn, "custom">;

export const leadImportColumns: { value: LeadImportColumn; label: string }[] = [
  { value: "custom", label: "Keep as custom detail" },
  { value: "name", label: "Lead name" },
  { value: "phone", label: "Phone number" },
  { value: "alternatePhone", label: "Alternate / WhatsApp number" },
  { value: "email", label: "Email" },
  { value: "company", label: "Company" },
  { value: "city", label: "City" },
  { value: "state", label: "State" },
  { value: "country", label: "Country" },
  { value: "description", label: "Description" },
  { value: "category", label: "Lead category" },
  { value: "status", label: "Lead status" },
  { value: "priority", label: "Priority / Hot-Cold" },
  { value: "source", label: "Lead source" },
  { value: "package", label: "Package" },
  { value: "budget", label: "Budget / Price" },
  { value: "nextFollowUpAt", label: "Next follow-up" },
];

const headerAliases: Record<string, LeadImportTarget> = {
  name: "name",
  fullname: "name",
  leadname: "name",
  customername: "name",
  phone: "phone",
  phonenumber: "phone",
  mobilenumber: "phone",
  mobile: "phone",
  contactnumber: "phone",
  whatsappnumber: "phone",
  alternatephone: "alternatePhone",
  secondaryphone: "alternatePhone",
  whatsapp: "alternatePhone",
  email: "email",
  emailaddress: "email",
  company: "company",
  companyname: "company",
  city: "city",
  state: "state",
  province: "state",
  country: "country",
  description: "description",
  remark: "description",
  comments: "description",
  category: "category",
  leadcategory: "category",
  leadstatus: "status",
  status: "status",
  stage: "status",
  disposition: "status",
  priority: "priority",
  leadpriority: "priority",
  temperature: "priority",
  leadtemperature: "priority",
  hotcold: "priority",
  hotcoldstatus: "priority",
  leadtype: "priority",
  cold: "priority",
  hot: "priority",
  source: "source",
  leadsource: "source",
  campaignsource: "source",
  package: "package",
  packagename: "package",
  budget: "budget",
  price: "budget",
  amount: "budget",
  estimatedbudget: "budget",
  nextfollowup: "nextFollowUpAt",
  nextfollowupat: "nextFollowUpAt",
  followupdate: "nextFollowUpAt",
};

export function autoMapLeadImportColumn(header: string): LeadImportColumn {
  const normalized = normalizeCsvHeader(header);
  return Object.hasOwn(headerAliases, normalized)
    ? headerAliases[normalized]
    : "custom";
}

export function autoMapLeadImportColumns(
  headers: string[],
  sampleRows: string[][] = [],
): LeadImportColumn[] {
  const hasPhoneColumn = headers.some((header) =>
    ["phone", "phonenumber", "mobilenumber", "mobile", "contactnumber"].includes(
      normalizeCsvHeader(header),
    ),
  );
  const priorityValues = new Set([
    "COLD",
    "HOT",
    "WARM",
    "NORMAL",
    "LOW",
    "MEDIUM",
    "HIGH",
    "VERYHOT",
  ]);
  return headers.map((header, index) => {
    if (hasPhoneColumn && normalizeCsvHeader(header) === "whatsappnumber") {
      return "alternatePhone";
    }
    const mappedColumn = autoMapLeadImportColumn(header);
    const values = sampleRows
      .map((row) => normalizeCsvHeader(row[index] ?? "").toUpperCase())
      .filter(Boolean);
    if (
      (mappedColumn === "status" || mappedColumn === "category") &&
      values.some((value) => value === "COLD" || value === "HOT") &&
      values.every((value) => priorityValues.has(value))
    ) {
      return "priority";
    }
    return mappedColumn;
  });
}
