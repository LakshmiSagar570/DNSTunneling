const fs = require("fs");
const path = require("path");

let docxModule;
try {
  docxModule = require("docx");
} catch (err) {
  console.error("Missing dependency: install docx first (npm install docx).", err.message);
  process.exit(1);
}

const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell,
  WidthType, ShadingType, BorderStyle, AlignmentType, LevelFormat, convertInchesToTwip
} = docxModule;

const PAGE_WIDTH = 12240, PAGE_HEIGHT = 15840; // US Letter

// ---------- helpers ----------
function h1(text) {
  return new Paragraph({ text, heading: HeadingLevel.HEADING_1, spacing: { before: 360, after: 160 } });
}
function h2(text) {
  return new Paragraph({ text, heading: HeadingLevel.HEADING_2, spacing: { before: 280, after: 120 } });
}
function h3(text) {
  return new Paragraph({ text, heading: HeadingLevel.HEADING_3, spacing: { before: 200, after: 100 } });
}
function p(text, opts = {}) {
  return new Paragraph({
    children: [new TextRun({ text, ...opts })],
    spacing: { after: 160 },
  });
}
function pRuns(runs, opts = {}) {
  return new Paragraph({ children: runs, spacing: { after: 160 }, ...opts });
}
function bold(text) { return new TextRun({ text, bold: true }); }
function reg(text) { return new TextRun({ text }); }
function italic(text) { return new TextRun({ text, italics: true }); }
function bullet(text, level = 0) {
  return new Paragraph({
    children: [new TextRun({ text })],
    numbering: { reference: "bullets", level },
    spacing: { after: 80 },
  });
}
function hr() {
  return new Paragraph({
    border: { bottom: { color: "999999", space: 1, style: BorderStyle.SINGLE, size: 6 } },
    spacing: { after: 240 },
  });
}
function cell(text, opts = {}) {
  const { header = false, width = 2000, shade = null } = opts;
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    shading: shade ? { type: ShadingType.CLEAR, fill: shade } : undefined,
    children: [new Paragraph({
      children: [new TextRun({ text, bold: header })],
    })],
  });
}
function table(headerRow, rows, widths) {
  const colWidths = widths || headerRow.map(() => Math.floor(9000 / headerRow.length));
  return new Table({
    width: { size: 9000, type: WidthType.DXA },
    columnWidths: colWidths,
    rows: [
      new TableRow({
        children: headerRow.map((t, i) => cell(t, { header: true, width: colWidths[i], shade: "D9E2F3" })),
        tableHeader: true,
      }),
      ...rows.map(r => new TableRow({
        children: r.map((t, i) => cell(t, { width: colWidths[i] })),
      })),
    ],
  });
}

