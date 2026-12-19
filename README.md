# rejected.

Systems / HPC conference deadlines, and where to resubmit after a conference rejection.

> **Disclaimer:** this repo was made with AI and is mainly a personal tool for brainstorming next steps after a conference rejection. Dates and policies may be wrong, so always check the official call for papers. To add a conference or fix information, please open a PR. The [PR template](.github/pull_request_template.md) walks you through it.

```sh
npm install
npm start        # http://localhost:8000
npm run build    # static site in _site/
```

## Adding or fixing a conference

Each conference edition is one file: `conferences/<year>/<name>.yaml`. The year is the edition's year (SC '27 goes in `2027/`). Only five fields are required. Leave out anything you don't know: it counts as unknown. The build validates every file, rejects misspelled field names, and CI runs it on each PR.

```yaml
name: SC                        # required
fullName: International Conference for High Performance Computing, ...   # required
year: 2027                      # required, must match the folder
cycle: Spring                   # for multi-deadline venues
cfp: https://...
categories: [hpc, parallel]     # required, from categories.yaml; the first counts double for relevance
rank:
  ccf: A                        # A | B | C. Only from the 2026 (7th ed.) PDF on ccf.org.cn/Academic_Evaluation/home (the per-category pages still show 2022)
  core: A                       # A* | A | B | C | 'National: <country>' | 'National/Regional'. Only from portal.core.edu.au (ICORE2026)
estimated: true                 # CFP not out yet, dates guessed (default false)
basedOn: SC26 (paper Apr 8)     # required if estimated

abstractDeadline: 2027-03-25    # dates are YYYY-MM-DD
paperDeadline: 2027-04-01       # required
deadlineTimezone: AoE           # AoE | UTC | UTC-4 | UTC+5:30 ...
deadlineTime: "23:59"           # default 23:59
notification: 2027-07-01
confStart: 2027-11-14
confEnd: 2027-11-19
location: Denver, CO, USA

policy:
  # Fixed values, used by the filters:
  pageLimit: 10                 # whole number of pages
  refsInLimit: false            # true = references count toward the page limit
  appendix: outside-limit       # outside-limit | counts | not-allowed
  blind: double                 # double | single
  rebuttal: true                # true | false
  arxivAllowed: true            # true | false
  # Free text, shown in the policies panel:
  pageNotes: IEEE 2-col; +1 page camera-ready
  appendixNotes: ...
  arxivNotes: ...
  aiNotes: ...
  other: ...

notes: Anything uncertain.
```

When a CFP is published, update the dates, set `estimated: false`, and link the CFP in your PR.
