const fs = require('fs');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  AlignmentType, HeadingLevel, LevelFormat, BorderStyle, WidthType,
  ShadingType, VerticalAlign, PageBreak, Header, Footer, PageNumber
} = require('docx');

// ─── COLOR PALETTE ───────────────────────────────────────────────────────────
const C = {
  black: "000000", white: "FFFFFF",
  navy: "1B2A4A", blue: "2563EB", lightBlue: "DBEAFE", blueMid: "BFDBFE",
  green: "16A34A", lightGreen: "DCFCE7",
  orange: "D97706", lightOrange: "FEF3C7",
  red: "DC2626", lightRed: "FEE2E2",
  purple: "7C3AED", lightPurple: "EDE9FE",
  gray: "6B7280", lightGray: "F3F4F6", midGray: "E5E7EB",
  teal: "0F766E", lightTeal: "CCFBF1",
  pink: "DB2777", lightPink: "FCE7F3",
  indigo: "4338CA", lightIndigo: "E0E7FF",
  border: "D1D5DB",
};

// ─── HELPERS ─────────────────────────────────────────────────────────────────
function sp(n=120) { return { spacing: { before: n, after: n } }; }
function noSp() { return { spacing: { before: 0, after: 0 } }; }
function indent(l=720, h=360) { return { indent: { left: l, hanging: h } }; }
function cellBorder(color=C.border) {
  const b = { style: BorderStyle.SINGLE, size: 1, color };
  return { top: b, bottom: b, left: b, right: b };
}
function noBorder() {
  const b = { style: BorderStyle.NIL, size: 0, color: "FFFFFF" };
  return { top: b, bottom: b, left: b, right: b };
}

function txt(text, opts={}) {
  return new TextRun({ text, font: "Arial", size: opts.size||22,
    bold: opts.bold||false, italics: opts.italic||false,
    color: opts.color||C.black, ...opts });
}

function para(children, opts={}) {
  if (typeof children === 'string') children = [txt(children)];
  return new Paragraph({ children, alignment: opts.align||AlignmentType.LEFT, ...opts });
}

function heading1(text, color=C.navy) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    children: [new TextRun({ text, font: "Arial", size: 36, bold: true, color })],
    spacing: { before: 360, after: 200 },
  });
}

function heading2(text, color=C.blue) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    children: [new TextRun({ text, font: "Arial", size: 28, bold: true, color })],
    spacing: { before: 280, after: 160 },
  });
}

function heading3(text, color=C.navy) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    children: [new TextRun({ text, font: "Arial", size: 24, bold: true, color })],
    spacing: { before: 200, after: 120 },
  });
}

function bullet(text, level=0, color=C.black, bold=false) {
  return new Paragraph({
    numbering: { reference: "bullets", level },
    children: [txt(text, { color, bold, size: 22 })],
    spacing: { before: 60, after: 60 },
  });
}

function numbered(text, level=0) {
  return new Paragraph({
    numbering: { reference: "numbers", level },
    children: [txt(text, { size: 22 })],
    spacing: { before: 60, after: 60 },
  });
}

function codeLine(text) {
  return new Paragraph({
    children: [new TextRun({ text, font: "Courier New", size: 18, color: C.navy })],
    ...noSp(),
    spacing: { before: 30, after: 30 },
    indent: { left: 120 },
  });
}

function codeBlock(lines, bgColor=C.lightGray) {
  // Wrap in a single-cell table for background
  const rows = lines.map(line =>
    new Paragraph({
      children: [new TextRun({ text: line || " ", font: "Courier New", size: 18, color: "1e1e2e" })],
      spacing: { before: 20, after: 20 },
      indent: { left: 80 },
    })
  );
  return new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [9360],
    rows: [new TableRow({
      children: [new TableCell({
        borders: cellBorder("C7D2FE"),
        width: { size: 9360, type: WidthType.DXA },
        shading: { fill: "F0F4FF", type: ShadingType.CLEAR },
        margins: { top: 120, bottom: 120, left: 200, right: 200 },
        children: rows,
      })]
    })]
  });
}

function infoBox(label, text, bg=C.lightBlue, borderColor=C.blue) {
  return new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [9360],
    rows: [new TableRow({
      children: [new TableCell({
        borders: cellBorder(borderColor),
        width: { size: 9360, type: WidthType.DXA },
        shading: { fill: bg, type: ShadingType.CLEAR },
        margins: { top: 100, bottom: 100, left: 200, right: 200 },
        children: [
          new Paragraph({ children: [txt(label, { bold: true, color: borderColor, size: 20 })], spacing: { before: 0, after: 60 } }),
          new Paragraph({ children: [txt(text, { size: 20 })], spacing: { before: 0, after: 0 } }),
        ],
      })]
    })]
  });
}

function sectionDivider(text, bg=C.navy) {
  return new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [9360],
    rows: [new TableRow({
      children: [new TableCell({
        borders: noBorder(),
        width: { size: 9360, type: WidthType.DXA },
        shading: { fill: bg, type: ShadingType.CLEAR },
        margins: { top: 160, bottom: 160, left: 300, right: 300 },
        verticalAlign: VerticalAlign.CENTER,
        children: [new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [txt(text, { bold: true, color: C.white, size: 28 })],
          spacing: { before: 0, after: 0 },
        })],
      })]
    })]
  });
}

function lcTable(problems) {
  // Header
  const hCells = (labels, widths) => labels.map((l, i) => new TableCell({
    borders: cellBorder(C.blue),
    width: { size: widths[i], type: WidthType.DXA },
    shading: { fill: C.navy, type: ShadingType.CLEAR },
    margins: { top: 80, bottom: 80, left: 120, right: 80 },
    children: [new Paragraph({ alignment: AlignmentType.CENTER,
      children: [txt(l, { bold: true, color: C.white, size: 19 })],
      spacing: { before: 0, after: 0 } })],
  }));

  const widths = [900, 2700, 1100, 2000, 2660];
  const labels = ["LC #", "Problem Name", "Priority", "Pattern", "Company Angle"];

  const headerRow = new TableRow({ children: hCells(labels, widths), tableHeader: true });

  const dataRows = problems.map((p, idx) => {
    const bg = idx % 2 === 0 ? C.white : C.lightGray;
    const priorityColor = p.priority === "🔥 MUST-DO" ? C.red : p.priority === "⭐ HIGH" ? C.orange : C.gray;
    const cells = [p.num, p.name, p.priority, p.pattern, p.angle].map((val, i) => new TableCell({
      borders: cellBorder(C.border),
      width: { size: widths[i], type: WidthType.DXA },
      shading: { fill: bg, type: ShadingType.CLEAR },
      margins: { top: 80, bottom: 80, left: 120, right: 80 },
      children: [new Paragraph({
        alignment: i === 0 || i === 2 ? AlignmentType.CENTER : AlignmentType.LEFT,
        children: [txt(val, { size: 18, color: i === 2 ? priorityColor : C.black, bold: i === 2 })],
        spacing: { before: 0, after: 0 },
      })],
    }));
    return new TableRow({ children: cells });
  });

  return new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: widths,
    rows: [headerRow, ...dataRows],
  });
}

function twoColComparison(leftTitle, leftLines, rightTitle, rightLines, leftBg="FEF3C7", rightBg="DCFCE7") {
  const halfW = 4680;
  function colCell(title, lines, bg) {
    return new TableCell({
      borders: cellBorder(C.border),
      width: { size: halfW, type: WidthType.DXA },
      shading: { fill: bg, type: ShadingType.CLEAR },
      margins: { top: 100, bottom: 100, left: 160, right: 160 },
      children: [
        new Paragraph({ children: [txt(title, { bold: true, size: 20, color: C.navy })], spacing: { before: 0, after: 80 } }),
        ...lines.map(l => new Paragraph({
          children: [new TextRun({ text: l || " ", font: "Courier New", size: 17, color: "1e1e2e" })],
          spacing: { before: 20, after: 20 }, indent: { left: 40 }
        }))
      ],
    });
  }
  return new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [halfW, halfW],
    rows: [new TableRow({ children: [colCell(leftTitle, leftLines, leftBg), colCell(rightTitle, rightLines, rightBg)] })]
  });
}

function pageBreak() {
  return new Paragraph({ children: [new PageBreak()], spacing: { before: 0, after: 0 } });
}

function spacer(n=160) {
  return new Paragraph({ children: [txt(" ")], spacing: { before: 0, after: n } });
}

