// =============================================================================
// rejected. — conference deadline tracker
//
// index.njk defines two globals at build time, from conferences/**/*.yaml:
//   CATEGORIES   — { key: "Display name" }
//   CONFERENCES  — list of conference objects (see README.md for the fields)
//
// The page has three parts:
//   1. Controls  — which venue rejected you, when, how long you need, sorting, filters
//   2. Timeline  — month-by-month view of the conferences you tick
//   3. Table     — every conference, with an expandable "policies" row
//                  (which also has the "Add to calendar" .ics download)
// =============================================================================

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const NUMBER_OF_AUTO_PICKS = 6;
const SETTINGS_STORAGE_KEY = "rejected-settings";


// Dropdown filters on submission policies. Each one filters on conference.policy[field].
// Conferences whose policy is unknown (null) are hidden while that filter is set.
const POLICY_FILTERS = [
  {
    field: "arxivAllowed",
    label: "arXiv preprints",
    options: [{ value: true, label: "Allowed" }, { value: false, label: "Not allowed" }],
  },
  {
    field: "appendix",
    label: "Appendix",
    options: [
      { value: "outside-limit", label: "Outside page limit" },
      { value: "counts", label: "Counts toward limit" },
      { value: "not-allowed", label: "Not allowed" },
    ],
  },
  {
    field: "refsInLimit",
    label: "References",
    options: [{ value: false, label: "Don't count toward limit" }, { value: true, label: "Count toward limit" }],
  },
  {
    field: "blind",
    label: "Review",
    options: [{ value: "double", label: "Double-blind" }, { value: "single", label: "Single-blind" }],
  },
  {
    field: "rebuttal",
    label: "Rebuttal",
    options: [{ value: true, label: "Has rebuttal" }, { value: false, label: "No rebuttal" }],
  },
];

// Conference rankings, best tier first. Each list gets an "at least this tier" filter.
// Venues the list doesn't rank (or ranks only "National") never pass that filter.
const RANK_LISTS = [
  { list: "ccf", label: "CCF rank", tiers: ["A", "B", "C"] },
  { list: "core", label: "CORE rank", tiers: ["A*", "A", "B", "C"] },
];

// true if `tier` is `minimumTier` or better, e.g. meetsRank("ccf", "A", "B") -> true
function meetsRank(list, tier, minimumTier) {
  const tiers = RANK_LISTS.find((entry) => entry.list === list).tiers;
  const position = tiers.indexOf(tier);
  return position !== -1 && position <= tiers.indexOf(minimumTier);
}


// -----------------------------------------------------------------------------
// Date helpers
// -----------------------------------------------------------------------------

// "2027-04-08" -> Date. Uses noon so time zones never shift the day.
function parseDate(isoString) {
  if (!isoString) {
    return null;
  }
  return new Date(isoString + "T12:00:00");
}

// Date -> "2027-04-08", in local time.
function toIsoString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(date, numberOfDays) {
  return new Date(date.getTime() + numberOfDays * ONE_DAY_MS);
}

function daysBetween(fromDate, toDate) {
  return Math.round((toDate - fromDate) / ONE_DAY_MS);
}

// Date -> "Apr 8 '27" (or "Apr 8" without the year)
function formatDate(date, includeYear = true) {
  if (!date) {
    return "—";
  }
  const monthAndDay = date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (!includeYear) {
    return monthAndDay;
  }
  const shortYear = String(date.getFullYear()).slice(2);
  return `${monthAndDay} '${shortYear}`;
}

const TODAY = parseDate(toIsoString(new Date()));


// -----------------------------------------------------------------------------
// Deadline time zones
// -----------------------------------------------------------------------------

// "AoE" -> -12, "UTC" -> 0, "UTC-4" -> -4, "UTC+5:30" -> 5.5
function utcOffsetHours(timezone) {
  if (timezone === "AoE") {
    return -12; // Anywhere on Earth: the last place on Earth where it is still that day
  }
  if (timezone === "UTC") {
    return 0;
  }
  const [, sign, hours, minutes] = timezone.match(/^UTC([+-])(\d{1,2})(?::(\d{2}))?$/);
  const offset = Number(hours) + Number(minutes || 0) / 60;
  return sign === "-" ? -offset : offset;
}

// The exact moment a deadline closes, or null if the time zone is unknown.
function deadlineMoment(conference, isoDate) {
  if (!isoDate || !conference.deadlineTimezone) {
    return null;
  }
  const [year, month, day] = isoDate.split("-").map(Number);
  const [hour, minute] = conference.deadlineTime.split(":").map(Number);
  const asIfUtc = Date.UTC(year, month - 1, day, hour, minute);
  return new Date(asIfUtc - utcOffsetHours(conference.deadlineTimezone) * 60 * 60 * 1000);
}

// "23:59 AoE"
function deadlineTimeLabel(conference) {
  return `${conference.deadlineTime} ${conference.deadlineTimezone}`;
}

