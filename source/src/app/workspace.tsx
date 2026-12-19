"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import dynamic from "next/dynamic";
import { isMapPoint, isTerritory, type MapPoint, type Territory } from "./territory-data";
import Billing from "./billing";
import AccountSettings from "./account-settings";

const TerritoryHunter = dynamic(() => import("./territory-hunter"), {
  ssr: false,
  loading: () => <p>Loading the territory map...</p>,
});

type Status = "New" | "Contacted" | "Qualified";
type Tone = "Warm introduction" | "Company insight" | "Quick question";
type View = "Prospects" | "Find businesses" | "Outreach" | "Territory Hunter" | "Billing";
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};
const deploymentBasePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

type Prospect = {
  id: string;
  name: string;
  role: string;
  company: string;
  industry: string;
  email: string;
  website: string;
  location: string;
  employees: string;
  score: number;
  source: string;
  signal: string;
  about: string;
  initials: string;
  color: string;
  status: Status;
  draft: string;
  sourceId: string;
  point?: MapPoint;
};

type ProspectInput = Pick<
  Prospect,
  | "name"
  | "role"
  | "company"
  | "industry"
  | "email"
  | "website"
  | "location"
  | "employees"
  | "source"
  | "signal"
  | "about"
> & { score: number };

const avatarColors: Prospect["color"][] = [
  "lilac",
  "blue",
  "peach",
  "mint",
  "rose",
  "sand",
  "sky",
  "yellow",
];

const initialProspects: Prospect[] = [
  {
    id: "olivia-chen",
    name: "Olivia Chen",
    role: "Founder & CEO",
    company: "Northstar Studio",
    industry: "Design & creative",
    email: "olivia@northstar.studio",
    website: "",
    location: "San Francisco, CA",
    employees: "11–50 employees",
    score: 96,
    source: "Website visit",
    signal: "Recently posted about expanding her brand strategy team.",
    about:
      "Independent brand and product design studio helping early-stage teams build memorable digital experiences.",
    initials: "OC",
    color: "lilac",
    status: "New",
    draft: "",
    sourceId: "",
  },
  {
    id: "marcus-reed",
    name: "Marcus Reed",
    role: "Head of Operations",
    company: "Fieldnote",
    industry: "Software",
    email: "marcus@fieldnote.io",
    website: "",
    location: "Austin, TX",
    employees: "51–200 employees",
    score: 91,
    source: "Product signup",
    signal: "Downloaded the operations playbook this week.",
    about:
      "Fieldnote builds lightweight project management tools for distributed teams and growing agencies.",
    initials: "MR",
    color: "blue",
    status: "New",
    draft: "",
    sourceId: "",
  },
  {
    id: "priya-patel",
    name: "Priya Patel",
    role: "Marketing Director",
    company: "Goodkind Foods",
    industry: "Food & beverage",
    email: "priya@goodkindfoods.com",
    website: "",
    location: "Brooklyn, NY",
    employees: "11–50 employees",
    score: 88,
    source: "LinkedIn",
    signal: "Goodkind is opening two new retail locations this quarter.",
    about:
      "A fast-growing plant-based snack company building a nationwide community around better-for-you food.",
    initials: "PP",
    color: "peach",
    status: "Contacted",
    draft: "",
    sourceId: "",
  },
  {
    id: "james-walker",
    name: "James Walker",
    role: "Co-founder",
    company: "Common Ground",
    industry: "Professional services",
    email: "james@commonground.co",
    website: "",
    location: "Denver, CO",
    employees: "2–10 employees",
    score: 84,
    source: "Referral",
    signal: "Referred by Taylor Morgan at Brightside Collective.",
    about:
      "A people-first strategy consultancy helping mission-led organizations turn big ideas into practical plans.",
    initials: "JW",
    color: "mint",
    status: "Qualified",
    draft: "",
    sourceId: "",
  },
  {
    id: "sofia-garcia",
    name: "Sofia Garcia",
    role: "Owner",
    company: "Sundays Pilates",
    industry: "Health & wellness",
    email: "sofia@sundayspilates.com",
    website: "",
    location: "Los Angeles, CA",
    employees: "11–50 employees",
    score: 79,
    source: "Instagram",
    signal: "Engaged with your customer retention guide.",
    about:
      "A neighborhood pilates studio making thoughtful movement more accessible through small-group classes.",
    initials: "SG",
    color: "rose",
    status: "New",
    draft: "",
    sourceId: "",
  },
  {
    id: "ethan-brooks",
    name: "Ethan Brooks",
    role: "VP of Growth",
    company: "Parcel & Pine",
    industry: "E-commerce",
    email: "ethan@parcelandpine.com",
    website: "",
    location: "Portland, OR",
    employees: "51–200 employees",
    score: 76,
    source: "Newsletter",
    signal: "Joined the newsletter after your recent ecommerce webinar.",
    about:
      "A direct-to-consumer home goods brand focused on durable materials and considered design.",
    initials: "EB",
    color: "sand",
    status: "Contacted",
    draft: "",
    sourceId: "",
  },
  {
    id: "nia-johnson",
    name: "Nia Johnson",
    role: "Managing Partner",
    company: "Juniper Legal",
    industry: "Professional services",
    email: "nia@juniperlegal.com",
    website: "",
    location: "Chicago, IL",
    employees: "11–50 employees",
    score: 72,
    source: "Conference",
    signal: "Met your team at the Small Business Summit.",
    about:
      "A modern business law firm helping founders navigate the legal side of building a company.",
    initials: "NJ",
    color: "sky",
    status: "New",
    draft: "",
    sourceId: "",
  },
  {
    id: "leo-martin",
    name: "Leo Martin",
    role: "Founder",
    company: "Sunday Supply",
    industry: "Retail",
    email: "leo@sundaysupply.co",
    website: "",
    location: "Nashville, TN",
    employees: "2–10 employees",
    score: 68,
    source: "Website visit",
    signal: "Visited the pricing page twice in the last seven days.",
    about:
      "A curated online shop for everyday objects made by independent makers across the US.",
    initials: "LM",
    color: "yellow",
    status: "New",
    draft: "",
    sourceId: "",
  },
];

const tones: Tone[] = [
  "Warm introduction",
  "Company insight",
  "Quick question",
];
const filters = ["All prospects", "New", "Contacted", "Qualified"] as const;
const storageKey = "leadhunter-prospects-v1";
const businessCategories = [
  "Any business",
  "Restaurants & cafes",
  "Retail stores",
  "Professional services",
  "Healthcare",
  "Hotels & lodging",
  "Education",
  "Home services",
] as const;
type BusinessCategory = (typeof businessCategories)[number];
const businessCountOptions = [5, 10, 15, 20, 25, 30] as const;
const localBusinessSearchAvailable = false;
type BusinessCountOption = (typeof businessCountOptions)[number];
type BusinessProfile = {
  personalName: string;
  businessName: string;
  description: string;
  coverage: "local" | "nationwide";
  country: string;
  origin: string;
  distance: BusinessCountOption;
  unit: "miles" | "kilometers";
  resultLimit: BusinessCountOption;
};
type BusinessResult = {
  id: string;
  name: string;
  category: string;
  location: string;
  website: string;
  point: MapPoint | null;
};
const maximumSearchRadiusKm = 5000;
function isBusinessCountOption(value: unknown): value is BusinessCountOption {
  return typeof value === "number" && businessCountOptions.some((option) => option === value);
}

