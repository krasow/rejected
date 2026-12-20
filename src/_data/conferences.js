// Loads every conferences/<year>/<name>.yaml file and checks it.
// If any file is wrong the build fails with a message saying which file and why,
// so a broken pull request shows up as a failed CI check.

import fs from "node:fs";
import path from "node:path";
import * as yaml from "js-yaml";

const CONFERENCES_DIR = "conferences";
// Every field is optional except REQUIRED_FIELDS. Leave a field out when it is
// unknown: it becomes null. Unknown field names fail the build (catches typos).
const DATE_FIELDS = ["abstractDeadline", "paperDeadline", "notification", "confStart", "confEnd"];
const REQUIRED_FIELDS = ["name", "year", "fullName", "categories", "paperDeadline"];
const TOP_LEVEL_FIELDS = [
  "name", "fullName", "year", "cycle", "cfp", "categories", "rank", "estimated", "basedOn",
  ...DATE_FIELDS, "deadlineTimezone", "deadlineTime", "location", "policy", "notes", "rounds",
];
// A venue with several deadlines for one edition (SIGMOD rounds, VLDB's monthly deadlines)
// lists them under "rounds:". Each round becomes its own conference entry: the shared fields
// from the top of the file plus the round's own fields. A round's notes are added after the shared notes.
const ROUND_FIELDS = ["cycle", ...DATE_FIELDS, "estimated", "basedOn", "notes"];
const RANK_FIELDS = ["ccf", "core"];
// Fields ending in "Notes" (and "other") are free text for the policies panel.
// The rest have fixed values and drive the filters.
const POLICY_FIELDS = [
  "pageLimit", "pageNotes", "refsInLimit", "appendix", "appendixNotes", "blind", "rebuttal",
  "arxivAllowed", "arxivNotes", "aiNotes", "other",
];

// Conference rankings. null = not ranked by that list.
// CCF: China Computer Federation list. CORE: ICORE (portal.core.edu.au/conf-ranks).
const RANK_ALLOWED_VALUES = {
  ccf: ["A", "B", "C", null],
  core: ["A*", "A", "B", "C", null], // or a national label, checked below
};

// Policy fields the site filters on, and the values each one may have (null = unknown).
const POLICY_ALLOWED_VALUES = {
  refsInLimit: [true, false, null],
  rebuttal: [true, false, null],
  arxivAllowed: [true, false, null],
  appendix: ["outside-limit", "counts", "not-allowed", null],
  blind: ["double", "single", null],
};

function loadCategories() {
  const file = path.join(CONFERENCES_DIR, "categories.yaml");
  return yaml.load(fs.readFileSync(file, "utf8"));
}

// Every conferences/<year>/*.yaml file.
function findConferenceFiles() {
  const files = [];
  for (const yearFolder of fs.readdirSync(CONFERENCES_DIR)) {
    const yearPath = path.join(CONFERENCES_DIR, yearFolder);
    if (!fs.statSync(yearPath).isDirectory()) {
      continue;
    }
    for (const fileName of fs.readdirSync(yearPath)) {
      if (fileName.endsWith(".yaml") || fileName.endsWith(".yml")) {
        files.push(path.join(yearPath, fileName));
      }
    }
  }
  return files.sort();
}

// YAML turns unquoted 2027-04-08 into a Date. Turn it back into "2027-04-08".
function normalizeDate(value) {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return value ?? null;
}

