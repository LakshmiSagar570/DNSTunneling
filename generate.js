const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  Header, Footer, AlignmentType, HeadingLevel, BorderStyle, WidthType,
  ShadingType, VerticalAlign, PageNumber, PageBreak, LevelFormat,
  TabStopType, TabStopPosition
} = require('docx');
const fs = require('fs');

// ── Color palette ─────────────────────────────────────────────────────────────
const C = {
  navy:      "1B3A6B",
  teal:      "0E7C86",
  gold:      "D4820A",
  red:       "C0392B",
  green:     "1E7E34",
  purple:    "6C3483",
  gray:      "4A4A4A",
  lightBlue: "D6E8F5",
  lightGold: "FDF3DC",
  lightRed:  "FDECEA",
  lightGreen:"E8F8EC",
  lightPurp: "F0E8F8",
  white:     "FFFFFF",
  lightGray: "F5F5F5",
  midGray:   "DDDDDD",
  darkGray:  "2C2C2C",
};

// ── Shared border/cell helpers ────────────────────────────────────────────────
const border = (color = C.midGray) => ({ style: BorderStyle.SINGLE, size: 1, color });
const allBorders = (color = C.midGray) => ({
  top: border(color), bottom: border(color), left: border(color), right: border(color)
});
const noBorders = () => ({
  top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE },
  left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE }
});

// ── Paragraph helpers ─────────────────────────────────────────────────────────
const h1 = (text) => new Paragraph({
  heading: HeadingLevel.HEADING_1,
  children: [new TextRun({ text, font: "Arial", size: 36, bold: true, color: C.navy })],
  spacing: { before: 360, after: 120 },
  border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: C.teal, space: 4 } }
});

const h2 = (text) => new Paragraph({
  heading: HeadingLevel.HEADING_2,
  children: [new TextRun({ text, font: "Arial", size: 28, bold: true, color: C.teal })],
  spacing: { before: 300, after: 100 },
});

const h3 = (text) => new Paragraph({
  heading: HeadingLevel.HEADING_3,
  children: [new TextRun({ text, font: "Arial", size: 24, bold: true, color: C.navy })],
  spacing: { before: 240, after: 80 },
});

const h4 = (text, color = C.gray) => new Paragraph({
  children: [new TextRun({ text, font: "Arial", size: 22, bold: true, color })],
  spacing: { before: 180, after: 60 },
});

const para = (text, opts = {}) => new Paragraph({
  children: [new TextRun({ text, font: "Arial", size: 20, color: C.darkGray, ...opts })],
  spacing: { before: 40, after: 40 },
});

const bold = (text, color = C.darkGray) =>
  new TextRun({ text, font: "Arial", size: 20, bold: true, color });

const code = (text) =>
  new TextRun({ text, font: "Courier New", size: 18, color: C.navy, highlight: "yellow" });

const mixed = (...runs) => new Paragraph({ children: runs, spacing: { before: 40, after: 40 } });

const bullet = (text, level = 0, color = C.darkGray) => new Paragraph({
  numbering: { reference: "bullets", level },
  children: [new TextRun({ text, font: "Arial", size: 20, color })],
  spacing: { before: 30, after: 30 },
});

const numbered = (text, level = 0) => new Paragraph({
  numbering: { reference: "numbers", level },
  children: [new TextRun({ text, font: "Arial", size: 20, color: C.darkGray })],
  spacing: { before: 30, after: 30 },
});

const spacer = (before = 100) => new Paragraph({
  children: [new TextRun("")],
  spacing: { before, after: 0 },
});

const divider = () => new Paragraph({
  children: [new TextRun("")],
  border: { bottom: { style: BorderStyle.SINGLE, size: 2, color: C.midGray, space: 1 } },
  spacing: { before: 160, after: 160 },
});

// ── Tag / Badge helper ────────────────────────────────────────────────────────
const importanceBadge = (level) => {
  // level: "CRITICAL" | "HIGH" | "MEDIUM"
  const map = {
    CRITICAL: { color: C.red,    bg: C.lightRed,  icon: "🔴" },
    HIGH:     { color: C.gold,   bg: C.lightGold, icon: "🟡" },
    MEDIUM:   { color: C.green,  bg: C.lightGreen, icon: "🟢" },
  };
  return map[level] || map.MEDIUM;
};

// ── Table helpers ─────────────────────────────────────────────────────────────
const headerCell = (text, width, bgColor = C.navy) =>
  new TableCell({
    borders: allBorders(C.navy),
    width: { size: width, type: WidthType.DXA },
    shading: { fill: bgColor, type: ShadingType.CLEAR },
    margins: { top: 80, bottom: 80, left: 120, right: 120 },
    verticalAlign: VerticalAlign.CENTER,
    children: [new Paragraph({
      children: [new TextRun({ text, font: "Arial", size: 20, bold: true, color: C.white })],
      alignment: AlignmentType.CENTER,
    })]
  });

const dataCell = (text, width, bgColor = C.white, textColor = C.darkGray, bold_ = false, center = false) =>
  new TableCell({
    borders: allBorders(C.midGray),
    width: { size: width, type: WidthType.DXA },
    shading: { fill: bgColor, type: ShadingType.CLEAR },
    margins: { top: 80, bottom: 80, left: 120, right: 120 },
    verticalAlign: VerticalAlign.CENTER,
    children: [new Paragraph({
      children: [new TextRun({ text, font: "Arial", size: 19, color: textColor, bold: bold_ })],
      alignment: center ? AlignmentType.CENTER : AlignmentType.LEFT,
    })]
  });

const multiRunCell = (runs, width, bgColor = C.white) =>
  new TableCell({
    borders: allBorders(C.midGray),
    width: { size: width, type: WidthType.DXA },
    shading: { fill: bgColor, type: ShadingType.CLEAR },
    margins: { top: 80, bottom: 80, left: 120, right: 120 },
    children: runs
  });

// ─────────────────────────────────────────────────────────────────────────────
// DOCUMENT CONTENT
// ─────────────────────────────────────────────────────────────────────────────

// ── Cover / Title page ────────────────────────────────────────────────────────
const coverPage = [
  spacer(600),
  new Paragraph({
    children: [new TextRun({ text: "DSA IN PYTHON", font: "Arial", size: 72, bold: true, color: C.navy })],
    alignment: AlignmentType.CENTER,
    spacing: { before: 0, after: 80 },
  }),
  new Paragraph({
    children: [new TextRun({ text: "7-Day Power Playbook", font: "Arial", size: 40, bold: true, color: C.teal })],
    alignment: AlignmentType.CENTER,
    spacing: { before: 0, after: 40 },
  }),
  new Paragraph({
    children: [new TextRun({ text: "Target: 50 LPA | FAANG & Top-Tier Interviews", font: "Arial", size: 26, color: C.gold, bold: true })],
    alignment: AlignmentType.CENTER,
    spacing: { before: 40, after: 80 },
  }),
  spacer(40),
  new Paragraph({
    children: [new TextRun({ text: "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━", font: "Arial", size: 20, color: C.teal })],
    alignment: AlignmentType.CENTER,
  }),
  spacer(40),
  new Paragraph({
    children: [new TextRun({ text: "Built for depth, not breadth. Every topic includes:", font: "Arial", size: 22, color: C.gray, italics: true })],
    alignment: AlignmentType.CENTER,
    spacing: { before: 40, after: 20 },
  }),
  new Paragraph({
    children: [new TextRun({ text: "Real-world analogies  •  Normal vs Efficient code  •  Edge cases  •  Company framing  •  LeetCode problems", font: "Arial", size: 20, color: C.darkGray })],
    alignment: AlignmentType.CENTER,
    spacing: { before: 20, after: 60 },
  }),
  spacer(200),
  new Paragraph({
    children: [new TextRun({ text: "How to Read This Document", font: "Arial", size: 26, bold: true, color: C.navy })],
    alignment: AlignmentType.CENTER,
    spacing: { before: 0, after: 60 },
  }),
  // Legend table
  new Table({
    width: { size: 7200, type: WidthType.DXA },
    columnWidths: [1200, 6000],
    alignment: AlignmentType.CENTER,
    rows: [
      new TableRow({ children: [
        dataCell("🔴 CRITICAL", 1200, C.lightRed, C.red, true, true),
        dataCell("Asked in 80%+ of top-tier interviews. Must know cold.", 6000, C.lightRed, C.darkGray),
      ]}),
      new TableRow({ children: [
        dataCell("🟡 HIGH", 1200, C.lightGold, C.gold, true, true),
        dataCell("Frequently tested. Strong differentiator for 50 LPA roles.", 6000, C.lightGold, C.darkGray),
      ]}),
      new TableRow({ children: [
        dataCell("🟢 MEDIUM", 1200, C.lightGreen, C.green, true, true),
        dataCell("Good to know. Appears in mid-rounds or system design context.", 6000, C.lightGreen, C.darkGray),
      ]}),
    ]
  }),
  spacer(100),
  new Paragraph({ children: [new PageBreak()] }),
];