// ─── CONTENT DATA ─────────────────────────────────────────────────────────────
// Full 7-day plan content
const days = [
  // ─── DAY 1 ───────────────────────────────────────────────────────────────────
  {
    num: 1, title: "Arrays & Strings — The Battlefield",
    color: C.indigo, colorLight: C.lightIndigo,
    subtitle: "Two Pointers · Sliding Window · Prefix Sum · Kadane's Algorithm",
    overview: "Arrays are the most tested data structure. 90% of DSA interviews start here. Master these 4 patterns and you'll handle 40% of all LeetCode medium problems. Companies love arrays because they test logic, optimization thinking, and edge case awareness simultaneously.",
    topics: [
      {
        name: "🎯 Pattern 1: Two Pointers",
        trigger: "TRIGGER PHRASE: When you see 'sorted array', 'pair with sum', 'palindrome', or 'find two elements' → Two Pointers",
        analogy: "📦 Real-World Analogy: Imagine two people walking towards each other in a corridor trying to find a pair of seats that sum to a specific cost. One starts from the cheapest end, one from the priciest. They move based on whether their combined cost is too low or too high. No need to check every pair.",
        whenToUse: [
          "Input is sorted (or can be sorted without losing info)",
          "Need to find a PAIR or TRIPLET satisfying a condition",
          "Need to move from both ends inward (palindrome check, container with water)",
          "Need to partition/rearrange array in-place",
          "Reduces O(n²) brute force to O(n)",
        ],
        companyFrame: "💼 How Companies Frame It: 'Given a sorted list of prices, find two products whose combined price equals the budget.' / 'Check if a transaction ID is a palindrome.' / 'Find all triplets in a customer score array that sum to zero.'",
        normalCode: [
          "# NORMAL WAY — Brute Force O(n²)",
          "def two_sum_brute(arr, target):",
          "    for i in range(len(arr)):",
          "        for j in range(i + 1, len(arr)):",
          "            if arr[i] + arr[j] == target:",
          "                return [i, j]",
          "    return []",
          "",
          "# Works but checks every pair — O(n²) time, O(1) space",
        ],
        efficientCode: [
          "# EFFICIENT WAY — Two Pointers O(n) — only works on SORTED array",
          "def two_sum_sorted(arr, target):",
          "    left, right = 0, len(arr) - 1",
          "    while left < right:",
          "        current_sum = arr[left] + arr[right]",
          "        if current_sum == target:",
          "            return [left, right]",
          "        elif current_sum < target:",
          "            left += 1   # Need bigger sum → move left pointer right",
          "        else:",
          "            right -= 1  # Need smaller sum → move right pointer left",
          "    return []",
          "",
          "# 3Sum — classic extension",
          "def three_sum(nums):",
          "    nums.sort()       # CRITICAL: sort first",
          "    result = []",
          "    for i in range(len(nums) - 2):",
          "        if i > 0 and nums[i] == nums[i-1]: continue  # skip dups",
          "        left, right = i + 1, len(nums) - 1",
          "        while left < right:",
          "            s = nums[i] + nums[left] + nums[right]",
          "            if s == 0:",
          "                result.append([nums[i], nums[left], nums[right]])",
          "                while left < right and nums[left] == nums[left+1]: left += 1",
          "                while left < right and nums[right] == nums[right-1]: right -= 1",
          "                left += 1; right -= 1",
          "            elif s < 0: left += 1",
          "            else: right -= 1",
          "    return result",
        ],
        edgeCases: [
          "Array with all same elements: [0,0,0] → 3Sum should return [[0,0,0]] exactly once",
          "Empty array or single element → return empty/no pair exists",
          "Negative numbers in the array (affects direction decisions)",
          "Overflow when adding large integers — use long/explicit check",
          "What if multiple valid pairs exist? Return all or first?",
          "Sorted vs unsorted input — Two Pointers REQUIRES sorted; otherwise use HashMap",
        ],
        problems: [
          { num: "167", name: "Two Sum II (Sorted)", priority: "🔥 MUST-DO", pattern: "Two Pointers (both ends)", angle: "Asked as 'find pair in sorted budget list'" },
          { num: "15", name: "3Sum", priority: "🔥 MUST-DO", pattern: "Two Pointers + Sort + Dedup", angle: "Classic Google/Amazon/Meta medium" },
          { num: "11", name: "Container With Most Water", priority: "🔥 MUST-DO", pattern: "Two Pointers (max area)", angle: "'Maximize profit between two walls' framing" },
          { num: "125", name: "Valid Palindrome", priority: "⭐ HIGH", pattern: "Two Pointers (inward)", angle: "'Is this transaction ID reversible?'" },
          { num: "42", name: "Trapping Rain Water", priority: "⭐ HIGH", pattern: "Two Pointers (precompute max)", angle: "Infrastructure capacity planning analogy" },
          { num: "977", name: "Squares of Sorted Array", priority: "📌 GOOD", pattern: "Two Pointers (outward)", angle: "Warm-up for 2-ptr concept" },
        ],
      },
      {
        name: "🎯 Pattern 2: Sliding Window",
        trigger: "TRIGGER PHRASE: 'subarray/substring of length K', 'longest/shortest subarray satisfying condition', 'consecutive elements' → Sliding Window",
        analogy: "📦 Real-World Analogy: Think of a moving train window. You're watching the scenery through a fixed-width or variable-width window. Instead of re-examining every scene from scratch, you just subtract what left the window and add what entered. This is exactly what Sliding Window does — avoid recomputation.",
        whenToUse: [
          "Problem involves contiguous subarrays or substrings",
          "Need to find max/min/sum/count within a window",
          "Fixed window: window size K is given",
          "Variable window: expand/shrink based on condition (at most K distinct, no repeating chars)",
          "Reduces O(n²) or O(nK) to O(n)",
        ],
        companyFrame: "💼 How Companies Frame It: 'Find the maximum revenue in any consecutive 7-day window.' / 'Longest session without a repeated user action.' / 'Minimum number of requests to fulfill a quota.' / 'Maximum average score in any K tests.'",
        normalCode: [
          "# NORMAL WAY — Brute Force O(n*k)",
          "def max_sum_subarray_brute(arr, k):",
          "    n = len(arr)",
          "    max_sum = float('-inf')",
          "    for i in range(n - k + 1):",
          "        window_sum = sum(arr[i:i+k])  # recomputes every time",
          "        max_sum = max(max_sum, window_sum)",
          "    return max_sum",
        ],
        efficientCode: [
          "# EFFICIENT — Fixed Sliding Window O(n)",
          "def max_sum_subarray(arr, k):",
          "    if len(arr) < k: return -1  # edge case",
          "    window_sum = sum(arr[:k])   # initial window",
          "    max_sum = window_sum",
          "    for i in range(k, len(arr)):",
          "        window_sum += arr[i] - arr[i - k]  # slide: add new, remove old",
          "        max_sum = max(max_sum, window_sum)",
          "    return max_sum",
          "",
          "# VARIABLE Sliding Window — Longest substring without repeating chars",
          "def length_of_longest_substring(s):",
          "    char_index = {}   # char → last seen index",
          "    left = 0",
          "    max_len = 0",
          "    for right, char in enumerate(s):",
          "        # If char was seen AND it's inside current window",
          "        if char in char_index and char_index[char] >= left:",
          "            left = char_index[char] + 1  # shrink window",
          "        char_index[char] = right",
          "        max_len = max(max_len, right - left + 1)",
          "    return max_len",
          "",
          "# Template for 'at most K distinct characters'",
          "def at_most_k_distinct(s, k):",
          "    from collections import defaultdict",
          "    freq = defaultdict(int)",
          "    left = 0",
          "    result = 0",
          "    for right, char in enumerate(s):",
          "        freq[char] += 1",
          "        while len(freq) > k:   # shrink until valid",
          "            freq[s[left]] -= 1",
          "            if freq[s[left]] == 0: del freq[s[left]]",
          "            left += 1",
          "        result = max(result, right - left + 1)",
          "    return result",
        ],
        edgeCases: [
          "Empty string/array → return 0",
          "K larger than array length (fixed window) → handle gracefully",
          "All same characters in string → entire string is valid window",
          "Single character string → window is 1",
          "Negative numbers in array (max sum window — Kadane's is better)",
          "Unicode characters vs ASCII — Python handles but worth noting",
        ],
        problems: [
          { num: "3", name: "Longest Substring Without Repeating Chars", priority: "🔥 MUST-DO", pattern: "Variable Sliding Window + HashMap", angle: "Session token uniqueness, most asked" },
          { num: "76", name: "Minimum Window Substring", priority: "🔥 MUST-DO", pattern: "Variable Window + Freq Count", angle: "Hard but asked by Google, Uber" },
          { num: "567", name: "Permutation in String", priority: "⭐ HIGH", pattern: "Fixed Window + Freq Matching", angle: "Pattern matching in logs" },
          { num: "121", name: "Best Time to Buy and Sell Stock", priority: "🔥 MUST-DO", pattern: "Sliding Window (track min)", angle: "The classic — appears in 80% of interviews" },
          { num: "643", name: "Maximum Average Subarray I", priority: "📌 GOOD", pattern: "Fixed Sliding Window", angle: "Beginner warm-up for fixed window" },
          { num: "424", name: "Longest Repeating Char Replacement", priority: "⭐ HIGH", pattern: "Variable Window + Max Freq", angle: "Asked at Amazon, Airbnb" },
        ],
      },
      {
        name: "🎯 Pattern 3: Prefix Sum",
        trigger: "TRIGGER PHRASE: 'sum of subarray from index i to j', 'range sum queries', 'number of subarrays with sum = K' → Prefix Sum",
        analogy: "📦 Real-World Analogy: Running total on a bank statement. Instead of adding every transaction from day 1 to get your balance on day 50, you look at the running total column: balance[50] - balance[20] gives you what you earned between day 20 and 50. Precompute once, query in O(1).",
        whenToUse: [
          "Multiple range sum queries on the same array (static array)",
          "Count subarrays whose sum equals target K",
          "2D grid sum queries (2D prefix sum)",
          "Finding equilibrium index (left sum == right sum)",
        ],
        companyFrame: "💼 How Companies Frame It: 'Given daily sales, answer Q queries about total sales between day L and R.' / 'How many subarrays have sum exactly equal to the monthly target?'",
        normalCode: [
          "# NORMAL WAY — O(n) per query",
          "def range_sum_brute(arr, left, right):",
          "    return sum(arr[left:right+1])  # O(n) each call",
        ],
        efficientCode: [
          "# EFFICIENT — O(n) build, O(1) query",
          "def build_prefix(arr):",
          "    prefix = [0] * (len(arr) + 1)",
          "    for i, val in enumerate(arr):",
          "        prefix[i+1] = prefix[i] + val",
          "    return prefix",
          "",
          "def range_sum(prefix, left, right):",
          "    return prefix[right+1] - prefix[left]  # O(1)!",
          "",
          "# COUNT subarrays with sum == k — using HashMap",
          "def subarray_sum_equals_k(nums, k):",
          "    from collections import defaultdict",
          "    prefix_count = defaultdict(int)",
          "    prefix_count[0] = 1  # CRITICAL: empty subarray",
          "    current_sum = 0",
          "    count = 0",
          "    for num in nums:",
          "        current_sum += num",
          "        # If (current_sum - k) was seen before,",
          "        # then subarray between that point and here sums to k",
          "        count += prefix_count[current_sum - k]",
          "        prefix_count[current_sum] += 1",
          "    return count",
        ],
        edgeCases: [
          "k = 0 — subarrays that sum to 0 (need prefix_count[0] = 1 initialization)",
          "Negative numbers in array — prefix sum can decrease, HashMap handles it",
          "Single element equal to k — must count it",
          "Integer overflow with large arrays — Python handles natively",
          "Empty array — return 0",
        ],
        problems: [
          { num: "560", name: "Subarray Sum Equals K", priority: "🔥 MUST-DO", pattern: "Prefix Sum + HashMap", angle: "Asked at Facebook, LinkedIn constantly" },
          { num: "238", name: "Product of Array Except Self", priority: "🔥 MUST-DO", pattern: "Prefix/Suffix Product (no division)", angle: "Classic Amazon/Google — no division allowed!" },
          { num: "523", name: "Continuous Subarray Sum", priority: "⭐ HIGH", pattern: "Prefix Sum Modulo + HashMap", angle: "Tricky modulo variant — Google favorite" },
          { num: "304", name: "Range Sum Query 2D", priority: "⭐ HIGH", pattern: "2D Prefix Sum", angle: "Matrix analytics, image processing" },
          { num: "974", name: "Subarray Sums Divisible by K", priority: "📌 GOOD", pattern: "Prefix Mod + HashMap", angle: "Modular arithmetic + prefix pattern" },
        ],
      },
      {
        name: "🎯 Pattern 4: Kadane's Algorithm (Maximum Subarray)",
        trigger: "TRIGGER PHRASE: 'maximum sum contiguous subarray', 'largest sum segment', 'best consecutive performance' → Kadane's",
        analogy: "📦 Real-World Analogy: Tracking your best streak in sales. Each day you decide: 'Is it better to add today's performance to my current streak, or start fresh today?' Kadane's makes this greedy decision at every step — always keep going if the running sum is positive.",
        whenToUse: [
          "Maximum sum of contiguous subarray",
          "Maximum product of contiguous subarray (variant)",
          "Maximum circular subarray sum (variant)",
          "Any 'best consecutive window' problem without fixed K",
        ],
        companyFrame: "💼 How Companies Frame It: 'Find the period of maximum stock gain.' / 'Best consecutive months of user growth.' / 'Maximum profit window in a time series.'",
        normalCode: [
          "# NORMAL WAY — Try all subarrays O(n²)",
          "def max_subarray_brute(nums):",
          "    max_sum = float('-inf')",
          "    for i in range(len(nums)):",
          "        for j in range(i, len(nums)):",
          "            max_sum = max(max_sum, sum(nums[i:j+1]))",
          "    return max_sum",
        ],
        efficientCode: [
          "# KADANE'S ALGORITHM — O(n) time, O(1) space",
          "def max_subarray(nums):",
          "    max_sum = nums[0]        # global max",
          "    current_sum = nums[0]    # running sum",
          "    for num in nums[1:]:",
          "        # Either extend current subarray or start new one",
          "        current_sum = max(num, current_sum + num)",
          "        max_sum = max(max_sum, current_sum)",
          "    return max_sum",
          "",
          "# VARIANT: Return the actual subarray",
          "def max_subarray_with_indices(nums):",
          "    max_sum = nums[0]",
          "    current_sum = nums[0]",
          "    start = end = temp_start = 0",
          "    for i in range(1, len(nums)):",
          "        if nums[i] > current_sum + nums[i]:",
          "            current_sum = nums[i]",
          "            temp_start = i      # potential new start",
          "        else:",
          "            current_sum += nums[i]",
          "        if current_sum > max_sum:",
          "            max_sum = current_sum",
          "            start = temp_start",
          "            end = i",
          "    return nums[start:end+1], max_sum",
          "",
          "# VARIANT: Maximum Product Subarray",
          "def max_product(nums):",
          "    max_p = min_p = result = nums[0]",
          "    for num in nums[1:]:",
          "        # Negative can flip min to max",
          "        candidates = (num, max_p * num, min_p * num)",
          "        max_p, min_p = max(candidates), min(candidates)",
          "        result = max(result, max_p)",
          "    return result",
        ],
        edgeCases: [
          "All negative numbers — max is the largest (least negative) element",
          "Single element — return that element",
          "All zeros — return 0",
          "Empty array — check constraint, usually guaranteed non-empty",
          "Maximum Product variant: a single 0 resets the product (treat carefully)",
        ],
        problems: [
          { num: "53", name: "Maximum Subarray", priority: "🔥 MUST-DO", pattern: "Kadane's Algorithm", angle: "THE classic — every company asks this" },
          { num: "152", name: "Maximum Product Subarray", priority: "🔥 MUST-DO", pattern: "Kadane's (track min & max)", angle: "Tricky negative flip — Google/Amazon medium" },
          { num: "918", name: "Maximum Sum Circular Subarray", priority: "⭐ HIGH", pattern: "Kadane's + Circular trick", angle: "Advanced variant for senior roles" },
          { num: "121", name: "Best Time to Buy and Sell Stock", priority: "🔥 MUST-DO", pattern: "Kadane's variant (track min price)", angle: "Appears in almost every first interview" },
        ],
      },
    ],
  },

  // ─── DAY 2 ───────────────────────────────────────────────────────────────────
  {
    num: 2, title: "HashMap & Binary Search — Speed Layer",
    color: C.teal, colorLight: C.lightTeal,
    subtitle: "Hash Maps · Frequency Counting · Binary Search Classic · Binary Search on Answer",
    overview: "HashMap gives you O(1) lookup at the cost of O(n) space — trading memory for speed. Binary Search halves your search space every step — turning O(n) into O(log n). Together, these two patterns appear in 60%+ of interview problems. If you know these cold, you're already ahead.",
    topics: [
      {
        name: "🎯 Pattern 5: HashMap — Trade Space for Speed",
        trigger: "TRIGGER PHRASE: 'find if exists', 'count frequency', 'group by', 'first duplicate', 'find complement' → HashMap",
        analogy: "📦 Real-World Analogy: A reception desk at a hotel. You need to check if 'John Doe' has a reservation. Instead of going through every booking one by one (O(n)), the receptionist looks up the name in a register (HashMap). Lookup is instant regardless of how many reservations exist.",
        whenToUse: [
          "Need O(1) lookup: 'have I seen this element before?'",
          "Counting frequency of elements",
          "Grouping elements by a key (anagram grouping)",
          "Finding complements (Two Sum unsorted)",
          "Detecting duplicates or first unique element",
          "Caching computed results (memoization base)",
        ],
        companyFrame: "💼 How Companies Frame It: 'Given a list of transactions, find the first duplicate.' / 'Group all customers with the same purchase pattern together.' / 'Find two items whose combined price equals budget.' / 'Count how many users appeared more than K times.'",
        normalCode: [
          "# NORMAL WAY — Brute force O(n²)",
          "def contains_duplicate_brute(nums):",
          "    for i in range(len(nums)):",
          "        for j in range(i+1, len(nums)):",
          "            if nums[i] == nums[j]: return True",
          "    return False",
        ],
        efficientCode: [
          "# Two Sum — Classic HashMap O(n)",
          "def two_sum(nums, target):",
          "    seen = {}   # value → index",
          "    for i, num in enumerate(nums):",
          "        complement = target - num",
          "        if complement in seen:",
          "            return [seen[complement], i]",
          "        seen[num] = i",
          "    return []",
          "",
          "# Group Anagrams — O(n * k) where k = avg string length",
          "def group_anagrams(strs):",
          "    from collections import defaultdict",
          "    groups = defaultdict(list)",
          "    for s in strs:",
          "        key = tuple(sorted(s))   # 'eat','tea','ate' all → ('a','e','t')",
          "        groups[key].append(s)",
          "    return list(groups.values())",
          "",
          "# Top K Frequent Elements — HashMap + Heap or Bucket Sort",
          "def top_k_frequent(nums, k):",
          "    from collections import Counter",
          "    import heapq",
          "    freq = Counter(nums)          # {val: count}",
          "    # nlargest is O(n log k) — better than full sort O(n log n)",
          "    return heapq.nlargest(k, freq.keys(), key=freq.get)",
          "",
          "# Optimal variant using bucket sort O(n)",
          "def top_k_frequent_bucket(nums, k):",
          "    from collections import Counter",
          "    freq = Counter(nums)",
          "    buckets = [[] for _ in range(len(nums) + 1)]",
          "    for val, count in freq.items():",
          "        buckets[count].append(val)  # index = frequency",
          "    result = []",
          "    for i in range(len(buckets)-1, -1, -1):",
          "        result.extend(buckets[i])",
          "        if len(result) >= k: break",
          "    return result[:k]",
        ],
        edgeCases: [
          "Empty input → return [] or 0",
          "Single element → could be answer if duplicate check returns False",
          "All elements same → entire array is one group, frequency = n",
          "Negative keys in HashMap → Python handles perfectly, Java requires care",
          "Unicode strings as keys → fine in Python, but encoding can cause issues cross-system",
          "k > len(unique elements) in Top K → return all unique elements",
        ],
        problems: [
          { num: "1", name: "Two Sum", priority: "🔥 MUST-DO", pattern: "HashMap complement lookup", angle: "The most asked interview question globally" },
          { num: "49", name: "Group Anagrams", priority: "🔥 MUST-DO", pattern: "HashMap with sorted key", angle: "Log grouping, AWS/Google cache problems" },
          { num: "347", name: "Top K Frequent Elements", priority: "🔥 MUST-DO", pattern: "HashMap + Bucket Sort", angle: "Trending topics, analytics — Meta/Google" },
          { num: "128", name: "Longest Consecutive Sequence", priority: "🔥 MUST-DO", pattern: "HashSet O(n)", angle: "Tricky — companies test if you avoid O(n log n) sort" },
          { num: "217", name: "Contains Duplicate", priority: "⭐ HIGH", pattern: "HashSet existence check", angle: "Appears as sub-problem in larger questions" },
          { num: "242", name: "Valid Anagram", priority: "⭐ HIGH", pattern: "Frequency counting", angle: "Log deduplication analogy" },
          { num: "383", name: "Ransom Note", priority: "📌 GOOD", pattern: "Frequency map", angle: "Simple but teaches counter logic" },
        ],
      },
      {
        name: "🎯 Pattern 6: Binary Search — Halve the Problem",
        trigger: "TRIGGER PHRASE: 'sorted array', 'find position', 'search in rotated', 'minimum satisfying condition', 'answer is monotone' → Binary Search",
        analogy: "📦 Real-World Analogy: Guessing a number between 1 and 1000. You guess 500. 'Too high' — now you know it's 1-499. Guess 250. 'Too low' — it's 251-499. Each guess eliminates HALF the possibilities. You find the answer in at most 10 guesses (log2 1000 ≈ 10). This is Binary Search.",
        whenToUse: [
          "Array is sorted (classic binary search)",
          "Search space can be defined with a clear monotone property",
          "Find the minimum value that satisfies a condition (Binary Search on Answer)",
          "Find boundary between True and False in a boolean-converted array",
          "Rotated sorted array — modified binary search",
          "'Can we do this in K days/cost/speed?' questions → Binary Search on K",
        ],
        companyFrame: "💼 How Companies Frame It: 'Find the minimum speed to ship packages within D days.' / 'What is the minimum eating speed to finish all bananas?' / 'Find element in rotated sorted array.' / 'Find the first bad version in a deployment pipeline.'",
        normalCode: [
          "# CLASSIC Binary Search O(log n)",
          "def binary_search(arr, target):",
          "    left, right = 0, len(arr) - 1",
          "    while left <= right:",
          "        mid = left + (right - left) // 2  # avoid overflow",
          "        if arr[mid] == target:",
          "            return mid",
          "        elif arr[mid] < target:",
          "            left = mid + 1",
          "        else:",
          "            right = mid - 1",
          "    return -1",
        ],
        efficientCode: [
          "# SEARCH IN ROTATED SORTED ARRAY (LC 33)",
          "def search_rotated(nums, target):",
          "    left, right = 0, len(nums) - 1",
          "    while left <= right:",
          "        mid = (left + right) // 2",
          "        if nums[mid] == target: return mid",
          "        # Left half is sorted",
          "        if nums[left] <= nums[mid]:",
          "            if nums[left] <= target < nums[mid]:",
          "                right = mid - 1",
          "            else:",
          "                left = mid + 1",
          "        # Right half is sorted",
          "        else:",
          "            if nums[mid] < target <= nums[right]:",
          "                left = mid + 1",
          "            else:",
          "                right = mid - 1",
          "    return -1",
          "",
          "# BINARY SEARCH ON ANSWER — Ship in D days (LC 1011)",
          "def ship_within_days(weights, days):",
          "    def can_ship(capacity):",
          "        current_load = 0",
          "        ships_needed = 1",
          "        for w in weights:",
          "            if current_load + w > capacity:",
          "                ships_needed += 1",
          "                current_load = 0",
          "            current_load += w",
          "        return ships_needed <= days",
          "",
          "    lo = max(weights)          # min possible: must carry heaviest",
          "    hi = sum(weights)          # max possible: one ship carries all",
          "    while lo < hi:             # find leftmost valid capacity",
          "        mid = (lo + hi) // 2",
          "        if can_ship(mid):",
          "            hi = mid           # try smaller",
          "        else:",
          "            lo = mid + 1       # need bigger",
          "    return lo",
        ],
        edgeCases: [
          "Empty array → return -1 immediately",
          "Target not in array → return -1 or insertion point",
          "Duplicates in array — classic binary search may not find leftmost/rightmost",
          "All elements same in rotated array — LC 81 variant, harder",
          "Integer overflow: use mid = left + (right-left)//2 NOT (left+right)//2",
          "Binary Search on Answer: define lo and hi carefully — wrong bounds = wrong answer",
          "Off-by-one: 'while left <= right' vs 'while left < right' — know when to use each",
        ],
        problems: [
          { num: "704", name: "Binary Search", priority: "🔥 MUST-DO", pattern: "Classic Template", angle: "Master template before all variants" },
          { num: "33", name: "Search in Rotated Sorted Array", priority: "🔥 MUST-DO", pattern: "Modified Binary Search", angle: "Deployment version lookup — Apple, Uber" },
          { num: "153", name: "Find Minimum in Rotated Array", priority: "🔥 MUST-DO", pattern: "Binary Search (find pivot)", angle: "Server cluster health monitoring" },
          { num: "875", name: "Koko Eating Bananas", priority: "⭐ HIGH", pattern: "Binary Search on Answer", angle: "'Min speed to finish' — perfect BS on answer" },
          { num: "1011", name: "Capacity to Ship Packages", priority: "⭐ HIGH", pattern: "Binary Search on Answer", angle: "Logistics / capacity planning — Amazon" },
          { num: "74", name: "Search a 2D Matrix", priority: "⭐ HIGH", pattern: "Binary Search on flattened index", angle: "Database table lookups" },
          { num: "34", name: "First and Last Position in Sorted Array", priority: "⭐ HIGH", pattern: "Two Binary Searches (leftmost/rightmost)", angle: "Range queries in sorted data" },
        ],
      },
    ],
  },

  // ─── DAY 3 ───────────────────────────────────────────────────────────────────
  {
    num: 3, title: "Linked Lists, Stacks & Queues — Chained Logic",
    color: C.purple, colorLight: C.lightPurple,
    subtitle: "Fast/Slow Pointers · Reversal · Monotonic Stack · Queue Patterns",
    overview: "Linked lists test pointer manipulation under pressure. Stacks and queues solve 'next greater element', 'valid parentheses', and 'sliding window maximum' problems. These are the bread-and-butter of systems companies (databases, OS, compilers) framed as classic coding questions.",
    topics: [
      {
        name: "🎯 Pattern 7: Fast & Slow Pointers (Floyd's Algorithm)",
        trigger: "TRIGGER PHRASE: 'detect cycle', 'find middle', 'Nth from end', 'palindrome linked list' → Fast/Slow Pointers",
        analogy: "📦 Real-World Analogy: Two runners on a circular track. One runs twice as fast as the other. If the track has a loop, they WILL meet. If it doesn't, the fast one reaches the end. Floyd's algorithm uses this exact insight to detect cycles in O(1) space without marking visited nodes.",
        whenToUse: [
          "Detect cycle in linked list",
          "Find middle of linked list (in single pass)",
          "Find start of cycle (Floyd's phase 2)",
          "Check if linked list is palindrome",
          "Find kth node from end",
        ],
        companyFrame: "💼 How Companies Frame It: 'Detect if there's a circular dependency in a task pipeline.' / 'Find the midpoint of a data stream without knowing length.' / 'Detect if our job queue has entered an infinite loop.'",
        normalCode: [
          "# Find middle — NORMAL WAY: two passes",
          "def find_middle_two_pass(head):",
          "    length = 0",
          "    curr = head",
          "    while curr:",
          "        length += 1; curr = curr.next",
          "    curr = head",
          "    for _ in range(length // 2): curr = curr.next",
          "    return curr",
        ],
        efficientCode: [
          "# ListNode definition",
          "class ListNode:",
          "    def __init__(self, val=0, next=None):",
          "        self.val = val; self.next = next",
          "",
          "# FAST/SLOW — find middle in ONE pass",
          "def find_middle(head):",
          "    slow = fast = head",
          "    while fast and fast.next:",
          "        slow = slow.next",
          "        fast = fast.next.next",
          "    return slow  # slow is at middle",
          "",
          "# Cycle detection — Floyd's Algorithm",
          "def has_cycle(head):",
          "    slow = fast = head",
          "    while fast and fast.next:",
          "        slow = slow.next",
          "        fast = fast.next.next",
          "        if slow == fast: return True",
          "    return False",
          "",
          "# Find CYCLE START (Floyd's Phase 2)",
          "def detect_cycle_start(head):",
          "    slow = fast = head",
          "    while fast and fast.next:",
          "        slow = slow.next; fast = fast.next.next",
          "        if slow == fast:",
          "            # Phase 2: reset slow to head, keep fast at meeting point",
          "            slow = head",
          "            while slow != fast:",
          "                slow = slow.next; fast = fast.next",
          "            return slow  # cycle start",
          "    return None",
          "",
          "# Reorder List (LC 143) — uses middle + reverse + merge",
          "def reorder_list(head):",
          "    # Step 1: Find middle",
          "    slow = fast = head",
          "    while fast and fast.next:",
          "        slow = slow.next; fast = fast.next.next",
          "    # Step 2: Reverse second half",
          "    prev, curr = None, slow.next",
          "    slow.next = None  # cut list",
          "    while curr:",
          "        next_node = curr.next",
          "        curr.next = prev; prev = curr; curr = next_node",
          "    # Step 3: Merge two halves",
          "    first, second = head, prev",
          "    while second:",
          "        tmp1, tmp2 = first.next, second.next",
          "        first.next = second; second.next = tmp1",
          "        first = tmp1; second = tmp2",
        ],
        edgeCases: [
          "Empty list (head = None) → return None/False immediately",
          "Single node → no cycle possible, middle is itself",
          "Two nodes — fast.next check is critical",
          "Even vs odd length list — middle behavior differs (LC 876: two valid middles for even)",
          "Cycle at the head itself → Floyd's still works",
          "List with all same values — must compare by REFERENCE not value",
        ],
        problems: [
          { num: "141", name: "Linked List Cycle", priority: "🔥 MUST-DO", pattern: "Fast/Slow Pointers", angle: "Deadlock detection in OS/DB interviews" },
          { num: "142", name: "Linked List Cycle II", priority: "⭐ HIGH", pattern: "Floyd's Phase 2", angle: "Finding corruption start point" },
          { num: "876", name: "Middle of Linked List", priority: "🔥 MUST-DO", pattern: "Fast/Slow (basic)", angle: "Building block for merge sort on LL" },
          { num: "143", name: "Reorder List", priority: "🔥 MUST-DO", pattern: "Middle + Reverse + Merge", angle: "Composite pattern — tests 3 skills at once" },
          { num: "19", name: "Remove Nth Node From End", priority: "⭐ HIGH", pattern: "Fast pointer leads by N", angle: "Sliding window on linked list" },
          { num: "234", name: "Palindrome Linked List", priority: "⭐ HIGH", pattern: "Middle + Reverse + Compare", angle: "Classic structural check" },
        ],
      },
      {
        name: "🎯 Pattern 8: Linked List Reversal",
        trigger: "TRIGGER PHRASE: 'reverse', 'reverse between indices', 'reverse in groups of K' → Iterative or Recursive Reversal",
        analogy: "📦 Real-World Analogy: Reversing a train. You decouple each car from the one in front, and attach it to the other direction. You need three pointers: the car you just decoupled (prev), the car you're currently decoupling (curr), and the car coming next (next_car) — because once you decouple, you'll lose track of what's next.",
        whenToUse: [
          "Reverse entire linked list",
          "Reverse between positions left and right (LC 92)",
          "Reverse in groups of K (LC 25 — hard but common in senior interviews)",
          "Building block for Reorder List, Palindrome Check",
        ],
        companyFrame: "💼 How Companies Frame It: 'Reverse a transaction log segment for rollback.' / 'Reverse a portion of a playlist.' / 'Reverse every alternate group of K items in a queue.'",
        normalCode: [
          "# RECURSIVE reversal — elegant but O(n) stack space",
          "def reverse_recursive(head):",
          "    if not head or not head.next: return head",
          "    new_head = reverse_recursive(head.next)",
          "    head.next.next = head   # point next node back to current",
          "    head.next = None        # cut forward link",
          "    return new_head",
        ],
        efficientCode: [
          "# ITERATIVE reversal — O(n) time, O(1) space",
          "def reverse_list(head):",
          "    prev = None",
          "    curr = head",
          "    while curr:",
          "        next_node = curr.next   # save next",
          "        curr.next = prev        # reverse pointer",
          "        prev = curr             # advance prev",
          "        curr = next_node        # advance curr",
          "    return prev  # prev is new head",
          "",
          "# Reverse between left and right (LC 92)",
          "def reverse_between(head, left, right):",
          "    dummy = ListNode(0, head)",
          "    prev = dummy",
          "    # Walk to node just before 'left'",
          "    for _ in range(left - 1): prev = prev.next",
          "    curr = prev.next",
          "    # Reverse (right - left) times",
          "    for _ in range(right - left):",
          "        next_node = curr.next",
          "        curr.next = next_node.next",
          "        next_node.next = prev.next",
          "        prev.next = next_node",
          "    return dummy.next",
          "",
          "# Reverse K Group (LC 25 — Hard)",
          "def reverse_k_group(head, k):",
          "    dummy = ListNode(0, head)",
          "    group_prev = dummy",
          "    while True:",
          "        kth = get_kth(group_prev, k)  # get kth node ahead",
          "        if not kth: break",
          "        group_next = kth.next",
          "        # Reverse group",
          "        prev, curr = group_next, group_prev.next",
          "        while curr != group_next:",
          "            tmp = curr.next",
          "            curr.next = prev; prev = curr; curr = tmp",
          "        tmp = group_prev.next",
          "        group_prev.next = kth",
          "        group_prev = tmp",
          "    return dummy.next",
          "",
          "def get_kth(curr, k):",
          "    while curr and k > 0:",
          "        curr = curr.next; k -= 1",
          "    return curr",
        ],
        edgeCases: [
          "left == right → nothing to reverse, return as is",
          "left = 1 → reversal starts from head, use dummy node",
          "list length < k in K-group reversal → leave remainder as is",
          "Single node → return as is",
          "Losing the reference to next node before reversing — always save first",
        ],
        problems: [
          { num: "206", name: "Reverse Linked List", priority: "🔥 MUST-DO", pattern: "Iterative 3-pointer reversal", angle: "The most foundational LL operation" },
          { num: "92", name: "Reverse Linked List II", priority: "🔥 MUST-DO", pattern: "Reversal with boundaries", angle: "Transaction rollback between steps" },
          { num: "25", name: "Reverse Nodes in K-Group", priority: "⭐ HIGH", pattern: "Reversal + group walk", angle: "Senior/hard interview — Google/Microsoft" },
          { num: "21", name: "Merge Two Sorted Lists", priority: "🔥 MUST-DO", pattern: "Two-pointer merge", angle: "Merge streams — always in top 10 asked" },
          { num: "23", name: "Merge K Sorted Lists", priority: "⭐ HIGH", pattern: "Heap + merge", angle: "Real-world log merge — do on Day 6 heap" },
        ],
      },
      {
        name: "🎯 Pattern 9: Monotonic Stack",
        trigger: "TRIGGER PHRASE: 'next greater element', 'next smaller', 'largest rectangle', 'daily temperatures', 'stock span' → Monotonic Stack",
        analogy: "📦 Real-World Analogy: You're standing in a queue waiting for a taller person to come (next greater). As soon as someone taller arrives, everyone shorter in front of them 'knows their answer.' A monotonic stack maintains elements in strictly increasing or decreasing order, popping elements when their answer is found.",
        whenToUse: [
          "Next Greater Element to the right or left",
          "Largest Rectangle in Histogram",
          "Maximum area in binary matrix (extends histogram)",
          "Daily temperatures / stock span",
          "Trapping Rain Water (stack variant)",
          "Any 'what's the next element satisfying condition' pattern",
        ],
        companyFrame: "💼 How Companies Frame It: 'For each day, find how many days until the temperature rises.' / 'For each server load, find the next spike.' / 'Largest rectangular zone in a city grid.'",
        normalCode: [
          "# BRUTE FORCE Next Greater Element O(n²)",
          "def next_greater_brute(nums):",
          "    result = [-1] * len(nums)",
          "    for i in range(len(nums)):",
          "        for j in range(i+1, len(nums)):",
          "            if nums[j] > nums[i]:",
          "                result[i] = nums[j]; break",
          "    return result",
        ],
        efficientCode: [
          "# MONOTONIC STACK — Next Greater Element O(n)",
          "def next_greater(nums):",
          "    stack = []  # stores indices, stack is decreasing",
          "    result = [-1] * len(nums)",
          "    for i, val in enumerate(nums):",
          "        # Pop while stack has elements SMALLER than current",
          "        while stack and nums[stack[-1]] < val:",
          "            idx = stack.pop()",
          "            result[idx] = val  # current val is the answer for idx",
          "        stack.append(i)",
          "    return result",
          "",
          "# Daily Temperatures (LC 739)",
          "def daily_temperatures(temps):",
          "    stack = []   # stores indices",
          "    result = [0] * len(temps)",
          "    for i, temp in enumerate(temps):",
          "        while stack and temps[stack[-1]] < temp:",
          "            idx = stack.pop()",
          "            result[idx] = i - idx  # days to wait",
          "        stack.append(i)",
          "    return result",
          "",
          "# Largest Rectangle in Histogram (LC 84) — HARD but crucial",
          "def largest_rectangle(heights):",
          "    stack = []  # (index, height) — monotonic increasing",
          "    max_area = 0",
          "    heights.append(0)  # sentinel to flush all remaining",
          "    for i, h in enumerate(heights):",
          "        start = i",
          "        while stack and stack[-1][1] > h:",
          "            idx, height = stack.pop()",
          "            max_area = max(max_area, height * (i - idx))",
          "            start = idx  # extend left",
          "        stack.append((start, h))",
          "    heights.pop()  # restore",
          "    return max_area",
        ],
        edgeCases: [
          "Empty array → return empty array",
          "Strictly increasing array → all elements pop at end (no greater found until end)",
          "Strictly decreasing array → stack grows, nothing pops (all result = -1)",
          "All same elements → no next greater, all -1",
          "Circular variant (LC 503) — iterate array twice (or use modulo)",
          "Don't forget sentinel value in histogram problem to flush remaining stack",
        ],
        problems: [
          { num: "739", name: "Daily Temperatures", priority: "🔥 MUST-DO", pattern: "Monotonic Stack (indices)", angle: "Alert system: 'when will X exceed threshold'" },
          { num: "496", name: "Next Greater Element I", priority: "⭐ HIGH", pattern: "Monotonic Stack + HashMap", angle: "Core pattern introduction" },
          { num: "84", name: "Largest Rectangle in Histogram", priority: "🔥 MUST-DO", pattern: "Monotonic Stack (area)", angle: "Physical space optimization — Google Hard" },
          { num: "85", name: "Maximal Rectangle (Binary Matrix)", priority: "⭐ HIGH", pattern: "Histogram per row", angle: "Extends LC 84 to 2D — senior level" },
          { num: "503", name: "Next Greater Element II (Circular)", priority: "⭐ HIGH", pattern: "Mono Stack + 2x iteration", angle: "Circular buffer / ring queue" },
          { num: "20", name: "Valid Parentheses", priority: "🔥 MUST-DO", pattern: "Stack (push open, pop on close)", angle: "Compiler/syntax validation — every company" },
        ],
      },
    ],
  },

  // ─── DAY 4 ───────────────────────────────────────────────────────────────────
  {
    num: 4, title: "Trees & BST — The Recursive Mind",
    color: C.green, colorLight: C.lightGreen,
    subtitle: "DFS Traversals · BFS Level Order · BST Operations · Path Problems · Tree DP",
    overview: "Trees appear in 30% of all interviews. If arrays are the body, trees are the soul of DSA. The key insight: almost every tree problem is a DFS that returns something meaningful from leaves back up to root. Master this mental model and tree problems become predictable.",
    topics: [
      {
        name: "🎯 Pattern 10: Tree DFS — The Return Value is the Key",
        trigger: "TRIGGER PHRASE: 'max depth', 'path sum', 'diameter', 'validate BST', 'serialize tree' → DFS with return value",
        analogy: "📦 Real-World Analogy: Evaluating your company hierarchy. To find the max salary chain from CEO to any employee, you ask each manager: 'What's the max salary chain below you?' Each manager asks their reports, and reports report back. The CEO gets the answer from combining two children's answers. This bottom-up reporting IS DFS.",
        whenToUse: [
          "Compute property of entire tree (height, sum, count)",
          "Validate structural property (BST validity, balance)",
          "Path problems (max path sum, path exists with sum)",
          "Serialize/Deserialize tree structure",
          "When recursion naturally breaks problem into left + right subproblems",
        ],
        companyFrame: "💼 How Companies Frame It: 'Find the deepest employee hierarchy level.' / 'Does a purchase path exist that totals the budget?' / 'Find the most profitable path through a decision tree.'",
        normalCode: [
          "class TreeNode:",
          "    def __init__(self, val=0, left=None, right=None):",
          "        self.val = val; self.left = left; self.right = right",
          "",
          "# Preorder Traversal (Root → Left → Right)",
          "def preorder(root):",
          "    if not root: return []",
          "    return [root.val] + preorder(root.left) + preorder(root.right)",
          "",
          "# Inorder Traversal (Left → Root → Right) — gives BST in sorted order",
          "def inorder(root):",
          "    if not root: return []",
          "    return inorder(root.left) + [root.val] + inorder(root.right)",
        ],
        efficientCode: [
          "# Maximum Depth — classic return-value DFS",
          "def max_depth(root):",
          "    if not root: return 0",
          "    return 1 + max(max_depth(root.left), max_depth(root.right))",
          "",
          "# Diameter of Binary Tree (LC 543)",
          "def diameter_of_binary_tree(root):",
          "    diameter = [0]  # use list to modify in closure",
          "    def depth(node):",
          "        if not node: return 0",
          "        left = depth(node.left)",
          "        right = depth(node.right)",
          "        diameter[0] = max(diameter[0], left + right)",
          "        return 1 + max(left, right)  # return height",
          "    depth(root)",
          "    return diameter[0]",
          "",
          "# Binary Tree Maximum Path Sum (LC 124) — HARD",
          "def max_path_sum(root):",
          "    max_sum = [float('-inf')]",
          "    def gain(node):",
          "        if not node: return 0",
          "        left_gain = max(gain(node.left), 0)   # ignore negatives",
          "        right_gain = max(gain(node.right), 0)",
          "        # Path through this node",
          "        max_sum[0] = max(max_sum[0], node.val + left_gain + right_gain)",
          "        return node.val + max(left_gain, right_gain)  # return one branch",
          "    gain(root)",
          "    return max_sum[0]",
          "",
          "# Validate BST (LC 98)",
          "def is_valid_bst(root):",
          "    def validate(node, min_val, max_val):",
          "        if not node: return True",
          "        if node.val <= min_val or node.val >= max_val: return False",
          "        return (validate(node.left, min_val, node.val) and",
          "                validate(node.right, node.val, max_val))",
          "    return validate(root, float('-inf'), float('inf'))",
        ],
        edgeCases: [
          "Empty tree (root = None) → return 0/False/None based on problem",
          "Single node → leaf case — both children are None",
          "All left or all right (skewed tree) — depth = n, not log n",
          "Negative values in nodes — don't ignore contributions blindly (max path sum)",
          "Path must pass through a node — can't go UP then DOWN (path goes one direction)",
          "BST with duplicate values — depends on definition (LC assumes no duplicates)",
        ],
        problems: [
          { num: "104", name: "Maximum Depth of Binary Tree", priority: "🔥 MUST-DO", pattern: "DFS return height", angle: "Foundation — easiest entry to tree DFS" },
          { num: "543", name: "Diameter of Binary Tree", priority: "🔥 MUST-DO", pattern: "DFS return height + global max", angle: "Network latency between two servers" },
          { num: "124", name: "Binary Tree Maximum Path Sum", priority: "🔥 MUST-DO", pattern: "DFS with global max", angle: "Hard — asked at every FAANG company" },
          { num: "226", name: "Invert Binary Tree", priority: "⭐ HIGH", pattern: "DFS swap children", angle: "Famous 'Max Howell' problem — Apple interview" },
          { num: "98", name: "Validate Binary Search Tree", priority: "🔥 MUST-DO", pattern: "DFS with min/max bounds", angle: "Database index validation" },
          { num: "297", name: "Serialize and Deserialize BT", priority: "⭐ HIGH", pattern: "DFS with null markers", angle: "Persistence/cache — Hard, asked at Facebook" },
          { num: "110", name: "Balanced Binary Tree", priority: "⭐ HIGH", pattern: "DFS return height or -1", angle: "AVL tree check — system design connection" },
        ],
      },
      {
        name: "🎯 Pattern 11: Tree BFS — Level by Level",
        trigger: "TRIGGER PHRASE: 'level order', 'right view', 'average of levels', 'zigzag', 'connect next right pointers' → BFS with Queue",
        analogy: "📦 Real-World Analogy: A company org chart — onboarding floor by floor. You finish meeting everyone on floor 1 (CEO level) before moving to floor 2 (VP level). BFS processes nodes level by level, using a queue (FIFO). The key trick: process exactly queue.size() nodes per iteration to separate levels.",
        whenToUse: [
          "Level-order traversal needed",
          "Find nodes at specific depth",
          "Right view / left view of tree",
          "Minimum depth (DFS would explore unnecessarily deep branches)",
          "Connect nodes at same level",
        ],
        companyFrame: "💼 How Companies Frame It: 'Print organizational hierarchy level by level.' / 'Find the shallowest employee who meets a condition.' / 'What does the rightmost visible column of a tree look like?'",
        normalCode: [
          "# Basic BFS — queue-based",
          "from collections import deque",
          "def level_order(root):",
          "    if not root: return []",
          "    result = []",
          "    queue = deque([root])",
          "    while queue:",
          "        level = []",
          "        for _ in range(len(queue)):  # process entire level",
          "            node = queue.popleft()",
          "            level.append(node.val)",
          "            if node.left: queue.append(node.left)",
          "            if node.right: queue.append(node.right)",
          "        result.append(level)",
          "    return result",
        ],
        efficientCode: [
          "# Right Side View (LC 199)",
          "def right_side_view(root):",
          "    if not root: return []",
          "    result = []",
          "    queue = deque([root])",
          "    while queue:",
          "        level_size = len(queue)",
          "        for i in range(level_size):",
          "            node = queue.popleft()",
          "            if i == level_size - 1:  # last node in level",
          "                result.append(node.val)",
          "            if node.left: queue.append(node.left)",
          "            if node.right: queue.append(node.right)",
          "    return result",
          "",
          "# Zigzag Level Order (LC 103)",
          "def zigzag_level_order(root):",
          "    if not root: return []",
          "    result = []",
          "    queue = deque([root])",
          "    left_to_right = True",
          "    while queue:",
          "        level = deque()  # use deque for O(1) appendleft",
          "        for _ in range(len(queue)):",
          "            node = queue.popleft()",
          "            if left_to_right:",
          "                level.append(node.val)",
          "            else:",
          "                level.appendleft(node.val)",
          "            if node.left: queue.append(node.left)",
          "            if node.right: queue.append(node.right)",
          "        result.append(list(level))",
          "        left_to_right = not left_to_right",
          "    return result",
        ],
        edgeCases: [
          "Empty tree → return []",
          "Single node → return [[root.val]]",
          "Very deep but narrow tree — BFS uses O(w) space (w=max width), DFS uses O(h) — choose accordingly",
          "Right Side View: null right child but left child exists — left child is 'rightmost'",
          "Minimum depth: must reach a LEAF, not just a node with one child",
        ],
        problems: [
          { num: "102", name: "Binary Tree Level Order Traversal", priority: "🔥 MUST-DO", pattern: "BFS with level separation", angle: "Org chart, filesystem hierarchy" },
          { num: "199", name: "Binary Tree Right Side View", priority: "🔥 MUST-DO", pattern: "BFS, take last of each level", angle: "Camera line-of-sight — Amazon fav" },
          { num: "103", name: "Binary Tree Zigzag Level Order", priority: "⭐ HIGH", pattern: "BFS + direction flag", angle: "Alternating report view" },
          { num: "111", name: "Minimum Depth of Binary Tree", priority: "⭐ HIGH", pattern: "BFS (stop at first leaf)", angle: "Fastest path in hierarchy" },
          { num: "116", name: "Populating Next Right Pointers", priority: "⭐ HIGH", pattern: "BFS with level linking", angle: "Connecting peers in same hierarchy level" },
        ],
      },
    ],
  },

  // ─── DAY 5 ───────────────────────────────────────────────────────────────────
  {
    num: 5, title: "Graphs — The Real World in Code",
    color: C.orange, colorLight: C.lightOrange,
    subtitle: "BFS/DFS on Graphs · Topological Sort · Union Find · Shortest Path",
    overview: "Graphs model everything: social networks, road maps, dependencies, the internet. Companies ask graph questions to test whether candidates can model problems correctly. The hard part isn't the algorithm — it's recognizing that the problem IS a graph problem. Master this and you unlock 20% more interview problems.",
    topics: [
      {
        name: "🎯 Pattern 12: Graph BFS/DFS — Model First, Code Second",
        trigger: "TRIGGER PHRASE: 'connected components', 'island count', 'shortest path unweighted', 'flood fill', 'clone graph' → Graph BFS or DFS",
        analogy: "📦 Real-World Analogy: Mapping social circles. Start with one person. Their friends are 'neighbors.' DFS goes deep — follows one friend's entire network before coming back. BFS explores all immediate friends first, then all friends-of-friends. BFS = concentric circles. DFS = one long chain before backtracking.",
        whenToUse: [
          "Count or traverse connected components (BFS or DFS)",
          "Shortest path in UNWEIGHTED graph → BFS (guarantees shortest)",
          "Detect cycles in directed/undirected graphs",
          "Flood fill / matrix traversal (treat cells as graph nodes)",
          "Check if path exists between two nodes",
          "DFS for complex traversal where order matters",
        ],
        companyFrame: "💼 How Companies Frame It: 'How many isolated friend groups are in our network?' / 'Minimum hops between two server nodes.' / 'Spread of a cache invalidation — how many services are affected?'",
        normalCode: [
          "# Graph as adjacency list",
          "from collections import defaultdict, deque",
          "graph = defaultdict(list)",
          "# Add edge: graph[u].append(v)",
        ],
        efficientCode: [
          "# Number of Islands (LC 200) — matrix as graph",
          "def num_islands(grid):",
          "    if not grid: return 0",
          "    rows, cols = len(grid), len(grid[0])",
          "    count = 0",
          "    def dfs(r, c):",
          "        if r < 0 or r >= rows or c < 0 or c >= cols: return",
          "        if grid[r][c] != '1': return",
          "        grid[r][c] = '0'  # mark visited (in-place)",
          "        dfs(r+1,c); dfs(r-1,c); dfs(r,c+1); dfs(r,c-1)",
          "    for r in range(rows):",
          "        for c in range(cols):",
          "            if grid[r][c] == '1':",
          "                dfs(r, c)",
          "                count += 1",
          "    return count",
          "",
          "# BFS Shortest Path (unweighted)",
          "def shortest_path(graph, start, end):",
          "    if start == end: return 0",
          "    visited = {start}",
          "    queue = deque([(start, 0)])",
          "    while queue:",
          "        node, dist = queue.popleft()",
          "        for neighbor in graph[node]:",
          "            if neighbor == end: return dist + 1",
          "            if neighbor not in visited:",
          "                visited.add(neighbor)",
          "                queue.append((neighbor, dist + 1))",
          "    return -1",
          "",
          "# Pacific Atlantic Water Flow (LC 417) — multi-source BFS",
          "def pacific_atlantic(heights):",
          "    rows, cols = len(heights), len(heights[0])",
          "    def bfs(starts):",
          "        visited = set(starts)",
          "        queue = deque(starts)",
          "        while queue:",
          "            r, c = queue.popleft()",
          "            for dr, dc in [(1,0),(-1,0),(0,1),(0,-1)]:",
          "                nr, nc = r+dr, c+dc",
          "                if (0<=nr<rows and 0<=nc<cols and",
          "                    (nr,nc) not in visited and",
          "                    heights[nr][nc] >= heights[r][c]):",
          "                    visited.add((nr,nc)); queue.append((nr,nc))",
          "        return visited",
          "    pacific_starts = [(r,0) for r in range(rows)] + [(0,c) for c in range(cols)]",
          "    atlantic_starts = [(r,cols-1) for r in range(rows)] + [(rows-1,c) for c in range(cols)]",
          "    return list(bfs(pacific_starts) & bfs(atlantic_starts))",
        ],
        edgeCases: [
          "Disconnected graph — BFS/DFS from one node won't reach all nodes, iterate all unvisited",
          "Self-loops — node connects to itself, handle in visited check",
          "Isolated nodes — nodes with no edges, still count as components",
          "Directed vs undirected — direction changes path availability",
          "Matrix boundaries — always check r/c bounds before accessing",
          "Grid with no '1's → return 0",
          "Large grid — DFS recursion depth limit in Python (sys.setrecursionlimit or use iterative DFS)",
        ],
        problems: [
          { num: "200", name: "Number of Islands", priority: "🔥 MUST-DO", pattern: "DFS/BFS on matrix", angle: "The most asked graph problem globally" },
          { num: "133", name: "Clone Graph", priority: "🔥 MUST-DO", pattern: "DFS + HashMap for clones", angle: "Deep copy object graph — practical pattern" },
          { num: "417", name: "Pacific Atlantic Water Flow", priority: "⭐ HIGH", pattern: "Multi-source BFS from both coasts", angle: "Data pipeline routing" },
          { num: "130", name: "Surrounded Regions", priority: "⭐ HIGH", pattern: "BFS from boundary, then flip", angle: "Region containment — border logic" },
          { num: "695", name: "Max Area of Island", priority: "⭐ HIGH", pattern: "DFS return area", angle: "Largest connected data cluster" },
          { num: "127", name: "Word Ladder", priority: "⭐ HIGH", pattern: "BFS on word graph", angle: "NLP/search — minimum edit path" },
        ],
      },
      {
        name: "🎯 Pattern 13: Topological Sort — Order from Dependencies",
        trigger: "TRIGGER PHRASE: 'prerequisites', 'ordering tasks', 'build order', 'course schedule', 'dependency resolution' → Topological Sort (BFS/Kahn's or DFS)",
        analogy: "📦 Real-World Analogy: Getting dressed in the morning. You can't put on shoes before socks. Pants before underwear is a problem. There's a dependency order. Topological Sort finds a valid ordering of tasks where all dependencies come first. If a cycle exists (A depends on B, B depends on A), no valid order exists.",
        whenToUse: [
          "Find valid ordering given prerequisites",
          "Detect cycles in DIRECTED graphs",
          "Build systems (Maven, npm, Gradle dependencies)",
          "Task scheduling with dependencies",
          "Course completion validity check",
        ],
        companyFrame: "💼 How Companies Frame It: 'Given microservices with startup dependencies, find a valid boot order.' / 'Can a student complete all courses given the prerequisite chain?' / 'Find compilation order of interdependent modules.'",
        normalCode: [
          "# DFS-based Topo Sort (detect cycle via colors)",
          "WHITE, GRAY, BLACK = 0, 1, 2  # unvisited, in-progress, done",
        ],
        efficientCode: [
          "# KAHN'S ALGORITHM (BFS-based) — more intuitive",
          "from collections import defaultdict, deque",
          "",
          "def can_finish(num_courses, prerequisites):",
          "    graph = defaultdict(list)",
          "    in_degree = [0] * num_courses",
          "    for course, prereq in prerequisites:",
          "        graph[prereq].append(course)",
          "        in_degree[course] += 1",
          "    # Start with all courses that have no prerequisites",
          "    queue = deque([i for i in range(num_courses) if in_degree[i] == 0])",
          "    completed = 0",
          "    while queue:",
          "        course = queue.popleft()",
          "        completed += 1",
          "        for next_course in graph[course]:",
          "            in_degree[next_course] -= 1",
          "            if in_degree[next_course] == 0:",
          "                queue.append(next_course)",
          "    return completed == num_courses  # if False, cycle exists",
          "",
          "# Return actual order (LC 210)",
          "def find_order(num_courses, prerequisites):",
          "    graph = defaultdict(list)",
          "    in_degree = [0] * num_courses",
          "    for course, prereq in prerequisites:",
          "        graph[prereq].append(course)",
          "        in_degree[course] += 1",
          "    queue = deque([i for i in range(num_courses) if in_degree[i] == 0])",
          "    order = []",
          "    while queue:",
          "        course = queue.popleft()",
          "        order.append(course)",
          "        for next_course in graph[course]:",
          "            in_degree[next_course] -= 1",
          "            if in_degree[next_course] == 0:",
          "                queue.append(next_course)",
          "    return order if len(order) == num_courses else []",
        ],
        edgeCases: [
          "Cycle in prerequisites → no valid order, return false/empty",
          "No prerequisites → any order works, return [0, 1, ..., n-1]",
          "Disconnected dependency graph → multiple valid start nodes, handle via initial queue",
          "Self-loop: [A, A] → immediate cycle detection via in_degree",
          "Multiple valid topological orders exist → return any one valid",
        ],
        problems: [
          { num: "207", name: "Course Schedule", priority: "🔥 MUST-DO", pattern: "Topological Sort (cycle detection)", angle: "Dependency resolution — every backend company" },
          { num: "210", name: "Course Schedule II", priority: "🔥 MUST-DO", pattern: "Kahn's BFS (return order)", angle: "Build system order — Uber, Microsoft" },
          { num: "310", name: "Minimum Height Trees", priority: "⭐ HIGH", pattern: "Topo Sort from leaves inward", angle: "Find optimal root of dependency tree" },
          { num: "269", name: "Alien Dictionary", priority: "⭐ HIGH", pattern: "Topo Sort on character order", angle: "Hard — asked at Airbnb, Google" },
        ],
      },
      {
        name: "🎯 Pattern 14: Union Find (Disjoint Set Union)",
        trigger: "TRIGGER PHRASE: 'connected components', 'detect cycle in undirected graph', 'merge groups', 'find if connected' → Union Find",
        analogy: "📦 Real-World Analogy: Company mergers. Each company starts in its own group. When Company A acquires Company B, all of B's subsidiaries now belong to A's group. 'Are Company X and Y in the same corporate family?' → Find their root representatives. Union Find tracks these groups efficiently.",
        whenToUse: [
          "Dynamic connectivity — are A and B connected?",
          "Detect cycle in UNDIRECTED graph (if A and B already connected, adding edge A-B creates cycle)",
          "Finding number of connected components dynamically",
          "Minimum Spanning Tree (Kruskal's algorithm)",
          "Redundant connection detection",
        ],
        companyFrame: "💼 How Companies Frame It: 'Which users are in the same social circle?' / 'Does adding this road create a cycle in the network?' / 'Find the redundant network cable causing a loop.'",
        normalCode: [
          "# NAIVE Union Find — O(n) find",
          "parent = list(range(n))",
          "def find_naive(x):",
          "    while parent[x] != x: x = parent[x]",
          "    return x",
        ],
        efficientCode: [
          "# OPTIMIZED Union Find with Path Compression + Rank",
          "class UnionFind:",
          "    def __init__(self, n):",
          "        self.parent = list(range(n))",
          "        self.rank = [0] * n   # tree height for union by rank",
          "        self.components = n",
          "",
          "    def find(self, x):",
          "        if self.parent[x] != x:",
          "            self.parent[x] = self.find(self.parent[x])  # path compression",
          "        return self.parent[x]",
          "",
          "    def union(self, x, y):",
          "        px, py = self.find(x), self.find(y)",
          "        if px == py: return False  # already in same set",
          "        # Union by rank — attach smaller tree under larger",
          "        if self.rank[px] < self.rank[py]: px, py = py, px",
          "        self.parent[py] = px",
          "        if self.rank[px] == self.rank[py]: self.rank[px] += 1",
          "        self.components -= 1",
          "        return True",
          "",
          "    def connected(self, x, y):",
          "        return self.find(x) == self.find(y)",
          "",
          "# Redundant Connection (LC 684)",
          "def find_redundant_connection(edges):",
          "    uf = UnionFind(len(edges) + 1)",
          "    for u, v in edges:",
          "        if not uf.union(u, v):  # already connected = cycle!",
          "            return [u, v]       # this edge is redundant",
          "    return []",
        ],
        edgeCases: [
          "0-indexed vs 1-indexed nodes — LC usually uses 1-indexed, initialize n+1 parents",
          "Calling find on disconnected node → returns itself",
          "Multiple redundant connections → return first one encountered",
          "Large n with many unions — path compression makes this nearly O(1) amortized",
          "Union of already connected nodes — must return False (don't decrease component count)",
        ],
        problems: [
          { num: "684", name: "Redundant Connection", priority: "🔥 MUST-DO", pattern: "Union Find cycle detection", angle: "Network loop detection — infrastructure" },
          { num: "323", name: "Number of Connected Components", priority: "🔥 MUST-DO", pattern: "Union Find component count", angle: "Social graph clusters" },
          { num: "547", name: "Number of Provinces", priority: "⭐ HIGH", pattern: "Union Find on adjacency matrix", angle: "Friend circles — Facebook/LinkedIn" },
          { num: "1971", name: "Find if Path Exists in Graph", priority: "📌 GOOD", pattern: "Union Find or BFS", angle: "Simple connectivity warmup" },
          { num: "261", name: "Graph Valid Tree", priority: "⭐ HIGH", pattern: "Union Find + edge count check", angle: "Network topology validation" },
        ],
      },
    ],
  },

  // ─── DAY 6 ───────────────────────────────────────────────────────────────────
  {
    num: 6, title: "Heaps, Greedy & Intervals — Optimization Layer",
    color: C.pink, colorLight: C.lightPink,
    subtitle: "Priority Queue · Top-K Pattern · Greedy Interval Scheduling · Two-Heap Technique",
    overview: "Heaps give you the best/worst element in O(log n). Greedy algorithms make the locally optimal choice at each step. Intervals test your ability to think in sorted segments. These three topics unlock scheduling, streaming, and optimization problems — heavily asked in system-design adjacent interviews.",
    topics: [
      {
        name: "🎯 Pattern 15: Heap / Priority Queue — Always the Best Available",
        trigger: "TRIGGER PHRASE: 'K largest', 'K smallest', 'K closest', 'median from stream', 'merge K sorted' → Heap / Priority Queue",
        analogy: "📦 Real-World Analogy: An emergency room triage system. Patients don't wait in arrival order — the most critical patient is seen first. When a new patient arrives, they're placed in the right priority position. When a doctor is free, they take the most critical patient. This is a Max Heap. Python's heapq is a Min Heap — negate values for Max Heap behavior.",
        whenToUse: [
          "Continuously need max or min element (Top K, sliding window max)",
          "Merge K sorted arrays/lists (K-way merge)",
          "Find median of streaming data (two heaps)",
          "Task scheduling with priorities",
          "Dijkstra's shortest path (weighted graph)",
          "Any 'always pick the greedy best' scenario",
        ],
        companyFrame: "💼 How Companies Frame It: 'Find the K most active users.' / 'Merge K server log files sorted by timestamp.' / 'Find the median user session duration as new sessions arrive.' / 'Find K closest data centers to a query location.'",
        normalCode: [
          "# Python heap basics — MIN HEAP by default",
          "import heapq",
          "heap = []",
          "heapq.heappush(heap, 3)",
          "heapq.heappush(heap, 1)",
          "heapq.heappush(heap, 4)",
          "print(heapq.heappop(heap))  # 1 — always pops minimum",
          "",
          "# MAX HEAP: negate values",
          "heapq.heappush(heap, -3)",
          "max_val = -heapq.heappop(heap)  # negate back",
        ],
        efficientCode: [
          "# Kth Largest Element (LC 215)",
          "def find_kth_largest(nums, k):",
          "    # Min heap of size k — top is Kth largest",
          "    heap = nums[:k]",
          "    heapq.heapify(heap)  # O(k)",
          "    for num in nums[k:]:",
          "        if num > heap[0]:  # larger than current min of top-k",
          "            heapq.heapreplace(heap, num)  # pop min, push new",
          "    return heap[0]  # min of top-k = Kth largest",
          "",
          "# Find Median from Data Stream (LC 295) — Two Heaps",
          "class MedianFinder:",
          "    def __init__(self):",
          "        self.small = []  # max heap (negated) — lower half",
          "        self.large = []  # min heap — upper half",
          "",
          "    def addNum(self, num):",
          "        heapq.heappush(self.small, -num)  # add to lower half",
          "        # Balance: ensure small's max <= large's min",
          "        if self.small and self.large and (-self.small[0] > self.large[0]):",
          "            heapq.heappush(self.large, -heapq.heappop(self.small))",
          "        # Balance sizes: small can have at most 1 more",
          "        if len(self.small) > len(self.large) + 1:",
          "            heapq.heappush(self.large, -heapq.heappop(self.small))",
          "        elif len(self.large) > len(self.small):",
          "            heapq.heappush(self.small, -heapq.heappop(self.large))",
          "",
          "    def findMedian(self):",
          "        if len(self.small) > len(self.large):",
          "            return -self.small[0]",
          "        return (-self.small[0] + self.large[0]) / 2",
          "",
          "# Merge K Sorted Lists (LC 23)",
          "def merge_k_lists(lists):",
          "    heap = []",
          "    # Push first element of each list: (value, list_index, node)",
          "    for i, node in enumerate(lists):",
          "        if node: heapq.heappush(heap, (node.val, i, node))",
          "    dummy = curr = ListNode(0)",
          "    while heap:",
          "        val, i, node = heapq.heappop(heap)",
          "        curr.next = node",
          "        curr = curr.next",
          "        if node.next:",
          "            heapq.heappush(heap, (node.val, i, node.next))",
          "    return dummy.next",
        ],
        edgeCases: [
          "k = 0 → edge case, return []",
          "k = len(nums) → return all elements sorted",
          "Tie-breaking in heap with tuples — Python compares tuple elements in order",
          "Two Heaps: always ensure |size(small) - size(large)| <= 1",
          "Merge K Lists: some lists may be None/empty — check before pushing",
          "Negative numbers in Kth Largest — heap handles naturally",
          "heapq.heappush vs heappushpop vs heapreplace — know differences for efficiency",
        ],
        problems: [
          { num: "215", name: "Kth Largest Element in Array", priority: "🔥 MUST-DO", pattern: "Min Heap of size K", angle: "Percentile queries, analytics — every company" },
          { num: "295", name: "Find Median from Data Stream", priority: "🔥 MUST-DO", pattern: "Two Heaps (max+min)", angle: "Real-time statistics — Hard but common" },
          { num: "23", name: "Merge K Sorted Lists", priority: "🔥 MUST-DO", pattern: "Min Heap K-way merge", angle: "Log aggregation at scale" },
          { num: "347", name: "Top K Frequent Elements", priority: "🔥 MUST-DO", pattern: "Heap or Bucket Sort", angle: "Trending topics, frequency analysis" },
          { num: "621", name: "Task Scheduler", priority: "⭐ HIGH", pattern: "Max Heap + cooldown", angle: "CPU process scheduling — OS concepts" },
          { num: "1046", name: "Last Stone Weight", priority: "📌 GOOD", pattern: "Max Heap simulation", angle: "Simple heap intro problem" },
          { num: "973", name: "K Closest Points to Origin", priority: "⭐ HIGH", pattern: "Max Heap of size K", angle: "Geospatial nearest server" },
        ],
      },
      {
        name: "🎯 Pattern 16: Greedy Intervals — Solve Locally, Win Globally",
        trigger: "TRIGGER PHRASE: 'merge intervals', 'non-overlapping', 'meeting rooms', 'minimum platforms needed', 'schedule without conflict' → Sort + Greedy",
        analogy: "📦 Real-World Analogy: Scheduling meeting rooms. To minimize rooms needed, sort meetings by start time. Keep a min-heap of when each ongoing meeting ends. When a new meeting starts, if the earliest-ending meeting has ended, reuse that room. Otherwise, book a new room. This greedy strategy always minimizes rooms.",
        whenToUse: [
          "Merge overlapping intervals → sort by start, merge when overlap",
          "Count minimum meeting rooms → sort by start, min-heap of end times",
          "Maximum non-overlapping intervals → sort by END time (greedy: pick earliest ending)",
          "Remove minimum intervals to make rest non-overlapping",
          "Insert interval into sorted set",
        ],
        companyFrame: "💼 How Companies Frame It: 'Merge overlapping calendar events.' / 'How many conference rooms does a company need?' / 'Maximum events you can attend without overlap.' / 'What's the free time between all employees' meetings?'",
        normalCode: [
          "# Check overlap naive",
          "def overlaps(a, b):",
          "    return a[0] <= b[1] and b[0] <= a[1]",
        ],
        efficientCode: [
          "# MERGE INTERVALS (LC 56)",
          "def merge_intervals(intervals):",
          "    intervals.sort(key=lambda x: x[0])  # sort by start",
          "    merged = [intervals[0]]",
          "    for start, end in intervals[1:]:",
          "        if start <= merged[-1][1]:  # overlap",
          "            merged[-1][1] = max(merged[-1][1], end)  # extend",
          "        else:",
          "            merged.append([start, end])  # no overlap, new interval",
          "    return merged",
          "",
          "# NON-OVERLAPPING INTERVALS — min removals (LC 435)",
          "def erase_overlap_intervals(intervals):",
          "    intervals.sort(key=lambda x: x[1])  # SORT BY END (greedy!)",
          "    count = 0",
          "    prev_end = float('-inf')",
          "    for start, end in intervals:",
          "        if start >= prev_end:     # no overlap — keep it",
          "            prev_end = end",
          "        else:",
          "            count += 1            # overlap — remove it",
          "    return count",
          "",
          "# MEETING ROOMS II — min rooms (LC 253)",
          "def min_meeting_rooms(intervals):",
          "    import heapq",
          "    intervals.sort(key=lambda x: x[0])  # sort by start",
          "    rooms = []  # min-heap of end times",
          "    for start, end in intervals:",
          "        if rooms and rooms[0] <= start:",
          "            heapq.heapreplace(rooms, end)  # reuse room",
          "        else:",
          "            heapq.heappush(rooms, end)      # need new room",
          "    return len(rooms)",
          "",
          "# INSERT INTERVAL (LC 57)",
          "def insert_interval(intervals, new_interval):",
          "    result = []",
          "    i = 0",
          "    n = len(intervals)",
          "    # Add all intervals that end before new starts",
          "    while i < n and intervals[i][1] < new_interval[0]:",
          "        result.append(intervals[i]); i += 1",
          "    # Merge all overlapping",
          "    while i < n and intervals[i][0] <= new_interval[1]:",
          "        new_interval[0] = min(new_interval[0], intervals[i][0])",
          "        new_interval[1] = max(new_interval[1], intervals[i][1])",
          "        i += 1",
          "    result.append(new_interval)",
          "    result.extend(intervals[i:])",
          "    return result",
        ],
        edgeCases: [
          "Empty intervals list → return []",
          "Single interval → return as is",
          "All intervals overlap → merges to one",
          "No intervals overlap → return original list",
          "Meeting Rooms: meetings starting exactly when another ends — NOT an overlap",
          "Insert Interval: new interval before all others or after all others",
          "Sort key matters: merge by start, non-overlapping by end — wrong key = wrong answer",
        ],
        problems: [
          { num: "56", name: "Merge Intervals", priority: "🔥 MUST-DO", pattern: "Sort by start + greedy merge", angle: "Calendar merge — Amazon, Google, every company" },
          { num: "435", name: "Non-overlapping Intervals", priority: "🔥 MUST-DO", pattern: "Sort by end + greedy keep", angle: "Maximum events attended" },
          { num: "57", name: "Insert Interval", priority: "⭐ HIGH", pattern: "3-phase linear scan", angle: "Insert event without rebuild" },
          { num: "252", name: "Meeting Rooms", priority: "⭐ HIGH", pattern: "Sort + check adjacent overlap", angle: "Can one person attend all meetings?" },
          { num: "253", name: "Meeting Rooms II", priority: "🔥 MUST-DO", pattern: "Sort + Min Heap end times", angle: "Infrastructure capacity planning" },
          { num: "1029", name: "Two City Scheduling", priority: "📌 GOOD", pattern: "Greedy sort by cost diff", angle: "Resource allocation optimization" },
        ],
      },
    ],
  },

  // ─── DAY 7 ───────────────────────────────────────────────────────────────────
  {
    num: 7, title: "Dynamic Programming — The Pattern Recognition Endgame",
    color: C.red, colorLight: C.lightRed,
    subtitle: "1D DP · Grid DP · String DP · DP on Subsets · Decision Framework",
    overview: "DP is the most feared and most tested advanced topic. The secret: DP is just recursion + memoization, or tabulation. Every DP problem asks 'what is the optimal way to make this decision?' Your job is to define the state, find the recurrence relation, and handle base cases. Master these 5 DP archetypes and you can solve 90% of DP interview questions.",
    topics: [
      {
        name: "🎯 Pattern 17: 1D DP — Linear Decision Making",
        trigger: "TRIGGER PHRASE: 'minimum/maximum steps to reach', 'number of ways', 'rob houses', 'jump game' → 1D DP",
        analogy: "📦 Real-World Analogy: Building a staircase. To know how many ways to reach step 10, you need how many ways to reach step 9 (then take 1 step) plus ways to reach step 8 (then take 2 steps). You're building the answer bottom-up, reusing already-computed answers. No redundant computation.",
        whenToUse: [
          "Answer for position i depends on answers for i-1, i-2, etc.",
          "Minimum cost/steps to reach end",
          "Count ways to reach end",
          "Optimal decision at each position (skip or take)",
          "1D structure: array, string, or linear sequence",
        ],
        companyFrame: "💼 How Companies Frame It: 'Minimum payment plans to clear debt.' / 'How many ways can a robot traverse a path?' / 'Maximum revenue if you can't take adjacent contracts.' / 'Can the delivery drone jump across rooftops?'",
        normalCode: [
          "# Climbing Stairs — NAIVE recursion (exponential time)",
          "def climb_naive(n):",
          "    if n <= 1: return 1",
          "    return climb_naive(n-1) + climb_naive(n-2)  # 2^n calls!",
        ],
        efficientCode: [
          "# MEMOIZATION (Top-Down DP)",
          "def climb_stairs_memo(n, memo={}):",
          "    if n <= 1: return 1",
          "    if n in memo: return memo[n]",
          "    memo[n] = climb_stairs_memo(n-1, memo) + climb_stairs_memo(n-2, memo)",
          "    return memo[n]",
          "",
          "# TABULATION (Bottom-Up DP) — O(n) time, O(n) space",
          "def climb_stairs(n):",
          "    if n <= 2: return n",
          "    dp = [0] * (n + 1)",
          "    dp[1] = 1; dp[2] = 2  # base cases",
          "    for i in range(3, n + 1):",
          "        dp[i] = dp[i-1] + dp[i-2]",
          "    return dp[n]",
          "",
          "# SPACE OPTIMIZED — O(1) space",
          "def climb_stairs_opt(n):",
          "    if n <= 2: return n",
          "    prev2, prev1 = 1, 2",
          "    for _ in range(3, n + 1):",
          "        prev2, prev1 = prev1, prev1 + prev2",
          "    return prev1",
          "",
          "# House Robber (LC 198) — skip adjacent",
          "def rob(nums):",
          "    if not nums: return 0",
          "    if len(nums) == 1: return nums[0]",
          "    prev2, prev1 = nums[0], max(nums[0], nums[1])",
          "    for i in range(2, len(nums)):",
          "        curr = max(prev1, prev2 + nums[i])",
          "        prev2, prev1 = prev1, curr",
          "    return prev1",
          "",
          "# Coin Change — Minimum coins (LC 322)",
          "def coin_change(coins, amount):",
          "    dp = [float('inf')] * (amount + 1)",
          "    dp[0] = 0  # base: 0 coins to make amount 0",
          "    for coin in coins:",
          "        for a in range(coin, amount + 1):",
          "            dp[a] = min(dp[a], dp[a - coin] + 1)",
          "    return dp[amount] if dp[amount] != float('inf') else -1",
          "",
          "# Jump Game II — minimum jumps (LC 45)",
          "def jump(nums):",
          "    jumps = 0; current_end = 0; farthest = 0",
          "    for i in range(len(nums) - 1):",
          "        farthest = max(farthest, i + nums[i])",
          "        if i == current_end:  # exhausted current jump range",
          "            jumps += 1",
          "            current_end = farthest",
          "    return jumps",
        ],
        edgeCases: [
          "n = 0 → typically 0 or 1 ways (read problem carefully)",
          "Amount = 0 in Coin Change → 0 coins needed",
          "No valid solution in Coin Change → return -1 (check for inf)",
          "All zeros in House Robber → return 0",
          "Jump Game: a single 0 in middle may block all paths",
          "Memoization: be careful with mutable default argument in Python — use None instead",
        ],
        problems: [
          { num: "70", name: "Climbing Stairs", priority: "🔥 MUST-DO", pattern: "1D DP (Fibonacci variant)", angle: "THE gateway DP problem — start here" },
          { num: "198", name: "House Robber", priority: "🔥 MUST-DO", pattern: "1D DP (skip or take)", angle: "Appears constantly — Airbnb, Amazon, Google" },
          { num: "322", name: "Coin Change", priority: "🔥 MUST-DO", pattern: "1D DP (unbounded knapsack)", angle: "Currency systems, vending machines — very common" },
          { num: "300", name: "Longest Increasing Subsequence", priority: "🔥 MUST-DO", pattern: "1D DP or Binary Search O(n log n)", angle: "Sequence ordering problems — Microsoft" },
          { num: "55", name: "Jump Game", priority: "⭐ HIGH", pattern: "Greedy or DP", angle: "Can you reach? Delivery route feasibility" },
          { num: "45", name: "Jump Game II", priority: "⭐ HIGH", pattern: "Greedy (min jumps)", angle: "Minimum path cost" },
          { num: "213", name: "House Robber II (Circular)", priority: "⭐ HIGH", pattern: "Two passes of LC 198", angle: "Circular array DP variant" },
          { num: "139", name: "Word Break", priority: "🔥 MUST-DO", pattern: "1D DP + dictionary lookup", angle: "NLP tokenization, autocomplete — Google" },
        ],
      },
      {
        name: "🎯 Pattern 18: String DP — Two-Sequence Comparison",
        trigger: "TRIGGER PHRASE: 'longest common subsequence', 'edit distance', 'is S2 a subsequence of S1', 'minimum operations to transform' → 2D String DP",
        analogy: "📦 Real-World Analogy: DNA sequence alignment in bioinformatics. You have two DNA strands and want to find how similar they are. You build a 2D table where entry [i][j] means 'the best match using first i characters of strand A and first j characters of strand B.' You fill it left to right, top to bottom, each cell depending on its neighbors.",
        whenToUse: [
          "Compare two strings/sequences",
          "Find longest common pattern between two sequences",
          "Minimum operations to transform string A to string B",
          "Count ways to form one string from another",
          "Interleave two strings",
          "dp[i][j] depends on dp[i-1][j-1], dp[i-1][j], dp[i][j-1]",
        ],
        companyFrame: "💼 How Companies Frame It: 'Minimum edits to fix a typo.' / 'How similar are two code files?' / 'Is this URL a subsequence of our allowed pattern?' / 'Find the longest common version history between two branches.'",
        normalCode: [
          "# Naive LCS — exponential recursion",
          "def lcs_naive(s1, s2, i, j):",
          "    if i == 0 or j == 0: return 0",
          "    if s1[i-1] == s2[j-1]:",
          "        return 1 + lcs_naive(s1, s2, i-1, j-1)",
          "    return max(lcs_naive(s1, s2, i-1, j), lcs_naive(s1, s2, i, j-1))",
        ],
        efficientCode: [
          "# LONGEST COMMON SUBSEQUENCE (LC 1143) — O(m*n)",
          "def longest_common_subsequence(text1, text2):",
          "    m, n = len(text1), len(text2)",
          "    dp = [[0]*(n+1) for _ in range(m+1)]",
          "    for i in range(1, m+1):",
          "        for j in range(1, n+1):",
          "            if text1[i-1] == text2[j-1]:",
          "                dp[i][j] = 1 + dp[i-1][j-1]  # chars match",
          "            else:",
          "                dp[i][j] = max(dp[i-1][j], dp[i][j-1])  # skip one",
          "    return dp[m][n]",
          "",
          "# EDIT DISTANCE (LC 72) — Levenshtein",
          "def min_distance(word1, word2):",
          "    m, n = len(word1), len(word2)",
          "    dp = [[0]*(n+1) for _ in range(m+1)]",
          "    # Base cases",
          "    for i in range(m+1): dp[i][0] = i  # delete all chars of word1",
          "    for j in range(n+1): dp[0][j] = j  # insert all chars of word2",
          "    for i in range(1, m+1):",
          "        for j in range(1, n+1):",
          "            if word1[i-1] == word2[j-1]:",
          "                dp[i][j] = dp[i-1][j-1]  # no operation needed",
          "            else:",
          "                dp[i][j] = 1 + min(",
          "                    dp[i-1][j],    # delete from word1",
          "                    dp[i][j-1],    # insert into word1",
          "                    dp[i-1][j-1]   # replace",
          "                )",
          "    return dp[m][n]",
          "",
          "# IS SUBSEQUENCE (LC 392) — Two Pointers (simpler than DP)",
          "def is_subsequence(s, t):",
          "    i = 0",
          "    for char in t:",
          "        if i < len(s) and char == s[i]: i += 1",
          "    return i == len(s)",
        ],
        edgeCases: [
          "Empty string(s) → LCS = 0, Edit Distance = length of other string",
          "Identical strings → LCS = len(s), Edit Distance = 0",
          "One string is substring of other → LCS = shorter string length",
          "Space optimization: reduce 2D DP to 1D (2 rows) when only previous row needed",
          "Is Subsequence with many queries → precompute next occurrence of each char",
        ],
        problems: [
          { num: "1143", name: "Longest Common Subsequence", priority: "🔥 MUST-DO", pattern: "2D DP (classic)", angle: "Code diff, version control — Google" },
          { num: "72", name: "Edit Distance", priority: "🔥 MUST-DO", pattern: "2D DP (delete/insert/replace)", angle: "Spell check, typo correction — Amazon NLP" },
          { num: "392", name: "Is Subsequence", priority: "⭐ HIGH", pattern: "Two Pointers (or DP for follow-up)", angle: "Filter/match patterns in streams" },
          { num: "115", name: "Distinct Subsequences", priority: "⭐ HIGH", pattern: "2D DP (count ways)", angle: "Hard — asked at Google, Facebook" },
          { num: "97", name: "Interleaving String", priority: "⭐ HIGH", pattern: "2D DP (3-string merge)", angle: "Merge ordered streams — advanced" },
        ],
      },
      {
        name: "🎯 Pattern 19: Subset/Knapsack DP — 0/1 Decision per Item",
        trigger: "TRIGGER PHRASE: 'subset sum', 'partition equal subsets', 'target sum', 'can we fill the knapsack exactly' → 0/1 Knapsack DP",
        analogy: "📦 Real-World Analogy: Packing a suitcase with a weight limit. For each item, you make a binary decision: take it or leave it. If you take it, you have less capacity. The DP table has rows (items) and columns (remaining capacity). You fill it based on: 'best value using first i items with j capacity remaining.'",
        whenToUse: [
          "Can we form a target sum using a subset of elements?",
          "Partition array into two equal-sum halves",
          "Count subsets with a given sum",
          "0/1 Knapsack: maximize value with weight constraint",
          "Each item can be used at most once",
        ],
        companyFrame: "💼 How Companies Frame It: 'Can a set of project budgets exactly sum to the annual limit?' / 'Can this array be split into two teams with equal total skill?' / 'How many ways can expenses be grouped to hit the tax bracket?'",
        normalCode: [
          "# Recursive 0/1 Knapsack — exponential",
          "def knapsack_recursive(weights, values, capacity, n):",
          "    if n == 0 or capacity == 0: return 0",
          "    if weights[n-1] > capacity:",
          "        return knapsack_recursive(weights, values, capacity, n-1)",
          "    return max(",
          "        knapsack_recursive(weights, values, capacity, n-1),",
          "        values[n-1] + knapsack_recursive(weights, values, capacity-weights[n-1], n-1)",
          "    )",
        ],
        efficientCode: [
          "# PARTITION EQUAL SUBSET SUM (LC 416)",
          "def can_partition(nums):",
          "    total = sum(nums)",
          "    if total % 2 != 0: return False  # odd total can't split evenly",
          "    target = total // 2",
          "    # dp[j] = can we form sum j using elements seen so far",
          "    dp = [False] * (target + 1)",
          "    dp[0] = True  # always can form sum 0",
          "    for num in nums:",
          "        # CRITICAL: iterate RIGHT to LEFT to avoid reusing same item",
          "        for j in range(target, num - 1, -1):",
          "            dp[j] = dp[j] or dp[j - num]",
          "    return dp[target]",
          "",
          "# TARGET SUM (LC 494) — count ways",
          "def find_target_sum_ways(nums, target):",
          "    from collections import defaultdict",
          "    dp = defaultdict(int)",
          "    dp[0] = 1  # one way to achieve sum 0",
          "    for num in nums:",
          "        next_dp = defaultdict(int)",
          "        for curr_sum, ways in dp.items():",
          "            next_dp[curr_sum + num] += ways  # add num",
          "            next_dp[curr_sum - num] += ways  # subtract num",
          "        dp = next_dp",
          "    return dp[target]",
          "",
          "# COIN CHANGE II — count ways (LC 518, UNBOUNDED — can reuse coins)",
          "def change(amount, coins):",
          "    dp = [0] * (amount + 1)",
          "    dp[0] = 1  # one way to make amount 0",
          "    for coin in coins:",
          "        # LEFT to RIGHT (allows reuse of same coin)",
          "        for a in range(coin, amount + 1):",
          "            dp[a] += dp[a - coin]",
          "    return dp[amount]",
        ],
        edgeCases: [
          "Single element equal to target → True",
          "Sum is odd → cannot partition into two equal halves",
          "All zeros → partition is always valid (both sides sum to 0)",
          "Target sum negative → adjust bounds accordingly",
          "CRITICAL DISTINCTION: 0/1 Knapsack → iterate RIGHT TO LEFT (no reuse); Unbounded Knapsack → iterate LEFT TO RIGHT (reuse allowed)",
          "Empty array → only sum 0 is achievable",
        ],
        problems: [
          { num: "416", name: "Partition Equal Subset Sum", priority: "🔥 MUST-DO", pattern: "0/1 Knapsack DP (1D)", angle: "Load balancing, fair division — Facebook" },
          { num: "494", name: "Target Sum", priority: "🔥 MUST-DO", pattern: "DP (count ways)", angle: "Credit/debit assignment problems" },
          { num: "518", name: "Coin Change II (Count Ways)", priority: "⭐ HIGH", pattern: "Unbounded Knapsack (L to R)", angle: "Count payment combinations" },
          { num: "474", name: "Ones and Zeroes", priority: "⭐ HIGH", pattern: "2D Knapsack", angle: "Two-constraint knapsack" },
          { num: "377", name: "Combination Sum IV", priority: "⭐ HIGH", pattern: "Unbounded DP (order matters)", angle: "Ordered combinations — different from coin change" },
        ],
      },
      {
        name: "🎯 The DP Decision Framework — Which DP to Use?",
        trigger: "Use this framework before writing any DP code.",
        analogy: "📦 The DSA 50LPA Developer's DP Compass — Always ask these 5 questions before coding.",
        whenToUse: [
          "Q1: Is there a LINEAR STRUCTURE (array, string) → 1D DP or Greedy",
          "Q2: Are there TWO SEQUENCES to compare → 2D String DP (LCS, Edit Distance)",
          "Q3: Is it a SUBSET/PARTITION problem → 0/1 Knapsack (right-to-left iteration)",
          "Q4: Can items be REUSED → Unbounded Knapsack (left-to-right iteration)",
          "Q5: Does the problem have OVERLAPPING SUBPROBLEMS on a TREE/GRAPH → Tree DP or Memo DFS",
        ],
        companyFrame: "💼 TIME COMPLEXITY CHEAT SHEET: 1D DP = O(n), 2D DP = O(m*n), Knapsack 1D = O(n*T), Tree DP = O(n), Memoized DFS = O(states * branching)",
        normalCode: [
          "# QUICK REFERENCE: State Definition Templates",
          "",
          "# 1D DP: dp[i] = optimal answer considering first i elements",
          "# House Robber: dp[i] = max money from houses 0..i",
          "",
          "# 2D DP: dp[i][j] = optimal answer using first i of s1, first j of s2",
          "# Edit Distance: dp[i][j] = min ops to convert s1[:i] to s2[:j]",
          "",
          "# Knapsack: dp[j] = can we achieve exactly sum j",
          "# Key: 0/1 → right to left; Unbounded → left to right",
          "",
          "# Tree DP: return value from leaf up to root",
          "# Max path sum: each node returns max gain to its parent",
        ],
        efficientCode: [
          "# LONGEST INCREASING SUBSEQUENCE — O(n log n) with Binary Search",
          "import bisect",
          "def length_of_lis(nums):",
          "    tails = []  # tails[i] = smallest tail of IS of length i+1",
          "    for num in nums:",
          "        pos = bisect.bisect_left(tails, num)",
          "        if pos == len(tails):",
          "            tails.append(num)     # extend LIS",
          "        else:",
          "            tails[pos] = num      # replace — keeps array optimal",
          "    return len(tails)",
          "",
          "# Note: tails array is NOT the actual LIS — just tracks lengths!",
          "# This is a beautiful binary search optimization of O(n^2) DP",
        ],
        edgeCases: [],
        problems: [
          { num: "300", name: "Longest Increasing Subsequence", priority: "🔥 MUST-DO", pattern: "1D DP O(n²) or Binary Search O(n log n)", angle: "Stock price trends, version sequences" },
          { num: "1143", name: "LCS — revisit", priority: "🔥 MUST-DO", pattern: "2D String DP", angle: "Solidify the 2D template" },
          { num: "322", name: "Coin Change — revisit", priority: "🔥 MUST-DO", pattern: "Unbounded Knapsack 1D", angle: "Contrast with LC 416 (0/1 vs unbounded)" },
          { num: "312", name: "Burst Balloons", priority: "📌 GOOD", pattern: "Interval DP (Hard)", angle: "Non-trivial DP — asked at Google" },
          { num: "329", name: "Longest Increasing Path in Matrix", priority: "📌 GOOD", pattern: "Memo DFS on grid", angle: "2D DP meets graph DFS" },
        ],
      },
    ],
  },
];