// Returns a list of problems with one conference (empty list = all good).
function findProblems(conference, raw, file, categories) {
  const problems = [];

  const unknownField = (allowed, value, prefix) => {
    for (const field of Object.keys(value ?? {})) {
      if (!allowed.includes(field)) {
        problems.push(`unknown field "${prefix}${field}" (allowed: ${allowed.join(", ")})`);
      }
    }
  };
  unknownField(TOP_LEVEL_FIELDS, raw, "");
  unknownField(RANK_FIELDS, raw.rank, "rank.");
  unknownField(POLICY_FIELDS, raw.policy, "policy.");

  for (const field of REQUIRED_FIELDS) {
    if (conference[field] === undefined || conference[field] === null || conference[field] === "") {
      problems.push(`missing required field "${field}"`);
    }
  }

  const yearFolder = path.basename(path.dirname(file));
  if (String(conference.year) !== yearFolder) {
    problems.push(`year is ${conference.year} but the file is in the ${yearFolder}/ folder`);
  }

  for (const field of DATE_FIELDS) {
    const value = conference[field];
    const looksLikeDate = /^\d{4}-\d{2}-\d{2}$/.test(value);
    const parsed = new Date(value);
    const isRealDate = looksLikeDate && !isNaN(parsed) && parsed.toISOString().startsWith(value);
    if (value !== null && !isRealDate) {
      problems.push(`"${field}" must be a date like 2027-04-08 (got "${value}")`);
    }
  }

  if (conference.abstractDeadline && conference.paperDeadline && conference.abstractDeadline > conference.paperDeadline) {
    problems.push(`abstract deadline is after the paper deadline`);
  }
  if (conference.notification && conference.paperDeadline && conference.notification < conference.paperDeadline) {
    problems.push(`notification is before the paper deadline`);
  }

  if (!Array.isArray(conference.categories) || conference.categories.length === 0) {
    problems.push(`"categories" must be a list with at least one entry`);
  } else {
    for (const category of conference.categories) {
      if (!(category in categories)) {
        problems.push(`unknown category "${category}" (allowed: ${Object.keys(categories).join(", ")})`);
      }
    }
  }

  const pageLimit = conference.policy.pageLimit;
  if (pageLimit !== null && !(Number.isInteger(pageLimit) && pageLimit > 0)) {
    problems.push(`policy.pageLimit must be a whole number of pages, like 10 (got "${pageLimit}"). Put details in pageNotes`);
  }

  for (const [field, allowedValues] of Object.entries(POLICY_ALLOWED_VALUES)) {
    const value = conference.policy[field];
    if (!allowedValues.includes(value)) {
      problems.push(`policy.${field} must be one of ${allowedValues.join(", ")} (got "${value}")`);
    }
  }

  for (const [list, allowedValues] of Object.entries(RANK_ALLOWED_VALUES)) {
    const value = conference.rank[list];
    // CORE's national label names the country, e.g. "National: India" or "National/Regional".
    const isNationalLabel = list === "core" && /^National(: .+|\/Regional)$/.test(value);
    if (!allowedValues.includes(value) && !isNationalLabel) {
      problems.push(`rank.${list} must be one of ${allowedValues.map(String).join(", ")} (got "${value}")`);
    }
  }

  const timezone = conference.deadlineTimezone;
  if (timezone !== null && !/^(AoE|UTC([+-]\d{1,2}(:\d{2})?)?)$/.test(timezone)) {
    problems.push(`deadlineTimezone must be AoE, UTC, or an offset like UTC-4 or UTC+5:30 (got "${timezone}")`);
  }
  if (!/^\d{2}:\d{2}$/.test(conference.deadlineTime)) {
    problems.push(`deadlineTime must be HH:MM in 24-hour time, like "23:59" (got "${conference.deadlineTime}")`);
  }

  if (conference.estimated && !conference.basedOn) {
    problems.push(`estimated conferences need "basedOn" (which edition the dates were projected from)`);
  }

  return problems;
}

export default function () {
  const categories = loadCategories();
  const conferences = [];
  const allProblems = [];

  for (const file of findConferenceFiles()) {
    const fileData = yaml.load(fs.readFileSync(file, "utf8")) || {};
    for (const { raw, label } of expandRounds(fileData, file, allProblems)) {
      const conference = buildConference(raw);
      const problems = findProblems(conference, raw, file, categories);
      for (const problem of problems) {
        allProblems.push(`  ${label}: ${problem}`);
      }
      conferences.push(conference);
    }
  }

  if (allProblems.length > 0) {
    throw new Error(`Conference data has problems:\n${allProblems.join("\n")}`);
  }
  return conferences;
}

// One file -> one or more { raw, label } entries (one per round, if it has rounds).
function expandRounds(fileData, file, allProblems) {
  const { rounds, ...shared } = fileData;
  if (rounds === undefined) {
    return [{ raw: shared, label: file }];
  }
  if (!Array.isArray(rounds) || rounds.length === 0) {
    allProblems.push(`  ${file}: "rounds" must be a list with at least one round`);
    return [];
  }
  if (shared.cycle) {
    allProblems.push(`  ${file}: put "cycle" in each round, not at the top of a file with rounds`);
  }
  return rounds.map((round, index) => {
    const label = `${file} (round ${index + 1}${round?.cycle ? `, "${round.cycle}"` : ""})`;
    for (const field of Object.keys(round ?? {})) {
      if (!ROUND_FIELDS.includes(field)) {
        allProblems.push(`  ${label}: unknown round field "${field}" (allowed: ${ROUND_FIELDS.join(", ")})`);
      }
    }
    if (!round?.cycle) {
      allProblems.push(`  ${label}: each round needs a "cycle" name, like "Round 1" or "January"`);
    }
    // Only round fields are merged (unknown ones are reported above, not again).
    const roundFields = Object.fromEntries(Object.entries(round ?? {}).filter(([field]) => ROUND_FIELDS.includes(field)));
    const notes = [shared.notes, round?.notes].filter(Boolean).join(" ") || undefined;
    return { raw: { ...shared, ...roundFields, notes }, label };
  });
}

function buildConference(raw) {
  const conference = {
    ...raw,
    cycle: raw.cycle ?? null,
    estimated: raw.estimated ?? false,
    basedOn: raw.basedOn ?? null,
    location: raw.location ?? null,
    // Time zone of the deadlines, e.g. "AoE", "UTC", "UTC-4". null = unknown.
    deadlineTimezone: raw.deadlineTimezone ?? null,
    // Time of day of the deadlines in that time zone. Almost always 23:59.
    deadlineTime: raw.deadlineTime ?? "23:59",
    notes: raw.notes ?? null,
    rank: {
      ccf: raw.rank?.ccf ?? null,
      core: raw.rank?.core ?? null,
    },
    policy: {},
  };
  for (const field of DATE_FIELDS) {
    conference[field] = normalizeDate(raw[field]);
  }
  for (const field of POLICY_FIELDS) {
    conference.policy[field] = raw.policy?.[field] ?? null;
  }
  return conference;
}