// ── Daily Overview Table ──────────────────────────────────────────────────────
const weekOverview = [
  h1("THE 7-DAY BATTLE PLAN"),
  spacer(40),
  para("One week. Seven topics. Each day builds on the last. This is not a marathon — it is a sprint with surgical precision.", { italics: true }),
  spacer(60),
  new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [800, 2200, 2400, 2200, 1760],
    rows: [
      new TableRow({ children: [
        headerCell("DAY", 800),
        headerCell("TOPIC", 2200),
        headerCell("CORE FOCUS", 2400),
        headerCell("LC PROBLEMS", 2200),
        headerCell("DIFFICULTY", 1760),
      ]}),
      new TableRow({ children: [
        dataCell("1", 800, C.lightBlue, C.navy, true, true),
        dataCell("Arrays & Strings", 2200, C.lightBlue, C.darkGray),
        dataCell("Two Pointers, Sliding Window, Prefix Sum", 2400, C.lightBlue, C.darkGray),
        dataCell("#1, #11, #15, #121, #238, #560", 2200, C.lightBlue, C.darkGray),
        dataCell("Easy → Hard", 1760, C.lightBlue, C.teal, true, true),
      ]}),
      new TableRow({ children: [
        dataCell("2", 800, C.white, C.navy, true, true),
        dataCell("Linked Lists", 2200, C.white, C.darkGray),
        dataCell("Reversal, Cycle Detection, Merge, Floyd's", 2400, C.white, C.darkGray),
        dataCell("#206, #21, #141, #19, #23, #143", 2200, C.white, C.darkGray),
        dataCell("Easy → Hard", 1760, C.white, C.teal, true, true),
      ]}),
      new TableRow({ children: [
        dataCell("3", 800, C.lightBlue, C.navy, true, true),
        dataCell("Stacks & Queues", 2200, C.lightBlue, C.darkGray),
        dataCell("Monotonic Stack, Queue Patterns, Design", 2400, C.lightBlue, C.darkGray),
        dataCell("#20, #155, #232, #84, #239, #895", 2200, C.lightBlue, C.darkGray),
        dataCell("Easy → Hard", 1760, C.lightBlue, C.teal, true, true),
      ]}),
      new TableRow({ children: [
        dataCell("4", 800, C.white, C.navy, true, true),
        dataCell("Trees & BST", 2200, C.white, C.darkGray),
        dataCell("DFS, BFS, BST ops, LCA, Serialization", 2400, C.white, C.darkGray),
        dataCell("#104, #226, #102, #98, #235, #297", 2200, C.white, C.darkGray),
        dataCell("Easy → Hard", 1760, C.white, C.teal, true, true),
      ]}),
      new TableRow({ children: [
        dataCell("5", 800, C.lightBlue, C.navy, true, true),
        dataCell("Graphs & Tries", 2200, C.lightBlue, C.darkGray),
        dataCell("BFS/DFS, Dijkstra, Union-Find, Trie", 2400, C.lightBlue, C.darkGray),
        dataCell("#200, #207, #743, #212, #208, #547", 2200, C.lightBlue, C.darkGray),
        dataCell("Medium → Hard", 1760, C.lightBlue, C.teal, true, true),
      ]}),
      new TableRow({ children: [
        dataCell("6", 800, C.white, C.navy, true, true),
        dataCell("Dynamic Programming", 2200, C.white, C.darkGray),
        dataCell("1D, 2D DP, Knapsack, LCS, LIS", 2400, C.white, C.darkGray),
        dataCell("#70, #198, #322, #300, #1143, #72", 2200, C.white, C.darkGray),
        dataCell("Medium → Hard", 1760, C.white, C.teal, true, true),
      ]}),
      new TableRow({ children: [
        dataCell("7", 800, C.lightBlue, C.navy, true, true),
        dataCell("Sorting, Heaps, Binary Search", 2200, C.lightBlue, C.darkGray),
        dataCell("Merge/Quick Sort, Heap Patterns, BS Variants", 2400, C.lightBlue, C.darkGray),
        dataCell("#912, #23, #215, #378, #33, #4", 2200, C.lightBlue, C.darkGray),
        dataCell("Medium → Hard", 1760, C.lightBlue, C.teal, true, true),
      ]}),
    ]
  }),
  spacer(100),
  divider(),
  h3("GOLDEN RULES FOR 50 LPA INTERVIEWS"),
  bullet("Always ask clarifying questions first (constraints, edge cases, expected output)."),
  bullet("State your brute force, then optimize — never jump to optimal without narrating."),
  bullet("Think aloud: companies hire for reasoning, not just correct code."),
  bullet("Know Big-O by heart: time AND space complexity for every solution."),
  bullet("Edge cases checklist: empty input, single element, all duplicates, negatives, overflow."),
  bullet("Python-specific: use collections.deque for O(1) queue ops, not list.pop(0)."),
  new Paragraph({ children: [new PageBreak()] }),
];

// ─── DAY 1: ARRAYS & STRINGS ──────────────────────────────────────────────────
const day1 = [
  h1("DAY 1 — ARRAYS & STRINGS"),
  new Paragraph({
    children: [new TextRun({ text: "The Foundation of Everything", font: "Arial", size: 24, italics: true, color: C.teal })],
    spacing: { before: 0, after: 120 },
  }),

  h2("WHY THIS IS DAY 1"),
  para("Arrays are the bread and butter of every coding interview. 90% of problems — even trees and graphs — reduce to array manipulations under the hood. Strings in Python are immutable arrays of characters. Master these and you have a scaffolding for everything else."),

  h2("REAL-WORLD ANALOGY"),
  para("Think of an array like a train. Each coach is a slot. You know exactly which coach (index) to jump to. Searching sequentially = walking coach to coach. A sliding window = moving a glass partition across the train."),

  divider(),

  // PATTERN 1: Two Pointers
  h2("PATTERN 1: TWO POINTERS"),
  h4("When to Use (Developer Insight)", C.teal),
  para("Use when: you have a sorted array or need to compare elements from two ends. This is how you implement in-place operations without extra space."),
  h4("Real-World: Squeezing a water pipe from both ends to find the widest gap."),

  h3("Normal Way (Brute Force)"),
  new Paragraph({
    children: [
      new TextRun({ text: "# Two Sum - Brute Force O(n²)\ndef two_sum_brute(nums, target):\n    for i in range(len(nums)):\n        for j in range(i+1, len(nums)):\n            if nums[i] + nums[j] == target:\n                return [i, j]", font: "Courier New", size: 18, color: C.navy }),
    ],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.teal } },
    indent: { left: 360 },
    spacing: { before: 60, after: 60 },
  }),

  h3("Efficient Way (HashMap / Two Pointer)"),
  new Paragraph({
    children: [
      new TextRun({ text: "# Two Sum - HashMap O(n)\ndef two_sum(nums, target):\n    seen = {}  # val -> index\n    for i, num in enumerate(nums):\n        complement = target - num\n        if complement in seen:\n            return [seen[complement], i]\n        seen[num] = i\n\n# Two Sum II (Sorted) - Two Pointers O(n)\ndef two_sum_sorted(nums, target):\n    l, r = 0, len(nums) - 1\n    while l < r:\n        s = nums[l] + nums[r]\n        if s == target: return [l+1, r+1]\n        elif s < target: l += 1\n        else: r -= 1", font: "Courier New", size: 18, color: C.navy }),
    ],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.green } },
    indent: { left: 360 },
    spacing: { before: 60, after: 60 },
  }),

  h4("Edge Cases", C.red),
  bullet("Empty array → return []"),
  bullet("No valid pair exists → return []"),
  bullet("Duplicate numbers (e.g., [3,3], target=6) → need the two different indices"),
  bullet("Negative numbers in target"),

  // LC Table
  h4("LeetCode Problems — Two Pointers", C.navy),
  new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [800, 2800, 1400, 1200, 3160],
    rows: [
      new TableRow({ children: [
        headerCell("#", 800, C.navy),
        headerCell("Problem", 2800, C.navy),
        headerCell("Importance", 1400, C.navy),
        headerCell("Difficulty", 1200, C.navy),
        headerCell("Company Frame / Tip", 3160, C.navy),
      ]}),
      new TableRow({ children: [
        dataCell("1", 800, C.white, C.darkGray, false, true),
        dataCell("Two Sum", 2800),
        dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true),
        dataCell("Easy", 1200, C.lightGreen, C.green, false, true),
        dataCell("'Given a list of prices, find two that sum to budget.' Asked in 100% of intro rounds at Google, Amazon.", 3160),
      ]}),
      new TableRow({ children: [
        dataCell("11", 800, C.lightGray, C.darkGray, false, true),
        dataCell("Container With Most Water", 2800, C.lightGray),
        dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true),
        dataCell("Medium", 1200, C.lightGold, C.gold, false, true),
        dataCell("'Maximize revenue from dynamic pricing buckets.' Greedy two-pointer — don't think DP here.", 3160, C.lightGray),
      ]}),
      new TableRow({ children: [
        dataCell("15", 800, C.white, C.darkGray, false, true),
        dataCell("3Sum", 2800),
        dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true),
        dataCell("Medium", 1200, C.lightGold, C.gold, false, true),
        dataCell("Sort first. Skip duplicates explicitly. Interviewers love seeing duplicate handling.", 3160),
      ]}),
      new TableRow({ children: [
        dataCell("42", 800, C.lightGray, C.darkGray, false, true),
        dataCell("Trapping Rain Water", 2800, C.lightGray),
        dataCell("🟡 HIGH", 1400, C.lightGold, C.gold, true, true),
        dataCell("Hard", 1200, C.lightRed, C.red, false, true),
        dataCell("Two pointer beats the stack approach in space. Amazon L5+ favorite.", 3160, C.lightGray),
      ]}),
    ]
  }),

  divider(),

  // PATTERN 2: Sliding Window
  h2("PATTERN 2: SLIDING WINDOW"),
  h4("When to Use (Developer Insight)", C.teal),
  para("Anytime you see: 'subarray/substring with property X' — think sliding window. It converts O(n²) brute force into O(n). Used in network packet analysis, real-time monitoring, stream processing."),
  h4("Real-World: A moving average calculator in a stock dashboard — you don't recompute from scratch each tick, you slide the window."),

  new Paragraph({
    children: [
      new TextRun({ text: "# Max sum subarray of size k - Normal O(n*k)\ndef max_subarray_brute(nums, k):\n    max_sum = float('-inf')\n    for i in range(len(nums) - k + 1):\n        max_sum = max(max_sum, sum(nums[i:i+k]))\n    return max_sum\n\n# Efficient Sliding Window O(n)\ndef max_subarray_window(nums, k):\n    window_sum = sum(nums[:k])\n    max_sum = window_sum\n    for i in range(k, len(nums)):\n        window_sum += nums[i] - nums[i-k]  # add right, drop left\n        max_sum = max(max_sum, window_sum)\n    return max_sum\n\n# Variable-size window (Longest substring without repeat)\ndef length_of_longest_substring(s):\n    char_set = set()\n    l = 0\n    max_len = 0\n    for r in range(len(s)):\n        while s[r] in char_set:  # shrink window\n            char_set.remove(s[l])\n            l += 1\n        char_set.add(s[r])\n        max_len = max(max_len, r - l + 1)\n    return max_len", font: "Courier New", size: 17, color: C.navy }),
    ],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.green } },
    indent: { left: 360 },
    spacing: { before: 60, after: 60 },
  }),

  h4("LeetCode Problems — Sliding Window", C.navy),
  new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [800, 2800, 1400, 1200, 3160],
    rows: [
      new TableRow({ children: [
        headerCell("#", 800, C.navy), headerCell("Problem", 2800, C.navy), headerCell("Importance", 1400, C.navy), headerCell("Difficulty", 1200, C.navy), headerCell("Company Frame / Tip", 3160, C.navy),
      ]}),
      new TableRow({ children: [
        dataCell("3", 800, C.white, C.darkGray, false, true),
        dataCell("Longest Substring Without Repeating", 2800),
        dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true),
        dataCell("Medium", 1200, C.lightGold, C.gold, false, true),
        dataCell("'Find unique session window in user logs.' Variable window — use set or dict.", 3160),
      ]}),
      new TableRow({ children: [
        dataCell("121", 800, C.lightGray, C.darkGray, false, true),
        dataCell("Best Time to Buy and Sell Stock", 2800, C.lightGray),
        dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true),
        dataCell("Easy", 1200, C.lightGreen, C.green, false, true),
        dataCell("Track min price so far. Not sliding window but often grouped. Amazon, Microsoft fave.", 3160, C.lightGray),
      ]}),
      new TableRow({ children: [
        dataCell("560", 800, C.white, C.darkGray, false, true),
        dataCell("Subarray Sum Equals K", 2800),
        dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true),
        dataCell("Medium", 1200, C.lightGold, C.gold, false, true),
        dataCell("Prefix sum + HashMap. NOT sliding window (negatives). Distinguish clearly in interview.", 3160),
      ]}),
      new TableRow({ children: [
        dataCell("76", 800, C.lightGray, C.darkGray, false, true),
        dataCell("Minimum Window Substring", 2800, C.lightGray),
        dataCell("🟡 HIGH", 1400, C.lightGold, C.gold, true, true),
        dataCell("Hard", 1200, C.lightRed, C.red, false, true),
        dataCell("Use Counter. Track 'have' vs 'need'. Meta/Google Hard round.", 3160, C.lightGray),
      ]}),
    ]
  }),

  divider(),

  h2("PATTERN 3: PREFIX SUM"),
  h4("When to Use (Developer Insight)", C.teal),
  para("Prefix sums answer range queries in O(1) after O(n) preprocessing. Used in database query engines, image processing (integral images), and financial cumulative calculations."),
  new Paragraph({
    children: [
      new TextRun({ text: "# Prefix Sum Array\ndef build_prefix(nums):\n    prefix = [0] * (len(nums) + 1)\n    for i, n in enumerate(nums):\n        prefix[i+1] = prefix[i] + n\n    return prefix\n\n# Range sum [l, r] in O(1)\ndef range_sum(prefix, l, r):\n    return prefix[r+1] - prefix[l]\n\n# Subarray sum = k using prefix + hashmap (LC 560)\nfrom collections import defaultdict\ndef subarray_sum(nums, k):\n    count = 0\n    curr_sum = 0\n    freq = defaultdict(int)\n    freq[0] = 1\n    for n in nums:\n        curr_sum += n\n        count += freq[curr_sum - k]\n        freq[curr_sum] += 1\n    return count", font: "Courier New", size: 17, color: C.navy }),
    ],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.purple } },
    indent: { left: 360 },
    spacing: { before: 60, after: 60 },
  }),

  h4("LeetCode: #238 Product of Array Except Self (🔴 CRITICAL) — No division trick!", C.red),
  new Paragraph({
    children: [
      new TextRun({ text: "def product_except_self(nums):\n    n = len(nums)\n    result = [1] * n\n    # Left pass: result[i] = product of all nums to the left\n    for i in range(1, n):\n        result[i] = result[i-1] * nums[i-1]\n    # Right pass: multiply product of all nums to the right\n    right = 1\n    for i in range(n-1, -1, -1):\n        result[i] *= right\n        right *= nums[i]\n    return result", font: "Courier New", size: 17, color: C.navy }),
    ],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.green } },
    indent: { left: 360 },
    spacing: { before: 60, after: 60 },
  }),

  h3("How Companies Frame Array Questions"),
  new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [2000, 3680, 3680],
    rows: [
      new TableRow({ children: [
        headerCell("Company", 2000, C.purple),
        headerCell("How They Frame It", 3680, C.purple),
        headerCell("What They're Actually Testing", 3680, C.purple),
      ]}),
      new TableRow({ children: [
        dataCell("Amazon", 2000, C.lightPurp, C.darkGray, true),
        dataCell("'Given order history, find the maximum revenue window of K days'", 3680, C.lightPurp),
        dataCell("Sliding window. They add constraints like 'you can skip 1 day' to test adaptability.", 3680, C.lightPurp),
      ]}),
      new TableRow({ children: [
        dataCell("Google", 2000, C.white, C.darkGray, true),
        dataCell("'Given sensor data stream, count subarrays where average exceeds threshold'", 3680),
        dataCell("Prefix sum + binary search hybrid. Clean complexity analysis expected.", 3680),
      ]}),
      new TableRow({ children: [
        dataCell("Flipkart/Swiggy", 2000, C.lightPurp, C.darkGray, true),
        dataCell("'Find the best discount combination from a cart that doesn't exceed budget'", 3680, C.lightPurp),
        dataCell("Two sum / k-sum variant. They check for duplicate handling.", 3680, C.lightPurp),
      ]}),
    ]
  }),
  new Paragraph({ children: [new PageBreak()] }),
];