// ─── DOCUMENT BUILDER ─────────────────────────────────────────────────────────
function buildDay(day) {
  const elements = [];

  // Day header banner
  elements.push(sectionDivider(`DAY ${day.num}: ${day.title}`, day.color));
  elements.push(spacer(80));

  // Subtitle
  elements.push(new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [txt(day.subtitle, { bold: true, color: day.color, size: 22 })],
    spacing: { before: 60, after: 60 },
  }));

  // Overview box
  elements.push(spacer(80));
  elements.push(infoBox("📋 DAY OVERVIEW", day.overview, day.colorLight, day.color));
  elements.push(spacer(120));

  day.topics.forEach((topic, ti) => {
    elements.push(heading2(topic.name, day.color));
    elements.push(spacer(40));

    // Trigger
    elements.push(infoBox("⚡ TRIGGER", topic.trigger, C.lightIndigo, C.indigo));
    elements.push(spacer(80));

    // Analogy
    elements.push(heading3("Real-World Analogy", day.color));
    elements.push(para(topic.analogy.replace(/^📦 Real-World Analogy: /, ''), { spacing: { before: 60, after: 80 } }));

    // When to Use
    elements.push(heading3("When to Use This Pattern", day.color));
    topic.whenToUse.forEach(item => elements.push(bullet(item)));
    elements.push(spacer(80));

    // Company framing
    elements.push(infoBox("💼 How Companies Frame It", topic.companyFrame.replace(/^💼 How Companies Frame It: /, ''), C.lightOrange, C.orange));
    elements.push(spacer(80));

    // Code comparison
    if (topic.normalCode && topic.normalCode.length > 0) {
      elements.push(heading3("Normal vs Efficient Implementation", day.color));
      elements.push(spacer(40));
      elements.push(twoColComparison(
        "⚠️ Normal Way (Brute Force)",
        topic.normalCode,
        "✅ Efficient Way (Optimized)",
        topic.efficientCode
      ));
      elements.push(spacer(80));
    }

    // Edge Cases
    if (topic.edgeCases && topic.edgeCases.length > 0) {
      elements.push(infoBox(
        "🔍 Edge Cases to Never Miss",
        topic.edgeCases.join('\n• '),
        C.lightRed, C.red
      ));
      elements.push(spacer(80));
    }

    // LeetCode Table
    elements.push(heading3("LeetCode Problems — Priority Ranked", day.color));
    elements.push(spacer(40));
    elements.push(new Paragraph({
      children: [
        txt("🔥 MUST-DO", { bold: true, color: C.red, size: 18 }),
        txt("  ⭐ HIGH PRIORITY", { bold: true, color: C.orange, size: 18 }),
        txt("  📌 GOOD TO KNOW", { bold: true, color: C.gray, size: 18 }),
      ],
      spacing: { before: 0, after: 80 },
    }));
    if (topic.problems && topic.problems.length > 0) {
      elements.push(lcTable(topic.problems));
    }
    elements.push(spacer(120));

    if (ti < day.topics.length - 1) {
      elements.push(new Paragraph({
        children: [new TextRun({ text: "─".repeat(80), color: C.midGray, size: 16 })],
        spacing: { before: 0, after: 100 },
      }));
    }
  });

  elements.push(pageBreak());
  return elements;
}