// "Wed, Apr 2, 6:59 AM" in the visitor's own time zone.
function formatLocalTime(moment) {
  return moment.toLocaleString("en-US", {
    weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
}


// -----------------------------------------------------------------------------
// Small HTML helpers
// -----------------------------------------------------------------------------

// Escape text before putting it inside HTML.
function escapeHtml(text) {
  if (text === null || text === undefined) {
    return "";
  }
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function element(id) {
  return document.getElementById(id);
}


// -----------------------------------------------------------------------------
// Conference data
// -----------------------------------------------------------------------------

// Turn the raw data into objects with real Date fields and a unique id.
function prepareConference(raw) {
  const cycleSuffix = raw.cycle ? "-" + raw.cycle.replaceAll(" ", "") : "";
  return {
    ...raw,
    id: `${raw.name}-${raw.year}${cycleSuffix}`,
    abstractDate: parseDate(raw.abstractDeadline),
    paperDate: parseDate(raw.paperDeadline),
    notificationDate: parseDate(raw.notification),
    conferenceStart: parseDate(raw.confStart),
    conferenceEnd: parseDate(raw.confEnd || raw.confStart),
  };
}

const conferences = CONFERENCES.map(prepareConference);

// e.g. "SPAA '27 · Cycle 2"
function displayName(conference) {
  const shortYear = String(conference.year).slice(2);
  let name = `${conference.name} '${shortYear}`;
  if (conference.cycle) {
    name += ` · ${conference.cycle}`;
  }
  return name;
}

// The first deadline you have to hit: the abstract deadline if there is one.
function firstDeadline(conference) {
  return conference.abstractDate || conference.paperDate;
}

// One entry per venue name (for the "Rejected from" dropdown).
function listUniqueVenues() {
  const venuesByName = new Map();
  for (const conference of conferences) {
    if (!venuesByName.has(conference.name)) {
      venuesByName.set(conference.name, conference);
    }
  }
  return [...venuesByName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const venues = listUniqueVenues();


// -----------------------------------------------------------------------------
// Settings
//
// Settings are kept in two places:
//   - the page URL, so you can share a link that opens on the same view
//   - localStorage, so a plain visit picks up where you left off
// A link with settings in it wins: it opens exactly the shared view.
// -----------------------------------------------------------------------------

function defaultSettings() {
  return {
    rejectedVenue: "", // "" = no venue picked yet
    // Which round of the rejected venue: a conference id, "today" (a round not in the
    // data, rejected today), or "" = the round decided closest to today.
    rejectedRoundId: "",
    // Main area of the paper, a CATEGORIES key; "" = the rejected venue's main area.
    paperTopic: "",
    turnaroundWeeks: 0,
    sortBy: "relevance",
    hideImpossibleDeadlines: false,
    selectedCategories: new Set(),
    // null means "pick the best matches automatically"
    timelineConferenceIds: null,
    deadlineFrom: "",
    deadlineTo: "",
    // Hide conferences whose fit (0-100) is below this. 0 = off. Needs a rejected venue.
    minimumFit: 0,
    // field -> chosen value, e.g. { arxivAllowed: true }. Missing field = "Any".
    policyFilters: {},
    // Keep conferences whose policy is unknown (null) when a policy filter is set.
    includeUnknownPolicies: false,
    // list -> lowest tier you'd accept, e.g. { ccf: "B", core: "A" }. Missing list = "Any".
    minimumRanks: {},
    searchText: "",
    expandedConferenceIds: new Set(),
  };
}

function loadSettings() {
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.size > 0) {
    return settingsFromUrl(urlParams);
  }
  return settingsFromStorage();
}

function settingsFromStorage() {
  const loaded = defaultSettings();
  const saved = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || "{}");

  loaded.rejectedVenue = saved.rejectedVenue ?? loaded.rejectedVenue;
  loaded.rejectedRoundId = saved.rejectedRoundId ?? "";
  loaded.paperTopic = Object.hasOwn(CATEGORIES, saved.paperTopic ?? "") ? saved.paperTopic : "";
  loaded.turnaroundWeeks = saved.turnaroundWeeks ?? loaded.turnaroundWeeks;
  loaded.sortBy = saved.sortBy ?? loaded.sortBy;
  loaded.hideImpossibleDeadlines = saved.hideImpossibleDeadlines ?? loaded.hideImpossibleDeadlines;
  loaded.selectedCategories = new Set(saved.selectedCategories ?? []);
  loaded.timelineConferenceIds = saved.timelineConferenceIds ? new Set(saved.timelineConferenceIds) : null;
  loaded.deadlineFrom = saved.deadlineFrom ?? "";
  loaded.minimumFit = clampFit(saved.minimumFit);
  loaded.deadlineTo = saved.deadlineTo ?? "";
  // Keep only filters that still exist (field names can change between versions).
  for (const filter of POLICY_FILTERS) {
    if (saved.policyFilters && filter.field in saved.policyFilters) {
      loaded.policyFilters[filter.field] = saved.policyFilters[filter.field];
    }
  }
  loaded.includeUnknownPolicies = saved.includeUnknownPolicies ?? false;
  loaded.minimumRanks = saved.minimumRanks ?? {};
  return loaded;
}

function saveSettings() {
  const toSave = {
    rejectedVenue: settings.rejectedVenue,
    rejectedRoundId: settings.rejectedRoundId,
    paperTopic: settings.paperTopic,
    turnaroundWeeks: settings.turnaroundWeeks,
    sortBy: settings.sortBy,
    hideImpossibleDeadlines: settings.hideImpossibleDeadlines,
    selectedCategories: [...settings.selectedCategories],
    deadlineFrom: settings.deadlineFrom,
    minimumFit: settings.minimumFit,
    deadlineTo: settings.deadlineTo,
    policyFilters: settings.policyFilters,
    includeUnknownPolicies: settings.includeUnknownPolicies,
    minimumRanks: settings.minimumRanks,
    timelineConferenceIds: settings.timelineConferenceIds ? [...settings.timelineConferenceIds] : null,
  };
  localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(toSave));
  updateUrl();
}


// ---------- Settings in the URL ----------
//
// Example: ?rejected=IPDPS&weeks=3&cats=hpc,parallel&arxiv=true&from=2027-01-01
// Only settings that differ from the defaults are written, to keep links short.

// URL parameter name for each policy filter field.
const POLICY_FILTER_PARAMS = {
  arxivAllowed: "arxiv",
  appendix: "appendix",
  refsInLimit: "refs",
  blind: "review",
  rebuttal: "rebuttal",
};

function settingsFromUrl(urlParams) {
  const loaded = defaultSettings();

  if (urlParams.has("rejected")) {
    loaded.rejectedVenue = urlParams.get("rejected");
  }
  if (urlParams.has("round")) {
    loaded.rejectedRoundId = urlParams.get("round");
  }
  if (Object.hasOwn(CATEGORIES, urlParams.get("topic") ?? "")) {
    loaded.paperTopic = urlParams.get("topic");
  }
  if (urlParams.has("weeks")) {
    loaded.turnaroundWeeks = Math.max(0, Number(urlParams.get("weeks")) || 0);
  }
  if (urlParams.has("sort")) {
    loaded.sortBy = urlParams.get("sort");
  }
  if (urlParams.get("unknown") === "1") {
    loaded.includeUnknownPolicies = true;
  }
  if (urlParams.get("hide") === "1") {
    loaded.hideImpossibleDeadlines = true;
  }
  if (urlParams.has("cats")) {
    loaded.selectedCategories = new Set(splitList(urlParams.get("cats")));
  }
  if (urlParams.has("show")) {
    loaded.timelineConferenceIds = new Set(splitList(urlParams.get("show")));
  }
  loaded.deadlineFrom = urlParams.get("from") ?? "";
  loaded.minimumFit = clampFit(urlParams.get("fit"));
  loaded.deadlineTo = urlParams.get("to") ?? "";
  loaded.searchText = (urlParams.get("q") ?? "").toLowerCase();

  // Rank filters: ?ccf=B&core=A
  for (const { list, tiers } of RANK_LISTS) {
    const tier = urlParams.get(list);
    if (tiers.includes(tier)) {
      loaded.minimumRanks[list] = tier;
    }
  }

  // Policy filters: find the option whose value matches the text in the URL.
  for (const filter of POLICY_FILTERS) {
    const text = urlParams.get(POLICY_FILTER_PARAMS[filter.field]);
    const option = filter.options.find((option) => String(option.value) === text);
    if (option) {
      loaded.policyFilters[filter.field] = option.value;
    }
  }
  return loaded;
}

// Any input -> a whole number from 0 to 100 (bad input -> 0, i.e. no filter).
function clampFit(value) {
  return Math.min(100, Math.max(0, Math.round(Number(value) || 0)));
}

// "a,b,,c" -> ["a", "b", "c"]
function splitList(text) {
  return text.split(",").filter((item) => item !== "");
}

// Rewrite the address bar to match the current settings (without adding history entries).
function updateUrl() {
  const defaults = defaultSettings();
  const urlParams = new URLSearchParams();

  if (settings.rejectedVenue !== defaults.rejectedVenue) {
    urlParams.set("rejected", settings.rejectedVenue);
  }
  if (settings.rejectedRoundId) {
    urlParams.set("round", settings.rejectedRoundId);
  }
  if (settings.paperTopic) {
    urlParams.set("topic", settings.paperTopic);
  }
  if (settings.turnaroundWeeks !== defaults.turnaroundWeeks) {
    urlParams.set("weeks", settings.turnaroundWeeks);
  }
  if (settings.sortBy !== defaults.sortBy) {
    urlParams.set("sort", settings.sortBy);
  }
  if (settings.hideImpossibleDeadlines) {
    urlParams.set("hide", "1");
  }
  if (settings.includeUnknownPolicies) {
    urlParams.set("unknown", "1");
  }
  if (settings.selectedCategories.size > 0) {
    urlParams.set("cats", [...settings.selectedCategories].join(","));
  }
  if (settings.timelineConferenceIds !== null) {
    urlParams.set("show", [...settings.timelineConferenceIds].join(","));
  }
  if (settings.minimumFit) {
    urlParams.set("fit", settings.minimumFit);
  }
  if (settings.deadlineFrom) {
    urlParams.set("from", settings.deadlineFrom);
  }
  if (settings.deadlineTo) {
    urlParams.set("to", settings.deadlineTo);
  }
  if (settings.searchText) {
    urlParams.set("q", settings.searchText);
  }
  for (const [field, value] of Object.entries(settings.policyFilters)) {
    urlParams.set(POLICY_FILTER_PARAMS[field], String(value));
  }
  for (const [list, tier] of Object.entries(settings.minimumRanks)) {
    urlParams.set(list, tier);
  }

  // URLSearchParams escapes commas; leave them readable.
  const query = urlParams.toString().replaceAll("%2C", ",");
  const newUrl = window.location.pathname + (query ? "?" + query : "");
  window.history.replaceState(null, "", newUrl);
}

// Copy the current link, and briefly show "Copied!" on the button.
async function copyShareLink() {
  const button = element("copyLink");
  try {
    await navigator.clipboard.writeText(window.location.href);
    button.textContent = "Copied!";
  } catch {
    // Clipboard can be blocked (e.g. on file:// pages); the address bar has the link anyway.
    button.textContent = "Copy it from the address bar";
  }
  setTimeout(() => {
    button.textContent = "Copy link to this view";
  }, 2000);
}

const settings = loadSettings();


// -----------------------------------------------------------------------------
// Relevance and feasibility
// -----------------------------------------------------------------------------

function getRejectedVenue() {
  return venues.find((venue) => venue.name === settings.rejectedVenue) || null;
}

function isRejectedVenue(conference) {
  return conference.name === settings.rejectedVenue;
}

// The paper's areas and how much each counts, as a Map like tagWeights gives.
// No topic picked: the rejected venue's categories (tagWeights).
// A topic picked: it is the paper's main area and carries 3/4 of the weight; the
// venue's other categories share the last 1/4. A venue's tags describe the venue,
// not your paper, so they must not outvote what you said the paper is about:
// IPDPS [parallel, hpc, distributed, perf] + topic arch -> arch 3, the rest 0.25 each.
function paperWeights() {
  const venueCategories = getRejectedVenue()?.categories ?? [];
  if (!settings.paperTopic) {
    return tagWeights(venueCategories);
  }
  const others = venueCategories.filter((tag) => tag !== settings.paperTopic);
  const weights = new Map([[settings.paperTopic, 3]]);
  for (const tag of others) {
    weights.set(tag, 1 / others.length);
  }
  return weights;
}

// How well a conference covers the topics of your paper (see paperWeights), from 0 to 1.
//
// Each conference has a list of category tags, most important first.
// The first tag is a venue's main area, so it counts three times.
// The score is: (weighted coverage of the rejected venue's tags) / (their total weight).
// Broad venues like SC are not penalized for covering extra topics.
//
// A rejected tag is covered fully by the same tag (a third, if it is the rejected
// venue's main area but not the candidate's), and partly by related areas
// (RELATED_CATEGORIES). Several partial matches add up, but never past full
// coverage: coverage = 1 - product of (1 - match) over the candidate's tags.
// Without this, a venue with a single tag (MICRO: arch) scores 0 against
// everything that doesn't also say "arch", even SC.
function relevanceScore(conference) {
  const rejectedVenue = getRejectedVenue();
  if (!rejectedVenue) {
    return 0;
  }

  const rejectedWeights = paperWeights();
  const candidateWeights = tagWeights(conference.categories);

  let shared = 0;
  let total = 0;
  for (const [tag, rejectedWeight] of rejectedWeights) {
    let missed = 1;
    for (const [candidateTag, candidateWeight] of candidateWeights) {
      const match = categoryRelatedness(tag, candidateTag) * Math.min(rejectedWeight, candidateWeight) / rejectedWeight;
      missed *= 1 - match;
    }
    shared += rejectedWeight * (1 - missed);
    total += rejectedWeight;
  }
  return total === 0 ? 0 : shared / total;
}

// How much a paper in one area could fit a venue in another, from 0 to 1.
// Symmetric; pairs not listed are 0. A judgment call, not data: tune freely.
const RELATED_CATEGORIES = {
  arch: { hpc: 0.3, parallel: 0.3, compilers: 0.5, perf: 0.5, mlsys: 0.4, os: 0.3, storage: 0.2, networking: 0.2 },
  hpc: { parallel: 0.6, perf: 0.5, distributed: 0.4, storage: 0.3, networking: 0.3, mlsys: 0.3, compilers: 0.3, cloud: 0.2 },
  parallel: { distributed: 0.5, theory: 0.5, compilers: 0.4, perf: 0.4, mlsys: 0.3 },
  distributed: { cloud: 0.6, networking: 0.4, storage: 0.4, os: 0.4, mlsys: 0.4, databases: 0.3 },
  os: { storage: 0.5, cloud: 0.4, networking: 0.3, perf: 0.3, compilers: 0.2 },
  cloud: { networking: 0.4, storage: 0.3, mlsys: 0.3, databases: 0.2 },
  storage: { databases: 0.5 },
  compilers: { mlsys: 0.4 },
  databases: { theory: 0.2 },
};

function categoryRelatedness(a, b) {
  if (a === b) {
    return 1;
  }
  return RELATED_CATEGORIES[a]?.[b] ?? RELATED_CATEGORIES[b]?.[a] ?? 0;
}

// ["hpc", "parallel"] -> Map { hpc: 3, parallel: 1 }
function tagWeights(tags) {
  const weights = new Map();
  tags.forEach((tag, index) => {
    weights.set(tag, index === 0 ? 3 : 1);
  });
  return weights;
}

// When you were rejected: the decision date of the round that rejected you
// (see findRejectedEdition), or today if that round isn't in the data.
function rejectionDate() {
  return findRejectedEdition()?.notificationDate || TODAY;
}

// The date from which you could realistically submit again.
function readyToResubmitDate() {
  return addDays(rejectionDate(), settings.turnaroundWeeks * 7);
}

// "passed":  the deadline is already over
// "too-soon": the deadline is before you'd be ready to resubmit
// "ok":      you can make it
function deadlineStatus(conference) {
  const deadline = firstDeadline(conference);
  if (deadline < TODAY) {
    return "passed";
  }
  if (deadline < readyToResubmitDate()) {
    return "too-soon";
  }
  return "ok";
}


// -----------------------------------------------------------------------------
// Filtering and sorting
// -----------------------------------------------------------------------------

function matchesFilters(conference) {
  if (settings.selectedCategories.size > 0) {
    const hasSelectedCategory = conference.categories.some((tag) => settings.selectedCategories.has(tag));
    if (!hasSelectedCategory) {
      return false;
    }
  }

  if (settings.searchText) {
    const searchableText = [conference.name, conference.fullName, conference.location, conference.cycle, ...conference.categories]
      .join(" ")
      .toLowerCase();
    if (!searchableText.includes(settings.searchText)) {
      return false;
    }
  }

  if (settings.hideImpossibleDeadlines && !isRejectedVenue(conference)) {
    if (deadlineStatus(conference) !== "ok") {
      return false;
    }
  }

  // Same rounding as the Fit column, so "at least 70" keeps a venue showing 70.
  if (settings.minimumFit && getRejectedVenue() && !isRejectedVenue(conference)) {
    if (Math.round(relevanceScore(conference) * 100) < settings.minimumFit) {
      return false;
    }
  }

  // Paper deadline range. Dates are "YYYY-MM-DD" strings, so they compare correctly as text.
  if (settings.deadlineFrom && conference.paperDeadline < settings.deadlineFrom) {
    return false;
  }
  if (settings.deadlineTo && conference.paperDeadline > settings.deadlineTo) {
    return false;
  }

  // The venue that rejected you stays listed for reference, whatever its rank.
  if (!isRejectedVenue(conference)) {
    for (const [list, minimumTier] of Object.entries(settings.minimumRanks)) {
      if (!meetsRank(list, conference.rank[list], minimumTier)) {
        return false;
      }
    }
  }

  for (const [field, wantedValue] of Object.entries(settings.policyFilters)) {
    const value = conference.policy[field];
    const isUnknown = value === null;
    if (isUnknown && settings.includeUnknownPolicies) {
      continue;
    }
    if (value !== wantedValue) {
      return false;
    }
  }

  return true;
}

// Lower number = shown first.
const STATUS_ORDER = { "ok": 0, "too-soon": 1, "passed": 2 };

const SORTERS = {
  // Reachable deadlines first, then the most similar venues, then the soonest.
  relevance(a, b) {
    if (isRejectedVenue(a) !== isRejectedVenue(b)) {
      return isRejectedVenue(a) ? 1 : -1;
    }
    const statusDifference = STATUS_ORDER[deadlineStatus(a)] - STATUS_ORDER[deadlineStatus(b)];
    if (statusDifference !== 0) {
      return statusDifference;
    }
    const relevanceDifference = relevanceScore(b) - relevanceScore(a);
    if (relevanceDifference !== 0) {
      return relevanceDifference;
    }
    return a.paperDate - b.paperDate;
  },

  // Upcoming deadlines in order, passed ones at the bottom.
  deadline(a, b) {
    const aPassed = deadlineStatus(a) === "passed";
    const bPassed = deadlineStatus(b) === "passed";
    if (aPassed !== bPassed) {
      return aPassed ? 1 : -1;
    }
    return firstDeadline(a) - firstDeadline(b);
  },

  notification(a, b) {
    return dateOrFarFuture(a.notificationDate) - dateOrFarFuture(b.notificationDate);
  },

  conference(a, b) {
    return dateOrFarFuture(a.conferenceStart) - dateOrFarFuture(b.conferenceStart);
  },

  // Most pages first; unknown page limits last.
  pageLimit(a, b) {
    return (b.policy.pageLimit ?? -1) - (a.policy.pageLimit ?? -1);
  },

  name(a, b) {
    return a.name.localeCompare(b.name) || a.paperDate - b.paperDate;
  },
};

// "Relevance" needs a rejected venue to compare against; without one, sort by deadline.
// settings.sortBy is left alone, so picking a venue brings relevance back.
function effectiveSort() {
  const sortBy = SORTERS[settings.sortBy] ? settings.sortBy : "relevance";
  if (sortBy === "relevance" && !getRejectedVenue()) {
    return "deadline";
  }
  return sortBy;
}

// Unknown dates sort last.
function dateOrFarFuture(date) {
  return date ? date.getTime() : Infinity;
}

function getVisibleConferences() {
  const visible = conferences.filter(matchesFilters);
  // Fall back to relevance if the sort name is unknown (e.g. a mistyped link).
  visible.sort(SORTERS[effectiveSort()]);
  return visible;
}

// The default timeline: the most relevant conferences you can still make,
// among those that pass the current filters, at most one round per edition.
// Nothing until a rejected venue is picked: with no fit to rank by and no
// rejection date, the "top 6" would just be the next 6 deadlines.
function automaticTimelinePicks() {
  if (!getRejectedVenue()) {
    return new Set();
  }
  const candidates = getVisibleConferences().filter(
    (conference) => !isRejectedVenue(conference) && deadlineStatus(conference) === "ok"
  );
  candidates.sort((a, b) => relevanceScore(b) - relevanceScore(a) || a.paperDate - b.paperDate);
  // One round per edition (e.g. only the earliest makeable SIGMOD '28 round),
  // so venues with many rounds don't fill every slot.
  const seenEditions = new Set();
  const onePerEdition = candidates.filter((conference) => {
    const key = editionKey(conference);
    if (seenEditions.has(key)) {
      return false;
    }
    seenEditions.add(key);
    return true;
  });
  const topPicks = onePerEdition.slice(0, NUMBER_OF_AUTO_PICKS);
  return new Set(topPicks.map((conference) => conference.id));
}

// -----------------------------------------------------------------------------
// Resubmission chain
// -----------------------------------------------------------------------------
//
// A paper can only be under review at one venue at a time. So each conference
// is a "job" that occupies the paper from its paper deadline until its
// notification. Registering an abstract while still under review elsewhere is
// fine: only the full paper submission has to come after the notification. After a rejection you need `turnaroundWeeks` to revise before
// the next deadline. We want the longest sequence of venues you could try one
// after another if every one of them rejects you, chosen from the conferences
// you ticked.
//
// Each venue appears at most once: after a rejection, venues with rounds or
// rolling deadlines (SIGMOD, VLDB, ASPLOS, ...) bar the paper from their later
// rounds, usually for a year. That rule makes this more than plain interval
// scheduling, so it searches every chain. The ticked list is short and chains are
// only a few steps long, so that stays fast.
//
// "Best" means the most venues; ties go to the higher total relevance, then the
// higher total rank (see rankPoints), then the earlier finish.

// Both lists count equally: each list's top tier is worth 1 and the rest are
// evenly spaced below it. CORE A* 1, A 0.75, B 0.5, C 0.25; CCF A 1, B 0.67, C 0.33.
// Unranked / "National" = 0. A venue's points are the sum over both lists.
function rankPoints(conference) {
  let points = 0;
  for (const { list, tiers } of RANK_LISTS) {
    const position = tiers.indexOf(conference.rank[list]);
    if (position !== -1) {
      points += (tiers.length - position) / tiers.length;
    }
  }
  return points;
}

function resubmissionChain(tickedConferences) {
  const gapDays = settings.turnaroundWeeks * 7;
  const candidates = tickedConferences
    .filter((conference) => !isRejectedVenue(conference))
    .filter((conference) => deadlineStatus(conference) === "ok")
    .filter((conference) => conference.notificationDate); // need a known end
  candidates.sort((a, b) => a.notificationDate - b.notificationDate);

  let bestChain = [];
  let bestScore = null;
  const usedVenues = new Set();
  const chain = [];

  // Try every way to extend `chain` with a later conference at a venue not used yet.
  function extend(score, startIndex) {
    if (chain.length > 0 && (bestScore === null || isBetterChain(score, bestScore))) {
      bestChain = [...chain];
      bestScore = score;
    }
    const last = chain[chain.length - 1];
    // A later step has a later notification, so only look further down the sorted list.
    for (let index = startIndex; index < candidates.length; index++) {
      const conference = candidates[index];
      if (usedVenues.has(conference.name)) {
        continue;
      }
      // Still under review at the last venue (or revising) when this deadline hits.
      if (last && addDays(last.notificationDate, gapDays) > conference.paperDate) {
        continue;
      }
      chain.push(conference);
      usedVenues.add(conference.name);
      extend({
        count: score.count + 1,
        relevance: score.relevance + relevanceScore(conference),
        rank: score.rank + rankPoints(conference),
      }, index + 1);
      usedVenues.delete(conference.name);
      chain.pop();
    }
  }
  extend({ count: 0, relevance: 0, rank: 0 }, 0);
  return bestChain;
}

// Chains are found in order of notification date and only a strictly better one
// replaces the best so far, so equal chains prefer the one found first.
function isBetterChain(a, b) {
  if (a.count !== b.count) {
    return a.count > b.count;
  }
  if (Math.abs(a.relevance - b.relevance) > 1e-9) {
    return a.relevance > b.relevance;
  }
  return a.rank > b.rank + 1e-9;
}

function renderChainSummary(chain, numberTicked) {
  const summary = element("chainSummary");
  // Nothing ticked: the empty timeline already says what to do.
  summary.hidden = numberTicked === 0;
  if (summary.hidden) {
    return;
  }
  if (chain.length === 0) {
    summary.innerHTML = "No chain possible: none of the ticked conferences has a reachable deadline and a known notification date.";
    return;
  }
  const steps = chain.map((conference) =>
    `<b>${escapeHtml(displayName(conference))}</b> <small>(paper ${formatDate(conference.paperDate, false)} → notified ${formatDate(conference.notificationDate, false)})</small>`
  );
  const guessed = chain.some((conference) => conference.estimated)
    ? ` <span class="est">includes guessed dates</span>`
    : "";
  summary.innerHTML =
    `Longest chain from your ${numberTicked} ticked (${chain.length} venue${chain.length === 1 ? "" : "s"}, ` +
    `${settings.turnaroundWeeks} wk to revise between each): ${steps.join(" → ")}${guessed}`;
}

function getTimelineConferenceIds() {
  return settings.timelineConferenceIds ?? automaticTimelinePicks();
}


// -----------------------------------------------------------------------------
// Controls
// -----------------------------------------------------------------------------

function setUpControls() {
  const venueOptions = venues.map(
    (venue) => `<option value="${escapeHtml(venue.name)}" title="${escapeHtml(venue.fullName)}">${escapeHtml(venue.name)}</option>`
  );
  element("rejected").innerHTML = `<option value="">— pick a venue —</option>` + venueOptions.join("");

  // Show the saved settings.
  element("rejected").value = settings.rejectedVenue;
  const topicOptions = Object.entries(CATEGORIES).map(
    ([key, name]) => `<option value="${escapeHtml(key)}">${escapeHtml(name)}</option>`
  );
  element("paperTopic").innerHTML = `<option value="">Same as the venue's main area</option>` + topicOptions.join("");
  element("paperTopic").value = settings.paperTopic;
  element("turnaround").value = settings.turnaroundWeeks;
  element("sort").value = settings.sortBy;
  element("q").value = settings.searchText;
  element("copyLink").addEventListener("click", copyShareLink);
  element("startOver").addEventListener("click", startOver);
  element("hideInfeasible").checked = settings.hideImpossibleDeadlines;

  // Update settings when a control changes, then redraw.
  onChange("rejected", "change", (event) => {
    settings.rejectedVenue = event.target.value;
    settings.rejectedRoundId = "";
    markTimelineStale();
  });
  onChange("rejectedRound", "change", (event) => {
    settings.rejectedRoundId = event.target.value;
    markTimelineStale();
  });
  onChange("paperTopic", "change", (event) => {
    settings.paperTopic = event.target.value;
    markTimelineStale();
  });
  onChange("turnaround", "input", (event) => {
    settings.turnaroundWeeks = Math.max(0, Number(event.target.value) || 0);
  });
  onChange("sort", "change", (event) => {
    settings.sortBy = event.target.value;
  });
  onChange("hideInfeasible", "change", (event) => {
    settings.hideImpossibleDeadlines = event.target.checked;
  });
  onChange("q", "input", (event) => {
    settings.searchText = event.target.value.toLowerCase();
  });
  onChange("autoPick", "click", () => {
    settings.timelineConferenceIds = null;
    timelineIsStale = false;
  });
  onChange("chainPick", "click", () => {
    // Untick everything that isn't part of the chain.
    const ticked = getVisibleConferences().filter((conference) => getTimelineConferenceIds().has(conference.id));
    settings.timelineConferenceIds = new Set(resubmissionChain(ticked).map((conference) => conference.id));
  });
  onChange("clearPick", "click", () => {
    settings.timelineConferenceIds = new Set();
    timelineIsStale = false;
  });

  element("deadlineFrom").value = settings.deadlineFrom;
  element("minimumFit").value = settings.minimumFit || "";
  onChange("minimumFit", "input", (event) => {
    settings.minimumFit = clampFit(event.target.value);
  });
  element("deadlineTo").value = settings.deadlineTo;
  onChange("deadlineFrom", "change", (event) => {
    settings.deadlineFrom = event.target.value;
  });
  onChange("deadlineTo", "change", (event) => {
    settings.deadlineTo = event.target.value;
  });

  setUpRankFilters();
  setUpPolicyFilters();
  element("includeUnknown").checked = settings.includeUnknownPolicies;
  onChange("includeUnknown", "change", (event) => {
    settings.includeUnknownPolicies = event.target.checked;
  });
  onChange("resetFilters", "click", resetFilters);

  element("tags").addEventListener("click", handleCategoryClick);
  element("table").addEventListener("click", handlePolicyToggle);
  element("table").addEventListener("click", handleRoundsToggle);
  element("table").addEventListener("change", handleTimelineCheckbox);
  element("table").addEventListener("change", handleCalendarCheckbox);
  element("table").addEventListener("click", handleCalendarDownload);
}

// Forget everything: saved settings and the settings in the address.
// Reloading the bare page then shows exactly what a first visit shows.
function startOver() {
  if (!confirm("Reset every setting, filter and tick to the defaults?")) {
    return;
  }
  localStorage.removeItem(SETTINGS_STORAGE_KEY);
  window.location.href = window.location.pathname;
}

// One "at least" dropdown per ranking list: Any / A* only / A or better / ...
function setUpRankFilters() {
  const container = element("rankFilters");
  for (const { list, label, tiers } of RANK_LISTS) {
    const options = tiers.map((tier, index) => {
      const text = index === 0 ? `${tier} only` : `${tier} or better`;
      return `<option value="${escapeHtml(tier)}">${text}</option>`;
    });
    container.insertAdjacentHTML("beforeend", `
      <label>${escapeHtml(label)}
        <select data-rank-list="${list}"><option value="">Any</option>${options.join("")}</select>
      </label>`);
  }

  container.addEventListener("change", (event) => {
    const list = event.target.dataset.rankList;
    if (event.target.value === "") {
      delete settings.minimumRanks[list];
    } else {
      settings.minimumRanks[list] = event.target.value;
    }
    saveSettings();
    render();
  });
}

function renderRankFilters() {
  for (const select of element("rankFilters").querySelectorAll("select")) {
    const tier = settings.minimumRanks[select.dataset.rankList];
    select.value = tier ?? "";
    select.classList.toggle("active", tier !== undefined);
  }
}

// Builds one <select> per entry in POLICY_FILTERS.
function setUpPolicyFilters() {
  const container = element("policyFilters");

  POLICY_FILTERS.forEach((filter, filterIndex) => {
    // <option> values are strings, so store the option's position and look the real value up.
    const options = filter.options
      .map((option, optionIndex) => `<option value="${optionIndex}">${escapeHtml(option.label)}</option>`)
      .join("");
    container.insertAdjacentHTML("beforeend", `
      <label>${escapeHtml(filter.label)}
        <select data-filter-index="${filterIndex}"><option value="">Any</option>${options}</select>
      </label>`);
  });

  container.addEventListener("change", (event) => {
    const filter = POLICY_FILTERS[event.target.dataset.filterIndex];
    if (event.target.value === "") {
      delete settings.policyFilters[filter.field];
    } else {
      settings.policyFilters[filter.field] = filter.options[event.target.value].value;
    }
    saveSettings();
    render();
  });
}

function resetFilters() {
  settings.selectedCategories.clear();
  settings.deadlineFrom = "";
  settings.deadlineTo = "";
  settings.minimumFit = 0;
  settings.policyFilters = {};
  settings.minimumRanks = {};
  settings.includeUnknownPolicies = false;
  settings.searchText = "";
  settings.hideImpossibleDeadlines = false;
  element("deadlineFrom").value = "";
  element("deadlineTo").value = "";
  element("minimumFit").value = "";
  element("q").value = "";
  element("hideInfeasible").checked = false;
  element("includeUnknown").checked = false;
}

// Make each policy dropdown show the current setting, highlighted when in use.
function renderPolicyFilters() {
  // "Include unknown" only changes anything once a policy filter is set.
  const hasPolicyFilter = Object.keys(settings.policyFilters).length > 0;
  element("includeUnknown").disabled = !hasPolicyFilter;
  element("includeUnknownLabel").title = hasPolicyFilter
    ? "Many calls for papers don't state every policy"
    : "Set a policy filter (arXiv, appendix, …) first: this only affects those";
  for (const select of element("policyFilters").querySelectorAll("select")) {
    const filter = POLICY_FILTERS[select.dataset.filterIndex];
    const isActive = filter.field in settings.policyFilters;
    if (isActive) {
      const wanted = settings.policyFilters[filter.field];
      select.value = String(filter.options.findIndex((option) => option.value === wanted));
    } else {
      select.value = "";
    }
    select.classList.toggle("active", isActive);
  }
}

// True when the venue or round changed after you ticked conferences yourself: your
// ticks are kept, and "Pick top 6" is highlighted to re-pick for the new choice.
// Automatic picks (nothing ticked by hand) follow the change on their own.
let timelineIsStale = false;

function markTimelineStale() {
  if (settings.timelineConferenceIds !== null) {
    timelineIsStale = true;
  }
}

function renderPickButton() {
  const button = element("autoPick");
  button.disabled = !getRejectedVenue();
  if (button.disabled) {
    button.classList.remove("attention");
    button.title = "Pick the venue that rejected you first: the top 6 are ranked by fit to it";
    return;
  }
  button.classList.toggle("attention", timelineIsStale);
  button.title = timelineIsStale
    ? "You changed the venue or round: replace your ticks with the top 6 for it"
    : "Replace your ticks with the 6 most relevant conferences you can still make";
}

function onChange(elementId, eventName, updateSettings) {
  element(elementId).addEventListener(eventName, (event) => {
    updateSettings(event);
    saveSettings();
    render();
  });
}

function handleCategoryClick(event) {
  const category = event.target.dataset.category;
  if (category === undefined) {
    return;
  }
  if (category === "") {
    settings.selectedCategories.clear();
  } else if (settings.selectedCategories.has(category)) {
    settings.selectedCategories.delete(category);
  } else {
    settings.selectedCategories.add(category);
  }
  saveSettings();
  render();
}

function handleRoundsToggle(event) {
  const key = event.target.dataset.toggleRounds;
  if (!key) {
    return;
  }
  if (expandedEditions.has(key)) {
    expandedEditions.delete(key);
  } else {
    expandedEditions.add(key);
  }
  render();
}

function handlePolicyToggle(event) {
  const conferenceId = event.target.dataset.togglePolicy;
  if (!conferenceId) {
    return;
  }
  if (settings.expandedConferenceIds.has(conferenceId)) {
    settings.expandedConferenceIds.delete(conferenceId);
  } else {
    settings.expandedConferenceIds.add(conferenceId);
  }
  render();
}

function handleTimelineCheckbox(event) {
  const conferenceId = event.target.dataset.timelineId;
  if (!conferenceId) {
    return;
  }
  // The first manual change freezes the automatic picks so you can edit them.
  if (settings.timelineConferenceIds === null) {
    settings.timelineConferenceIds = automaticTimelinePicks();
  }
  if (event.target.checked) {
    settings.timelineConferenceIds.add(conferenceId);
  } else {
    settings.timelineConferenceIds.delete(conferenceId);
  }
  saveSettings();
  render();
}

function renderCategoryButtons() {
  const rejectedVenue = getRejectedVenue();
  const buttons = [];

  for (const [key, name] of Object.entries(CATEGORIES)) {
    const classes = ["tag"];
    if (settings.selectedCategories.has(key)) {
      classes.push("on");
    }
    const isRejectedVenueCategory = rejectedVenue && rejectedVenue.categories.includes(key);
    if (isRejectedVenueCategory) {
      classes.push("match");
    }
    const tooltip = isRejectedVenueCategory ? `a category of ${rejectedVenue.name}` : "";
    buttons.push(
      `<button type="button" class="${classes.join(" ")}" data-category="${key}" title="${tooltip}">${escapeHtml(name)}</button>`
    );
  }

  if (settings.selectedCategories.size > 0) {
    buttons.push(`<button type="button" class="tag" data-category="">clear ✕</button>`);
  }
  element("tags").innerHTML = buttons.join("");
}


// -----------------------------------------------------------------------------
// Table
// -----------------------------------------------------------------------------

// Editions whose extra rounds are unfolded in the table, by editionKey. Not saved.
const expandedEditions = new Set();

// Rounds of one edition (SIGMOD '28 Rounds 1-4, VLDB's monthly deadlines) share this key.
function editionKey(conference) {
  return `${conference.name}-${conference.year}`;
}

// Group the visible rounds of each edition. Returns Map editionKey -> rounds by paper date.
function groupByEdition(visibleConferences) {
  const editions = new Map();
  for (const conference of visibleConferences) {
    const key = editionKey(conference);
    if (!editions.has(key)) {
      editions.set(key, []);
    }
    editions.get(key).push(conference);
  }
  for (const rounds of editions.values()) {
    rounds.sort((a, b) => a.paperDate - b.paperDate);
  }
  return editions;
}

// The round an edition's row shows: the first one you can still make, else the first
// one not yet passed, else the last one.
function leadRound(rounds) {
  return rounds.find((round) => deadlineStatus(round) === "ok")
    || rounds.find((round) => deadlineStatus(round) !== "passed")
    || rounds[rounds.length - 1];
}

// One row per edition, placed where its lead round falls in the sort order.
// Its other rounds fold underneath.
function renderTable(visibleConferences, timelineIds) {
  const editions = groupByEdition(visibleConferences);
  const hiddenCount = conferences.length - visibleConferences.length;
  element("count").textContent = hiddenCount > 0
    ? `(${visibleConferences.length} of ${conferences.length} deadlines, ${hiddenCount} hidden by filters)`
    : `(${conferences.length} deadlines)`;

  const rows = [];
  for (const conference of visibleConferences) {
    const rounds = editions.get(editionKey(conference));
    if (leadRound(rounds) !== conference) {
      continue;
    }
    rows.push(conferenceRow(conference, timelineIds.has(conference.id), rounds));
    if (expandedEditions.has(editionKey(conference))) {
      for (const round of rounds) {
        if (round !== conference) {
          rows.push(roundRow(round, timelineIds.has(round.id)));
        }
      }
    }
    if (settings.expandedConferenceIds.has(conference.id)) {
      rows.push(policyRow(conference));
    }
  }
  element("table").querySelector("tbody").innerHTML = rows.join("");
}

// Grey out rows you can't make; highlight the venue that rejected you.
function statusClasses(conference) {
  const status = deadlineStatus(conference);
  const rowClasses = [];
  if (isRejectedVenue(conference)) {
    rowClasses.push("rejected-row");
  } else if (status !== "ok") {
    rowClasses.push("infeasible");
  }
  if (status === "passed") {
    rowClasses.push("passed");
  }
  return rowClasses;
}

// Another round of the edition above it: only what differs (its dates).
function roundRow(conference, isOnTimeline) {
  return `
    <tr class="${["round-row", ...statusClasses(conference)].join(" ")}">
      <td>
        <input type="checkbox" data-timeline-id="${conference.id}" ${isOnTimeline ? "checked" : ""}
               aria-label="Show ${escapeHtml(displayName(conference))} on timeline">
      </td>
      <td class="nm">↳ ${escapeHtml(conference.cycle || "")}</td>
      <td></td>
      <td class="dt">${tableDate(conference, conference.abstractDate)}</td>
      <td class="dt paper">${tableDate(conference, conference.paperDate)}</td>
      <td>${timeToPrepareCell(conference)}</td>
      <td class="dt">${tableDate(conference, conference.notificationDate)}</td>
      <td colspan="4"></td>
    </tr>`;
}

function conferenceRow(conference, isOnTimeline, rounds) {
  const rowClasses = statusClasses(conference);
  const isExpanded = settings.expandedConferenceIds.has(conference.id);
  const toggleLabel = isExpanded ? "hide ▴" : "policies ▾";

  return `
    <tr class="${rowClasses.join(" ")}">
      <td>
        <input type="checkbox" data-timeline-id="${conference.id}" ${isOnTimeline ? "checked" : ""}
               aria-label="Show ${escapeHtml(displayName(conference))} on timeline">
      </td>
      <td class="nm">${nameCell(conference)}${roundsToggle(conference, rounds)}</td>
      <td class="fitcell">${relevanceCell(conference)}</td>
      <td class="dt">${tableDate(conference, conference.abstractDate)}</td>
      <td class="dt paper">${tableDate(conference, conference.paperDate)}${deadlineTimeNote(conference)}</td>
      <td>${timeToPrepareCell(conference)}</td>
      <td class="dt">${tableDate(conference, conference.notificationDate)}</td>
      <td class="dt">${conferenceDatesText(conference)}</td>
      <td>${escapeHtml(conference.location || "TBA")}</td>
      <td>${pageLimitCell(conference)}</td>
      <td><button class="expand" data-toggle-policy="${conference.id}">${toggleLabel}</button></td>
    </tr>`;
}

// "+3 more rounds ▾" under an edition with several rounds.
function roundsToggle(conference, rounds) {
  if (rounds.length < 2) {
    return "";
  }
  const key = editionKey(conference);
  const others = rounds.length - 1;
  const label = expandedEditions.has(key)
    ? "hide other rounds ▴"
    : `+${others} more round${others === 1 ? "" : "s"} ▾`;
  return `<button class="expand rounds-toggle" data-toggle-rounds="${escapeHtml(key)}">${label}</button>`;
}

// Small "23:59 AoE" under the paper deadline; hover shows it in your own time.
function deadlineTimeNote(conference) {
  const moment = deadlineMoment(conference, conference.paperDeadline);
  if (!moment) {
    return "";
  }
  const tooltip = `= ${formatLocalTime(moment)} your time`;
  return `<br><small class="tz" title="${escapeHtml(tooltip)}">${deadlineTimeLabel(conference)}</small>`;
}

// Dates we projected from last year are shown as "~Apr 24 '27" in a different style.
function tableDate(conference, date) {
  if (!date) {
    return "—";
  }
  if (!conference.estimated) {
    return formatDate(date);
  }
  const tooltip = `Guessed from ${escapeHtml(conference.basedOn)}. The call for papers is not out yet.`;
  return `<span class="guessed-date" title="${tooltip}">~${formatDate(date)}</span>`;
}

function nameCell(conference) {
  const title = conference.cfp
    ? `<a href="${escapeHtml(conference.cfp)}" target="_blank" rel="noopener">${escapeHtml(displayName(conference))}</a>`
    : escapeHtml(displayName(conference));

  const estimatedBadge = conference.estimated
    ? `<span class="est" title="Guessed from ${escapeHtml(conference.basedOn)}. The call for papers is not out yet.">guessed dates</span>`
    : "";

  const categoryTags = conference.categories
    .map((tag) => `<span class="tag">${escapeHtml(CATEGORIES[tag] || tag)}</span>`)
    .join("");

  return `
    <strong>${title}</strong>${estimatedBadge}${rankBadges(conference)}
    <span class="full">${escapeHtml(conference.fullName)}</span>
    <span class="tagrow">${categoryTags}</span>`;
}

// e.g. "CCF A" "CORE A*". Lists that don't rank the venue are left out.
function rankBadges(conference) {
  const badges = RANK_LISTS
    .filter(({ list }) => conference.rank[list])
    .map(({ list }) => {
      const tier = conference.rank[list];
      return `<span class="rank" title="${list.toUpperCase()} ranking">${list.toUpperCase()} ${escapeHtml(tier)}</span>`;
    });
  return badges.length ? `<span class="ranks">${badges.join("")}</span>` : "";
}

function relevanceCell(conference) {
  if (!getRejectedVenue()) {
    return "—";
  }
  if (isRejectedVenue(conference)) {
    return `<small>rejected here</small>`;
  }
  const percent = Math.round(relevanceScore(conference) * 100);
  return `<span class="fit"><i style="width:${percent}%"></i></span><span class="fitn">${percent}</span>`;
}

// How many weeks you have between being ready to resubmit and the deadline.
function timeToPrepareCell(conference) {
  const status = deadlineStatus(conference);
  if (status === "passed") {
    return `<span class="prep no">passed</span>`;
  }
  if (isRejectedVenue(conference)) {
    return `<span class="prep">—</span>`;
  }

  const deadline = firstDeadline(conference);
  const daysFromToday = daysBetween(TODAY, deadline);
  const daysLeftToWrite = daysBetween(readyToResubmitDate(), deadline);

  if (status === "too-soon") {
    return `<span class="prep no">too soon</span><br><small>${daysFromToday}d left</small>`;
  }

  const weeks = (daysLeftToWrite / 7).toFixed(1);
  const colorClass = daysLeftToWrite < 21 ? "tight" : "ok";
  return `<span class="prep ${colorClass}">${weeks} wk</span><br><small>${daysFromToday}d left</small>`;
}

// "10" with "+ refs" or "incl. refs" underneath. Hover shows the page notes.
function pageLimitCell(conference) {
  const policy = conference.policy;
  if (!policy.pageLimit) {
    return "—";
  }
  let references = "";
  if (policy.refsInLimit === true) {
    references = "incl. refs";
  } else if (policy.refsInLimit === false) {
    references = "+ refs";
  }
  return `<span class="pages" title="${escapeHtml(policy.pageNotes || "")}">${policy.pageLimit}</span><br><small>${references}</small>`;
}

function conferenceDatesText(conference) {
  const start = conference.conferenceStart;
  const end = conference.conferenceEnd;
  if (!start) {
    return "TBA";
  }
  if (!end || end.getTime() === start.getTime()) {
    return formatDate(start);
  }
  return `${formatDate(start, false)} – ${formatDate(end)}`;
}

function policyRow(conference) {
  const policy = conference.policy || {};

  let reviewText = policy.blind ? `${policy.blind}-blind` : "—";
  if (policy.rebuttal === true) {
    reviewText += " · rebuttal";
  } else if (policy.rebuttal === false) {
    reviewText += " · no rebuttal";
  }

  const items = [
    policyItem("Page limit", withSummary(policy.pageLimit ? `${policy.pageLimit} pages` : null, policy.pageNotes)),
    policyItem("References count toward limit?", yesNo(policy.refsInLimit)),
    policyItem("Appendix", withSummary(appendixLabel(policy.appendix), policy.appendixNotes)),
    policyItem("Review", escapeHtml(reviewText)),
    policyItem("Deadline time", deadlineTimeDetails(conference)),
    policyItem("arXiv / preprints", withSummary(allowedLabel(policy.arxivAllowed), policy.arxivNotes)),
    policyItem("Generative-AI policy", escapeHtml(policy.aiNotes)),
  ];
  if (policy.other) {
    items.push(policyItem("Other", escapeHtml(policy.other), true));
  }
  if (conference.notes) {
    items.push(policyItem("Notes", escapeHtml(conference.notes), true));
  }
  if (conference.estimated) {
    items.push(policyItem("Estimated", `Dates projected from ${escapeHtml(conference.basedOn)}. Check the CFP.`, true));
  }
  if (conference.cfp) {
    const link = `<a href="${escapeHtml(conference.cfp)}" target="_blank" rel="noopener">${escapeHtml(conference.cfp)}</a>`;
    items.push(policyItem("Call for papers", link, true));
  }
  items.push(policyItem("Add to calendar", calendarPicker(conference), true));

  return `
    <tr class="policy-row">
      <td></td>
      <td colspan="10"><div class="policy">${items.join("")}</div></td>
    </tr>`;
}

// "<b>Allowed</b> — details…", or just one of the two if the other is missing.
function withSummary(summary, details) {
  if (summary && details) {
    return `<strong>${summary}</strong> — ${escapeHtml(details)}`;
  }
  if (summary) {
    return `<strong>${summary}</strong>`;
  }
  return escapeHtml(details);
}

function allowedLabel(value) {
  if (value === true) {
    return "Allowed";
  }
  if (value === false) {
    return "Not allowed";
  }
  return null;
}

function appendixLabel(rule) {
  const labels = {
    "outside-limit": "Outside page limit",
    "counts": "Counts toward page limit",
    "not-allowed": "Not allowed",
  };
  return labels[rule] || null;
}

function deadlineTimeDetails(conference) {
  const moment = deadlineMoment(conference, conference.paperDeadline);
  if (!moment) {
    return "Unknown, so check the CFP (usually 23:59 AoE)";
  }
  return `<strong>${deadlineTimeLabel(conference)}</strong> — paper due ${formatLocalTime(moment)} your time`;
}

function policyItem(label, valueHtml, fullWidth = false) {
  const value = valueHtml || "—";
  return `<div class="${fullWidth ? "wide" : ""}"><b>${label}</b><span>${value}</span></div>`;
}

// For "do references count?": yes is bad (red), no is good (green).
function yesNo(value) {
  if (value === true) {
    return `<span class="yes">yes</span>`;
  }
  if (value === false) {
    return `<span class="no-c">no</span>`;
  }
  return "—";
}


// -----------------------------------------------------------------------------
// Calendar export (.ics file)
// -----------------------------------------------------------------------------

// Events you can add for one conference, in date order. Kinds without a date are left out.
const CALENDAR_EVENT_KINDS = [
  { kind: "abstract", label: "Abstract deadline", short: "Abstract", field: "abstractDeadline", isDeadline: true },
  { kind: "paper", label: "Paper deadline", short: "Paper", field: "paperDeadline", isDeadline: true },
  { kind: "notification", label: "Author notification", short: "Notification", field: "notification", isDeadline: false },
  { kind: "conference", label: "Conference", short: "Conference", field: "confStart", isDeadline: false },
];

// Events unticked in the "Add to calendar" pickers, as "<conference id>|<kind>".
// Everything starts ticked.
const calendarExcluded = new Set();

function calendarKey(conference, kind) {
  return `${conference.id}|${kind}`;
}

function availableCalendarKinds(conference) {
  return CALENDAR_EVENT_KINDS.filter((entry) => conference[entry.field]);
}

// Date -> "20270402T115900Z"
function icsUtcStamp(moment) {
  return moment.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

// "2027-04-01" -> "20270401"
function icsDate(isoDate) {
  return isoDate.replaceAll("-", "");
}

// "2027-11-19" -> "20271120": all-day events end on the day after.
function icsDayAfter(isoDate) {
  return icsDate(toIsoString(addDays(parseDate(isoDate), 1)));
}

// Everything worth knowing about the conference, as plain text for the event description.
const SITE_URL = "https://krasow.dev/rejected";

// Event description: full name, all the key dates, and where to read more.
function calendarDescription(conference) {
  const lines = [conference.fullName + (conference.cycle ? ` (${conference.cycle})` : "")];
  if (conference.estimated) {
    lines.push(`Estimated: the CFP is not out yet, dates projected from ${conference.basedOn}.`);
  }
  lines.push("");

  // "Jan 18 '27, 23:59 AoE"
  const deadlineText = (isoDate) => {
    const date = formatDate(parseDate(isoDate));
    return conference.deadlineTimezone
      ? `${date}, ${deadlineTimeLabel(conference)}`
      : `${date} (time zone unknown, check the CFP)`;
  };
  if (conference.abstractDeadline) {
    lines.push(`Abstract: ${deadlineText(conference.abstractDeadline)}`);
  }
  lines.push(`Paper: ${deadlineText(conference.paperDeadline)}`);
  if (conference.notificationDate) {
    lines.push(`Notification: ${formatDate(conference.notificationDate)}`);
  }
  if (conference.conferenceStart) {
    lines.push(`Conference: ${conferenceDatesText(conference)}${conference.location ? `, ${conference.location}` : ""}`);
  }

  lines.push("");
  if (conference.cfp) {
    lines.push(`CFP: ${conference.cfp}`);
  }
  lines.push(`Generated by ${SITE_URL.replace("https://", "")}`);
  return lines.join("\n");
}

// One calendar event. All of them are all-day, so they sit in the calendar's all-day bar;
// a deadline's time and time zone go in its title.
function calendarEvent(conference, entry) {
  const name = displayName(conference);
  const estimatedTag = conference.estimated ? " (estimated)" : "";
  const isoDate = conference[entry.field];
  const event = {
    location: conference.location,
    url: conference.cfp,
  };

  if (entry.kind === "conference") {
    event.title = `${name} conference${estimatedTag}`;
    event.allDayStart = isoDate;
    event.allDayEnd = conference.confEnd || conference.confStart;
  } else {
    let when = "";
    if (entry.isDeadline) {
      when = conference.deadlineTimezone ? ` (${deadlineTimeLabel(conference)})` : "";
    }
    event.title = `${name} ${entry.label.toLowerCase()}${when}${estimatedTag}`;
    event.allDayStart = isoDate;
    event.allDayEnd = isoDate;
  }
  // Deadlines are not about where the conference is held.
  if (entry.kind !== "conference") {
    event.location = null;
  }
  event.description = calendarDescription(conference);
  return event;
}

// Text values in .ics escape backslashes, commas, semicolons and newlines.
function icsText(text) {
  return String(text)
    .replaceAll("\\", "\\\\")
    .replaceAll(";", "\\;")
    .replaceAll(",", "\\,")
    .replace(/\r?\n/g, "\\n");
}

// .ics lines may be at most 75 bytes; longer ones continue on lines starting with a space.
function foldIcsLine(line) {
  const encoder = new TextEncoder();
  const pieces = [];
  let current = "";
  let bytes = 0;
  for (const character of line) {
    const size = encoder.encode(character).length;
    const limit = pieces.length === 0 ? 75 : 74;
    if (bytes + size > limit) {
      pieces.push(current);
      current = "";
      bytes = 0;
    }
    current += character;
    bytes += size;
  }
  pieces.push(current);
  return pieces.join("\r\n ");
}

// Each download gets fresh UIDs: Google Calendar silently skips importing an event
// whose UID it has seen before, even one you deleted.
function buildIcs(events) {
  const now = icsUtcStamp(new Date());
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//rejected//conference deadlines//EN"];
  events.forEach((event, index) => {
    lines.push("BEGIN:VEVENT", `UID:${now}-${index}-${Math.random().toString(36).slice(2)}@rejected`, `DTSTAMP:${now}`);
    lines.push(`DTSTART;VALUE=DATE:${icsDate(event.allDayStart)}`, `DTEND;VALUE=DATE:${icsDayAfter(event.allDayEnd)}`);
    lines.push(`SUMMARY:${icsText(event.title)}`, `DESCRIPTION:${icsText(event.description)}`);
    if (event.location) {
      lines.push(`LOCATION:${icsText(event.location)}`);
    }
    if (event.url) {
      lines.push(`URL:${event.url}`);
    }
    lines.push("END:VEVENT");
  });
  lines.push("END:VCALENDAR");
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}

function downloadCalendar(conferenceId) {
  const conference = conferences.find((candidate) => candidate.id === conferenceId);
  const events = availableCalendarKinds(conference)
    .filter((entry) => !calendarExcluded.has(calendarKey(conference, entry.kind)))
    .map((entry) => calendarEvent(conference, entry));
  if (events.length === 0) {
    return;
  }
  const blob = new Blob([buildIcs(events)], { type: "text/calendar;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${conference.id.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.ics`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// "Add to calendar" in the policies panel: tick which events go in the .ics file.
function calendarPicker(conference) {
  const entries = availableCalendarKinds(conference);
  const ticked = entries.filter((entry) => !calendarExcluded.has(calendarKey(conference, entry.kind)));
  const checkboxes = entries.map((entry) => {
    const key = calendarKey(conference, entry.kind);
    return `<label><input type="checkbox" data-cal-event="${escapeHtml(key)}" ${calendarExcluded.has(key) ? "" : "checked"}>${entry.short}</label>`;
  });
  return `<span class="cal">${checkboxes.join("")}
    <button type="button" class="outline sm" data-ics-download="${escapeHtml(conference.id)}" ${ticked.length ? "" : "disabled"}
            title="For Apple Calendar, Outlook, Thunderbird, or Google Calendar (Settings → Import)">Download .ics (<span data-ics-count>${ticked.length}</span>)</button></span>`;
}

function handleCalendarCheckbox(event) {
  const key = event.target.dataset.calEvent;
  if (!key) {
    return;
  }
  if (event.target.checked) {
    calendarExcluded.delete(key);
  } else {
    calendarExcluded.add(key);
  }
  // Update the button in place instead of redrawing the table.
  const picker = event.target.closest(".cal");
  const count = picker.querySelectorAll("input[data-cal-event]:checked").length;
  picker.querySelector("[data-ics-count]").textContent = count;
  picker.querySelector("[data-ics-download]").disabled = count === 0;
}

function handleCalendarDownload(event) {
  const button = event.target.closest("[data-ics-download]");
  if (button) {
    downloadCalendar(button.dataset.icsDownload);
  }
}


// -----------------------------------------------------------------------------
// Timeline
// -----------------------------------------------------------------------------

// Only conferences that are ticked AND pass the filters are drawn.
function renderTimeline(timelineIds, visibleConferences, chain) {
  const container = element("timeline");
  const pickedConferences = visibleConferences.filter((conference) => timelineIds.has(conference.id));

  if (pickedConferences.length === 0) {
    const howToFill = getRejectedVenue()
      ? `Tick conferences below (or "Pick top 6")`
      : `Pick the venue that rejected you to see the 6 best fits here, or tick conferences below`;
    container.innerHTML = `<div class="tl-empty">${howToFill} to see them on the timeline. Only conferences that match your filters are shown.</div>`;
    return;
  }

  pickedConferences.sort((a, b) => firstDeadline(a) - firstDeadline(b));

  // Show the conference that just rejected you as the first row, for reference.
  const rejectedEdition = findRejectedEdition();
  const rows = [...pickedConferences];
  if (rejectedEdition && !timelineIds.has(rejectedEdition.id)) {
    rows.unshift(rejectedEdition);
  }

  const { startMonth, endMonth, months } = monthRange(rows);

  // Where a date falls across the timeline, as a percentage.
  function positionPercent(date) {
    return ((date - startMonth) / (endMonth - startMonth)) * 100;
  }

  const monthLabels = months.map((month) => {
    const isJanuary = month.getMonth() === 0;
    const isFirstColumn = month.getTime() === startMonth.getTime();
    let text = month.toLocaleDateString("en-US", { month: "short" });
    if (isJanuary || isFirstColumn) {
      text += ` '${String(month.getFullYear()).slice(2)}`;
    }
    return `<div class="tl-month ${isJanuary ? "jan" : ""}">${text}</div>`;
  });

  const gridLines = months.map(() => "<div></div>").join("");

  const verticalLines = [verticalLine("today", TODAY, "today", startMonth, endMonth, positionPercent)];
  if (getRejectedVenue()) {
    verticalLines.push(
      verticalLine("ready", readyToResubmitDate(), "ready to resubmit", startMonth, endMonth, positionPercent)
    );
  }

  const rowHtml = rows.map((conference) =>
    timelineRow(conference, conference === rejectedEdition, positionPercent, chain.indexOf(conference) + 1)
  );

  container.innerHTML = `
    <div class="tl-inner">
      <div class="tl-grid">${gridLines}</div>
      ${verticalLines.join("")}
      <div class="tl-months"><div></div><div class="track">${monthLabels.join("")}</div></div>
      ${rowHtml.join("")}
    </div>`;
}

// The round of the rejected venue you were rejected from: the one picked in the
// Round dropdown, else the one whose decision date is closest to today. null when
// no decision is within ROUND_MATCH_DAYS of today (the data only has upcoming
// editions of most venues, so SC '26 isn't there and SC '27 decides in July):
// then the rejection is taken to be today.
function findRejectedEdition() {
  if (!getRejectedVenue()) {
    return null;
  }
  const rounds = conferences.filter((conference) => isRejectedVenue(conference));
  if (settings.rejectedRoundId === "today") {
    return null;
  }
  const picked = rounds.find((conference) => conference.id === settings.rejectedRoundId);
  return picked || closestRound(rounds);
}

const ROUND_MATCH_DAYS = 60;

function closestRound(rounds) {
  const distance = (conference) => Math.abs(daysBetween(conference.notificationDate, TODAY));
  const nearby = rounds
    .filter((conference) => conference.notificationDate && distance(conference) <= ROUND_MATCH_DAYS)
    .sort((a, b) => distance(a) - distance(b));
  return nearby[0] || null;
}

// Whole months covering today and every date of every row.
function monthRange(rows) {
  const allDates = [TODAY];
  for (const conference of rows) {
    const dates = [
      conference.abstractDate,
      conference.paperDate,
      conference.notificationDate,
      conference.conferenceStart,
      conference.conferenceEnd,
    ];
    for (const date of dates) {
      if (date) {
        allDates.push(date);
      }
    }
  }

  const earliest = new Date(Math.min(...allDates));
  const latest = new Date(Math.max(...allDates));
  const startMonth = new Date(earliest.getFullYear(), earliest.getMonth(), 1);
  const endMonth = new Date(latest.getFullYear(), latest.getMonth() + 1, 1);

  const months = [];
  const month = new Date(startMonth);
  while (month < endMonth) {
    months.push(new Date(month));
    month.setMonth(month.getMonth() + 1);
  }
  return { startMonth, endMonth, months };
}

function verticalLine(cssClass, date, label, startMonth, endMonth, positionPercent) {
  if (date < startMonth || date > endMonth) {
    return "";
  }
  // The track starts after the name column (--label-w), so offset by it.
  const left = `calc(var(--label-w) + (100% - var(--label-w)) * ${positionPercent(date) / 100})`;
  return `<div class="tl-vline ${cssClass}" style="left:${left}"><span>${label}</span></div>`;
}

// chainStep: 1, 2, ... for conferences in the resubmission chain, 0 otherwise.
function timelineRow(conference, isRejectedEdition, positionPercent, chainStep) {
  // Every tooltip on a guessed row says so.
  const guessNote = conference.estimated ? ` (guessed from ${conference.basedOn})` : "";

  function marker(cssClass, date, label) {
    if (!date) {
      return "";
    }
    const tooltip = `${label}: ${formatDate(date)}${guessNote}`;
    return `<i class="mk ${cssClass}" style="left:${positionPercent(date)}%" title="${escapeHtml(tooltip)}"></i>`;
  }

  function bar(cssClass, fromDate, toDate, tooltip) {
    if (!fromDate || !toDate) {
      return "";
    }
    const left = positionPercent(fromDate);
    const width = Math.max(positionPercent(toDate) - left, 0.4);
    return `<i class="bar ${cssClass}" style="left:${left}%;width:${width}%" title="${escapeHtml(tooltip)}"></i>`;
  }

  const rowClasses = ["tl-row"];
  if (isRejectedEdition) {
    rowClasses.push("rejected");
  }
  if (conference.estimated) {
    rowClasses.push("estimated");
  }
  if (deadlineStatus(conference) === "passed") {
    rowClasses.push("passed");
  }

  let label = escapeHtml(displayName(conference));
  if (chainStep > 0) {
    label = `<span class="step" title="Step ${chainStep} of the longest chain">${chainStep}</span>` + label;
  }
  if (isRejectedEdition) {
    label += " <small>✗</small>";
  }
  if (conference.estimated) {
    label += ` <span class="est">guess</span>`;
  }

  const reviewTooltip = `Under review: ${formatDate(conference.paperDate)} → ${formatDate(conference.notificationDate)}${guessNote}`;
  const conferenceTooltip = `${conference.name}: ${conferenceDatesText(conference)} · ${conference.location || ""}${guessNote}`;

  return `
    <div class="${rowClasses.join(" ")}">
      <div class="name" title="${escapeHtml(conference.fullName)}">${label}</div>
      <div class="track">
        ${bar("rev", conference.paperDate, conference.notificationDate, reviewTooltip)}
        ${bar("conf", conference.conferenceStart, conference.conferenceEnd, conferenceTooltip)}
        ${marker("abs", conference.abstractDate, "Abstract")}
        ${marker("dl", conference.paperDate, "Paper deadline")}
        ${marker("note", conference.notificationDate, "Notification")}
      </div>
    </div>`;
}


// -----------------------------------------------------------------------------
// Main
// -----------------------------------------------------------------------------

// Until a venue is picked: show a prompt, and make the sort dropdown say what it's really doing.
// "Round" dropdown next to "Rejected from": which round rejected you, which sets
// the rejection date to that round's decision date. Always there so the layout
// doesn't jump; greyed out until a venue is picked.
function renderRoundPicker() {
  const select = element("rejectedRound");
  const rounds = conferences
    .filter((conference) => isRejectedVenue(conference))
    .sort((a, b) => a.paperDate - b.paperDate);
  select.disabled = rounds.length === 0;
  if (select.disabled) {
    select.innerHTML = `<option value="">Pick a venue first</option>`;
    return;
  }
  const decidedText = (round) =>
    round.notificationDate ? ` · decision ${formatDate(round.notificationDate)}` : "";
  const options = rounds.map(
    (round) => `<option value="${escapeHtml(round.id)}">${escapeHtml(displayName(round) + decidedText(round))}</option>`
  );
  options.push(`<option value="today">Not listed · use today's date</option>`);
  select.innerHTML = options.join("");
  // Show the round in use: the one you picked, else the closest (see findRejectedEdition).
  select.value = findRejectedEdition()?.id ?? "today";
}

function renderVenuePrompt() {
  const hasVenue = Boolean(getRejectedVenue());
  element("venuePrompt").hidden = hasVenue;
  element("rejected").classList.toggle("needs-choice", !hasVenue);

  const sortSelect = element("sort");
  sortSelect.querySelector('option[value="relevance"]').disabled = !hasVenue;
  element("minimumFit").disabled = !hasVenue;
  // Outline filter inputs that are in use, like the rank and policy dropdowns.
  element("minimumFit").classList.toggle("active", hasVenue && settings.minimumFit > 0);
  element("deadlineFrom").classList.toggle("active", Boolean(settings.deadlineFrom));
  element("deadlineTo").classList.toggle("active", Boolean(settings.deadlineTo));
  sortSelect.value = effectiveSort();
}

function render() {
  const visibleConferences = getVisibleConferences();
  const timelineIds = getTimelineConferenceIds();

  renderVenuePrompt();
  renderRoundPicker();
  renderPickButton();
  renderCategoryButtons();
  renderRankFilters();
  renderPolicyFilters();
  renderTable(visibleConferences, timelineIds);
  const ticked = visibleConferences.filter((conference) => timelineIds.has(conference.id));
  const chain = resubmissionChain(ticked);
  renderTimeline(timelineIds, visibleConferences, chain);
  renderChainSummary(chain, ticked.length);
}

setUpControls();
updateUrl();
render();