// ─── DAY 2: LINKED LISTS ──────────────────────────────────────────────────────
const day2 = [
  h1("DAY 2 — LINKED LISTS"),
  new Paragraph({
    children: [new TextRun({ text: "Pointers, Cycles, and the Art of Rewiring", font: "Arial", size: 24, italics: true, color: C.teal })],
    spacing: { before: 0, after: 120 },
  }),

  h2("WHY IT MATTERS TO A DEVELOPER"),
  para("Linked lists power real systems: browser history (doubly linked), undo stacks (singly linked), LRU caches (doubly linked + hashmap), memory allocators, and music playlist loops. Interviewers use them to test pointer manipulation and recursion intuition."),

  h2("REAL-WORLD ANALOGY"),
  para("Linked list = a scavenger hunt. Each clue (node) tells you where the next clue is. You can't skip directly to clue 7 — you must follow the chain. Inserting a clue = update two pointers. Reversing = rewrite all 'next clue' directions."),

  h3("Node Setup"),
  new Paragraph({
    children: [new TextRun({ text: "class ListNode:\n    def __init__(self, val=0, next=None):\n        self.val = val\n        self.next = next\n\n# Always use a dummy head node — saves edge case code!\ndummy = ListNode(0)\ndummy.next = head", font: "Courier New", size: 18, color: C.navy })],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.teal } },
    indent: { left: 360 }, spacing: { before: 60, after: 80 },
  }),

  h2("PATTERN 1: REVERSAL"),
  new Paragraph({
    children: [new TextRun({ text: "# LC 206 - Reverse Linked List (🔴 CRITICAL)\n# Iterative - O(n) time, O(1) space\ndef reverse_list(head):\n    prev = None\n    curr = head\n    while curr:\n        nxt = curr.next   # save next\n        curr.next = prev  # reverse arrow\n        prev = curr       # move prev forward\n        curr = nxt        # move curr forward\n    return prev\n\n# Recursive version\ndef reverse_recursive(head):\n    if not head or not head.next:\n        return head\n    new_head = reverse_recursive(head.next)\n    head.next.next = head\n    head.next = None\n    return new_head", font: "Courier New", size: 17, color: C.navy })],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.green } },
    indent: { left: 360 }, spacing: { before: 60, after: 60 },
  }),

  h4("Edge Cases", C.red),
  bullet("head is None → return None"),
  bullet("Single node → return as is"),
  bullet("Two nodes → classic reversal, verify pointers"),

  h2("PATTERN 2: FAST & SLOW POINTERS (FLOYD'S)"),
  h4("When to Use: Cycle detection, middle of list, Nth from end — any problem involving relative traversal speed.", C.teal),
  h4("Analogy: Two runners on a circular track. The fast runner always laps the slow one if there is a loop."),
  new Paragraph({
    children: [new TextRun({ text: "# LC 141 - Cycle Detection (🔴 CRITICAL)\ndef has_cycle(head):\n    slow = fast = head\n    while fast and fast.next:\n        slow = slow.next\n        fast = fast.next.next\n        if slow == fast:\n            return True\n    return False\n\n# LC 876 - Middle of Linked List\ndef middle_node(head):\n    slow = fast = head\n    while fast and fast.next:\n        slow = slow.next\n        fast = fast.next.next\n    return slow  # slow is at middle\n\n# LC 19 - Remove Nth from End (🔴 CRITICAL)\ndef remove_nth_from_end(head, n):\n    dummy = ListNode(0, head)\n    fast = slow = dummy\n    for _ in range(n + 1):  # advance fast by n+1\n        fast = fast.next\n    while fast:\n        fast = fast.next\n        slow = slow.next\n    slow.next = slow.next.next  # unlink the node\n    return dummy.next", font: "Courier New", size: 17, color: C.navy })],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.purple } },
    indent: { left: 360 }, spacing: { before: 60, after: 60 },
  }),

  h4("LeetCode Problems — Linked Lists", C.navy),
  new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [800, 2800, 1400, 1200, 3160],
    rows: [
      new TableRow({ children: [headerCell("#", 800, C.navy), headerCell("Problem", 2800, C.navy), headerCell("Importance", 1400, C.navy), headerCell("Difficulty", 1200, C.navy), headerCell("Company Frame / Tip", 3160, C.navy)] }),
      new TableRow({ children: [dataCell("206", 800, C.white, C.darkGray, false, true), dataCell("Reverse Linked List", 2800), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Easy", 1200, C.lightGreen, C.green, false, true), dataCell("Nail both iterative and recursive. Warm-up for every LL interview.", 3160)] }),
      new TableRow({ children: [dataCell("21", 800, C.lightGray, C.darkGray, false, true), dataCell("Merge Two Sorted Lists", 2800, C.lightGray), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Easy", 1200, C.lightGreen, C.green, false, true), dataCell("Use dummy head. Building block for merge sort and LC #23.", 3160, C.lightGray)] }),
      new TableRow({ children: [dataCell("141", 800, C.white, C.darkGray, false, true), dataCell("Linked List Cycle", 2800), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Easy", 1200, C.lightGreen, C.green, false, true), dataCell("Floyd's cycle detection. Explain WHY fast catches slow (modular arithmetic).", 3160)] }),
      new TableRow({ children: [dataCell("143", 800, C.lightGray, C.darkGray, false, true), dataCell("Reorder List", 2800, C.lightGray), dataCell("🟡 HIGH", 1400, C.lightGold, C.gold, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("Combines: find middle + reverse second half + merge. Microsoft favorite.", 3160, C.lightGray)] }),
      new TableRow({ children: [dataCell("23", 800, C.white, C.darkGray, false, true), dataCell("Merge K Sorted Lists", 2800), dataCell("🟡 HIGH", 1400, C.lightGold, C.gold, true, true), dataCell("Hard", 1200, C.lightRed, C.red, false, true), dataCell("Use min-heap. Connects heaps + linked lists. Google L4-L5.", 3160)] }),
    ]
  }),
  new Paragraph({ children: [new PageBreak()] }),
];

// ─── DAY 3: STACKS & QUEUES ────────────────────────────────────────────────────
const day3 = [
  h1("DAY 3 — STACKS & QUEUES"),
  new Paragraph({
    children: [new TextRun({ text: "Monotonic Patterns & Deque Magic", font: "Arial", size: 24, italics: true, color: C.teal })],
    spacing: { before: 0, after: 120 },
  }),

  h2("DEVELOPER APPLICATION"),
  para("Stack: function call stack, undo/redo, expression evaluation, browser back-button. Queue: task scheduling, BFS traversal, rate limiters, print spoolers, Kafka message queues. Monotonic Stack: next greater element in O(n) — used in candlestick chart analysis, stock span problems."),

  h2("KEY IMPLEMENTATIONS IN PYTHON"),
  new Paragraph({
    children: [new TextRun({ text: "# Stack - use list\nstack = []\nstack.append(1)   # push O(1)\nstack.pop()       # pop O(1)\nstack[-1]         # peek O(1)\n\n# Queue - ALWAYS use deque, NOT list\n# list.pop(0) is O(n), deque.popleft() is O(1)\nfrom collections import deque\nqueue = deque()\nqueue.append(1)      # enqueue O(1)\nqueue.popleft()      # dequeue O(1)\n\n# Monotonic Stack Pattern (Next Greater Element)\ndef next_greater(nums):\n    result = [-1] * len(nums)\n    stack = []  # stores indices\n    for i, n in enumerate(nums):\n        while stack and nums[stack[-1]] < n:\n            idx = stack.pop()\n            result[idx] = n\n        stack.append(i)\n    return result", font: "Courier New", size: 17, color: C.navy })],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.teal } },
    indent: { left: 360 }, spacing: { before: 60, after: 60 },
  }),

  h2("PATTERN: MONOTONIC STACK (The Hidden Gem)"),
  h4("When to Use: 'Next greater/smaller element', 'Maximum rectangle', 'Daily temperatures'. Converts O(n²) to O(n) by maintaining a stack in increasing/decreasing order.", C.teal),
  new Paragraph({
    children: [new TextRun({ text: "# LC 84 - Largest Rectangle in Histogram (🔴 CRITICAL)\ndef largest_rectangle(heights):\n    stack = []  # (index, height)\n    max_area = 0\n    for i, h in enumerate(heights):\n        start = i\n        while stack and stack[-1][1] > h:\n            idx, height = stack.pop()\n            max_area = max(max_area, height * (i - idx))\n            start = idx  # extend left boundary\n        stack.append((start, h))\n    # Process remaining in stack\n    for idx, height in stack:\n        max_area = max(max_area, height * (len(heights) - idx))\n    return max_area\n\n# LC 739 - Daily Temperatures (🟡 HIGH)\ndef daily_temperatures(temps):\n    result = [0] * len(temps)\n    stack = []  # indices\n    for i, t in enumerate(temps):\n        while stack and temps[stack[-1]] < t:\n            idx = stack.pop()\n            result[idx] = i - idx\n        stack.append(i)\n    return result", font: "Courier New", size: 17, color: C.navy })],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.gold } },
    indent: { left: 360 }, spacing: { before: 60, after: 60 },
  }),

  h4("LeetCode Problems — Stacks & Queues", C.navy),
  new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [800, 2800, 1400, 1200, 3160],
    rows: [
      new TableRow({ children: [headerCell("#", 800, C.navy), headerCell("Problem", 2800, C.navy), headerCell("Importance", 1400, C.navy), headerCell("Difficulty", 1200, C.navy), headerCell("Company Frame / Tip", 3160, C.navy)] }),
      new TableRow({ children: [dataCell("20", 800, C.white, C.darkGray, false, true), dataCell("Valid Parentheses", 2800), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Easy", 1200, C.lightGreen, C.green, false, true), dataCell("'Validate nested HTML tags / JSON braces.' Edge: empty string → True. Extra closing → False.", 3160)] }),
      new TableRow({ children: [dataCell("155", 800, C.lightGray, C.darkGray, false, true), dataCell("Min Stack", 2800, C.lightGray), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("Track (val, current_min) pairs. Design question — explain the tradeoff.", 3160, C.lightGray)] }),
      new TableRow({ children: [dataCell("84", 800, C.white, C.darkGray, false, true), dataCell("Largest Rectangle in Histogram", 2800), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Hard", 1200, C.lightRed, C.red, false, true), dataCell("The canonical mono-stack problem. 'Max area of ad banner across columns.'", 3160)] }),
      new TableRow({ children: [dataCell("239", 800, C.lightGray, C.darkGray, false, true), dataCell("Sliding Window Maximum", 2800, C.lightGray), dataCell("🟡 HIGH", 1400, C.lightGold, C.gold, true, true), dataCell("Hard", 1200, C.lightRed, C.red, false, true), dataCell("Monotonic deque. 'Max traffic in any K-minute window.' Google, ByteDance.", 3160, C.lightGray)] }),
      new TableRow({ children: [dataCell("895", 800, C.white, C.darkGray, false, true), dataCell("Maximum Frequency Stack", 2800), dataCell("🟢 MEDIUM", 1400, C.lightGreen, C.green, true, true), dataCell("Hard", 1200, C.lightRed, C.red, false, true), dataCell("freq map + group map. Brilliant design problem. Caches/leaderboards IRL.", 3160)] }),
    ]
  }),
  new Paragraph({ children: [new PageBreak()] }),
];

// ─── DAY 4: TREES & BST ───────────────────────────────────────────────────────
const day4 = [
  h1("DAY 4 — TREES & BST"),
  new Paragraph({
    children: [new TextRun({ text: "The Backbone of Hierarchical Data", font: "Arial", size: 24, italics: true, color: C.teal })],
    spacing: { before: 0, after: 120 },
  }),

  h2("DEVELOPER APPLICATION"),
  para("Binary trees appear everywhere: file systems (directory trees), XML/HTML DOM, database B-trees, decision trees in ML, expression parsers, version control DAGs. BSTs power in-order sorted retrieval in O(log n) — the foundation of sorted sets and maps."),

  h2("TRAVERSALS — THE HOLY TRINITY"),
  new Paragraph({
    children: [new TextRun({ text: "class TreeNode:\n    def __init__(self, val=0, left=None, right=None):\n        self.val = val; self.left = left; self.right = right\n\n# Recursive Traversals (know all 3 cold)\ndef inorder(root):   # Left → Root → Right (sorted for BST)\n    if not root: return []\n    return inorder(root.left) + [root.val] + inorder(root.right)\n\ndef preorder(root):  # Root → Left → Right (serialize a tree)\n    if not root: return []\n    return [root.val] + preorder(root.left) + preorder(root.right)\n\ndef postorder(root): # Left → Right → Root (delete tree, eval expressions)\n    if not root: return []\n    return postorder(root.left) + postorder(root.right) + [root.val]\n\n# BFS Level-order (LC 102 🔴 CRITICAL)\nfrom collections import deque\ndef level_order(root):\n    if not root: return []\n    result, queue = [], deque([root])\n    while queue:\n        level = []\n        for _ in range(len(queue)):  # CRUCIAL: snapshot queue size\n            node = queue.popleft()\n            level.append(node.val)\n            if node.left:  queue.append(node.left)\n            if node.right: queue.append(node.right)\n        result.append(level)\n    return result", font: "Courier New", size: 17, color: C.navy })],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.teal } },
    indent: { left: 360 }, spacing: { before: 60, after: 60 },
  }),

  h2("BST OPERATIONS"),
  new Paragraph({
    children: [new TextRun({ text: "# LC 98 - Validate BST (🔴 CRITICAL)\ndef is_valid_bst(root, low=float('-inf'), high=float('inf')):\n    if not root: return True\n    if root.val <= low or root.val >= high: return False\n    return (is_valid_bst(root.left, low, root.val) and\n            is_valid_bst(root.right, root.val, high))\n\n# LCA in BST (LC 235)\ndef lca_bst(root, p, q):\n    while root:\n        if p.val < root.val and q.val < root.val:\n            root = root.left\n        elif p.val > root.val and q.val > root.val:\n            root = root.right\n        else:\n            return root  # split point = LCA\n\n# Serialize and Deserialize (LC 297 🟡 HIGH)\nimport collections\ndef serialize(root):\n    res = []\n    def dfs(node):\n        if not node: res.append('N'); return\n        res.append(str(node.val))\n        dfs(node.left); dfs(node.right)\n    dfs(root)\n    return ','.join(res)\n\ndef deserialize(data):\n    vals = collections.deque(data.split(','))\n    def dfs():\n        v = vals.popleft()\n        if v == 'N': return None\n        node = TreeNode(int(v))\n        node.left = dfs(); node.right = dfs()\n        return node\n    return dfs()", font: "Courier New", size: 17, color: C.navy })],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.purple } },
    indent: { left: 360 }, spacing: { before: 60, after: 60 },
  }),

  h4("LeetCode Problems — Trees", C.navy),
  new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [800, 2800, 1400, 1200, 3160],
    rows: [
      new TableRow({ children: [headerCell("#", 800, C.navy), headerCell("Problem", 2800, C.navy), headerCell("Importance", 1400, C.navy), headerCell("Difficulty", 1200, C.navy), headerCell("Company Frame / Tip", 3160, C.navy)] }),
      new TableRow({ children: [dataCell("104", 800, C.white, C.darkGray, false, true), dataCell("Maximum Depth of Binary Tree", 2800), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Easy", 1200, C.lightGreen, C.green, false, true), dataCell("1-liner recursive: 1 + max(depth(l), depth(r)). Gateway to all tree DFS.", 3160)] }),
      new TableRow({ children: [dataCell("226", 800, C.lightGray, C.darkGray, false, true), dataCell("Invert Binary Tree", 2800, C.lightGray), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Easy", 1200, C.lightGreen, C.green, false, true), dataCell("The famous problem. Simple recursive swap. Nail this in 60 seconds.", 3160, C.lightGray)] }),
      new TableRow({ children: [dataCell("102", 800, C.white, C.darkGray, false, true), dataCell("Binary Tree Level Order", 2800), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("BFS with queue size snapshot. 'Print org chart by seniority level.'", 3160)] }),
      new TableRow({ children: [dataCell("98", 800, C.lightGray, C.darkGray, false, true), dataCell("Validate BST", 2800, C.lightGray), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("Pass min/max bounds down recursion. NOT just left<root<right (common mistake).", 3160, C.lightGray)] }),
      new TableRow({ children: [dataCell("297", 800, C.white, C.darkGray, false, true), dataCell("Serialize/Deserialize Binary Tree", 2800), dataCell("🟡 HIGH", 1400, C.lightGold, C.gold, true, true), dataCell("Hard", 1200, C.lightRed, C.red, false, true), dataCell("'Store and reconstruct a decision tree model.' Meta Senior interview.", 3160)] }),
    ]
  }),
  new Paragraph({ children: [new PageBreak()] }),
];

// ─── DAY 5: GRAPHS & TRIES ─────────────────────────────────────────────────────
const day5 = [
  h1("DAY 5 — GRAPHS & TRIES"),
  new Paragraph({
    children: [new TextRun({ text: "Networks, Paths, and Prefix Magic", font: "Arial", size: 24, italics: true, color: C.teal })],
    spacing: { before: 0, after: 120 },
  }),

  h2("DEVELOPER APPLICATION"),
  para("Graphs model everything networked: social graphs (Facebook friends), navigation (Google Maps Dijkstra), dependency resolution (npm/pip package trees), fraud detection (anomaly subgraphs), recommendation systems. Tries power autocomplete, spell-checkers, IP routing tables, and search indexes."),

  h2("GRAPH REPRESENTATION"),
  new Paragraph({
    children: [new TextRun({ text: "from collections import defaultdict, deque\n\n# Adjacency List (most common in interviews)\ngraph = defaultdict(list)\n# For edge u->v: graph[u].append(v)\n\n# BFS - shortest path in unweighted graph\ndef bfs(graph, start):\n    visited = set([start])\n    queue = deque([start])\n    while queue:\n        node = queue.popleft()\n        for neighbor in graph[node]:\n            if neighbor not in visited:\n                visited.add(neighbor)\n                queue.append(neighbor)\n\n# DFS - iterative (avoids Python recursion limit)\ndef dfs(graph, start):\n    visited = set()\n    stack = [start]\n    while stack:\n        node = stack.pop()\n        if node in visited: continue\n        visited.add(node)\n        for neighbor in graph[node]:\n            stack.append(neighbor)\n\n# LC 200 - Number of Islands (🔴 CRITICAL)\ndef num_islands(grid):\n    if not grid: return 0\n    count = 0\n    rows, cols = len(grid), len(grid[0])\n    def dfs(r, c):\n        if r<0 or r>=rows or c<0 or c>=cols or grid[r][c]!='1': return\n        grid[r][c] = '0'  # mark visited by mutating\n        dfs(r+1,c); dfs(r-1,c); dfs(r,c+1); dfs(r,c-1)\n    for r in range(rows):\n        for c in range(cols):\n            if grid[r][c] == '1':\n                dfs(r, c); count += 1\n    return count", font: "Courier New", size: 17, color: C.navy })],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.teal } },
    indent: { left: 360 }, spacing: { before: 60, after: 60 },
  }),

  h2("DIJKSTRA'S ALGORITHM"),
  h4("When to Use: Weighted shortest path, 'minimum cost' problems. Basis of Google Maps routing, network routing (OSPF protocol).", C.teal),
  new Paragraph({
    children: [new TextRun({ text: "import heapq\n\n# LC 743 - Network Delay Time (🟡 HIGH)\ndef network_delay(times, n, k):\n    graph = defaultdict(list)\n    for u, v, w in times:\n        graph[u].append((v, w))\n    dist = {i: float('inf') for i in range(1, n+1)}\n    dist[k] = 0\n    heap = [(0, k)]  # (cost, node)\n    while heap:\n        d, node = heapq.heappop(heap)\n        if d > dist[node]: continue  # stale entry\n        for neighbor, weight in graph[node]:\n            new_dist = d + weight\n            if new_dist < dist[neighbor]:\n                dist[neighbor] = new_dist\n                heapq.heappush(heap, (new_dist, neighbor))\n    result = max(dist.values())\n    return result if result < float('inf') else -1", font: "Courier New", size: 17, color: C.navy })],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.gold } },
    indent: { left: 360 }, spacing: { before: 60, after: 60 },
  }),

  h2("TRIE (PREFIX TREE)"),
  new Paragraph({
    children: [new TextRun({ text: "# LC 208 - Implement Trie (🔴 CRITICAL)\nclass TrieNode:\n    def __init__(self):\n        self.children = {}\n        self.is_end = False\n\nclass Trie:\n    def __init__(self):\n        self.root = TrieNode()\n    def insert(self, word):\n        node = self.root\n        for ch in word:\n            if ch not in node.children:\n                node.children[ch] = TrieNode()\n            node = node.children[ch]\n        node.is_end = True\n    def search(self, word):\n        node = self.root\n        for ch in word:\n            if ch not in node.children: return False\n            node = node.children[ch]\n        return node.is_end\n    def starts_with(self, prefix):\n        node = self.root\n        for ch in prefix:\n            if ch not in node.children: return False\n            node = node.children[ch]\n        return True", font: "Courier New", size: 17, color: C.navy })],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.purple } },
    indent: { left: 360 }, spacing: { before: 60, after: 60 },
  }),

  h4("LeetCode Problems — Graphs & Tries", C.navy),
  new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [800, 2800, 1400, 1200, 3160],
    rows: [
      new TableRow({ children: [headerCell("#", 800, C.navy), headerCell("Problem", 2800, C.navy), headerCell("Importance", 1400, C.navy), headerCell("Difficulty", 1200, C.navy), headerCell("Company Frame / Tip", 3160, C.navy)] }),
      new TableRow({ children: [dataCell("200", 800, C.white, C.darkGray, false, true), dataCell("Number of Islands", 2800), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("'Count disconnected server clusters.' BFS or DFS both work. Know both.", 3160)] }),
      new TableRow({ children: [dataCell("207", 800, C.lightGray, C.darkGray, false, true), dataCell("Course Schedule (Topological Sort)", 2800, C.lightGray), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("'Can all tasks be completed given dependencies?' Cycle detection via DFS + states (0/1/2).", 3160, C.lightGray)] }),
      new TableRow({ children: [dataCell("743", 800, C.white, C.darkGray, false, true), dataCell("Network Delay Time", 2800), dataCell("🟡 HIGH", 1400, C.lightGold, C.gold, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("Dijkstra. 'Minimum broadcast delay across network.' Use heapq.", 3160)] }),
      new TableRow({ children: [dataCell("208", 800, C.lightGray, C.darkGray, false, true), dataCell("Implement Trie", 2800, C.lightGray), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("'Build an autocomplete engine.' Amazon Alexa team asks this.", 3160, C.lightGray)] }),
      new TableRow({ children: [dataCell("547", 800, C.white, C.darkGray, false, true), dataCell("Number of Provinces (Union-Find)", 2800), dataCell("🟡 HIGH", 1400, C.lightGold, C.gold, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("Union-Find with path compression. 'Merge social circles.' Know both DFS and UF.", 3160)] }),
    ]
  }),
  new Paragraph({ children: [new PageBreak()] }),
];

// ─── DAY 6: DYNAMIC PROGRAMMING ───────────────────────────────────────────────
const day6 = [
  h1("DAY 6 — DYNAMIC PROGRAMMING"),
  new Paragraph({
    children: [new TextRun({ text: "The Interview Differentiator", font: "Arial", size: 24, italics: true, color: C.teal })],
    spacing: { before: 0, after: 120 },
  }),

  h2("THE DP MINDSET — DON'T MEMORIZE, DERIVE"),
  para("DP = Recursion + Memoization OR Bottom-Up Tabulation. Every DP problem has two things: (1) Overlapping subproblems and (2) Optimal substructure. If you can define dp[i] as 'the answer for input of size i', you can build it."),
  h4("Analogy: Building a skyscraper. You don't rebuild floors 1-10 every time you add floor 11. You use what is already built (dp table = completed floors).", C.teal),

  h2("DP FRAMEWORK (USE THIS IN EVERY INTERVIEW)"),
  bullet("Step 1: Define the subproblem — what does dp[i] represent?"),
  bullet("Step 2: Write the recurrence — how does dp[i] relate to dp[i-1]?"),
  bullet("Step 3: Identify base cases."),
  bullet("Step 4: Determine computation order (bottom-up)."),
  bullet("Step 5: Optimize space if possible."),

  divider(),

  h2("1D DP PATTERNS"),
  new Paragraph({
    children: [new TextRun({ text: "# LC 70 - Climbing Stairs (🔴 CRITICAL — Fibonacci DP)\ndef climb_stairs(n):\n    if n <= 2: return n\n    dp = [0] * (n + 1)\n    dp[1], dp[2] = 1, 2\n    for i in range(3, n + 1):\n        dp[i] = dp[i-1] + dp[i-2]\n    return dp[n]\n# Space-optimized O(1):\ndef climb_stairs_opt(n):\n    a, b = 1, 1\n    for _ in range(n - 1):\n        a, b = b, a + b\n    return b\n\n# LC 198 - House Robber (🔴 CRITICAL)\ndef rob(nums):\n    prev2, prev1 = 0, 0\n    for n in nums:\n        curr = max(prev1, prev2 + n)  # rob this or skip\n        prev2, prev1 = prev1, curr\n    return prev1\n\n# LC 322 - Coin Change (🔴 CRITICAL)\ndef coin_change(coins, amount):\n    dp = [float('inf')] * (amount + 1)\n    dp[0] = 0\n    for a in range(1, amount + 1):\n        for c in coins:\n            if c <= a:\n                dp[a] = min(dp[a], 1 + dp[a - c])\n    return dp[amount] if dp[amount] != float('inf') else -1", font: "Courier New", size: 17, color: C.navy })],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.teal } },
    indent: { left: 360 }, spacing: { before: 60, after: 60 },
  }),

  h2("2D DP PATTERNS"),
  new Paragraph({
    children: [new TextRun({ text: "# LC 1143 - Longest Common Subsequence (🔴 CRITICAL)\ndef lcs(text1, text2):\n    m, n = len(text1), len(text2)\n    dp = [[0] * (n + 1) for _ in range(m + 1)]\n    for i in range(1, m + 1):\n        for j in range(1, n + 1):\n            if text1[i-1] == text2[j-1]:\n                dp[i][j] = 1 + dp[i-1][j-1]\n            else:\n                dp[i][j] = max(dp[i-1][j], dp[i][j-1])\n    return dp[m][n]\n\n# LC 72 - Edit Distance (🟡 HIGH)\ndef min_distance(word1, word2):\n    m, n = len(word1), len(word2)\n    dp = [[0]*(n+1) for _ in range(m+1)]\n    for i in range(m+1): dp[i][0] = i\n    for j in range(n+1): dp[0][j] = j\n    for i in range(1,m+1):\n        for j in range(1,n+1):\n            if word1[i-1] == word2[j-1]:\n                dp[i][j] = dp[i-1][j-1]\n            else:\n                dp[i][j] = 1 + min(dp[i-1][j],   # delete\n                                   dp[i][j-1],   # insert\n                                   dp[i-1][j-1]) # replace\n    return dp[m][n]", font: "Courier New", size: 17, color: C.navy })],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.purple } },
    indent: { left: 360 }, spacing: { before: 60, after: 60 },
  }),

  h4("LeetCode Problems — Dynamic Programming", C.navy),
  new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [800, 2800, 1400, 1200, 3160],
    rows: [
      new TableRow({ children: [headerCell("#", 800, C.navy), headerCell("Problem", 2800, C.navy), headerCell("Importance", 1400, C.navy), headerCell("Difficulty", 1200, C.navy), headerCell("Company Frame / Tip", 3160, C.navy)] }),
      new TableRow({ children: [dataCell("70", 800, C.white, C.darkGray, false, true), dataCell("Climbing Stairs", 2800), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Easy", 1200, C.lightGreen, C.green, false, true), dataCell("Base DP problem. Expect a follow-up with costs (LC #746).", 3160)] }),
      new TableRow({ children: [dataCell("198", 800, C.lightGray, C.darkGray, false, true), dataCell("House Robber", 2800, C.lightGray), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("'Max non-adjacent task scheduling.' Space-optimize to O(1).", 3160, C.lightGray)] }),
      new TableRow({ children: [dataCell("322", 800, C.white, C.darkGray, false, true), dataCell("Coin Change", 2800), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("Unbounded knapsack. Greedy DOES NOT work here. Explain why.", 3160)] }),
      new TableRow({ children: [dataCell("300", 800, C.lightGray, C.darkGray, false, true), dataCell("Longest Increasing Subsequence", 2800, C.lightGray), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("O(n log n) with binary search is the target answer. Show O(n²) first.", 3160, C.lightGray)] }),
      new TableRow({ children: [dataCell("1143", 800, C.white, C.darkGray, false, true), dataCell("Longest Common Subsequence", 2800), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("'Find common features between two product versions.' The 2D DP template.", 3160)] }),
      new TableRow({ children: [dataCell("416", 800, C.lightGray, C.darkGray, false, true), dataCell("Partition Equal Subset Sum", 2800, C.lightGray), dataCell("🟡 HIGH", 1400, C.lightGold, C.gold, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("0/1 knapsack. Boolean DP. 'Split team into equal-workload groups.'", 3160, C.lightGray)] }),
    ]
  }),
  new Paragraph({ children: [new PageBreak()] }),
];

// ─── DAY 7: SORTING, HEAPS, BINARY SEARCH ────────────────────────────────────
const day7 = [
  h1("DAY 7 — SORTING, HEAPS & BINARY SEARCH"),
  new Paragraph({
    children: [new TextRun({ text: "The Speed Layer", font: "Arial", size: 24, italics: true, color: C.teal })],
    spacing: { before: 0, after: 120 },
  }),

  h2("SORTING ALGORITHMS — KNOW YOUR COMPLEXITIES"),
  new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [1600, 1600, 1600, 1600, 1200, 3760],
    rows: [
      new TableRow({ children: [
        headerCell("Algorithm", 1600, C.navy), headerCell("Best", 1600, C.navy), headerCell("Average", 1600, C.navy), headerCell("Worst", 1600, C.navy), headerCell("Space", 1200, C.navy), headerCell("When to Use", 3760, C.navy),
      ]}),
      new TableRow({ children: [dataCell("Merge Sort", 1600, C.white, C.darkGray, true), dataCell("O(n log n)", 1600, C.white, C.green), dataCell("O(n log n)", 1600, C.white, C.green), dataCell("O(n log n)", 1600, C.white, C.green), dataCell("O(n)", 1200, C.white, C.gold), dataCell("Linked lists, stable sort needed, external sort (large files). Python's timsort is derived from this.", 3760)] }),
      new TableRow({ children: [dataCell("Quick Sort", 1600, C.lightGray, C.darkGray, true), dataCell("O(n log n)", 1600, C.lightGray, C.green), dataCell("O(n log n)", 1600, C.lightGray, C.green), dataCell("O(n²)", 1600, C.lightGray, C.red), dataCell("O(log n)", 1200, C.lightGray, C.green), dataCell("In-place, cache-friendly. Arrays. Randomized pivot avoids O(n²). Python sorted() not this.", 3760, C.lightGray)] }),
      new TableRow({ children: [dataCell("Heap Sort", 1600, C.white, C.darkGray, true), dataCell("O(n log n)", 1600, C.white, C.green), dataCell("O(n log n)", 1600, C.white, C.green), dataCell("O(n log n)", 1600, C.white, C.green), dataCell("O(1)", 1200, C.white, C.green), dataCell("When guaranteed O(n log n) AND O(1) space is required.", 3760)] }),
      new TableRow({ children: [dataCell("Counting Sort", 1600, C.lightGray, C.darkGray, true), dataCell("O(n+k)", 1600, C.lightGray, C.teal), dataCell("O(n+k)", 1600, C.lightGray, C.teal), dataCell("O(n+k)", 1600, C.lightGray, C.teal), dataCell("O(k)", 1200, C.lightGray, C.gold), dataCell("Small integer range (k). 'Sort 1 million ages.' LC #912 follow-up.", 3760, C.lightGray)] }),
    ]
  }),

  spacer(60),
  h2("HEAPS / PRIORITY QUEUES"),
  h4("When to Use: 'K-th largest', 'Top K', 'Merge K sorted', 'Running median'. Python's heapq is a min-heap.", C.teal),
  new Paragraph({
    children: [new TextRun({ text: "import heapq\n\n# Min-heap (default in Python)\nheap = []\nheapq.heappush(heap, 3)\nheapq.heappop(heap)  # returns smallest\n\n# Max-heap trick: negate values\nheapq.heappush(heap, -val)\n-heapq.heappop(heap)  # returns largest\n\n# LC 215 - Kth Largest Element (🔴 CRITICAL)\ndef find_kth_largest(nums, k):\n    # Approach 1: Min-heap of size k - O(n log k)\n    heap = []\n    for n in nums:\n        heapq.heappush(heap, n)\n        if len(heap) > k:\n            heapq.heappop(heap)\n    return heap[0]\n    # Approach 2: Quick Select - O(n) average (ask if interviewer wants this)\n\n# LC 295 - Find Median from Data Stream (🟡 HIGH)\nclass MedianFinder:\n    def __init__(self):\n        self.small = []  # max-heap (left half)\n        self.large = []  # min-heap (right half)\n    def add_num(self, num):\n        heapq.heappush(self.small, -num)\n        # Balance: ensure small max <= large min\n        if self.small and self.large and (-self.small[0] > self.large[0]):\n            heapq.heappush(self.large, -heapq.heappop(self.small))\n        # Balance sizes\n        if len(self.small) > len(self.large) + 1:\n            heapq.heappush(self.large, -heapq.heappop(self.small))\n        elif len(self.large) > len(self.small):\n            heapq.heappush(self.small, -heapq.heappop(self.large))\n    def find_median(self):\n        if len(self.small) > len(self.large): return -self.small[0]\n        return (-self.small[0] + self.large[0]) / 2", font: "Courier New", size: 17, color: C.navy })],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.gold } },
    indent: { left: 360 }, spacing: { before: 60, after: 60 },
  }),

  h2("BINARY SEARCH — BEYOND SIMPLE LOOKUP"),
  h4("The template that works for ALL binary search variants:", C.teal),
  new Paragraph({
    children: [new TextRun({ text: "# Universal Binary Search Template\ndef binary_search(nums, target):\n    l, r = 0, len(nums) - 1\n    while l <= r:\n        mid = l + (r - l) // 2  # avoids overflow vs (l+r)//2\n        if nums[mid] == target: return mid\n        elif nums[mid] < target: l = mid + 1\n        else: r = mid - 1\n    return -1\n\n# LC 33 - Search in Rotated Sorted Array (🔴 CRITICAL)\ndef search_rotated(nums, target):\n    l, r = 0, len(nums) - 1\n    while l <= r:\n        mid = (l + r) // 2\n        if nums[mid] == target: return mid\n        # Determine which half is sorted\n        if nums[l] <= nums[mid]:  # left half sorted\n            if nums[l] <= target < nums[mid]: r = mid - 1\n            else: l = mid + 1\n        else:  # right half sorted\n            if nums[mid] < target <= nums[r]: l = mid + 1\n            else: r = mid - 1\n    return -1\n\n# LC 4 - Median of Two Sorted Arrays (🟡 HIGH — Hard)\ndef find_median_sorted(nums1, nums2):\n    # Always binary search on the smaller array\n    A, B = nums1, nums2\n    if len(A) > len(B): A, B = B, A\n    total = len(A) + len(B)\n    half = total // 2\n    l, r = 0, len(A) - 1\n    while True:\n        i = (l + r) // 2\n        j = half - i - 2\n        Aleft  = A[i]   if i >= 0       else float('-inf')\n        Aright = A[i+1] if i+1 < len(A) else float('inf')\n        Bleft  = B[j]   if j >= 0       else float('-inf')\n        Bright = B[j+1] if j+1 < len(B) else float('inf')\n        if Aleft <= Bright and Bleft <= Aright:\n            if total % 2: return min(Aright, Bright)\n            return (max(Aleft, Bleft) + min(Aright, Bright)) / 2\n        elif Aleft > Bright: r = i - 1\n        else: l = i + 1", font: "Courier New", size: 17, color: C.navy })],
    shading: { fill: "F0F4F8", type: ShadingType.CLEAR },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: C.purple } },
    indent: { left: 360 }, spacing: { before: 60, after: 60 },
  }),

  h4("LeetCode Problems — Sorting, Heaps, Binary Search", C.navy),
  new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [800, 2800, 1400, 1200, 3160],
    rows: [
      new TableRow({ children: [headerCell("#", 800, C.navy), headerCell("Problem", 2800, C.navy), headerCell("Importance", 1400, C.navy), headerCell("Difficulty", 1200, C.navy), headerCell("Company Frame / Tip", 3160, C.navy)] }),
      new TableRow({ children: [dataCell("215", 800, C.white, C.darkGray, false, true), dataCell("Kth Largest Element", 2800), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("Heap O(n log k) vs QuickSelect O(n avg). Know both. Amazon L4+.", 3160)] }),
      new TableRow({ children: [dataCell("33", 800, C.lightGray, C.darkGray, false, true), dataCell("Search in Rotated Array", 2800, C.lightGray), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("'Find config key in rotating server logs.' Draw the sorted halves clearly.", 3160, C.lightGray)] }),
      new TableRow({ children: [dataCell("378", 800, C.white, C.darkGray, false, true), dataCell("Kth Smallest in Sorted Matrix", 2800), dataCell("🟡 HIGH", 1400, C.lightGold, C.gold, true, true), dataCell("Medium", 1200, C.lightGold, C.gold, false, true), dataCell("Binary search on value range, not index. Google loves matrix BS problems.", 3160)] }),
      new TableRow({ children: [dataCell("4", 800, C.lightGray, C.darkGray, false, true), dataCell("Median of Two Sorted Arrays", 2800, C.lightGray), dataCell("🟡 HIGH", 1400, C.lightGold, C.gold, true, true), dataCell("Hard", 1200, C.lightRed, C.red, false, true), dataCell("The O(log(min(m,n))) solution. Meta/Google Hard bar question.", 3160, C.lightGray)] }),
      new TableRow({ children: [dataCell("23", 800, C.white, C.darkGray, false, true), dataCell("Merge K Sorted Lists", 2800), dataCell("🔴 CRITICAL", 1400, C.lightRed, C.red, true, true), dataCell("Hard", 1200, C.lightRed, C.red, false, true), dataCell("Min-heap of (val, list_idx, node). Links Day 2 + Day 7 concepts.", 3160)] }),
    ]
  }),
  new Paragraph({ children: [new PageBreak()] }),
];