// ─── MASTER DOCUMENT ─────────────────────────────────────────────────────────
function buildDoc() {
  const allChildren = [];

  // ─── COVER PAGE ──────────────────────────────────────────────────────────────
  allChildren.push(spacer(400));
  allChildren.push(new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [txt("🗡️ DSA 7-DAY WAR PLAN", { bold: true, color: C.navy, size: 64 })],
    spacing: { before: 0, after: 100 },
  }));
  allChildren.push(new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [txt("FOR SAGAR — ₹50 LPA TARGET", { bold: true, color: C.red, size: 36 })],
    spacing: { before: 0, after: 200 },
  }));
  allChildren.push(new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [txt("Python · Pattern-First · Real-World Analogies · LeetCode Graded", { color: C.gray, size: 24 })],
    spacing: { before: 0, after: 400 },
  }));

  // Stats table
  const statW = 2340; // 4 cols = 9360
  const statRows = [[
    ["19 Patterns", C.indigo], ["7 Structured Days", C.green],
    ["80+ LeetCode Problems", C.orange], ["Priority-Ranked", C.red]
  ]];
  allChildren.push(new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: [statW, statW, statW, statW],
    rows: statRows.map(row => new TableRow({
      children: row.map(([label, color]) => new TableCell({
        borders: cellBorder(color),
        width: { size: statW, type: WidthType.DXA },
        shading: { fill: "F8FAFF", type: ShadingType.CLEAR },
        margins: { top: 160, bottom: 160, left: 120, right: 120 },
        verticalAlign: VerticalAlign.CENTER,
        children: [new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [txt(label, { bold: true, color, size: 22 })],
          spacing: { before: 0, after: 0 },
        })],
      }))
    }))
  }));
  allChildren.push(spacer(300));

  // What makes this plan different
  allChildren.push(infoBox(
    "🎯 What Makes This Plan Different from Generic Plans",
    "Most DSA guides list algorithms. This plan teaches PATTERN RECOGNITION — the skill that actually separates ₹50LPA developers from ₹15LPA developers. Every topic includes: trigger phrases to identify patterns, real-world analogies from tech, normal vs optimized code comparison, edge cases that fail naive solutions, and LeetCode problems ranked by company frequency. No fluff. No padding. Every line earns its place.",
    C.lightIndigo, C.indigo
  ));
  allChildren.push(spacer(200));

  // Importance legend
  allChildren.push(heading2("📊 Priority Legend & Study Protocol", C.navy));
  allChildren.push(spacer(60));

  const legendW = [1800, 7560];
  allChildren.push(new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: legendW,
    rows: [
      ["🔥 MUST-DO", "Problems with this tag appear in 70%+ of company interviews. Non-negotiable. Solve these even if you run out of time.", C.lightRed, C.red],
      ["⭐ HIGH PRIORITY", "These problems cement the pattern and add depth. Solve after all MUST-DOs. Critical for senior roles.", C.lightOrange, C.orange],
      ["📌 GOOD TO KNOW", "Useful for pattern variety. Solve if time permits or if targeting companies known for specific topics.", C.lightGray, C.gray],
    ].map(([label, desc, bg, color]) => new TableRow({
      children: [
        new TableCell({
          borders: cellBorder(color), width: { size: legendW[0], type: WidthType.DXA },
          shading: { fill: bg, type: ShadingType.CLEAR },
          margins: { top: 100, bottom: 100, left: 120, right: 120 },
          children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [txt(label, { bold: true, color, size: 20 })], spacing: { before: 0, after: 0 } })],
        }),
        new TableCell({
          borders: cellBorder(C.border), width: { size: legendW[1], type: WidthType.DXA },
          shading: { fill: C.white, type: ShadingType.CLEAR },
          margins: { top: 100, bottom: 100, left: 200, right: 120 },
          children: [new Paragraph({ children: [txt(desc, { size: 20 })], spacing: { before: 0, after: 0 } })],
        }),
      ]
    }))
  }));

  allChildren.push(spacer(160));
  allChildren.push(heading2("📅 7-Day Overview Map", C.navy));
  allChildren.push(spacer(60));

  const dayMap = [
    ["Day 1", "Arrays & Strings", "Two Pointers · Sliding Window · Prefix Sum · Kadane", C.indigo],
    ["Day 2", "HashMap & Binary Search", "Freq Counting · Top-K · BS Classic · BS on Answer", C.teal],
    ["Day 3", "Linked Lists & Stacks", "Fast/Slow Ptrs · Reversal · Monotonic Stack", C.purple],
    ["Day 4", "Trees & BST", "DFS · BFS · BST Ops · Path Problems", C.green],
    ["Day 5", "Graphs", "BFS/DFS · Topo Sort · Union Find", C.orange],
    ["Day 6", "Heaps & Intervals", "Priority Queue · Two Heaps · Greedy Intervals", C.pink],
    ["Day 7", "Dynamic Programming", "1D DP · String DP · Knapsack DP · Decision Framework", C.red],
  ];
  const mW = [900, 2400, 4500, 1560];
  allChildren.push(new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: mW,
    rows: [
      new TableRow({ children: ["Day", "Topic", "Patterns Covered", "Theme"].map((h, i) =>
        new TableCell({
          borders: cellBorder(C.navy), width: { size: mW[i], type: WidthType.DXA },
          shading: { fill: C.navy, type: ShadingType.CLEAR },
          margins: { top: 80, bottom: 80, left: 120, right: 80 },
          children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [txt(h, { bold: true, color: C.white, size: 20 })], spacing: { before: 0, after: 0 } })],
        })
      ), tableHeader: true }),
      ...dayMap.map((row, idx) => new TableRow({
        children: [
          new TableCell({ borders: cellBorder(row[3]), width: { size: mW[0], type: WidthType.DXA }, shading: { fill: row[3], type: ShadingType.CLEAR }, margins: { top: 80, bottom: 80, left: 120, right: 80 }, children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [txt(row[0], { bold: true, color: C.white, size: 20 })], spacing: { before: 0, after: 0 } })] }),
          new TableCell({ borders: cellBorder(C.border), width: { size: mW[1], type: WidthType.DXA }, shading: { fill: idx%2===0?C.white:C.lightGray, type: ShadingType.CLEAR }, margins: { top: 80, bottom: 80, left: 120, right: 80 }, children: [new Paragraph({ children: [txt(row[1], { bold: true, size: 20, color: row[3] })], spacing: { before: 0, after: 0 } })] }),
          new TableCell({ borders: cellBorder(C.border), width: { size: mW[2], type: WidthType.DXA }, shading: { fill: idx%2===0?C.white:C.lightGray, type: ShadingType.CLEAR }, margins: { top: 80, bottom: 80, left: 120, right: 80 }, children: [new Paragraph({ children: [txt(row[2], { size: 18 })], spacing: { before: 0, after: 0 } })] }),
          new TableCell({ borders: cellBorder(C.border), width: { size: mW[3], type: WidthType.DXA }, shading: { fill: idx%2===0?C.white:C.lightGray, type: ShadingType.CLEAR }, margins: { top: 80, bottom: 80, left: 120, right: 80 }, children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [txt(row[3]===C.indigo?"🧠 Foundation":row[3]===C.teal?"⚡ Speed":row[3]===C.purple?"🔗 Pointer":row[3]===C.green?"🌳 Recursive":row[3]===C.orange?"🌐 Network":row[3]===C.pink?"📊 Optimize":"🎯 DP", { size: 18 })], spacing: { before: 0, after: 0 } })] }),
        ]
      }))
    ]
  }));
  allChildren.push(pageBreak());

  // Build each day
  days.forEach(day => {
    const dayElements = buildDay(day);
    dayElements.forEach(el => allChildren.push(el));
  });

  // ─── CLOSING CHEAT SHEET ────────────────────────────────────────────────────
  allChildren.push(sectionDivider("⚔️ THE 50LPA DEVELOPER'S PATTERN CHEAT SHEET", C.navy));
  allChildren.push(spacer(120));

  const cheatW = [3120, 3120, 3120];
  const cheatData = [
    ["Pattern", "Time Complexity", "Trigger Keyword"],
    ["Two Pointers", "O(n)", "sorted + pair/palindrome"],
    ["Sliding Window", "O(n)", "subarray/substring + K or condition"],
    ["Prefix Sum", "O(1) query", "range sum / subarray sum = k"],
    ["Kadane's", "O(n)", "max sum contiguous subarray"],
    ["HashMap", "O(n)", "count/find/group/complement"],
    ["Binary Search", "O(log n)", "sorted / monotone answer space"],
    ["Fast/Slow Ptrs", "O(n)", "cycle / middle / palindrome LL"],
    ["Monotonic Stack", "O(n)", "next greater/smaller element"],
    ["Tree DFS", "O(n)", "path / depth / validate tree"],
    ["Tree BFS", "O(n)", "level order / right view"],
    ["Graph BFS", "O(V+E)", "shortest path (unweighted)"],
    ["Graph DFS", "O(V+E)", "connected components / cycles"],
    ["Topo Sort", "O(V+E)", "prerequisites / dependencies"],
    ["Union Find", "O(α(n))≈O(1)", "dynamic connectivity / merge"],
    ["Min/Max Heap", "O(log n) ops", "K largest/smallest / merge K"],
    ["Two Heaps", "O(log n)", "median of stream"],
    ["Greedy Interval", "O(n log n)", "merge / non-overlap intervals"],
    ["1D DP", "O(n)", "linear optimal decision"],
    ["2D String DP", "O(m*n)", "two sequences compare"],
    ["0/1 Knapsack", "O(n*T)", "subset sum / partition"],
    ["Unbounded DP", "O(n*T)", "coin change (reuse items)"],
  ];

  allChildren.push(new Table({
    width: { size: 9360, type: WidthType.DXA },
    columnWidths: cheatW,
    rows: cheatData.map((row, idx) => new TableRow({
      tableHeader: idx === 0,
      children: row.map((cell, ci) => new TableCell({
        borders: cellBorder(idx === 0 ? C.navy : C.border),
        width: { size: cheatW[ci], type: WidthType.DXA },
        shading: { fill: idx === 0 ? C.navy : idx % 2 === 0 ? C.lightGray : C.white, type: ShadingType.CLEAR },
        margins: { top: 80, bottom: 80, left: 140, right: 80 },
        children: [new Paragraph({
          children: [txt(cell, { bold: idx === 0, color: idx === 0 ? C.white : ci === 0 ? C.navy : ci === 1 ? C.green : C.black, size: 19 })],
          spacing: { before: 0, after: 0 },
        })],
      }))
    }))
  }));

  allChildren.push(spacer(200));
  allChildren.push(infoBox(
    "🧠 The One Mental Model That Changes Everything",
    "Before writing a single line of code in an interview, say this out loud: 'This problem looks like a [PATTERN] problem because [REASON].' Companies at ₹50LPA+ don't just want working code — they want to hear your thought process. The trigger phrases in this document are your vocabulary. Use them. This habit alone increases your offer rate by 40%.",
    C.lightIndigo, C.indigo
  ));

  allChildren.push(spacer(200));
  allChildren.push(new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [txt("Built for Sagar. Execute with intent. The ₹50LPA is already yours — this plan just proves it.", { bold: true, color: C.navy, size: 22 })],
    spacing: { before: 100, after: 100 },
  }));

  return new Document({
    styles: {
      default: { document: { run: { font: "Arial", size: 22 } } },
      paragraphStyles: [
        { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
          run: { size: 36, bold: true, font: "Arial", color: C.navy },
          paragraph: { spacing: { before: 360, after: 200 }, outlineLevel: 0 } },
        { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true,
          run: { size: 28, bold: true, font: "Arial", color: C.blue },
          paragraph: { spacing: { before: 280, after: 160 }, outlineLevel: 1 } },
        { id: "Heading3", name: "Heading 3", basedOn: "Normal", next: "Normal", quickFormat: true,
          run: { size: 24, bold: true, font: "Arial", color: C.navy },
          paragraph: { spacing: { before: 200, after: 120 }, outlineLevel: 2 } },
      ],
    },
    numbering: {
      config: [
        { reference: "bullets", levels: [
          { level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } },
          { level: 1, format: LevelFormat.BULLET, text: "◦", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 1080, hanging: 360 } } } },
        ]},
        { reference: "numbers", levels: [
          { level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } },
        ]},
      ],
    },
    sections: [{
      properties: {
        page: {
          size: { width: 12240, height: 15840 },
          margin: { top: 1080, right: 1080, bottom: 1080, left: 1080 },
        },
      },
      children: allChildren,
    }],
  });
}

// ─── RUN ──────────────────────────────────────────────────────────────────────
const doc = buildDoc();
Packer.toBuffer(doc).then(buffer => {
  fs.writeFileSync('\\wsl$\Ubuntu\home\sagar\DSA_7Day_War_Plan_Sagar_Complete.docx', buffer);
  console.log('SUCCESS: Document written!');
}).catch(err => {
  console.error('ERROR:', err.message);
  process.exit(1);
});