// ---------- document ----------
const doc = new Document({
  numbering: {
    config: [
      {
        reference: "bullets",
        levels: [
          { level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 260 } } } },
          { level: 1, format: LevelFormat.BULLET, text: "◦", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 260 } } } },
        ],
      },
    ],
  },
  sections: [{
    properties: { page: { size: { width: PAGE_WIDTH, height: PAGE_HEIGHT }, margin: { top: 1080, bottom: 1080, left: 1080, right: 1080 } } },
    children: [

      // ===================== TITLE =====================
      new Paragraph({ text: "INAQ-KG Database Reference", heading: HeadingLevel.TITLE, spacing: { after: 120 } }),
      p("Indian Air Quality Knowledge Graph — schema, conventions, and annotation rules", { italics: true, color: "555555" }),
      p("Prepared for NL-to-Cypher benchmark annotation work · Trainer: Arjun", { color: "777777", size: 20 }),
      hr(),

      // ===================== 1. OVERVIEW =====================
      h1("1. What INAQ-KG Is"),
      p("INAQ-KG is a Neo4j knowledge graph built from Indian air quality monitoring data (CPCB — Central Pollution Control Board — network). It underlies a benchmark that evaluates natural-language-to-Cypher query translation: gold Cypher queries paired with English questions are verdicted as CORRECT, INCORRECT, or UNCERTAIN based on whether the Cypher actually implements the question's intent."),
      p("The graph covers roughly 4.85 million individual pollutant observations, taken across 539 monitoring stations in 339 cities spanning 31 states, over a dataset period from 1 March 2025 to 30 June 2026."),

      h2("1.1 Scale at a glance"),
      table(
        ["Entity", "Count", "Notes"],
        [
          ["Observation", "~4,851,751", "One row per station per hourly timestamp per set of pollutant readings"],
          ["Station", "539", "Physical monitoring stations"],
          ["City", "339", ""],
          ["State", "31", "Includes union territories like Delhi, Chandigarh stored as State nodes"],
          ["Day", "476", "One node per calendar date in the dataset window"],
          ["Pollutant", "8", "pm25, pm10, no2, so2, co, o3, no, nox"],
          ["SeverityLevel", "6", "Good / Satisfactory / Moderate / Poor / Very Poor / Severe"],
        ],
        [2400, 1800, 4800]
      ),

      // ===================== 2. SCHEMA =====================
      h1("2. Graph Schema"),

      h2("2.1 Node labels and relationships"),
      p("Traversal pattern used in nearly every query:"),
      pRuns([bold("(Observation)-[:RECORDED_BY]->(Station)-[:IN_CITY]->(City)-[:IN_STATE]->(State)"), reg(", with "), bold("(Observation)-[:ON_DAY]->(Day)"), reg(" joined alongside it.")]),
      p("Other relationships: "), 
      bullet("NEXT — Day → Day, chronological chain (472 edges for 476 Day nodes; see gaps below)"),
      bullet("BREAKPOINT — Pollutant → SeverityLevel, defines the numeric threshold table for each severity tier"),
      bullet("WORSE_THAN — SeverityLevel → SeverityLevel, orders the tiers"),
      p("There is no Location node in INAQ-KG (unlike the sibling JAPAQ-KG project) — City and State nodes carry that role directly."),

      h2("2.2 Station"),
      table(
        ["Property", "Description"],
        [
          ["sid", "Station identifier"],
          ["name", "Full station name, format \"<location>, <city> - <provider>\" (e.g. \"R K Puram, Delhi - DPCC\")"],
          ["street, pincode", "Address fields"],
          ["lat, lon, location", "Coordinates; location is a native WGS84Point"],
          ["provider", "Operating agency (e.g. UPPCB, CPCB, IITM)"],
          ["parameters", "Semicolon-delimited string listing which pollutants this station measures"],
          ["datetime_first, datetime_last", "Station's operating window in the data"],
        ],
        [2400, 6600]
      ),
      p("Station names are free-text and not deduplicated across near-identical spellings — e.g. \"Sector-25, Chandigarh - CPCC\" vs \"Sector 22, Chandigarh - CPCC\", or \"Pimpri-Chinchwad\" vs \"Pimpri Chinchwad\" as separate stations with different hyphenation. Treat station name matches as literal exact strings; don't assume two similarly-spelled names are duplicates of the same station."),

      h2("2.3 City / State"),
      table(
        ["Node", "Properties", "Notes"],
        [
          ["City", "city_key (\"Name::State\"), name, state", "The `state` property always matches the IN_STATE relationship target — verified zero mismatches"],
          ["State", "name", "Only property. Includes union territories (Delhi, Chandigarh) modeled as State nodes"],
        ],
        [1600, 3600, 3800]
      ),

      h2("2.4 Day"),
      table(
        ["Property", "Description"],
        [
          ["date", "Calendar date string, e.g. '2025-12-25'"],
          ["year, month, month_name", "year is raw calendar year — see the Winter-season caveat in §4"],
          ["season", "One of Winter / Summer / Monsoon / Post-Monsoon (Indian meteorological definition — see §4)"],
          ["day_of_week, weekday_name", "e.g. 4, 'Thursday'"],
          ["is_weekend", "Clean boolean — true only for Sat/Sun. No ambiguous third state."],
          ["is_holiday", "Clean boolean flag for Indian public holidays"],
          ["holiday_name", "Sparse — populated on only 20 of 476 Day nodes. See §5 for the full confirmed list."],
          ["is_stubble_burning_window", "true only for October and November (months 10, 11)"],
        ],
        [2600, 6400]
      ),

      h2("2.5 Observation"),
      table(
        ["Property", "Description"],
        [
          ["oid, sid, date, obsdate", "obsdate is the fine-grained hourly timestamp — use this (not `date`) for \"at each hourly timestamp\" pairing queries"],
          ["hour, time_category", "time_category is precomputed — see boundaries in §3"],
          ["temp, hum, wd, ws", "Temperature, humidity, wind direction, wind speed"],
          ["pm25, pm10, no2, so2, co, o3, no, nox", "Raw pollutant values"],
          ["pm25_level ... o3_level", "Severity tier strings — exist ONLY for the 6 CPCB criteria pollutants (see §2.6)"],
        ],
        [2600, 6400]
      ),

      h2("2.6 Pollutant"),
      table(
        ["Property", "Description"],
        [
          ["code, name", "e.g. 'pm25', 'PM2.5'"],
          ["unit", "µg/m³ for all except CO, which is mg/m³"],
          ["averaging_period", "8h for CO and O3; 24h for the rest"],
          ["is_cpcb_criteria", "True for pm25, pm10, no2, so2, co, o3. False for no and nox."],
        ],
        [2600, 6400]
      ),
      pRuns([bold("Critical distinction: "), reg("NO and NOx are non-criteria pollutants. They have "), italic("no"), reg(" `_level` field and "), italic("no"), reg(" BREAKPOINT relationship. Any gold query referencing `no_level` or `nox_level` is referencing a nonexistent property and is INCORRECT. Raw-value use of `no`/`nox` (max, min, avg, percentile, threshold comparisons) is perfectly legitimate — it's only severity-tier usage that's invalid.")]),

      h2("2.7 SeverityLevel"),
      p("Six tiers, confirmed live, in ascending severity order:"),
      bullet("Good → Satisfactory → Moderate → Poor → Very Poor → Severe"),
      p("Properties: name, rank (1–6), color. These tier names are different from the sibling JAPAQ-KG project's scale (Safe / Moderate / Slightly Unhealthy / Unhealthy / Very Unhealthy) — the two should never be cross-contaminated when working across both projects."),
      p("BREAKPOINT thresholds (the numeric cutoffs between tiers) are confirmed live for all 6 criteria pollutants × 6 tiers. A gold query that computes severity manually from a raw value (rather than reading the stored `_level` field) should be checked against this confirmed threshold table rather than assumed correct."),

      // ===================== 3. TEMPORAL CONVENTIONS =====================
      h1("3. Temporal Conventions"),

      h2("3.1 Season mapping — Indian Meteorological Department definition"),
      table(
        ["Season", "Months"],
        [
          ["Winter", "December, January, February (12, 1, 2)"],
          ["Summer", "March, April, May (3, 4, 5)"],
          ["Monsoon", "June, July, August, September (6, 7, 8, 9)"],
          ["Post-Monsoon", "October, November (10, 11)"],
        ],
        [3000, 6000]
      ),
      pRuns([bold("This is NOT the same mapping used in the sibling JAPAQ-KG project"), reg(" (which uses the standard four-season Northern Hemisphere split). September is the sharpest trap: it is Monsoon here, never Autumn or Summer.")]),

      h2("3.2 Stubble-burning window"),
      p("`is_stubble_burning_window = true` only for October and November. A query combining this flag with any other month is self-contradicting and should be flagged INCORRECT — same logic as any other categorical + range contradiction (see §6.3)."),

      h2("3.3 Time-of-day bands"),
      table(
        ["Band", "Hour range"],
        [
          ["Night", "21–23, 0–4"],
          ["Early Morning", "5–8"],
          ["Morning", "9–11"],
          ["Afternoon", "12–16"],
          ["Evening", "17–20"],
        ],
        [3000, 6000]
      ),
      p("These match the sibling JAPAQ-KG project's boundaries exactly. A query ANDing time_category = X with an explicit hour range that doesn't align with X's real boundary is a self-contradicting filter and should be flagged INCORRECT."),

      h2("3.4 The Winter/year boundary problem — unresolved, standing UNCERTAIN"),
      pRuns([bold("This is the single most important open issue in the annotation ruleset right now."), reg(" `d.year` is stored as the raw calendar year of each date. Winter, as a season, spans Dec–Jan–Feb — which crosses a calendar year boundary. Verified live: December dates carry the ")]),
      p("prior calendar year (e.g. all of December 2025 has year = 2025), while January and February of the following winter carry the next calendar year (year = 2026)."),
      p("Consequence: a query filtering `season = 'Winter' AND year = 2026` only returns January 2026 and February 2026 — it silently excludes December 2025, which is the first month of that same meteorological winter."),
      p("Whether this is a defect depends entirely on which convention \"Winter season of 2026\" is meant to express:"),
      bullet("(a) Literal calendar-year-2026 months only → the query as written (season='Winter' AND year=2026) is correct."),
      bullet("(b) The complete Dec2025–Jan2026–Feb2026 season instance → the query is missing December, and the correct form instead uses explicit month/year pairs: ((year=2025 AND month=12) OR (year=2026 AND month IN [1,2]))."),
      pRuns([bold("Standing rule until Arjun rules on this: "), reg("verdict every INAQ query using `season = 'Winter' AND year = Y` as UNCERTAIN. Do not default to CORRECT or INCORRECT. All other seasons (Summer, Monsoon, Post-Monsoon) do not have this problem, since none of them cross a Dec/Jan year boundary.")]),

      // ===================== 4. DATA QUALITY =====================
      h1("4. Known Data Quality Issues"),

      h2("4.1 The \"591\" sensor-fault artifact"),
      p("Confirmed at Kudikadu, Cuddalore - TNPCB (December 2025): the PM2.5 field contains the value 591 repeated multiple times within days where every other reading is single- or double-digit. This is almost certainly a stuck-sensor or fault-code placeholder rather than a genuine reading."),
      p("It is not null, so `IS NOT NULL` guards do not filter it out. It can badly distort variance-sensitive calculations — observed case: standard deviation for this station roughly doubled (32.03 → 69.11) once a month containing these rows was included in the range."),
      pRuns([bold("Handling: "), reg("this is a data-quality flag for Arjun, not a query-logic defect. No gold query should be expected to anticipate it, and no verdict should be marked INCORRECT solely because of it. However, any stDev/variance/mean result that looks suspiciously large should be checked for this artifact before being trusted at face value. Worth investigating whether 591 (or other suspiciously exact round values) is a systemic fault code across other INAQ pollutant fields.")]),

      h2("4.2 Zero-fill rows"),
      p("Rows exist where all pollutant fields simultaneously read 0.0 — likely sensor-down or zero-fill artifacts rather than genuine readings. This is a data-quality flag, not a query defect: do not fail a query for omitting a zero-value filter unless the natural-language question explicitly asks to exclude invalid or missing readings."),

      h2("4.3 NEXT-chain gaps"),
      p("The Day→Day NEXT relationship has 472 edges for 476 Day nodes — three confirmed gaps:"),
      bullet("9–11 April 2025 (2-day gap)"),
      bullet("10–20 January 2026 (10-day gap)"),
      bullet("23–25 June 2026 (2-day gap)"),
      p("This only matters for queries that depend on unbroken NEXT traversal (e.g. \"N consecutive days above threshold\"). Queries filtering by `Day.date` directly (the overwhelming majority) are unaffected by these gaps — date-property filtering does not use the NEXT chain at all."),

      // ===================== 5. HOLIDAY CALENDAR =====================
      h1("5. Confirmed holiday_name Values"),
      p("holiday_name is sparse — only 20 of 476 Day nodes have it populated. The full confirmed list:"),
      table(
        ["Date", "Holiday"],
        [
          ["2025-03-31", "Eid al-Fitr"],
          ["2025-04-18", "Good Friday"],
          ["2025-05-12", "Buddha Purnima"],
          ["2025-06-07", "Eid al-Adha"],
          ["2025-07-06", "Ashura"],
          ["2025-08-15", "Independence Day"],
          ["2025-08-16", "Janmashtami"],
          ["2025-09-05", "Prophet's Birthday"],
          ["2025-10-02", "Dussehra; Gandhi Jayanti"],
          ["2025-10-20", "Diwali"],
          ["2025-11-05", "Guru Nanak Jayanti"],
          ["2025-12-25", "Christmas"],
          ["2026-01-26", "Republic Day"],
          ["2026-02-15", "Maha Shivaratri"],
          ["2026-03-20", "Eid al-Fitr (estimated)"],
          ["2026-03-31", "Mahavir Jayanti"],
          ["2026-04-03", "Good Friday"],
          ["2026-05-01", "Buddha Purnima"],
          ["2026-05-27", "Eid al-Adha (estimated)"],
          ["2026-06-25", "Ashura (estimated)"],
        ],
        [2400, 6600]
      ),
      pRuns([bold("Duplicate-name caveat: "), reg("Eid al-Fitr, Eid al-Adha, and Ashura each recur — once with the plain name (2025) and once with an \"(estimated)\" suffix (2026). A query filtering on the bare name (e.g. `holiday_name = 'Eid al-Fitr'`) will correctly match only the 2025 date and correctly exclude the 2026 one — that's expected exact-string-match behaviour, not a bug. But if the natural-language question doesn't specify which year/instance, treat these three holidays as UNCERTAIN pending Arjun's ruling on whether the \"(estimated)\" variant should count as the same holiday for matching purposes. Every other holiday_name value above is unique and safe to verdict directly.")]),

      // ===================== 6. ANNOTATION CONVENTIONS =====================
      h1("6. Core Annotation Conventions"),

      h2("6.1 \"Between A and B\" — range vs. comparison"),
      p("This phrasing is context-dependent, and the two readings produce very different Cypher:"),
      bullet("Comparison framing (\"compare X between year A and year B\", \"A vs B\") → two discrete endpoints only, implemented as (X = A OR X = B) or X IN [A, B]."),
      bullet("Range framing (\"readings between A and B\", \"from A to B\", \"during the A–B window\") → inclusive range, implemented as (X >= A AND X <= B)."),
      p("Applies uniformly to hours, years, dates, and numeric thresholds. For date/hour ranges specifically, the named end value is inclusive on both sides — do not flag inclusive end-hour or end-date as boundary overreach."),

      h2("6.2 Extra RETURN columns and ORDER BY keys"),
      bullet("Non-conflicting extra RETURN columns are fine in flat queries — don't flag a query as incorrect merely for returning more fields than asked."),
      bullet("For aggregation-only queries, extra fields that directly support the requested metric (e.g. total/matching counts alongside a requested percentage) are also fine."),
      bullet("An ORDER BY sort key does not need to appear in RETURN — this is valid Cypher, not a defect."),

      h2("6.3 Contradictory categorical + range filters"),
      p("Any combination of a categorical filter and a range/value filter that can never co-occur is a self-contradicting query that silently matches zero rows, rather than erroring. Flag as INCORRECT. This is especially dangerous inside NOT EXISTS clauses, where a contradiction makes the outer condition vacuously true for every entity."),
      p("Confirmed recurring examples in this dataset: season paired with a month that doesn't belong to it (§3.1); is_stubble_burning_window=true paired with a non-Oct/Nov month (§3.2); time_category paired with a conflicting explicit hour range (§3.3). This rule applies even with a single AND'd condition — it doesn't require an OR clause to trigger."),

      h2("6.4 Cross-entity pairing — the shared-key rule"),
      p("For any query pairing readings across two entities (stations, cities), classify by the exact wording used:"),
      table(
        ["NL phrasing", "Required join", "Verdict if missing"],
        [
          ["\"at each hourly timestamp for which BOTH have a reading\"", "Exact-key join: o1.obsdate = o2.obsdate", "INCORRECT — coarser join produces a cross-product"],
          ["\"for each calendar date... using each station's daily mean\"", "Coarser join: o1.date = o2.date, THEN avg() per date", "CORRECT as-is — avg() is invariant to uniform duplication from the join (see §6.5)"],
          ["Ambiguous \"pairs that share a season\" with no day/date disclaimer", "Defaults to requiring a genuine shared-date key", "INCORRECT — season/year-only join causes ~2,190x combinatorial inflation (empirically verified)"],
          ["Two entities NOT asking for \"pairs\" (e.g. side-by-side station A vs station B aggregates)", "None — sequential MATCH/WITH per entity", "N/A — not a cross-join case at all"],
        ],
        [3000, 3000, 3000]
      ),

      h2("6.5 Why the daily-mean-after-join pattern is safe"),
      p("The pattern MATCH (o1)...(o2) WHERE o1.date = o2.date WITH o1.date AS date, avg(o1.x) AS a, avg(o2.x) AS b looks like a cross-join risk at first glance — it creates N×M row-pairs per shared date if station A has N readings and B has M on that date. But every A-value ends up duplicated exactly M times and every B-value exactly N times — uniform duplication within the group. avg() (and min/max/percentileCont) are unaffected by uniform duplication of every value in a group by the same constant factor. This reasoning does NOT extend to sum() or count(), which would be distorted by the same join — those aggregations genuinely need the exact-key join instead."),

      // ===================== 7. WORKING NOTES =====================
      h1("7. Working Notes for This Project"),
      bullet("Verdict-first, concise responses; minimal elaboration unless a genuinely novel edge case comes up."),
      bullet("Scope discipline: the task is verdicting the Cypher against the NL question's intent, not chasing unrelated data-completeness issues in the underlying dataset. Data-quality observations get one line, not a full investigation."),
      bullet("UNCERTAIN verdicts and contested calls route to Arjun. Template-level systematic defects (recurring across many queries, like the Winter/year issue) should be batched for his calibration review rather than re-litigated query by query."),
      bullet("A query executing successfully and returning real numbers is not evidence that it matches the NL question's intent — syntactic validity and semantic correctness are independent, and verdicting is about the second one."),
      bullet("Optimized rewrites are offered only when a query is genuinely inefficient (large aggregations, real cross-join risk) — not as a default add-on to every verdict."),

      hr(),
      p("Document generated from working session notes — August 2026.", { italics: true, color: "999999", size: 18 }),
    ],
  }],
});

const outputPath = path.resolve(__dirname, "INAQ-KG_Database_Reference.docx");
fs.mkdirSync(path.dirname(outputPath), { recursive: true });

Packer.toBuffer(doc)
  .then((buf) => {
    fs.writeFileSync(outputPath, buf);
    console.log(`done -> ${outputPath}`);
  })
  .catch((err) => {
    console.error("Failed to generate document:", err);
    process.exit(1);
  });