// ─── MASTER PROBLEM CHEATSHEET ────────────────────────────────────────────────
const masterCheatsheet = [
  h1("MASTER PROBLEM CHEATSHEET"),
  para("Use this as your daily checklist. Before each session, mark problems you have solved. This is your real-time progress tracker."),
  spacer(40),

  h2("THE DECISION FRAMEWORK — WHICH PATTERN TO USE"),
  new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [3200, 3080, 3080],
    rows: [
      new TableRow({ children: [headerCell("IF THE PROBLEM SAYS...", 3200, C.navy), headerCell("THINK PATTERN", 3080, C.navy), headerCell("COMPLEXITY TARGET", 3080, C.navy)] }),
      new TableRow({ children: [dataCell("Sorted array + find target", 3200, C.lightBlue), dataCell("Binary Search", 3080, C.lightBlue, C.teal, true), dataCell("O(log n)", 3080, C.lightBlue, C.green)] }),
      new TableRow({ children: [dataCell("Subarray / substring with property", 3200), dataCell("Sliding Window / Prefix Sum", 3080, C.white, C.teal, true), dataCell("O(n)", 3080, C.white, C.green)] }),
      new TableRow({ children: [dataCell("Two elements summing to target", 3200, C.lightBlue), dataCell("Two Pointers / HashMap", 3080, C.lightBlue, C.teal, true), dataCell("O(n)", 3080, C.lightBlue, C.green)] }),
      new TableRow({ children: [dataCell("Top K / Kth largest / running median", 3200), dataCell("Heap (Priority Queue)", 3080, C.white, C.teal, true), dataCell("O(n log k)", 3080, C.white, C.green)] }),
      new TableRow({ children: [dataCell("All permutations / combinations / subsets", 3200, C.lightBlue), dataCell("Backtracking / DFS", 3080, C.lightBlue, C.teal, true), dataCell("O(2^n) or O(n!)", 3080, C.lightBlue, C.gold)] }),
      new TableRow({ children: [dataCell("Next greater / smaller element", 3200), dataCell("Monotonic Stack", 3080, C.white, C.teal, true), dataCell("O(n)", 3080, C.white, C.green)] }),
      new TableRow({ children: [dataCell("Shortest path unweighted graph", 3200, C.lightBlue), dataCell("BFS", 3080, C.lightBlue, C.teal, true), dataCell("O(V+E)", 3080, C.lightBlue, C.green)] }),
      new TableRow({ children: [dataCell("Shortest path weighted graph", 3200), dataCell("Dijkstra (heapq)", 3080, C.white, C.teal, true), dataCell("O((V+E) log V)", 3080, C.white, C.green)] }),
      new TableRow({ children: [dataCell("Maximize/minimize with choices", 3200, C.lightBlue), dataCell("Dynamic Programming", 3080, C.lightBlue, C.teal, true), dataCell("O(n²) or O(n*m)", 3080, C.lightBlue, C.gold)] }),
      new TableRow({ children: [dataCell("Autocomplete / prefix matching", 3200), dataCell("Trie", 3080, C.white, C.teal, true), dataCell("O(L) per operation", 3080, C.white, C.green)] }),
      new TableRow({ children: [dataCell("Connected components / grouping", 3200, C.lightBlue), dataCell("Union-Find or DFS", 3080, C.lightBlue, C.teal, true), dataCell("O(α(n)) with UF", 3080, C.lightBlue, C.green)] }),
      new TableRow({ children: [dataCell("Task scheduling with dependencies", 3200), dataCell("Topological Sort (BFS/DFS)", 3080, C.white, C.teal, true), dataCell("O(V+E)", 3080, C.white, C.green)] }),
      new TableRow({ children: [dataCell("Balanced parentheses / nested structure", 3200, C.lightBlue), dataCell("Stack", 3080, C.lightBlue, C.teal, true), dataCell("O(n)", 3080, C.lightBlue, C.green)] }),
    ]
  }),

  spacer(80),
  h2("PYTHON ARSENAL — CRITICAL BUILT-INS"),
  new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [2400, 3480, 3480],
    rows: [
      new TableRow({ children: [headerCell("Tool", 2400, C.teal), headerCell("Usage", 3480, C.teal), headerCell("When to Use", 3480, C.teal)] }),
      new TableRow({ children: [dataCell("collections.Counter", 2400, C.white, C.darkGray, true), dataCell("Counter('aabbc') → {a:2, b:2, c:1}", 3480), dataCell("Frequency maps, anagram checks, top-K freq", 3480)] }),
      new TableRow({ children: [dataCell("collections.defaultdict", 2400, C.lightGray, C.darkGray, true), dataCell("defaultdict(list) — no KeyError on access", 3480, C.lightGray), dataCell("Graph adjacency lists, grouping", 3480, C.lightGray)] }),
      new TableRow({ children: [dataCell("collections.deque", 2400, C.white, C.darkGray, true), dataCell("O(1) appendleft/popleft", 3480), dataCell("BFS queue, sliding window maximum", 3480)] }),
      new TableRow({ children: [dataCell("heapq", 2400, C.lightGray, C.darkGray, true), dataCell("heappush/heappop min-heap; negate for max-heap", 3480, C.lightGray), dataCell("Top-K, Dijkstra, merge K lists", 3480, C.lightGray)] }),
      new TableRow({ children: [dataCell("bisect", 2400, C.white, C.darkGray, true), dataCell("bisect_left(arr, x) — O(log n) insert point", 3480), dataCell("LIS, binary search on sorted list", 3480)] }),
      new TableRow({ children: [dataCell("sorted() / sort(key=...)", 2400, C.lightGray, C.darkGray, true), dataCell("sorted(arr, key=lambda x: -x[1])", 3480, C.lightGray), dataCell("Custom sort in O(n log n)", 3480, C.lightGray)] }),
    ]
  }),

  spacer(80),
  h2("EDGE CASES MASTER LIST"),
  h4("ALWAYS CHECK THESE IN EVERY INTERVIEW:", C.red),
  new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [2200, 7160],
    rows: [
      new TableRow({ children: [headerCell("Category", 2200, C.red), headerCell("What to Check", 7160, C.red)] }),
      new TableRow({ children: [dataCell("Empty Input", 2200, C.lightRed, C.darkGray, true), dataCell("[], '', None, 0 — handle before any indexing", 7160, C.lightRed)] }),
      new TableRow({ children: [dataCell("Single Element", 2200, C.white, C.darkGray, true), dataCell("Often a trivial case that breaks off-by-one logic", 7160)] }),
      new TableRow({ children: [dataCell("All Duplicates", 2200, C.lightRed, C.darkGray, true), dataCell("[3,3,3,3] — sorting still works but pointers need care", 7160, C.lightRed)] }),
      new TableRow({ children: [dataCell("Negatives / Zero", 2200, C.white, C.darkGray, true), dataCell("Two-sum with negatives, product with zeros, min/max with negatives", 7160)] }),
      new TableRow({ children: [dataCell("Integer Overflow", 2200, C.lightRed, C.darkGray, true), dataCell("Python int is arbitrary precision — mention C++ overflow if asked", 7160, C.lightRed)] }),
      new TableRow({ children: [dataCell("Cyclic / Infinite Loop", 2200, C.white, C.darkGray, true), dataCell("Linked list cycle, graph with back-edges, DFS without visited set", 7160)] }),
      new TableRow({ children: [dataCell("Off-by-One", 2200, C.lightRed, C.darkGray, true), dataCell("range(n) vs range(n+1), l<=r vs l<r, mid+1 vs mid", 7160, C.lightRed)] }),
    ]
  }),
  new Paragraph({ children: [new PageBreak()] }),
];