function publicWebsite(value: string | undefined) {
  if (!value) return "";
  try {
    const url = new URL(value.startsWith("http") ? value : `https://${value}`);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}


const iconPaths = {
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  chevron: <path d="m7 10 5 5 5-5" />,
  arrow: <><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></>,
  sparkles: <><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z" /><path d="m19 14 1.2 2.8L23 18l-2.8 1.2L19 22l-1.2-2.8L15 18l2.8-1.2L19 14Z" /></>,
  close: <><path d="m18 6-12 12" /><path d="m6 6 12 12" /></>,
  copy: <><rect x="8" y="8" width="13" height="13" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></>,
  check: <path d="m5 12 4 4L19 6" />,
  pin: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
  briefcase: <><rect x="3" y="7" width="18" height="14" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v2h4v-2" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  external: <><path d="M14 3h7v7M10 14 21 3" /><path d="M19 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h6" /></>,
  filter: <><path d="M4 7h16M7 12h10m-7 5h4" /><circle cx="8" cy="7" r="1.5" /><circle cx="14" cy="12" r="1.5" /></>,
  dots: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  download: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5M12 15V3" /></>,
  plus: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
  trash: <><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6" /><path d="M10 11v5m4-5v5" /></>,
} as const;

type IconName = keyof typeof iconPaths;

function Icon({
  name,
  size = 18,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {iconPaths[name]}
    </svg>
  );
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || "there";
}

function createDraft(prospect: Prospect, tone: Tone, businessProfile: BusinessProfile) {
  const first = prospect.role === "Business listing" ? "there" : firstName(prospect.name);
  const businessIntroduction =
    `I'm reaching out from ${businessProfile.businessName}. ${businessProfile.description.replace(/[.!?]+$/, "")}.`;
  if (tone === "Company insight") {
    return `Hi ${first},\n\nI noticed this recent signal: ${prospect.signal}\n\n${businessIntroduction}\n\nIt sounds like a busy moment for ${prospect.company}. I have a couple of ideas that could be useful as you plan the next stage.\n\nWould you be open to a quick conversation next week?\n\nBest,\nAlex`;
  }
  if (tone === "Quick question") {
    return `Hi ${first},\n\n${businessIntroduction}\n\nQuick question — how is ${prospect.company} thinking about growing its customer pipeline this quarter?\n\nWorth a 15-minute chat to see if it could be useful?\n\nBest,\nAlex`;
  }
  return `Hi ${first},\n\nI came across ${prospect.company} and loved what you're building. ${prospect.signal}\n\n${businessIntroduction}\n\nWould you be up for a quick chat next week? I'd love to hear what you're focused on and share a few ideas.\n\nBest,\nAlex`;
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase();
}

function isStatus(value: unknown): value is Status {
  return value === "New" || value === "Contacted" || value === "Qualified";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function normalizeBusinessProfile(value: unknown): BusinessProfile | null {
  if (
    !isRecord(value) ||
    (value.personalName !== undefined && typeof value.personalName !== "string") ||
    typeof value.businessName !== "string" ||
    typeof value.description !== "string" ||
    (value.coverage !== "local" && value.coverage !== "nationwide") ||
    typeof value.country !== "string" ||
    typeof value.origin !== "string" ||
    (value.unit !== "miles" && value.unit !== "kilometers")
  ) {
    return null;
  }
  const rawDistance = value.distance;
  if (typeof rawDistance !== "number") return null;
  const businessName = value.businessName.trim();
  const description = value.description.trim();
  const country = value.country.trim();
  const origin = value.origin.trim();
  const maxDistance = value.unit === "miles" ? 3106 : maximumSearchRadiusKm;
  if (
    !businessName ||
    !description ||
    !country ||
    (value.coverage === "local" && !origin) ||
    !Number.isFinite(rawDistance) ||
    rawDistance <= 0 ||
    rawDistance > maxDistance
  ) {
    return null;
  }
  const distance = businessCountOptions.reduce<BusinessCountOption>(
    (nearest, option) =>
      Math.abs(option - rawDistance) < Math.abs(nearest - rawDistance) ? option : nearest,
    businessCountOptions[0],
  );
  return {
    personalName: typeof value.personalName === "string" ? value.personalName.trim() : "",
    businessName,
    description,
    coverage: value.coverage,
    country,
    origin,
    distance,
    unit: value.unit,
    resultLimit: isBusinessCountOption(value.resultLimit) ? value.resultLimit : 30,
  };
}

function normalizeProspect(value: unknown): Prospect | null {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.role !== "string" ||
    typeof value.company !== "string" ||
    typeof value.industry !== "string" ||
    typeof value.email !== "string" ||
    typeof value.location !== "string" ||
    typeof value.employees !== "string" ||
    typeof value.source !== "string" ||
    typeof value.signal !== "string" ||
    typeof value.about !== "string" ||
    typeof value.score !== "number" ||
    value.score < 0 ||
    value.score > 100 ||
    typeof value.initials !== "string" ||
    typeof value.color !== "string" ||
    !avatarColors.includes(value.color as Prospect["color"]) ||
    !isStatus(value.status) ||
    typeof value.draft !== "string"
    || (value.point !== undefined && !isMapPoint(value.point))
  ) {
    return null;
  }
  return {
    id: value.id,
    name: value.name,
    role: value.role,
    company: value.company,
    industry: value.industry,
    email: value.email,
    website: typeof value.website === "string" ? value.website : "",
    location: value.location,
    employees: value.employees,
    source: value.source,
    signal: value.signal,
    about: value.about,
    score: value.score,
    initials: value.initials,
    color: value.color as Prospect["color"],
    status: value.status,
    draft: value.draft,
    sourceId: typeof value.sourceId === "string" ? value.sourceId : "",
    ...(isMapPoint(value.point) ? { point: value.point } : {}),
  };
}

type WorkspaceData = {
  prospects: Prospect[];
  deletedSampleIds: string[];
  businessProfile: BusinessProfile | null;
  territories: Territory[];
};

function readWorkspace(value: unknown): WorkspaceData {
  if (!isRecord(value) || !Array.isArray(value.prospects)) {
    throw new Error("The workspace data has an unexpected format.");
  }
  const removedIds = value.deletedSampleIds === undefined ? [] : value.deletedSampleIds;
  if (!Array.isArray(removedIds) || !removedIds.every((id) => typeof id === "string")) {
    throw new Error("The workspace contains invalid deleted-prospect data.");
  }
  const profile = value.businessProfile == null ? null : normalizeBusinessProfile(value.businessProfile);
  if (value.businessProfile != null && !profile) throw new Error("The workspace contains an invalid business profile.");
  const territories = value.territories === undefined ? [] : value.territories;
  if (!Array.isArray(territories) || !territories.every(isTerritory) ||
    new Set(territories.map((territory) => territory.id)).size !== territories.length) {
    throw new Error("The workspace contains invalid territory data.");
  }
  const saved = new Map<string, Prospect>();
  const legacy = new Map<string, Pick<Prospect, "status" | "draft">>();
  for (const item of value.prospects) {
    const prospect = normalizeProspect(item);
    if (prospect) {
      if (saved.has(prospect.id) || legacy.has(prospect.id)) throw new Error("The workspace contains duplicate prospect IDs.");
      saved.set(prospect.id, prospect);
    } else if (isRecord(item) && item.point === undefined && typeof item.id === "string" && isStatus(item.status) && typeof item.draft === "string" && initialProspects.some((sample) => sample.id === item.id)) {
      if (saved.has(item.id) || legacy.has(item.id)) throw new Error("The workspace contains duplicate prospect IDs.");
      legacy.set(item.id, { status: item.status, draft: item.draft });
    } else {
      throw new Error("The workspace contains a prospect that cannot be imported safely.");
    }
  }
  const samples = initialProspects
    .filter((prospect) => !removedIds.includes(prospect.id))
    .map((prospect) => saved.get(prospect.id) ?? (legacy.has(prospect.id) ? { ...prospect, ...legacy.get(prospect.id)! } : prospect));
  const sampleIds = new Set(initialProspects.map((prospect) => prospect.id));
  return {
    prospects: [...samples, ...[...saved.values()].filter((prospect) => !sampleIds.has(prospect.id))],
    deletedSampleIds: removedIds,
    businessProfile: profile,
    territories,
  };
}

function prospectInput(prospect: Prospect): ProspectInput {
  return {
    name: prospect.name,
    role: prospect.role,
    company: prospect.company,
    industry: prospect.industry,
    email: prospect.email,
    website: prospect.website,
    location: prospect.location,
    employees: prospect.employees,
    source: prospect.source,
    signal: prospect.signal,
    about: prospect.about,
    score: prospect.score,
  };
}

function createProspect(input: ProspectInput, id: string, status: Status = "New", draft = "", sourceId = ""): Prospect {
  const name = input.name.trim();
  return {
    ...input,
    name,
    id,
    initials: initials(name),
    color: avatarColors[(name.charCodeAt(0) || 0) % avatarColors.length],
    status,
    draft,
    sourceId,
  };
}

function ProspectAvatar({
  prospect,
  large = false,
}: {
  prospect: Prospect;
  large?: boolean;
}) {
  return (
    <span className={`avatar ${prospect.color}${large ? " avatar-large" : ""}`}>
      {prospect.initials}
    </span>
  );
}

export default function Workspace({ client, userId, email, onSignOut, initialView = "Prospects" }: { client: SupabaseClient; userId: string; email: string; onSignOut: () => Promise<void>; initialView?: "Prospects" | "Billing" }) {
  const [leads, setLeads] = useState(initialProspects);
  const [deletedSampleIds, setDeletedSampleIds] = useState<string[]>([]);
  const [businessProfile, setBusinessProfile] = useState<BusinessProfile | null>(null);
  const [territories, setTerritories] = useState<Territory[]>([]);
  const [territoryDraft, setTerritoryDraft] = useState(false);
  const [storageReady, setStorageReady] = useState(false);
  const [businessProfileEditorOpen, setBusinessProfileEditorOpen] = useState(false);
  const [accountSettingsOpen, setAccountSettingsOpen] = useState(false);
  const [activeView, setActiveView] = useState<View>(initialView);
  const [activeFilter, setActiveFilter] = useState<(typeof filters)[number]>("All prospects");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(initialProspects[0].id);
  const [tone, setTone] = useState<Tone>("Warm introduction");
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [prospectFormOpen, setProspectFormOpen] = useState(false);
  const [editingProspectId, setEditingProspectId] = useState<string | null>(null);
  const [businessCategory, setBusinessCategory] = useState<BusinessCategory>("Any business");
  const [businessResults, setBusinessResults] = useState<BusinessResult[]>([]);
  const [businessSearchLoading, setBusinessSearchLoading] = useState(false);
  const [businessSearchError, setBusinessSearchError] = useState("");
  const [searchUsage, setSearchUsage] = useState("");
  const [businessSearchComplete, setBusinessSearchComplete] = useState(false);
  const [searchedPlace, setSearchedPlace] = useState("");
  const businessSearchSequence = useRef(0);
  const businessSearchAbort = useRef<AbortController | null>(null);
  const version = useRef(0);
  const savedSnapshot = useRef("");
  const latestSnapshot = useRef("");
  const saving = useRef(false);
  const blocked = useRef(false);
  const mounted = useRef(false);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
  const [savedValue, setSavedValue] = useState("");
  const [saveError, setSaveError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [legacyData, setLegacyData] = useState<string | null>(null);
  const [recoveryData, setRecoveryData] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const recoveryKey = `leadhunter-unsaved-v1:${userId}`;

  const syncWorkspace = useCallback(async () => {
    if (saving.current || blocked.current) return;
    saving.current = true;
    while (latestSnapshot.current !== savedSnapshot.current && mounted.current) {
      const snapshot = latestSnapshot.current;
      setSaveState("saving");
      try {
        const { data, error } = await client.rpc("save_workspace", {
          p_data: JSON.parse(snapshot),
          p_expected_version: version.current,
        });
        if (error) throw error;
        if (typeof data !== "number" || !Number.isSafeInteger(data)) throw new Error("The database returned an invalid workspace version.");
        version.current = data;
        savedSnapshot.current = snapshot;
        if (mounted.current) setSavedValue(snapshot);
        if (latestSnapshot.current === snapshot) {
          try {
            if (window.sessionStorage.getItem(recoveryKey) === snapshot) window.sessionStorage.removeItem(recoveryKey);
          } catch {
            if (mounted.current) setNotice("Cloud save succeeded, but the temporary browser recovery copy could not be removed.");
          }
        }
      } catch (error) {
        blocked.current = true;
        if (mounted.current) {
          const detail = error instanceof Error ? error.message : isRecord(error) && typeof error.message === "string" ? error.message : "The database could not save your changes.";
          setSaveError(detail.includes("WORKSPACE_CONFLICT")
            ? "This workspace changed in another tab or device. Download a backup before reloading; your unsaved changes cannot be merged automatically."
            : `${detail} Your changes are not saved. Retry or download a backup.`);
          setSaveState("error");
        }
        break;
      }
    }
    saving.current = false;
    if (mounted.current && !blocked.current && latestSnapshot.current === savedSnapshot.current) setSaveState("saved");
  }, [client, recoveryKey]);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;

    let active = true;
    const handleInstallAvailable = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const handleInstalled = () => setInstallPrompt(null);

    window.addEventListener("beforeinstallprompt", handleInstallAvailable);
    window.addEventListener("appinstalled", handleInstalled);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register(`${deploymentBasePath}/sw.js`, {
        scope: `${deploymentBasePath}/`,
      }).catch(() => {
        if (active) {
          setNotice("Offline support could not start. LeadHunter is still available online.");
        }
      });
    }

    return () => {
      active = false;
      window.removeEventListener("beforeinstallprompt", handleInstallAvailable);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  useEffect(() => {
    let active = true;
    mounted.current = true;
    async function loadWorkspace() {
      try {
        const { data, error } = await client.from("workspaces").select("data, version").maybeSingle();
        if (error) throw error;
        const workspace = data ? readWorkspace(data.data) : {
          prospects: initialProspects, deletedSampleIds: [], businessProfile: null, territories: [],
        };
        if (data && (!Number.isSafeInteger(data.version) || data.version < 1)) throw new Error("The database returned an invalid workspace version.");
        if (!active) return;
        version.current = data?.version ?? 0;
        savedSnapshot.current = JSON.stringify(workspace);
        latestSnapshot.current = savedSnapshot.current;
        setSavedValue(savedSnapshot.current);
        setLeads(workspace.prospects);
        setDeletedSampleIds(workspace.deletedSampleIds);
        setBusinessProfile(workspace.businessProfile);
        setTerritories(workspace.territories);
        try {
          setLegacyData(window.localStorage.getItem(storageKey));
          const recovery = window.sessionStorage.getItem(recoveryKey);
          if (recovery === savedSnapshot.current) window.sessionStorage.removeItem(recoveryKey);
          else if (recovery) setRecoveryData(recovery);
        } catch {
          setNotice("Browser storage is unavailable, so old local data cannot be imported on this device.");
        }
        setStorageReady(true);
      } catch (error) {
        if (!active) return;
        const detail = error instanceof Error ? error.message : isRecord(error) && typeof error.message === "string" ? error.message : "Could not load the workspace.";
        setLoadError(`${detail} Check your connection and Supabase migration, then reload. Existing browser data has not been changed.`);
      }
    }
    void loadWorkspace();
    return () => { active = false; mounted.current = false; };
  }, [client, recoveryKey]);

  useEffect(() => {
    if (!storageReady || recoveryData) return;
    latestSnapshot.current = JSON.stringify({ prospects: leads, deletedSampleIds, businessProfile, territories });
    if (latestSnapshot.current === savedSnapshot.current) return;
    try {
      window.sessionStorage.setItem(recoveryKey, latestSnapshot.current);
    } catch {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setNotice("A temporary recovery copy could not be stored in this tab. If saving fails, download a backup before leaving.");
    }
    const timer = window.setTimeout(() => { void syncWorkspace(); }, 600);
    return () => window.clearTimeout(timer);
  }, [businessProfile, deletedSampleIds, leads, territories, recoveryData, recoveryKey, storageReady, syncWorkspace]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (territoryDraft || latestSnapshot.current !== savedSnapshot.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [territoryDraft]);

  useEffect(() => () => businessSearchAbort.current?.abort(), []);

  const visibleLeads = useMemo(() => {
    const search = query.trim().toLowerCase();
    return leads.filter((lead) => {
      const matchesFilter = activeFilter === "All prospects" || lead.status === activeFilter;
      const matchesSearch = !search || [
        lead.name,
        lead.company,
        lead.role,
        lead.industry,
        lead.email,
        lead.website,
        lead.location,
      ].some((value) => value.toLowerCase().includes(search));
      return matchesFilter && matchesSearch;
    });
  }, [activeFilter, leads, query]);
  const selectedLead = visibleLeads.find((lead) => lead.id === selectedId) ?? visibleLeads[0];
  const highFitCount = leads.filter((lead) => lead.score >= 85).length;
  const contactedCount = leads.filter((lead) => lead.status !== "New").length;
  const draftCount = leads.filter((lead) => lead.draft.trim()).length;
  const savedBusinessIds = useMemo(
    () => new Set(leads.map((lead) => lead.sourceId).filter(Boolean)),
    [leads],
  );
  const hasUnsavedChanges = storageReady && (
    JSON.stringify({ prospects: leads, deletedSampleIds, businessProfile, territories }) !== savedValue ||
    saveState !== "saved"
  );

  function importBrowserData(raw: string, recovery: boolean) {
    if (hasUnsavedChanges) return;
    if (!window.confirm(`Import ${recovery ? "the unsaved recovery copy" : "data from this browser"} into ${email}? Only import data you own. Existing cloud prospects and profile will be kept. Download a backup first if you need to preserve a different browser profile.`)) return;
    try {
      const imported = readWorkspace(JSON.parse(raw));
      if (recovery && version.current > 0 && imported.businessProfile && businessProfile &&
        JSON.stringify(imported.businessProfile) !== JSON.stringify(businessProfile)) {
        setNotice("The recovered business profile differs from the cloud profile and cannot be merged automatically. Download the recovery backup before discarding it or making changes.");
        return;
      }
      if (version.current === 0) {
        setLeads(imported.prospects);
        setDeletedSampleIds(imported.deletedSampleIds);
        setBusinessProfile(imported.businessProfile);
        setTerritories(imported.territories);
      } else {
        const existing = new Map(leads.map((lead) => [lead.id, lead]));
        const additions: Prospect[] = [];
        for (const lead of imported.prospects) {
          const current = existing.get(lead.id);
          if (!current) additions.push(lead);
          else if (JSON.stringify(current) !== JSON.stringify(lead) &&
            ![...leads, ...additions].some((candidate) => JSON.stringify({ ...candidate, id: lead.id }) === JSON.stringify(lead))) {
            additions.push({ ...lead, id: crypto.randomUUID() });
          }
        }
        setLeads([...leads, ...additions]);
        if (!businessProfile && imported.businessProfile) setBusinessProfile(imported.businessProfile);
        const mergedTerritories = [...territories];
        for (const territory of imported.territories) {
          const current = mergedTerritories.find((item) => item.id === territory.id);
          if (!current) mergedTerritories.push(territory);
          else if (JSON.stringify(current) !== JSON.stringify(territory) &&
            !mergedTerritories.some((item) => JSON.stringify({ ...item, id: territory.id }) === JSON.stringify(territory))) {
            mergedTerritories.push({ ...territory, id: crypto.randomUUID() });
          }
        }
        setTerritories(mergedTerritories);
      }
      if (recovery) {
        setRecoveryData(null);
        if (JSON.stringify(imported) === savedSnapshot.current) window.sessionStorage.removeItem(recoveryKey);
      } else setLegacyData(null);
      setNotice("Browser data imported. Existing cloud data was kept; changes are saving.");
    } catch (error) {
      setNotice(error instanceof Error ? `Import failed: ${error.message} Your browser data was not changed.` : "Import failed. Your browser data was not changed.");
    }
  }

  function downloadBackup(snapshot = JSON.stringify({ prospects: leads, deletedSampleIds, businessProfile, territories }, null, 2), filename = "leadhunter-unsaved-backup.json") {
    const url = URL.createObjectURL(new Blob([snapshot], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleSignOut() {
    if (hasUnsavedChanges || territoryDraft || signingOut) return;
    setSigningOut(true);
    try {
      await onSignOut();
    } catch (error) {
      setNotice(error instanceof Error ? `Could not sign out: ${error.message}` : "Could not sign out. Try again.");
      setSigningOut(false);
    }
  }

  const importPrompt = legacyData && (
    <div className="notice import-notice">
      <span>Browser data was found on this device. Import only data you own into {email}; the original stays on this device.</span>
      <button className="button button-secondary" onClick={() => downloadBackup(legacyData, "leadhunter-browser-data.json")}>Download browser data</button>
      <button className="button button-secondary" disabled={hasUnsavedChanges} onClick={() => importBrowserData(legacyData, false)}>Import browser data</button>
      <button className="notice-close" aria-label="Dismiss import" onClick={() => setLegacyData(null)}><Icon name="close" size={15} /></button>
    </div>
  );
  const saveNotice = saveState === "error" && (
    <div className="notice save-error" role="alert">
      <span>{saveError}</span>
      <button className="button button-secondary" onClick={() => { blocked.current = false; setSaveError(""); void syncWorkspace(); }}>Retry save</button>
      <button className="button button-secondary" onClick={() => downloadBackup()}>Download backup</button>
    </div>
  );

  function updateLead(id: string, changes: Partial<Pick<Prospect, "status" | "draft">>) {
    setLeads((current) => current.map((lead) => lead.id === id ? { ...lead, ...changes } : lead));
  }

  function openAddProspect() {
    setEditingProspectId(null);
    setProspectFormOpen(true);
  }

  function navigate(view: View) {
    if (territoryDraft && view !== activeView &&
      !window.confirm("Leave without saving your territory edits?")) return;
    if (view !== activeView) setTerritoryDraft(false);
    setActiveView(view);
  }

  function openEditProspect() {
    if (!selectedLead) return;
    setEditingProspectId(selectedLead.id);
    setProspectFormOpen(true);
  }

  function saveProspect(input: ProspectInput) {
    if (editingProspectId) {
      const current = leads.find((lead) => lead.id === editingProspectId);
      if (!current) {
        setNotice("That prospect no longer exists. Refresh the list and try again.");
        setProspectFormOpen(false);
        return;
      }
      setLeads((existing) => existing.map((lead) =>
        lead.id === editingProspectId
          ? {
            ...createProspect(input, lead.id, lead.status, lead.draft, lead.sourceId),
            ...(input.location === lead.location && lead.point ? { point: lead.point } : {}),
          }
          : lead,
      ));
      setSelectedId(editingProspectId);
      setNotice("Prospect details updated. Saving to your account.");
    } else {
      const prospect = createProspect(input, crypto.randomUUID());
      setLeads((existing) => [prospect, ...existing]);
      setSelectedId(prospect.id);
      setActiveFilter("All prospects");
      setQuery("");
      navigate("Prospects");
      setNotice("Prospect added to your workspace.");
    }
    setProspectFormOpen(false);
    window.setTimeout(() => setNotice(""), 3200);
  }

  function deleteSelectedProspect() {
    if (!selectedLead) return;
    if (!window.confirm(`Remove ${selectedLead.name} and their outreach draft?`)) return;
    const deletedId = selectedLead.id;
    setLeads((current) => current.filter((lead) => lead.id !== deletedId));
    if (initialProspects.some((prospect) => prospect.id === deletedId)) {
      setDeletedSampleIds((current) => [...new Set([...current, deletedId])]);
    }
    setSelectedId("");
    setNotice(`${selectedLead.name} was removed from your workspace.`);
    window.setTimeout(() => setNotice(""), 3200);
  }

  function saveBusinessProfile(profile: BusinessProfile) {
    businessSearchAbort.current?.abort();
    businessSearchSequence.current += 1;
    setBusinessProfile(profile);
    setBusinessProfileEditorOpen(false);
    setBusinessResults([]);
    setSearchedPlace("");
    setBusinessSearchLoading(false);
    setBusinessSearchComplete(false);
    setBusinessSearchError("");
    setNotice("Business profile updated. Saving to your account.");
    window.setTimeout(() => setNotice(""), 3200);
  }

  function changeBusinessResultLimit(resultLimit: BusinessCountOption) {
    businessSearchAbort.current?.abort();
    businessSearchSequence.current += 1;
    setBusinessProfile((current) => current ? { ...current, resultLimit } : current);
    setBusinessResults([]);
    setSearchedPlace("");
    setBusinessSearchLoading(false);
    setBusinessSearchComplete(false);
    setBusinessSearchError("");
  }

  async function searchBusinesses(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!localBusinessSearchAvailable || !businessProfile || !businessProfile.origin) return;

    businessSearchAbort.current?.abort();
    const controller = new AbortController();
    businessSearchAbort.current = controller;
    const requestId = ++businessSearchSequence.current;
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 30_000);
    setBusinessSearchLoading(true);
    setBusinessSearchError("");
    setBusinessSearchComplete(false);
    setBusinessResults([]);
    try {
      const { country, origin, distance, unit, resultLimit } = businessProfile;
      const { data: result, error } = await client.functions.invoke("business-search", {
        body: { category: businessCategory, profile: { coverage: "local", country, origin, distance, unit, resultLimit } },
        signal: controller.signal,
      });
      if (error) {
        if (error instanceof FunctionsHttpError) {
          const detail = await error.context.json().catch(() => null);
          if (detail?.quota && typeof detail.quota.used === "number" && typeof detail.quota.limit === "number") {
            setSearchUsage(`Up to ${detail.quota.used} of ${detail.quota.limit} lead searches used or reserved this period.`);
          }
          throw new Error(typeof detail?.error === "string" ? detail.error : "Business search is unavailable.");
        }
        if (controller.signal.aborted) throw new DOMException("Search canceled", "AbortError");
        throw error;
      }
      if (!result || typeof result.place !== "string" || !Array.isArray(result.businesses)) {
        throw new Error("The business search returned an invalid response.");
      }
      if (requestId !== businessSearchSequence.current) return;
      if (typeof result.quota?.used === "number" && typeof result.quota?.limit === "number") {
        setSearchUsage(`Up to ${result.quota.used} of ${result.quota.limit} lead searches used or reserved at search time.`);
      }
      setBusinessResults(result.businesses);
      setSearchedPlace(result.place);
      setBusinessSearchComplete(true);
    } catch (error) {
      if (requestId !== businessSearchSequence.current) return;
      setBusinessSearchError(
        error instanceof DOMException && error.name === "AbortError"
          ? timedOut
            ? "The business search timed out. Try a smaller location or try again later."
            : "The business search was canceled."
          : error instanceof Error
            ? error.message
            : "The business search failed. Please try again.",
      );
    } finally {
      window.clearTimeout(timeout);
      if (requestId === businessSearchSequence.current) setBusinessSearchLoading(false);
    }
  }

  function addBusinessToProspects(business: BusinessResult) {
    const sourceId = `osm:${business.id}`;
    if (savedBusinessIds.has(sourceId)) {
      setNotice(`${business.name} is already in your prospects.`);
      window.setTimeout(() => setNotice(""), 3200);
      return;
    }
    const prospect = {
      ...createProspect(
        {
          name: business.name,
          role: "Business listing",
          company: business.name,
          industry: business.category,
          email: "",
          website: business.website,
          location: business.location,
          employees: "Not listed",
          score: 50,
          source: "OpenStreetMap",
          signal: `Public business listing near ${searchedPlace || businessProfile?.country || business.location}.`,
          about: `${business.name} is listed as a ${business.category.toLowerCase()} near ${searchedPlace || businessProfile?.country || business.location}.`,
        },
        crypto.randomUUID(),
        "New",
        "",
        sourceId,
      ),
      ...(business.point ? { point: business.point } : {}),
    };
    setLeads((current) => [prospect, ...current]);
    setSelectedId(prospect.id);
    setActiveFilter("All prospects");
    setQuery("");
    navigate("Prospects");
    setNotice(`${business.name} added. Add a contact email or edit its details when you have them.`);
    window.setTimeout(() => setNotice(""), 5000);
  }

  function handleGenerate() {
    if (!selectedLead || !businessProfile) return;
    updateLead(selectedLead.id, { draft: createDraft(selectedLead, tone, businessProfile) });
  }

  async function handleCopy() {
    if (!selectedLead?.draft) return;
    try {
      await navigator.clipboard.writeText(selectedLead.draft);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setNotice("Clipboard access is unavailable. Select the draft text to copy it.");
    }
  }

  async function handleInstall() {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setNotice("LeadHunter was added to your device.");
        window.setTimeout(() => setNotice(""), 3200);
      }
    } catch {
      setNotice("The install prompt could not be opened. Try your browser's install option instead.");
    } finally {
      setInstallPrompt(null);
    }
  }

  if (loadError) {
    return <main className="profile-shell"><div className="profile-card"><p className="auth-message" role="alert">{loadError}</p>{notice && <p className="auth-message" role="alert">{notice}</p>}<button className="button button-secondary" onClick={() => window.location.reload()}>Reload</button><button className="button button-secondary" disabled={signingOut} onClick={() => void handleSignOut()}>Sign out</button></div></main>;
  }
  if (!storageReady) {
    return (
      <main className="profile-shell" aria-busy="true">
        <div className="profile-loading">Loading your LeadHunter workspace...</div>
      </main>
    );
  }

  if (recoveryData) {
    return (
      <main className="profile-shell">
        <div className="profile-card">
          <h1>Recover unsaved changes</h1>
          <p>A temporary copy from this account was found in this browser tab. Cloud prospects and profile will be kept when importing. Download the copy first if its profile differs.</p>
          {notice && <p className="auth-message" role="alert">{notice}</p>}
          <div className="profile-form">
            <button className="button button-primary auth-submit" onClick={() => importBrowserData(recoveryData, true)}>Import recovery copy</button>
            <button className="button button-secondary auth-submit" onClick={() => downloadBackup(recoveryData)}>Download recovery backup</button>
            <button className="button button-secondary auth-submit" onClick={() => {
              if (!window.confirm("Discard this temporary recovery copy? Unsaved changes in it will be lost.")) return;
              try {
                window.sessionStorage.removeItem(recoveryKey);
                setRecoveryData(null);
              } catch {
                setNotice("The recovery copy could not be removed. Download it before continuing.");
              }
            }}>Discard recovery copy</button>
            <button className="button button-secondary auth-submit" disabled={signingOut} onClick={() => void handleSignOut()}>Sign out</button>
          </div>
        </div>
      </main>
    );
  }

  if (accountSettingsOpen) {
    return <AccountSettings client={client} email={email} onClose={() => setAccountSettingsOpen(false)} />;
  }

  if (!businessProfile || businessProfileEditorOpen) {
    return (
      <>
        <div className="account-notices">
          {importPrompt}{saveNotice}
          {notice && <div className="notice" role="status">{notice}<button className="notice-close" aria-label="Dismiss message" onClick={() => setNotice("")}><Icon name="close" size={15} /></button></div>}
          <button className="button button-secondary" disabled={hasUnsavedChanges || signingOut} onClick={() => {
            if (window.confirm("Open account settings and discard any unsaved changes in this form?")) setAccountSettingsOpen(true);
          }}>Account settings</button>
          <button className="button button-secondary" disabled={hasUnsavedChanges || signingOut} onClick={() => {
            if (window.confirm("Sign out and discard any unsaved changes in this form?")) void handleSignOut();
          }}>Sign out</button>
        </div>
        <BusinessProfileForm
          key={businessProfileEditorOpen ? "edit-profile" : "new-profile"}
          profile={businessProfile}
          onSave={saveBusinessProfile}
          onCancel={businessProfile ? () => setBusinessProfileEditorOpen(false) : undefined}
        />
      </>
    );
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <button className="brand brand-button" onClick={() => { navigate("Prospects"); setActiveFilter("All prospects"); setQuery(""); }}>
          <span className="brand-mark"><Icon name="sparkles" size={19} /></span>
          <span>Lead<span className="brand-light">Hunter</span></span>
        </button>

        <div className="workspace-switcher">
          <span className="workspace-logo">{initials(businessProfile.businessName)}</span>
          <span className="workspace-copy">
            <strong>{businessProfile.businessName}</strong>
            <small>Private workspace</small>
          </span>
          <Icon name="chevron" size={15} />
        </div>

        <p className="nav-label">WORKSPACE</p>
        <nav className="sidebar-nav" aria-label="Main navigation">
          <button className={`nav-item${activeView === "Prospects" ? " active" : ""}`} onClick={() => navigate("Prospects")}>
            <Icon name="users" size={18} /> Prospects <span className="nav-count">{leads.length}</span>
          </button>
          <button className={`nav-item${activeView === "Find businesses" ? " active" : ""}`} onClick={() => navigate("Find businesses")}>
            <Icon name="search" size={18} /> Find businesses
          </button>
          <button className={`nav-item${activeView === "Territory Hunter" ? " active" : ""}`} onClick={() => navigate("Territory Hunter")}>
            <Icon name="grid" size={18} /> Territory Hunter
          </button>
          <button className={`nav-item${activeView === "Outreach" ? " active" : ""}`} onClick={() => navigate("Outreach")}>
            <Icon name="mail" size={18} /> Outreach <span className="nav-count nav-count-muted">{draftCount}</span>
          </button>
          <button className={`nav-item${activeView === "Billing" ? " active" : ""}`} onClick={() => navigate("Billing")}>
            <Icon name="grid" size={18} /> Billing
          </button>
        </nav>

        <div className="sidebar-bottom">
          <div className="plan-card">
            <div className="plan-card-icon"><Icon name="sparkles" size={16} /></div>
            <strong>A little more focus, a lot more follow-through.</strong>
            <p>Your best conversations start with a thoughtful first note.</p>
            <button onClick={() => navigate("Outreach")}>Write an outreach note <Icon name="arrow" size={14} /></button>
          </div>
          <div className="account-row">
            <span className="account-avatar">{businessProfile.personalName ? initials(businessProfile.personalName) : email.slice(0, 2).toUpperCase()}</span>
            <span className="workspace-copy"><strong>{businessProfile.personalName || email}</strong><small>{businessProfile.personalName ? email : "Signed in"}</small></span>
            <span className="static-dots account-menu" aria-hidden="true"><Icon name="dots" /></span>
          </div>
        </div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <div className="breadcrumbs"><span>Workspace</span><span className="slash">/</span><strong>{activeView}</strong></div>
          <div className="topbar-right">
            <span className="saved-indicator"><span /> {saveState === "error" ? "Not saved" : territoryDraft ? "Territory edits not saved" : hasUnsavedChanges ? "Saving..." : "Saved to your account"}</span>
            {installPrompt && <button className="button button-secondary install-button" onClick={handleInstall}><Icon name="download" size={14} /> Install app</button>}
            <button className="button button-secondary profile-edit-button" disabled={territoryDraft} onClick={() => setBusinessProfileEditorOpen(true)}><Icon name="briefcase" size={14} /> Business profile</button>
            <button className="button button-secondary profile-edit-button" disabled={territoryDraft || hasUnsavedChanges || signingOut} onClick={() => setAccountSettingsOpen(true)}>Account settings</button>
            <button className="button button-secondary profile-edit-button" disabled={territoryDraft || hasUnsavedChanges || signingOut} onClick={() => void handleSignOut()}>Sign out</button>
            <span className="topbar-divider" />
            <span className="topbar-profile" aria-hidden="true">{email.slice(0, 2).toUpperCase()}</span>
          </div>
        </header>

        <div className="page-content">
          {importPrompt}
          {saveNotice}
          {notice && <div className="notice" role="status">{notice}<button className="notice-close" aria-label="Dismiss message" onClick={() => setNotice("")}><Icon name="close" size={15} /></button></div>}
          {!businessProfile.personalName && <div className="notice">Add your name to your business profile. Your existing prospects will be kept. <button className="button button-secondary" disabled={territoryDraft} onClick={() => setBusinessProfileEditorOpen(true)}>Edit profile</button></div>}

          <div className="page-heading">
            <div>
              <p className="eyebrow">{activeView === "Prospects" ? "YOUR PIPELINE, AT A GLANCE" : activeView === "Find businesses" ? "PUBLIC BUSINESS DIRECTORY" : activeView === "Territory Hunter" ? "EXPLORE YOUR COVERAGE" : activeView === "Billing" ? "YOUR SUBSCRIPTION" : "MAKE THE FIRST MOVE"}</p>
              <h1>{activeView === "Prospects" ? <>Your prospects <span className="heading-sparkle">✳</span></> : activeView === "Find businesses" ? "Find real businesses" : activeView === "Territory Hunter" ? "Territory Hunter" : activeView === "Billing" ? "Billing" : "Outreach studio"}</h1>
              <p className="page-subtitle">{activeView === "Prospects" ? "A little context goes a long way. Find your next great conversation." : activeView === "Find businesses" ? "Search public business listings by category and location, then save prospects to your pipeline." : activeView === "Territory Hunter" ? "Plan sales territories and explore gaps in your latest search." : activeView === "Billing" ? "Review your plan and manage your subscription." : "Draft a thoughtful first note, tailored to the person on the other end."}</p>
              <p className="business-profile-summary"><strong>{businessProfile.businessName}</strong> · {businessProfile.description}</p>
            </div>
            {activeView !== "Territory Hunter" && activeView !== "Billing" && <button className="button button-primary" onClick={openAddProspect}>
              <Icon name="plus" size={16} /> Add prospect
            </button>}
          </div>

          {activeView !== "Find businesses" && activeView !== "Territory Hunter" && activeView !== "Billing" && <section className="stats-grid" aria-label="Prospect overview">
            <StatCard label="Total prospects" value={String(leads.length)} note="In your workspace" icon="users" tone="blue" />
            <StatCard label="High-fit prospects" value={String(highFitCount)} note="Fit score of 85 or above" icon="sparkles" tone="violet" />
            <StatCard label="In conversation" value={String(contactedCount)} note="Contacted or qualified" icon="mail" tone="green" />
            <StatCard label="Outreach drafts" value={String(draftCount)} note="Ready for your review" icon="grid" tone="amber" />
          </section>}

          {activeView === "Billing" ? (
            <Billing client={client} unsaved={hasUnsavedChanges} />
          ) : activeView === "Territory Hunter" ? (
            <TerritoryHunter
              prospects={leads}
              results={businessResults}
              territories={territories}
              onChange={setTerritories}
              onDraftChange={setTerritoryDraft}
              onPlaceProspect={(id, point) => setLeads((current) => current.map((lead) =>
                lead.id === id ? { ...lead, point } : lead,
              ))}
              onFindBusinesses={() => navigate("Find businesses")}
            />
          ) : activeView === "Find businesses" ? (
            <BusinessFinder
              profile={businessProfile}
              category={businessCategory}
              results={businessResults}
              savedBusinessIds={savedBusinessIds}
              searching={businessSearchLoading}
              error={businessSearchError}
              searchUsage={searchUsage}
              searchComplete={businessSearchComplete}
              searchedPlace={searchedPlace}
              onCategoryChange={setBusinessCategory}
              onResultLimitChange={changeBusinessResultLimit}
              onSearch={searchBusinesses}
              onAdd={addBusinessToProspects}
            />
          ) : (
          <section className={`prospects-layout${activeView === "Outreach" ? " outreach-layout" : ""}`}>
            <div className="prospect-list-panel">
              <div className="list-panel-heading">
                <div>
                  <p className="eyebrow">{activeView === "Prospects" ? "YOUR SHORTLIST" : "CHOOSE A PROSPECT"}</p>
                  <h2>{activeView === "Prospects" ? "Prospects" : "Who are you reaching out to?"}<span className="result-count">{visibleLeads.length}</span></h2>
                </div>
                <button
                  className={`icon-button filter-button${activeFilter !== "All prospects" ? " filter-active" : ""}`}
                  aria-label={activeFilter === "All prospects" ? "Show new prospects" : "Show all prospects"}
                  title={activeFilter === "All prospects" ? "Quick filter: new prospects" : "Clear quick filter"}
                  onClick={() => setActiveFilter((current) => current === "All prospects" ? "New" : "All prospects")}
                >
                  <Icon name="filter" size={17} />
                </button>
              </div>

              <div className="search-box" role="search">
                <Icon name="search" size={17} />
                <input
                  type="search"
                  placeholder="Search name, company, role..."
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  aria-label="Search prospects"
                />
                {query && <button type="button" className="clear-search" onClick={() => setQuery("")} aria-label="Clear search"><Icon name="close" size={14} /></button>}
              </div>

              <div className="filter-tabs" role="group" aria-label="Filter by prospect status">
                {filters.map((filter) => (
                  <button
                    className={activeFilter === filter ? "filter-tab selected" : "filter-tab"}
                    key={filter}
                    onClick={() => setActiveFilter(filter)}
                  >
                    {filter}
                    {filter === "All prospects" && <span>{leads.length}</span>}
                  </button>
                ))}
              </div>

              <div className="list-columns"><span>PROSPECT</span><span>FIT</span></div>
              <div className="prospect-list">
                {visibleLeads.map((lead) => (
                  <button
                    className={`prospect-row${selectedLead?.id === lead.id ? " selected" : ""}`}
                    key={lead.id}
                    onClick={() => { setSelectedId(lead.id); if (activeView === "Outreach" && !lead.draft) updateLead(lead.id, { draft: createDraft(lead, tone, businessProfile) }); }}
                    aria-pressed={selectedLead?.id === lead.id}
                  >
                    <ProspectAvatar prospect={lead} />
                    <span className="prospect-row-content">
                      <span className="prospect-name-line"><strong>{lead.name}</strong><span className={`status-dot ${lead.status.toLowerCase()}`} /></span>
                      <span className="prospect-company">{lead.role} <span>at</span> {lead.company}</span>
                    </span>
                    <span className={`fit-score${lead.score >= 85 ? " fit-high" : ""}`}>{lead.score}<small>%</small></span>
                  </button>
                ))}
                {visibleLeads.length === 0 && <div className="list-empty"><span className="empty-search"><Icon name="search" size={20} /></span><strong>No prospects found</strong><p>Try a different search or status filter.</p><button onClick={() => { setQuery(""); setActiveFilter("All prospects"); }}>Clear filters</button></div>}
              </div>
              <div className="list-footer"><span><span className="legend-dot" /> Recent activity</span><span className="local-list-note">{hasUnsavedChanges ? "Changes not yet saved" : "Saved to your account"}</span></div>
            </div>

            {selectedLead ? (
              <section className={`detail-panel${activeView === "Outreach" ? " outreach-detail" : ""}`} aria-label={`${selectedLead.name} details`}>
                <div className="detail-topline">
                  <span className="eyebrow">{activeView === "Prospects" ? "PROSPECT PROFILE" : "PERSONALIZED OUTREACH"}</span>
                  <span className="static-dots" aria-hidden="true"><Icon name="dots" /></span>
                </div>
                <div className="profile-header">
                  <ProspectAvatar prospect={selectedLead} large />
                  <div className="profile-heading">
                    <h2>{selectedLead.name}</h2>
                    <p>{selectedLead.role} at <strong>{selectedLead.company}</strong></p>
                  </div>
                  <label className={`status-control ${selectedLead.status.toLowerCase()}`}>
                    <span className="sr-only">Prospect status</span>
                    <select
                      aria-label="Prospect status"
                      value={selectedLead.status}
                      onChange={(event) => {
                        if (isStatus(event.target.value)) {
                          updateLead(selectedLead.id, { status: event.target.value });
                        }
                      }}
                    >
                      <option>New</option>
                      <option>Contacted</option>
                      <option>Qualified</option>
                    </select>
                    <Icon name="chevron" size={13} />
                  </label>
                </div>

                <div className="profile-actions">
                  {selectedLead.email
                    ? <a className="button button-primary contact-button" href={`mailto:${selectedLead.email}`}><Icon name="mail" size={15} /> Email prospect</a>
                    : <button className="button button-secondary contact-button" onClick={openEditProspect}><Icon name="mail" size={15} /> Add contact email</button>}
                  <button className="button button-secondary" onClick={() => { navigate("Outreach"); if (!selectedLead.draft) handleGenerate(); }}><Icon name="sparkles" size={15} /> Draft outreach</button>
                  <button className="button button-secondary" onClick={openEditProspect}>Edit details</button>
                </div>

                <div className="detail-divider" />
                <div className="detail-section">
                  <div className="section-title"><h3>About {firstName(selectedLead.name)}</h3><span className={`fit-badge${selectedLead.score >= 85 ? " strong-fit" : ""}`}><Icon name="sparkles" size={13} /> {selectedLead.score}% fit</span></div>
                  <p className="about-copy">{selectedLead.about}</p>
                  <div className="detail-facts">
                    <div className="fact-row"><span><Icon name="briefcase" size={15} /> Industry</span><strong>{selectedLead.industry}</strong></div>
                    <div className="fact-row"><span><Icon name="pin" size={15} /> Location</span><strong>{selectedLead.location}</strong></div>
                    <div className="fact-row"><span><Icon name="users" size={15} /> Company size</span><strong>{selectedLead.employees}</strong></div>
                    <div className="fact-row"><span><Icon name="external" size={15} /> Found via</span><strong>{selectedLead.source}</strong></div>
                    {selectedLead.website && <div className="fact-row"><span><Icon name="external" size={15} /> Website</span><a className="fact-website" href={selectedLead.website} target="_blank" rel="noreferrer">Visit site</a></div>}
                  </div>
                </div>

                <div className="signal-card">
                  <span className="signal-icon"><Icon name="sparkles" size={16} /></span>
                  <div><span className="signal-label">A GOOD REASON TO REACH OUT</span><p>{selectedLead.signal}</p></div>
                </div>

                <div className="detail-section outreach-section">
                  <div className="section-title outreach-title"><div><h3>First-touch email</h3><p>A personal note works better than a pitch.</p></div><span className="local-chip">PRIVATE DRAFT</span></div>
                  <label className="tone-select">
                    <span>Writing style</span>
                    <select value={tone} onChange={(event) => setTone(event.target.value as Tone)}>
                      {tones.map((option) => <option key={option}>{option}</option>)}
                    </select>
                    <Icon name="chevron" size={15} />
                  </label>
                  <textarea
                    aria-label="Personalized outreach draft"
                    className="draft-editor"
                    placeholder={`Create a thoughtful first note for ${firstName(selectedLead.name)}. Choose a style and generate a draft.`}
                    value={selectedLead.draft}
                    onChange={(event) => updateLead(selectedLead.id, { draft: event.target.value })}
                    rows={8}
                  />
                  <div className="draft-actions">
                    <button className="button button-secondary regenerate-button" onClick={handleGenerate}><Icon name="sparkles" size={15} /> {selectedLead.draft ? "Regenerate" : "Generate draft"}</button>
                    <button className="button button-secondary copy-button" onClick={handleCopy} disabled={!selectedLead.draft}><Icon name={copied ? "check" : "copy"} size={15} /> {copied ? "Copied" : "Copy"}</button>
                  </div>
                  <div className="outreach-footnote"><span><Icon name="clock" size={13} /> Draft and status save to your account.</span><button className="delete-link" onClick={deleteSelectedProspect}><Icon name="trash" size={13} /> Remove prospect</button></div>
                </div>
              </section>
            ) : (
              <div className="detail-empty"><span className="empty-search"><Icon name="users" size={22} /></span><h2>Select a prospect</h2><p>Choose someone from your list to view their profile and draft a personal note.</p></div>
            )}
          </section>
          )}

          <footer className="page-footer"><span>LeadHunter</span><span>Good conversations start with good context.</span><span>Private workspace · Manual prospecting</span></footer>
        </div>
      </section>
      {prospectFormOpen && (
        <ProspectFormDialog
          key={editingProspectId ?? "new-prospect"}
          prospect={leads.find((lead) => lead.id === editingProspectId) ?? null}
          onClose={() => setProspectFormOpen(false)}
          onSave={saveProspect}
        />
      )}
    </main>
  );
}

function StatCard({
  label,
  value,
  note,
  icon,
  tone,
}: {
  label: string;
  value: string;
  note: string;
  icon: IconName;
  tone: string;
}) {
  return (
    <div className="stat-card">
      <span className={`stat-icon ${tone}`}><Icon name={icon} size={17} /></span>
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
      <span className="stat-note">{note}</span>
    </div>
  );
}

function ProspectFormDialog({
  prospect,
  onClose,
  onSave,
}: {
  prospect: Prospect | null;
  onClose: () => void;
  onSave: (input: ProspectInput) => void;
}) {
  const [form, setForm] = useState<ProspectInput>(() =>
    prospect
      ? prospectInput(prospect)
      : {
          name: "",
          role: "",
          company: "",
          industry: "",
          email: "",
          website: "",
          location: "",
          employees: "",
          source: "",
          signal: "",
          about: "",
          score: 75,
        },
  );
  const [error, setError] = useState("");

  function updateField<K extends keyof ProspectInput>(
    key: K,
    value: ProspectInput[K],
  ) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const company = form.company.trim();
    const industry = form.industry.trim();
    const name = form.name.trim();
    const email = form.email.trim();
    if (!name || !company || !industry) {
      setError("Add a name, company, and industry to save this prospect.");
      return;
    }

    onSave({
      ...form,
      name,
      email,
      website: publicWebsite(form.website.trim()),
      company,
      industry,
      role: form.role.trim() || "Decision maker",
      location: form.location.trim() || "Not provided",
      employees: form.employees.trim() || "Not specified",
      source: form.source.trim() || "Manual entry",
      signal: form.signal.trim() || `${company} may be exploring new ways to grow.`,
      about: form.about.trim() || `${company} is a ${industry.toLowerCase()} organization.`,
    });
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="prospect-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="prospect-form-title"
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
      >
        <div className="modal-heading">
          <div>
            <p className="eyebrow">{prospect ? "UPDATE YOUR PIPELINE" : "ADD TO YOUR PIPELINE"}</p>
            <h2 id="prospect-form-title">{prospect ? "Edit prospect" : "Add a prospect"}</h2>
            <p>Keep useful context close so your next note feels personal.</p>
          </div>
          <button className="icon-button" type="button" aria-label="Close form" onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </div>

        <form className="prospect-form" onSubmit={submitForm}>
          <div className="form-grid">
            <label className="form-field">
              <span>Name <b>*</b></span>
              <input autoFocus required maxLength={100} value={form.name} onChange={(event) => updateField("name", event.target.value)} placeholder="e.g. Olivia Chen" />
            </label>
            <label className="form-field">
              <span>Role</span>
              <input maxLength={100} value={form.role} onChange={(event) => updateField("role", event.target.value)} placeholder="e.g. Founder & CEO" />
            </label>
            <label className="form-field">
              <span>Company <b>*</b></span>
              <input required maxLength={120} value={form.company} onChange={(event) => updateField("company", event.target.value)} placeholder="e.g. Northstar Studio" />
            </label>
            <label className="form-field">
              <span>Industry <b>*</b></span>
              <input required maxLength={100} value={form.industry} onChange={(event) => updateField("industry", event.target.value)} placeholder="e.g. Design & creative" />
            </label>
            <label className="form-field">
              <span>Email</span>
              <input type="email" maxLength={254} value={form.email} onChange={(event) => updateField("email", event.target.value)} placeholder="Optional, if known" />
            </label>
            <label className="form-field">
              <span>Website</span>
              <input type="url" maxLength={254} value={form.website} onChange={(event) => updateField("website", event.target.value)} placeholder="https://company.com" />
            </label>
            <label className="form-field">
              <span>Location</span>
              <input maxLength={100} value={form.location} onChange={(event) => updateField("location", event.target.value)} placeholder="e.g. San Francisco, CA" />
            </label>
            <label className="form-field">
              <span>Company size</span>
              <input maxLength={80} value={form.employees} onChange={(event) => updateField("employees", event.target.value)} placeholder="e.g. 11–50 employees" />
            </label>
            <label className="form-field">
              <span>Fit score</span>
              <span className="score-input">
                <input type="number" min="0" max="100" step="1" value={form.score} onChange={(event) => updateField("score", Number(event.target.value))} aria-label="Fit score from 0 to 100" />
                <span>/ 100</span>
              </span>
            </label>
            <label className="form-field">
              <span>Found via</span>
              <input maxLength={80} value={form.source} onChange={(event) => updateField("source", event.target.value)} placeholder="e.g. Referral, website, event" />
            </label>
          </div>
          <label className="form-field">
            <span>Recent signal</span>
            <textarea maxLength={400} rows={2} value={form.signal} onChange={(event) => updateField("signal", event.target.value)} placeholder="A timely reason to start a conversation" />
          </label>
          <label className="form-field">
            <span>About the company</span>
            <textarea maxLength={600} rows={2} value={form.about} onChange={(event) => updateField("about", event.target.value)} placeholder="A short description to help tailor your message" />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="modal-actions">
            <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="button button-primary"><Icon name="check" size={15} /> {prospect ? "Save changes" : "Add prospect"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

function BusinessProfileForm({
  profile,
  onSave,
  onCancel,
}: {
  profile: BusinessProfile | null;
  onSave: (profile: BusinessProfile) => void;
  onCancel?: () => void;
}) {
  const [personalName, setPersonalName] = useState(profile?.personalName ?? "");
  const [businessName, setBusinessName] = useState(profile?.businessName ?? "");
  const [description, setDescription] = useState(profile?.description ?? "");
  const [country, setCountry] = useState(profile?.country ?? "");
  const [origin, setOrigin] = useState(profile?.origin ?? "");
  const [distance, setDistance] = useState<BusinessCountOption>(profile?.distance ?? 25);
  const [unit, setUnit] = useState<BusinessProfile["unit"]>(profile?.unit ?? "miles");
  const [resultLimit, setResultLimit] = useState<BusinessCountOption>(profile?.resultLimit ?? 30);
  const [formError, setFormError] = useState("");

  function clearForm() {
    setPersonalName("");
    setBusinessName("");
    setDescription("");
    setCountry("");
    setOrigin("");
    setDistance(25);
    setUnit("miles");
    setResultLimit(30);
    setFormError("");
  }

  function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!personalName.trim() || !businessName.trim() || !description.trim() || !country.trim() || !origin.trim()) {
      setFormError("Enter your name, business name, description, country, and local starting point.");
      return;
    }
    setFormError("");
    onSave({
      personalName: personalName.trim(),
      businessName: businessName.trim(),
      description: description.trim(),
      coverage: profile?.coverage ?? "local",
      country: country.trim(),
      origin: origin.trim(),
      distance,
      unit,
      resultLimit,
    });
  }

  return (
    <main className="profile-shell">
      <header className="profile-header">
        <div className="brand">
          <span className="brand-mark"><Icon name="sparkles" size={19} /></span>
          <span>Lead<span className="brand-light">Hunter</span></span>
        </div>
      </header>
      <section className="profile-card" aria-labelledby="profile-title">
        <div className="profile-heading">
          <span className="business-search-icon"><Icon name="briefcase" size={20} /></span>
          <p className="eyebrow">{profile ? "BUSINESS SETTINGS" : "LET'S GET STARTED"}</p>
          <h1 id="profile-title">Tell us about your business</h1>
          <p>We’ll tailor prospect discovery to what you do and where you work.</p>
        </div>
        <form className="profile-form" onSubmit={submitProfile} autoComplete="off">
          {formError && <p className="auth-message" role="alert">{formError}</p>}
          <label className="form-field">
            <span>Your name</span>
            <input
              id="personal-name"
              autoComplete="off"
              maxLength={120}
              onChange={(event) => setPersonalName(event.target.value)}
              placeholder="Your name"
              required
              value={personalName}
            />
          </label>
          <label className="form-field">
            <span>Business name</span>
            <input
              id="business-name"
              autoComplete="off"
              maxLength={120}
              onChange={(event) => setBusinessName(event.target.value)}
              placeholder="e.g. Northstar Studio"
              required
              value={businessName}
            />
          </label>
          <label className="form-field">
            <span>What does your business do?</span>
            <textarea
              maxLength={400}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="e.g. We design thoughtful websites for independent retailers."
              required
              rows={3}
              value={description}
            />
          </label>
          <p className="profile-search-note">Business discovery searches locally, within a radius of your starting point. Local search is currently unavailable.</p>
          <label className="form-field">
            <span>Country or market</span>
            <input
              id="business-country"
              autoComplete="off"
              maxLength={80}
              onChange={(event) => setCountry(event.target.value)}
              placeholder="e.g. United States"
              required
              value={country}
            />
            <small className="field-hint">Used to keep business listings within your market.</small>
          </label>
          <div className="profile-local-fields">
              <label className="form-field">
                <span>Where do you travel from?</span>
                <input
                  id="business-origin"
                  autoComplete="off"
                  maxLength={120}
                  onChange={(event) => setOrigin(event.target.value)}
                  placeholder="City, town, or postal code"
                  required
                  value={origin}
                />
              </label>
              <label className="form-field">
                <span>How far can you travel?</span>
                <span className="radius-fields">
                  <select
                    aria-label="Travel radius"
                    onChange={(event) => {
                      const nextDistance = Number(event.target.value);
                      if (isBusinessCountOption(nextDistance)) setDistance(nextDistance);
                    }}
                    required
                    value={distance}
                  >
                    {businessCountOptions.map((option) => (
                      <option key={option} value={option}>{option} {unit}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Travel radius unit"
                    onChange={(event) => setUnit(event.target.value as BusinessProfile["unit"])}
                    value={unit}
                  >
                    <option value="miles">miles</option>
                    <option value="kilometers">kilometers</option>
                  </select>
                </span>
                <small className="field-hint">This will be used as your local search radius when search is available.</small>
              </label>
          </div>
          <label className="form-field">
            <span>Businesses per search</span>
            <select
              onChange={(event) => {
                const nextLimit = Number(event.target.value);
                if (isBusinessCountOption(nextLimit)) setResultLimit(nextLimit);
              }}
              value={resultLimit}
            >
              {businessCountOptions.map((option) => (
                <option key={option} value={option}>{option} businesses</option>
              ))}
            </select>
            <small className="field-hint">Choose up to 30 public listings for each search.</small>
          </label>
          <div className="profile-form-actions">
            <button className="button button-secondary" onClick={clearForm} type="button">Clear form</button>
            {onCancel && <button className="button button-secondary" onClick={onCancel} type="button">Cancel</button>}
            <button className="button button-primary" type="submit">
              <Icon name="check" size={15} /> {profile ? "Save business profile" : "Save and continue"}
            </button>
          </div>
        </form>
        <p className="profile-storage-note">Clearing this form does not remove saved data. Your profile changes only when you save; prospects are kept.</p>
      </section>
    </main>
  );
}

function BusinessFinder({
  profile,
  category,
  results,
  savedBusinessIds,
  searching,
  error,
  searchUsage,
  searchComplete,
  searchedPlace,
  onCategoryChange,
  onResultLimitChange,
  onSearch,
  onAdd,
}: {
  profile: BusinessProfile;
  category: BusinessCategory;
  results: BusinessResult[];
  savedBusinessIds: Set<string>;
  searching: boolean;
  error: string;
  searchUsage: string;
  searchComplete: boolean;
  searchedPlace: string;
  onCategoryChange: (category: BusinessCategory) => void;
  onResultLimitChange: (limit: BusinessCountOption) => void;
  onSearch: (event: FormEvent<HTMLFormElement>) => void;
  onAdd: (business: BusinessResult) => void;
}) {
  return (
    <section className="business-finder">
      <div className="business-search-panel">
        <div className="business-search-copy">
          <span className="business-search-icon"><Icon name="search" size={20} /></span>
          <div>
            <h2>Discover nearby businesses</h2>
            <p>Business discovery searches locally around your starting point.</p>
          </div>
        </div>
        <form className="business-search-form" onSubmit={onSearch}>
          <label className="form-field">
            <span>Business category</span>
            <select value={category} onChange={(event) => onCategoryChange(event.target.value as BusinessCategory)}>
              {businessCategories.map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
          <label className="form-field">
            <span>Search area</span>
            <input
              readOnly
              value={profile.origin || "Add a local starting point in Business profile"}
            />
          </label>
          <label className="form-field">
            <span>Businesses per search</span>
            <select
              onChange={(event) => {
                const nextLimit = Number(event.target.value);
                if (isBusinessCountOption(nextLimit)) onResultLimitChange(nextLimit);
              }}
              value={profile.resultLimit}
            >
              {businessCountOptions.map((option) => (
                <option key={option} value={option}>{option} businesses</option>
              ))}
            </select>
          </label>
          <button className="button button-primary business-search-button" type="submit" disabled={!localBusinessSearchAvailable || searching || !profile.origin}>
            {searching ? <><span className="loading-spinner" /> Searching...</> : <><Icon name="search" size={15} /> Find businesses</>}
          </button>
        </form>
        <p className="search-disclaimer" role="status">Local business search is currently unavailable. Provider access and coverage across the selected radius have not been verified.</p>
        {!profile.origin && <p className="search-disclaimer">Add a local starting point in Business profile before searching when it becomes available.</p>}
        {searchUsage && <p className="search-disclaimer">{searchUsage}</p>}
      </div>

      <div className="business-results-panel">
        <div className="business-results-heading">
          <div>
            <p className="eyebrow">PUBLIC BUSINESS LISTINGS</p>
            <h2>
              {searching
                ? "Searching the area..."
                : searchComplete
                  ? `${results.length} ${results.length === 1 ? "business" : "businesses"} found`
                  : "Your search results"}
            </h2>
            {searchedPlace && <p className="result-location">Near {searchedPlace}</p>}
          </div>
          {searchComplete && <span className="source-chip"><span /> OpenStreetMap</span>}
        </div>

        {error && <div className="search-error" role="alert"><Icon name="close" size={16} /><span>{error}</span></div>}
        {!searching && searchComplete && results.length === 0 && !error && (
          <div className="business-empty"><span className="empty-search"><Icon name="search" size={20} /></span><strong>No matching listings found</strong><p>Try a nearby city, a broader category, or another spelling.</p></div>
        )}
        {!searching && !searchComplete && !error && (
          <div className="business-empty"><span className="empty-search"><Icon name="pin" size={20} /></span><strong>Local search unavailable</strong><p>Your saved prospects remain available.</p></div>
        )}
        {results.length > 0 && (
          <div className="business-results-list" aria-live="polite">
            {results.map((business) => {
              const saved = savedBusinessIds.has(`osm:${business.id}`);
              return (
                <article className="business-result" key={business.id}>
                  <span className="business-result-mark"><Icon name="briefcase" size={17} /></span>
                  <div className="business-result-main">
                    <strong>{business.name}</strong>
                    <span>{business.category} <span className="result-separator">·</span> {business.location}</span>
                    {business.website && <a href={business.website} target="_blank" rel="noopener noreferrer"><Icon name="external" size={12} /> Website</a>}
                  </div>
                  <button className={`button ${saved ? "button-saved" : "button-secondary"} add-business-button`} onClick={() => onAdd(business)} disabled={saved}>
                    <Icon name={saved ? "check" : "plus"} size={14} /> {saved ? "Added" : "Add prospect"}
                  </button>
                </article>
              );
            })}
          </div>
        )}
        {searchComplete && results.length === profile.resultLimit && (
          <p className="result-cap-note">
            {`Showing up to ${profile.resultLimit} listings in this radius. Narrow your search for more specific results.`}
          </p>
        )}
        {searchComplete && <div className="osm-attribution">
          Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>, available under the <a href="https://opendatacommons.org/licenses/odbl/" target="_blank" rel="noopener noreferrer">ODbL</a>. Search provided by <a href="https://photon.komoot.io/" target="_blank" rel="noopener noreferrer">Photon</a>.
        </div>}
      </div>
    </section>
  );
}
