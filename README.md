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
cycle: Spring                   # for a venue whose cycles have separate calls; see "rounds" below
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

### Several deadlines for one edition

For venues with rounds or rolling deadlines (SIGMOD, PODS, VLDB), use one file and list the deadlines under `rounds:`. Everything at the top is shared, and each round becomes its own row on the site. A round may set only `cycle` (required), the date fields, `estimated`, `basedOn` and `notes` (added after the shared notes). See [`conferences/2028/sigmod.yaml`](conferences/2028/sigmod.yaml).

```yaml
name: SIGMOD
year: 2028
# ...shared fields: fullName, cfp, categories, rank, deadlineTimezone, confStart, policy...
rounds:
  - cycle: Round 1
    abstractDeadline: 2027-01-10
    paperDeadline: 2027-01-17
    notification: 2027-04-25
    notes: Author feedback Mar 16–23, 2027.
  - cycle: Round 2
    paperDeadline: 2027-04-17
    # ...
```

When a CFP is published, update the dates, set `estimated: false`, and link the CFP in your PR.

## Weekly CFP check

`scripts/fetch_cfp.sh` runs Claude Code headless once a week with [`scripts/cfp_check_prompt.md`](scripts/cfp_check_prompt.md). It checks every conference against its official call for papers, updates the YAML files, adds next editions whose CFP is out, and opens one pull request per changed conference (described with the PR template, sources included). A conference that already has an open PR from an earlier week gets that PR updated instead. It works in its own git worktree, so your checkout isn't touched. Leave it running in tmux:

```sh
scripts/fetch_cfp.sh            # now, then every 7 days
scripts/fetch_cfp.sh --once     # a single run
scripts/fetch_cfp.sh --no-pr    # commit on local branches only
```

It needs `claude` and `gh` logged in. `CFP_BUDGET_USD` caps the cost of one run (default 15). Logs go to `logs/`.