// ─── FINAL: INTERVIEW STRATEGY ────────────────────────────────────────────────
const interviewStrategy = [
  h1("50 LPA INTERVIEW EXECUTION STRATEGY"),
  spacer(40),

  h2("THE 45-MINUTE TIMELINE"),
  new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [1400, 1800, 6160],
    rows: [
      new TableRow({ children: [headerCell("TIME", 1400, C.navy), headerCell("PHASE", 1800, C.navy), headerCell("WHAT TO DO", 6160, C.navy)] }),
      new TableRow({ children: [dataCell("0-5 min", 1400, C.lightRed, C.red, true, true), dataCell("Clarify", 1800, C.lightRed, C.darkGray, true), dataCell("Ask: input range, duplicates allowed, sorted?, return type, can I modify input? Repeat problem back.", 6160, C.lightRed)] }),
      new TableRow({ children: [dataCell("5-10 min", 1400, C.lightGold, C.gold, true, true), dataCell("Brute Force", 1800, C.lightGold, C.darkGray, true), dataCell("State brute force with its complexity. 'Obvious O(n²) is to nested loop...' Show you think in complexity.", 6160, C.lightGold)] }),
      new TableRow({ children: [dataCell("10-20 min", 1400, C.lightGreen, C.green, true, true), dataCell("Optimize", 1800, C.lightGreen, C.darkGray, true), dataCell("Identify bottleneck. Ask: 'Can I preprocess? Can I trade space for time? What pattern fits?' Narrate.", 6160, C.lightGreen)] }),
      new TableRow({ children: [dataCell("20-35 min", 1400, C.lightBlue, C.navy, true, true), dataCell("Code", 1800, C.lightBlue, C.darkGray, true), dataCell("Write clean, well-named code. No magic numbers. Comments on tricky logic. Handle edge cases inline.", 6160, C.lightBlue)] }),
      new TableRow({ children: [dataCell("35-40 min", 1400, C.lightGold, C.gold, true, true), dataCell("Test", 1800, C.lightGold, C.darkGray, true), dataCell("Walk through your code with example. Check edge cases: empty, single, duplicates, negatives.", 6160, C.lightGold)] }),
      new TableRow({ children: [dataCell("40-45 min", 1400, C.lightGray, C.darkGray, true, true), dataCell("Followups", 1800, C.lightGray, C.darkGray, true), dataCell("'Could we parallelize this? What if input doesn't fit in memory? Can we do better on space?'", 6160, C.lightGray)] }),
    ]
  }),

  spacer(80),
  h2("COMPANY-SPECIFIC PATTERNS"),
  new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [1600, 2400, 2600, 2760],
    rows: [
      new TableRow({ children: [headerCell("Company", 1600, C.purple), headerCell("Favorite Topics", 2400, C.purple), headerCell("Style", 2600, C.purple), headerCell("Watch Out For", 2760, C.purple)] }),
      new TableRow({ children: [dataCell("Google", 1600, C.lightPurp, C.darkGray, true), dataCell("Arrays, Graphs, DP, System Design", 2400, C.lightPurp), dataCell("Multiple rounds, escalating difficulty, clean code emphasis", 2600, C.lightPurp), dataCell("They push for O(n log n) or O(n). Expect hard follow-ups.", 2760, C.lightPurp)] }),
      new TableRow({ children: [dataCell("Amazon", 1600, C.white, C.darkGray, true), dataCell("Trees, Graphs, Arrays, OOP Design", 2400), dataCell("LP (Leadership Principles) heavy, 2 DSA + 1 design", 2600), dataCell("STAR format for LP. Don't skip behavioral prep.", 2760)] }),
      new TableRow({ children: [dataCell("Microsoft", 1600, C.lightPurp, C.darkGray, true), dataCell("Linked Lists, Trees, Arrays", 2400, C.lightPurp), dataCell("Collaborative, hints allowed, culture fit important", 2600, C.lightPurp), dataCell("May ask to write actual compilable code. Practice in VS Code.", 2760, C.lightPurp)] }),
      new TableRow({ children: [dataCell("Flipkart/Meesho", 1600, C.white, C.darkGray, true), dataCell("DP, Graphs, system scalability", 2400), dataCell("Machine coding rounds, OOP + DSA hybrid", 2600), dataCell("Machine coding in 90 min — practice LLD separately.", 2760)] }),
      new TableRow({ children: [dataCell("Zepto/Blinkit", 1600, C.lightPurp, C.darkGray, true), dataCell("Arrays, Hashmaps, Greedy", 2400, C.lightPurp), dataCell("Speed emphasis, 3-4 problems in one round", 2600, C.lightPurp), dataCell("Startup speed — get to working code fast, optimize after.", 2760, C.lightPurp)] }),
    ]
  }),

  spacer(80),
  h2("THE FINAL CHECKLIST — BEFORE YOUR INTERVIEW"),
  bullet("Sleep 8 hours the night before. Seriously."),
  bullet("Review your week's notes — especially the 🔴 CRITICAL problems."),
  bullet("Have paper and pen ready for whiteboarding/thinking."),
  bullet("Open Python 3.x on your machine. Test heapq, deque, defaultdict imports."),
  bullet("Do ONE warm-up easy problem 30 min before. Just to get your fingers moving."),
  bullet("Know your complexity cheatsheet cold: Binary Search=O(log n), BFS=O(V+E), DP=varies."),
  bullet("For every problem: state assumptions, brute force complexity, optimized complexity."),
  spacer(60),
  new Paragraph({
    children: [new TextRun({ text: "You have built the foundation. The only thing between you and 50 LPA is reps. Code every day.", font: "Arial", size: 24, bold: true, color: C.navy, italics: true })],
    alignment: AlignmentType.CENTER,
    spacing: { before: 60, after: 60 },
    border: { left: { style: BorderStyle.SINGLE, size: 16, color: C.gold }, right: { style: BorderStyle.SINGLE, size: 16, color: C.gold } },
    indent: { left: 720, right: 720 },
  }),
];

// ─────────────────────────────────────────────────────────────────────────────
// ASSEMBLE DOCUMENT
// ─────────────────────────────────────────────────────────────────────────────
const allChildren = [
  ...coverPage,
  ...weekOverview,
  ...day1,
  ...day2,
  ...day3,
  ...day4,
  ...day5,
  ...day6,
  ...day7,
  ...masterCheatsheet,
  ...interviewStrategy,
];

const doc = new Document({
  numbering: {
    config: [
      {
        reference: "bullets",
        levels: [{
          level: 0, format: LevelFormat.BULLET, text: "•",
          alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left: 720, hanging: 360 } } }
        }]
      },
      {
        reference: "numbers",
        levels: [{
          level: 0, format: LevelFormat.DECIMAL, text: "%1.",
          alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left: 720, hanging: 360 } } }
        }]
      },
    ]
  },
  styles: {
    default: {
      document: { run: { font: "Arial", size: 20 } }
    },
    paragraphStyles: [
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { size: 36, bold: true, font: "Arial", color: C.navy },
        paragraph: { spacing: { before: 360, after: 120 }, outlineLevel: 0 } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { size: 28, bold: true, font: "Arial", color: C.teal },
        paragraph: { spacing: { before: 300, after: 100 }, outlineLevel: 1 } },
      { id: "Heading3", name: "Heading 3", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { size: 24, bold: true, font: "Arial", color: C.navy },
        paragraph: { spacing: { before: 240, after: 80 }, outlineLevel: 2 } },
    ]
  },
  sections: [{
    properties: {
      page: {
        size: { width: 12240, height: 15840 },
        margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 }
      }
    },
    headers: {
      default: new Header({
        children: [new Paragraph({
          children: [
            new TextRun({ text: "DSA IN PYTHON — 7-Day Power Playbook", font: "Arial", size: 18, color: C.teal }),
            new TextRun({ text: "   |   Target: 50 LPA", font: "Arial", size: 18, color: C.gray }),
          ],
          border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: C.teal, space: 2 } },
          spacing: { after: 80 },
        })]
      })
    },
    footers: {
      default: new Footer({
        children: [new Paragraph({
          children: [
            new TextRun({ text: "© Personalized DSA Playbook   |   Page ", font: "Arial", size: 16, color: C.gray }),
            new TextRun({ children: [PageNumber.CURRENT], font: "Arial", size: 16, color: C.navy }),
          ],
          alignment: AlignmentType.RIGHT,
          border: { top: { style: BorderStyle.SINGLE, size: 4, color: C.midGray, space: 2 } },
          spacing: { before: 80 },
        })]
      })
    },
    children: allChildren,
  }]
});

Packer.toBuffer(doc).then(buffer => {
  fs.writeFileSync('\\wsl$\Ubuntu\home\sagar\DSA_7Day_Playbook_50LPA.docx', buffer);
  console.log('Done! File written.');
}).catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
