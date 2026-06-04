const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  HeadingLevel, AlignmentType, BorderStyle, WidthType, ShadingType,
  LevelFormat, PageNumber, Footer, VerticalAlign, PageBreak
} = require('docx');
const fs = require('fs');

const C = {
  primary: '1F4E79', accent: '2E75B6', light: 'D6E4F0', mid: 'AED6F1',
  dark: '154360', critical: 'C0392B', high: 'E67E22', medium: '27AE60',
  low: '7F8C8D', white: 'FFFFFF', yellow: 'FFF3CD', yellowDark: 'F39C12',
  green: 'D5F5E3', greenDark: '1E8449', red: 'FADBD8', purple: '6C3483',
  purpleLight: 'E8DAEF', teal: '0E6655', tealLight: 'D1F2EB',
  orange: 'D35400', orangeLight: 'FDEBD0', grey: 'F4F6F9', greyDark: '5D6D7E',
  black: '2C3E50'
};

const bdr = (color = 'CCCCCC') => ({ style: BorderStyle.SINGLE, size: 1, color });
const allB = (c = 'CCCCCC') => ({ top: bdr(c), bottom: bdr(c), left: bdr(c), right: bdr(c) });

function pb() { return new Paragraph({ children: [new PageBreak()] }); }
function sp(before = 100, after = 60) { return new Paragraph({ spacing: { before, after } }); }

function hd1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    children: [new TextRun({ text, color: C.primary, bold: true, size: 38, font: 'Arial' })],
    spacing: { before: 400, after: 200 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 10, color: C.accent, space: 2 } }
  });
}
function hd2(text, color = C.accent) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    children: [new TextRun({ text, color, bold: true, size: 28, font: 'Arial' })],
    spacing: { before: 280, after: 140 }
  });
}
function hd3(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    children: [new TextRun({ text, color: C.dark, bold: true, size: 24, font: 'Arial' })],
    spacing: { before: 200, after: 100 }
  });
}
function para(runs) {
  if (typeof runs === 'string') runs = [{ text: runs }];
  return new Paragraph({
    children: runs.map(r => new TextRun({ size: 22, font: 'Arial', color: C.black, ...r })),
    spacing: { before: 60, after: 60 }
  });
}
function bul(text, ref = 'b1', level = 0) {
  const segs = text.split(/(\*\*[^*]+\*\*)/g);
  return new Paragraph({
    numbering: { reference: ref, level },
    children: segs.map(s => s.startsWith('**') && s.endsWith('**')
      ? new TextRun({ text: s.slice(2,-2), bold: true, size: 22, font: 'Arial', color: C.black })
      : new TextRun({ text: s, size: 22, font: 'Arial', color: C.black })),
    spacing: { before: 40, after: 40 }
  });
}
function num(text) { return bul(text, 'n1'); }

function cell(text, width, fill, bold = false, color = C.black, size = 20) {
  return new TableCell({
    borders: allB('CCCCCC'),
    width: { size: width, type: WidthType.DXA },
    shading: { fill, type: ShadingType.CLEAR },
    margins: { top: 80, bottom: 80, left: 120, right: 120 },
    verticalAlign: VerticalAlign.CENTER,
    children: [new Paragraph({
      children: [new TextRun({ text, size, font: 'Arial', color, bold })],
      spacing: { before: 0, after: 0 }
    })]
  });
}

function box(text, fill, color = C.black) {
  return new Table({
    width: { size: 9360, type: WidthType.DXA }, columnWidths: [9360],
    rows: [new TableRow({ children: [new TableCell({
      borders: allB(fill), width: { size: 9360, type: WidthType.DXA },
      shading: { fill, type: ShadingType.CLEAR },
      margins: { top: 120, bottom: 120, left: 200, right: 200 },
      children: [new Paragraph({
        children: [new TextRun({ text, size: 22, font: 'Arial', color })],
        spacing: { before: 40, after: 40 }
      })]
    })]})],
  });
}

function code(label, lines) {
  const blocks = [];
  if (label) blocks.push(new Paragraph({
    children: [new TextRun({ text: label, size: 20, font: 'Courier New', bold: true, color: C.accent })],
    spacing: { before: 80, after: 20 }
  }));
  blocks.push(new Table({
    width: { size: 9360, type: WidthType.DXA }, columnWidths: [9360],
    rows: [new TableRow({ children: [new TableCell({
      borders: allB('2E75B6'), width: { size: 9360, type: WidthType.DXA },
      shading: { fill: '1E1E2E', type: ShadingType.CLEAR },
      margins: { top: 100, bottom: 100, left: 200, right: 200 },
      children: lines.trim().split('\n').map(l =>
        new Paragraph({
          children: [new TextRun({ text: l || ' ', size: 19, font: 'Courier New', color: 'D4E6F1' })],
          spacing: { before: 0, after: 0 }
        })
      )
    })]})],
  }));
  blocks.push(sp(40, 40));
  return blocks;
}

function lcTable(problems) {
  const widths = [580, 2700, 1000, 1100, 3980];
  const hRow = new TableRow({ children: [
    cell('#', widths[0], C.primary, true, C.white),
    cell('Problem', widths[1], C.primary, true, C.white),
    cell('Difficulty', widths[2], C.primary, true, C.white),
    cell('Importance', widths[3], C.primary, true, C.white),
    cell('Why It Matters for FAANG', widths[4], C.primary, true, C.white),
  ]});
  const rows = [hRow, ...problems.map((p, i) => {
    const fill = i % 2 === 0 ? C.grey : C.white;
    const dc = p.d === 'Easy' ? C.medium : p.d === 'Medium' ? C.high : C.critical;
    const ic = p.i === 'CRITICAL' ? C.critical : p.i === 'HIGH' ? C.high : C.medium;
    return new TableRow({ children: [
      cell(String(p.n), widths[0], fill, false, C.greyDark),
      cell(p.t, widths[1], fill, false, C.accent),
      cell(p.d, widths[2], fill, true, dc),
      cell(p.i, widths[3], fill, true, ic),
      cell(p.w, widths[4], fill, false, C.black),
    ]});
  })];
  return new Table({ width: { size: 9360, type: WidthType.DXA }, columnWidths: widths, rows });
}

function dayBanner(n, title, focus) {
  return [
    new Table({
      width: { size: 9360, type: WidthType.DXA }, columnWidths: [9360],
      rows: [new TableRow({ children: [new TableCell({
        borders: allB(C.primary), width: { size: 9360, type: WidthType.DXA },
        shading: { fill: C.primary, type: ShadingType.CLEAR },
        margins: { top: 160, bottom: 160, left: 240, right: 240 },
        children: [
          new Paragraph({ children: [new TextRun({ text: `TOPIC ${n}  ·  ${title.toUpperCase()}`, size: 32, bold: true, font: 'Arial', color: C.white })], spacing: { before: 0, after: 60 } }),
          new Paragraph({ children: [new TextRun({ text: `Focus: ${focus}`, size: 22, font: 'Arial', color: C.mid })], spacing: { before: 0, after: 0 } }),
        ]
      })]})],
    }),
    sp(100, 40)
  ];
}

// ═══════════════════════════════════════════════════════
// TOPIC 1: BACKTRACKING
// ═══════════════════════════════════════════════════════
function backtracking() {
  return [
    ...dayBanner(1, 'Backtracking', 'Decision trees, pruning, state-space search'),
    hd2('The Mental Model'),
    box('Backtracking = exploring a maze. At every junction you try every path. If a path leads to a dead end, you UNDO your last step (backtrack) and try the next option. The key insight: you are building a decision tree and pruning bad branches early.', C.tealLight, C.teal),
    sp(80), hd2('The Universal Backtracking Template'),
    ...code('Memorize this skeleton — it solves 90% of backtracking problems:', `
def backtrack(state, choices, result):
    # 1. BASE CASE — valid complete solution
    if is_complete(state):
        result.append(state[:])  # copy, not reference!
        return
    
    for choice in choices:
        # 2. CONSTRAINT CHECK — prune early (the power move)
        if not is_valid(state, choice):
            continue
        
        # 3. MAKE choice
        state.append(choice)
        
        # 4. RECURSE
        backtrack(state, next_choices(choices, choice), result)
        
        # 5. UNDO choice (backtrack)
        state.pop()
    
    return result

# The 3 variations:
# Subsets: choices shrink (use index i+1 forward, no repeat)
# Permutations: choices = all unused elements
# Combinations: choices shrink + constraint on size
    `),
    ...code('Subsets — LC 78 (every FAANG company):', `
def subsets(nums):
    result = []
    
    def backtrack(start, current):
        result.append(current[:])  # Add at every node, not just leaves
        
        for i in range(start, len(nums)):
            current.append(nums[i])
            backtrack(i + 1, current)  # i+1 ensures no repeats
            current.pop()
    
    backtrack(0, [])
    return result

# [1,2,3] -> [[], [1], [1,2], [1,2,3], [1,3], [2], [2,3], [3]]
# Time: O(n * 2^n)  Space: O(n) recursion depth
    `),
    ...code('Permutations — LC 46:', `
def permute(nums):
    result = []
    
    def backtrack(current, remaining):
        if not remaining:
            result.append(current[:])
            return
        for i in range(len(remaining)):
            current.append(remaining[i])
            backtrack(current, remaining[:i] + remaining[i+1:])
            current.pop()
    
    backtrack([], nums)
    return result

# Optimized with swap (avoid slicing):
def permute_optimized(nums):
    result = []
    def backtrack(start):
        if start == len(nums):
            result.append(nums[:])
            return
        for i in range(start, len(nums)):
            nums[start], nums[i] = nums[i], nums[start]
            backtrack(start + 1)
            nums[start], nums[i] = nums[i], nums[start]  # undo
    backtrack(0)
    return result
    `),
    ...code('Word Search — LC 79 (grid backtracking, Google/Meta):', `
def exist(board, word):
    rows, cols = len(board), len(board[0])
    
    def dfs(r, c, idx):
        if idx == len(word):
            return True
        if r < 0 or r >= rows or c < 0 or c >= cols:
            return False
        if board[r][c] != word[idx]:
            return False
        
        temp = board[r][c]
        board[r][c] = '#'  # Mark visited IN-PLACE (backtrack after)
        
        found = (dfs(r+1,c,idx+1) or dfs(r-1,c,idx+1) or
                 dfs(r,c+1,idx+1) or dfs(r,c-1,idx+1))
        
        board[r][c] = temp  # UNDO — restore cell
        return found
    
    for r in range(rows):
        for c in range(cols):
            if dfs(r, c, 0):
                return True
    return False
    `),
    hd2('LeetCode Problems — Backtracking'),
    lcTable([
      { n:78, t:'Subsets', d:'Medium', i:'CRITICAL', w:'Foundation. Know cold. Every variant builds on this.' },
      { n:46, t:'Permutations', d:'Medium', i:'CRITICAL', w:'Core permutation template. Meta asks this directly.' },
      { n:39, t:'Combination Sum', d:'Medium', i:'CRITICAL', w:'Unbounded choices. Add same element multiple times.' },
      { n:40, t:'Combination Sum II', d:'Medium', i:'HIGH', w:'Duplicate handling — skip duplicate at same tree level.' },
      { n:79, t:'Word Search', d:'Medium', i:'CRITICAL', w:'Grid backtracking. Google/Amazon favorite.' },
      { n:131, t:'Palindrome Partitioning', d:'Medium', i:'HIGH', w:'Backtrack + palindrome check. Amazon OA.' },
      { n:51, t:'N-Queens', d:'Hard', i:'HIGH', w:'Classic constraint satisfaction. Shows pruning mastery.' },
      { n:17, t:'Letter Combinations of Phone Number', d:'Medium', i:'HIGH', w:'Maps to backtracking naturally. Framed as product feature.' },
    ]),
    hd2('Company Framing'),
    box('Google: "Generate all valid IP addresses from a string of digits." — Backtracking with constraints (each octet 0-255). Amazon: "Given a list of word stickers, can you spell a target word?" — Backtracking + bitmask. Meta: "Given a list of friend groups, find all cliques." — Backtracking on graphs.', C.yellow, C.black),
    pb()
  ];
}

// ═══════════════════════════════════════════════════════
// TOPIC 2: TRIES
// ═══════════════════════════════════════════════════════
function tries() {
  return [
    ...dayBanner(2, 'Tries (Prefix Trees)', 'String prefix search, autocomplete, word validation'),
    hd2('The Mental Model'),
    box('A Trie is a tree where each path from root to leaf spells a word. Think of it as a filing cabinet organized letter by letter. To find all words starting with "ca" — walk to c → a, then collect everything below. Used in Google Search autocomplete, spell checkers, IP routing tables.', C.purpleLight, C.purple),
    sp(80), hd2('Trie Implementation — Know This Cold'),
    ...code('Full Trie with insert, search, startsWith:', `
class TrieNode:
    def __init__(self):
        self.children = {}   # char -> TrieNode
        self.is_end = False  # True if word ends here

class Trie:
    def __init__(self):
        self.root = TrieNode()
    
    def insert(self, word):
        node = self.root
        for char in word:
            if char not in node.children:
                node.children[char] = TrieNode()
            node = node.children[char]
        node.is_end = True
    
    def search(self, word):
        node = self.root
        for char in word:
            if char not in node.children:
                return False
            node = node.children[char]
        return node.is_end  # Must be end of a word, not just prefix
    
    def starts_with(self, prefix):
        node = self.root
        for char in prefix:
            if char not in node.children:
                return False
            node = node.children[char]
        return True  # Prefix exists (don't need is_end)

# Time: O(m) for all ops where m = word length
# Space: O(ALPHABET_SIZE * m * n) total
    `),
    ...code('Word Search II — LC 212 (Trie + Backtracking, Google Hard):', `
def find_words(board, words):
    # Build trie from all words
    root = TrieNode()
    for word in words:
        node = root
        for c in word:
            if c not in node.children:
                node.children[c] = TrieNode()
            node = node.children[c]
        node.is_end = word  # Store word at end node (not just True)
    
    rows, cols = len(board), len(board[0])
    result = set()
    
    def dfs(r, c, node):
        if node.is_end:
            result.add(node.is_end)
            node.is_end = False  # Avoid duplicates
        if r < 0 or r >= rows or c < 0 or c >= cols or board[r][c] not in node.children:
            return
        char = board[r][c]
        board[r][c] = '#'
        for dr, dc in [(0,1),(0,-1),(1,0),(-1,0)]:
            dfs(r+dr, c+dc, node.children[char])
        board[r][c] = char  # backtrack
    
    for r in range(rows):
        for c in range(cols):
            dfs(r, c, root)
    return list(result)
    `),
    hd2('When to Use a Trie vs HashMap'),
    new Table({
      width: { size: 9360, type: WidthType.DXA }, columnWidths: [3000, 3180, 3180],
      rows: [
        new TableRow({ children: [cell('Scenario', 3000, C.primary, true, C.white), cell('Use Trie', 3180, C.primary, true, C.white), cell('Use HashMap', 3180, C.primary, true, C.white)] }),
        new TableRow({ children: [cell('Exact word lookup', 3000, C.grey, false, C.black), cell('Works but overkill', 3180, C.grey, false, C.black), cell('YES — O(1) average', 3180, C.green, false, C.black)] }),
        new TableRow({ children: [cell('Prefix search', 3000, C.white, false, C.black), cell('YES — O(m) per prefix', 3180, C.green, false, C.black), cell('NO — O(n) scan needed', 3180, C.white, false, C.black)] }),
        new TableRow({ children: [cell('Autocomplete', 3000, C.grey, false, C.black), cell('YES — traverse subtree', 3180, C.green, false, C.black), cell('NO — too slow', 3180, C.grey, false, C.black)] }),
        new TableRow({ children: [cell('Spell check', 3000, C.white, false, C.black), cell('YES — with wildcards', 3180, C.green, false, C.black), cell('Only exact matches', 3180, C.white, false, C.black)] }),
        new TableRow({ children: [cell('Word frequency', 3000, C.grey, false, C.black), cell('Add count to TrieNode', 3180, C.grey, false, C.black), cell('YES — simpler code', 3180, C.green, false, C.black)] }),
      ]
    }),
    sp(80),
    hd2('LeetCode Problems — Tries'),
    lcTable([
      { n:208, t:'Implement Trie', d:'Medium', i:'CRITICAL', w:'Build it from scratch. Every Trie problem starts here.' },
      { n:211, t:'Design Add and Search Words', d:'Medium', i:'CRITICAL', w:'Trie + DFS for wildcard. "." matches any character.' },
      { n:212, t:'Word Search II', d:'Hard', i:'HIGH', w:'Trie + backtracking combo. Google/Amazon Hard round.' },
      { n:648, t:'Replace Words', d:'Medium', i:'HIGH', w:'Find shortest root prefix. Directly tests Trie search.' },
      { n:677, t:'Map Sum Pairs', d:'Medium', i:'MEDIUM', w:'Sum over prefix. Augment TrieNode with values.' },
    ]),
    pb()
  ];
}

// ═══════════════════════════════════════════════════════
// TOPIC 3: GREEDY ALGORITHMS
// ═══════════════════════════════════════════════════════
function greedy() {
  return [
    ...dayBanner(3, 'Greedy Algorithms', 'Locally optimal choices, interval problems, scheduling'),
    hd2('The Mental Model'),
    box('Greedy = always pick the best option RIGHT NOW without looking ahead. It works when local optimal choices lead to global optimal. The hard part: PROVING it works for a given problem. Rule of thumb: if sorting + a single pass solves it, it is probably greedy.', C.tealLight, C.teal),
    sp(80), hd2('Interval Problems — The Core Greedy Pattern'),
    para('Interval problems appear in: calendar scheduling, CPU task allocation, meeting room booking, video ad slots. Sort by start or end time — then decide.'),
    ...code('Meeting Rooms II — LC 253 (Min Rooms = Max Overlap):', `
import heapq

def min_meeting_rooms(intervals):
    if not intervals:
        return 0
    
    intervals.sort(key=lambda x: x[0])  # Sort by start time
    heap = []  # Min-heap of end times (earliest ending room)
    
    for start, end in intervals:
        if heap and heap[0] <= start:
            heapq.heapreplace(heap, end)  # Reuse room (meeting ended)
        else:
            heapq.heappush(heap, end)  # New room needed
    
    return len(heap)

# Analogy: Rooms = hotel. If any room's checkout <= new guest's checkin, reuse it.
# Edge: back-to-back [1,2],[2,3] -> 1 room (end == start is OK)
    `),
    ...code('Non-Overlapping Intervals — LC 435 (Remove Min to No Overlap):', `
def erase_overlap_intervals(intervals):
    if not intervals:
        return 0
    
    intervals.sort(key=lambda x: x[1])  # Sort by END time (greedy key insight)
    count = 0
    prev_end = intervals[0][1]
    
    for start, end in intervals[1:]:
        if start < prev_end:
            count += 1  # Overlap — remove current (keep shorter-ending one)
        else:
            prev_end = end  # No overlap — update end
    
    return count

# Why sort by end? We want to keep intervals that END earliest
# so future intervals have the most room. Classic interval scheduling.
    `),
    ...code('Jump Game II — LC 45 (Greedy BFS levels):', `
def jump(nums):
    jumps = 0
    current_end = 0  # Max reach of current level
    farthest = 0     # Max reach of next level
    
    for i in range(len(nums) - 1):
        farthest = max(farthest, i + nums[i])
        if i == current_end:  # Must jump here
            jumps += 1
            current_end = farthest
            if current_end >= len(nums) - 1:
                break
    
    return jumps

# Analogy: BFS levels. Each "level" = one jump. Expand as far as possible.
    `),
    hd2('LeetCode Problems — Greedy'),
    lcTable([
      { n:455, t:'Assign Cookies', d:'Easy', i:'MEDIUM', w:'Greedy warmup. Sort both, match greedily.' },
      { n:55, t:'Jump Game', d:'Medium', i:'CRITICAL', w:'Track max reachable index. Classic greedy.' },
      { n:45, t:'Jump Game II', d:'Medium', i:'CRITICAL', w:'Greedy BFS. Min jumps to end. Amazon/Google.' },
      { n:435, t:'Non-Overlapping Intervals', d:'Medium', i:'CRITICAL', w:'Sort by end. Core interval pattern.' },
      { n:56, t:'Merge Intervals', d:'Medium', i:'CRITICAL', w:'Sort by start, merge overlapping. Calendar systems.' },
      { n:57, t:'Insert Interval', d:'Medium', i:'HIGH', w:'Insert + merge. Harder variant of LC 56.' },
      { n:134, t:'Gas Station', d:'Medium', i:'HIGH', w:'Greedy circular scan. Shows invariant thinking.' },
      { n:135, t:'Candy', d:'Hard', i:'HIGH', w:'Two-pass greedy. Tricky but elegant.' },
      { n:763, t:'Partition Labels', d:'Medium', i:'HIGH', w:'Last occurrence + greedy cut. Meta favorite.' },
    ]),
    hd2('Greedy vs DP — Know the Difference'),
    box('Greedy: Make one decision at each step, never reconsider. Works when: exchange argument holds (swapping two adjacent elements cannot improve solution). DP: Try all decisions, memoize. Use DP when: greedy can get stuck in local optima (e.g., Coin Change — greedy fails for coins [1,3,4] and amount 6 → greedy gives 4+1+1=3, DP gives 3+3=2).', C.yellow, C.black),
    pb()
  ];
}

// ═══════════════════════════════════════════════════════
// TOPIC 4: BIT MANIPULATION
// ═══════════════════════════════════════════════════════
function bitManipulation() {
  return [
    ...dayBanner(4, 'Bit Manipulation', 'XOR tricks, bit masking, power-of-2 checks'),
    hd2('The Mental Model'),
    box('Bits are the lowest level of data. Bit manipulation lets you do O(1) operations that normally take O(n). Think of it as performing math directly on the binary representation. Google and Jane Street ask these heavily because they test true CS fundamentals.', C.orangeLight, C.orange),
    sp(80), hd2('Core Bit Operations Cheat Sheet'),
    new Table({
      width: { size: 9360, type: WidthType.DXA }, columnWidths: [2400, 2000, 4960],
      rows: [
        new TableRow({ children: [cell('Operation', 2400, C.primary, true, C.white), cell('Python', 2000, C.primary, true, C.white), cell('What It Does / Use Case', 4960, C.primary, true, C.white)] }),
        ...([
          ['AND', 'a & b', 'Keep bits set in BOTH. Mask bits: n & 1 checks if odd'],
          ['OR', 'a | b', 'Set bits in EITHER. Turn a bit on: n | (1 << k)'],
          ['XOR', 'a ^ b', 'Bits different → 1. a^a=0, a^0=a. Find unique element'],
          ['NOT', '~a', 'Flip all bits. ~n = -(n+1) in Python (two\'s complement)'],
          ['Left Shift', 'a << k', 'Multiply by 2^k. Fast power of 2'],
          ['Right Shift', 'a >> k', 'Divide by 2^k (floor). Extract upper bits'],
          ['Clear lowest bit', 'n & (n-1)', 'Remove rightmost 1-bit. Count set bits'],
          ['Isolate lowest bit', 'n & (-n)', 'Get only the rightmost 1-bit'],
          ['Check bit k', '(n >> k) & 1', 'Is the kth bit set?'],
          ['Set bit k', 'n | (1 << k)', 'Turn ON the kth bit'],
          ['Clear bit k', 'n & ~(1 << k)', 'Turn OFF the kth bit'],
        ]).map(([op, py, desc], i) => new TableRow({ children: [
          cell(op, 2400, i%2===0?C.grey:C.white, true, C.dark),
          cell(py, 2000, i%2===0?C.grey:C.white, false, C.purple),
          cell(desc, 4960, i%2===0?C.grey:C.white, false, C.black),
        ]}))
      ]
    }),
    sp(80),
    ...code('XOR Magic — Single Number (LC 136) and variants:', `
# XOR Rule: a ^ a = 0, a ^ 0 = a, XOR is commutative & associative
def single_number(nums):
    result = 0
    for n in nums:
        result ^= n  # All pairs cancel out, unique number remains
    return result

# LC 137 — Single Number II (every number appears 3x except one):
def single_number_ii(nums):
    ones, twos = 0, 0
    for n in nums:
        ones = (ones ^ n) & ~twos  # Appear 1 time
        twos = (twos ^ n) & ~ones  # Appear 2 times
    return ones  # ones holds number that appeared once

# LC 260 — Two Single Numbers (two numbers appear once):
def single_number_iii(nums):
    xor = 0
    for n in nums: xor ^= n       # xor = a ^ b
    diff_bit = xor & (-xor)       # Isolate rightmost differing bit
    a = 0
    for n in nums:
        if n & diff_bit:           # Split into two groups
            a ^= n
    return [a, xor ^ a]
    `),
    ...code('Counting Set Bits — Brian Kernighan Algorithm:', `
def count_bits(n):
    count = 0
    while n:
        n &= (n - 1)   # Remove lowest set bit each iteration
        count += 1
    return count
# Time: O(k) where k = number of set bits, not O(32)

# DP approach for counting bits for 0..n (LC 338):
def count_bits_range(n):
    dp = [0] * (n + 1)
    for i in range(1, n + 1):
        dp[i] = dp[i >> 1] + (i & 1)  # dp[i] = dp[i//2] + last bit
    return dp
    `),
    hd2('LeetCode Problems — Bit Manipulation'),
    lcTable([
      { n:136, t:'Single Number', d:'Easy', i:'CRITICAL', w:'XOR foundation. Every company asks this or a variant.' },
      { n:338, t:'Counting Bits', d:'Easy', i:'HIGH', w:'DP + bit trick. Clean O(n) solution.' },
      { n:191, t:'Number of 1 Bits', d:'Easy', i:'HIGH', w:'Kernighan algorithm. Know this pattern.' },
      { n:190, t:'Reverse Bits', d:'Easy', i:'MEDIUM', w:'Bit shifting loop. Hardware/embedded interviews.' },
      { n:268, t:'Missing Number', d:'Easy', i:'HIGH', w:'XOR or Gauss sum. Two approaches — know both.' },
      { n:371, t:'Sum of Two Integers', d:'Medium', i:'HIGH', w:'Add without + operator. XOR + carry. Google classic.' },
      { n:137, t:'Single Number II', d:'Medium', i:'HIGH', w:'Three-state bit tracking. Tests real bit mastery.' },
      { n:201, t:'Bitwise AND of Numbers Range', d:'Medium', i:'MEDIUM', w:'Common prefix of range. Shift until equal.' },
    ]),
    pb()
  ];
}

// ═══════════════════════════════════════════════════════
// TOPIC 5: ADVANCED GRAPH — DIJKSTRA + BELLMAN-FORD + ADVANCED
// ═══════════════════════════════════════════════════════
function advancedGraphs() {
  return [
    ...dayBanner(5, 'Advanced Graphs', 'Dijkstra, Bellman-Ford, MST, SCC, Advanced BFS/DFS'),
    hd2('Dijkstra\'s Algorithm — Shortest Path with Weights'),
    box('Dijkstra = BFS + priority queue. At every step, process the cheapest unvisited node. Real-world: Google Maps routing, CDN edge selection, network packet routing. Fails with negative edges (use Bellman-Ford instead).', C.tealLight, C.teal),
    ...code('Dijkstra — LC 743 Network Delay Time:', `
import heapq
from collections import defaultdict

def network_delay_time(times, n, k):
    graph = defaultdict(list)
    for u, v, w in times:
        graph[u].append((w, v))  # (weight, neighbor)
    
    dist = {i: float('inf') for i in range(1, n+1)}
    dist[k] = 0
    heap = [(0, k)]  # (distance, node)
    
    while heap:
        d, node = heapq.heappop(heap)
        if d > dist[node]:
            continue  # Stale entry — skip
        for weight, neighbor in graph[node]:
            new_dist = d + weight
            if new_dist < dist[neighbor]:
                dist[neighbor] = new_dist
                heapq.heappush(heap, (new_dist, neighbor))
    
    max_dist = max(dist.values())
    return max_dist if max_dist < float('inf') else -1

# Time: O((V + E) log V)  Space: O(V + E)
    `),
    ...code('Bellman-Ford — Handles Negative Edges:', `
def bellman_ford(n, edges, src):
    dist = [float('inf')] * n
    dist[src] = 0
    
    # Relax ALL edges (n-1) times
    for _ in range(n - 1):
        for u, v, w in edges:
            if dist[u] != float('inf') and dist[u] + w < dist[v]:
                dist[v] = dist[u] + w
    
    # Check for negative cycles (nth relaxation still reduces)
    for u, v, w in edges:
        if dist[u] != float('inf') and dist[u] + w < dist[v]:
            return None  # Negative cycle exists
    
    return dist
# Time: O(V * E)  When to use: negative weights, detect negative cycles
    `),
    hd2('Advanced BFS Patterns'),
    ...code('0-1 BFS — Edge weights are 0 or 1 (use deque, not heap):', `
from collections import deque

def min_cost_path(grid):
    # Cheaper than Dijkstra when edges are 0 or 1
    rows, cols = len(grid), len(grid[0])
    dist = [[float('inf')] * cols for _ in range(rows)]
    dist[0][0] = 0
    dq = deque([(0, 0, 0)])  # (cost, row, col)
    
    while dq:
        cost, r, c = dq.popleft()
        if cost > dist[r][c]:
            continue
        for dr, dc in [(0,1),(0,-1),(1,0),(-1,0)]:
            nr, nc = r+dr, c+dc
            if 0 <= nr < rows and 0 <= nc < cols:
                new_cost = cost + grid[nr][nc]
                if new_cost < dist[nr][nc]:
                    dist[nr][nc] = new_cost
                    if grid[nr][nc] == 0:
                        dq.appendleft((new_cost, nr, nc))  # Free — front
                    else:
                        dq.append((new_cost, nr, nc))      # Cost — back
    return dist[rows-1][cols-1]
    `),
    hd2('LeetCode Problems — Advanced Graphs'),
    lcTable([
      { n:743, t:'Network Delay Time', d:'Medium', i:'CRITICAL', w:'Pure Dijkstra. Must know for any SDE2+ role.' },
      { n:787, t:'Cheapest Flights Within K Stops', d:'Medium', i:'CRITICAL', w:'Bellman-Ford variant with stop limit. Amazon top pick.' },
      { n:1631, t:'Path with Minimum Effort', d:'Medium', i:'HIGH', w:'Dijkstra on grid. Max edge in path minimization.' },
      { n:778, t:'Swim in Rising Water', d:'Hard', i:'HIGH', w:'Binary search + BFS OR Dijkstra. Google hard round.' },
      { n:332, t:'Reconstruct Itinerary', d:'Hard', i:'HIGH', w:'Hierholzer\'s Eulerian path. Airlines/travel routing.' },
      { n:1584, t:'Min Cost to Connect All Points', d:'Medium', i:'HIGH', w:'Prim\'s MST on dense graph. Infrastructure planning.' },
      { n:269, t:'Alien Dictionary', d:'Hard', i:'HIGH', w:'Topo sort from char ordering. Google classic.' },
    ]),
    pb()
  ];
}

// ═══════════════════════════════════════════════════════
// TOPIC 6: ADVANCED DP
// ═══════════════════════════════════════════════════════
function advancedDP() {
  return [
    ...dayBanner(6, 'Advanced Dynamic Programming', 'Interval DP, DP on strings, Bitmask DP, DP on trees'),
    hd2('Interval DP — The Pattern You Need for Hard Problems'),
    box('Interval DP: dp[i][j] = answer for the sub-array/string from index i to j. Fill the table by interval length — start with length 1, then 2, then 3... up to n. Real-world: Matrix chain multiplication (compiler optimization), optimal BST (database query planning).', C.purpleLight, C.purple),
    ...code('Burst Balloons — LC 312 (Classic Interval DP, Google Hard):', `
def max_coins(nums):
    # Add boundary balloons with value 1
    nums = [1] + nums + [1]
    n = len(nums)
    dp = [[0] * n for _ in range(n)]
    
    # dp[i][j] = max coins bursting all balloons between i and j (exclusive)
    # Try each balloon k as the LAST to burst in range (i, j)
    for length in range(2, n):  # Fill by interval length
        for left in range(n - length):
            right = left + length
            for k in range(left + 1, right):
                dp[left][right] = max(
                    dp[left][right],
                    nums[left] * nums[k] * nums[right] + dp[left][k] + dp[k][right]
                )
    return dp[0][n-1]

# Key insight: think about LAST balloon burst, not first
# Time: O(n^3)  Space: O(n^2)
    `),
    ...code('Edit Distance — LC 72 (Classic String DP, all FAANG):', `
def min_distance(word1, word2):
    m, n = len(word1), len(word2)
    # dp[i][j] = min edits to convert word1[:i] to word2[:j]
    dp = [[0] * (n+1) for _ in range(m+1)]
    
    for i in range(m+1): dp[i][0] = i  # Delete all of word1
    for j in range(n+1): dp[0][j] = j  # Insert all of word2
    
    for i in range(1, m+1):
        for j in range(1, n+1):
            if word1[i-1] == word2[j-1]:
                dp[i][j] = dp[i-1][j-1]  # Match — free
            else:
                dp[i][j] = 1 + min(
                    dp[i-1][j],    # Delete from word1
                    dp[i][j-1],    # Insert into word1
                    dp[i-1][j-1]   # Replace
                )
    return dp[m][n]
# Real-world: Autocorrect, spell check, DNA sequence alignment, git diff
    `),
    ...code('Distinct Subsequences — LC 115 (String DP, Meta Hard):', `
def num_distinct(s, t):
    m, n = len(s), len(t)
    dp = [[0] * (n+1) for _ in range(m+1)]
    for i in range(m+1): dp[i][0] = 1  # Empty t: 1 way (delete everything)
    
    for i in range(1, m+1):
        for j in range(1, n+1):
            dp[i][j] = dp[i-1][j]  # Skip s[i] — don't use it
            if s[i-1] == t[j-1]:
                dp[i][j] += dp[i-1][j-1]  # Use s[i] to match t[j]
    return dp[m][n]
    `),
    hd2('Bitmask DP — For Small N with Subset States'),
    box('When n <= 20 and you need to track which elements have been "used", bitmask DP compresses the entire subset into a single integer. Bit k = 1 means element k is used. Real-world: Traveling Salesman Problem, assignment optimization.', C.orangeLight, C.orange),
    ...code('Shortest Path Visiting All Nodes — LC 847 (BFS + Bitmask):', `
from collections import deque

def shortest_path_length(graph):
    n = len(graph)
    full_mask = (1 << n) - 1  # All nodes visited = 111...1
    
    # State: (node, visited_bitmask)
    queue = deque()
    visited = set()
    
    for i in range(n):
        mask = 1 << i
        queue.append((i, mask, 0))  # (node, visited_mask, steps)
        visited.add((i, mask))
    
    while queue:
        node, mask, steps = queue.popleft()
        if mask == full_mask:
            return steps
        for neighbor in graph[node]:
            new_mask = mask | (1 << neighbor)
            if (neighbor, new_mask) not in visited:
                visited.add((neighbor, new_mask))
                queue.append((neighbor, new_mask, steps + 1))
    return -1
    `),
    hd2('LeetCode Problems — Advanced DP'),
    lcTable([
      { n:72, t:'Edit Distance', d:'Hard', i:'CRITICAL', w:'2D string DP. Asked by every FAANG company.' },
      { n:312, t:'Burst Balloons', d:'Hard', i:'HIGH', w:'Interval DP. Google hard round staple.' },
      { n:115, t:'Distinct Subsequences', d:'Hard', i:'HIGH', w:'String DP counting. Meta/Amazon hard.' },
      { n:44, t:'Wildcard Matching', d:'Hard', i:'HIGH', w:'DP with * and ? matching. Regex-lite.' },
      { n:10, t:'Regular Expression Matching', d:'Hard', i:'HIGH', w:'Full regex DP. Google asks this verbatim.' },
      { n:1143, t:'LCS (revisit)', d:'Medium', i:'CRITICAL', w:'Foundation for most string DP problems.' },
      { n:516, t:'Longest Palindromic Subsequence', d:'Medium', i:'HIGH', w:'LCS variant: LPS(s) = LCS(s, reverse(s)).' },
      { n:1312, t:'Min Insertions to Make Palindrome', d:'Hard', i:'MEDIUM', w:'n - LPS(s). Connects back to LC 516.' },
      { n:847, t:'Shortest Path Visiting All Nodes', d:'Hard', i:'HIGH', w:'Bitmask DP/BFS. Graph + DP combo.' },
    ]),
    pb()
  ];
}

// ═══════════════════════════════════════════════════════
// TOPIC 7: MATH & NUMBER THEORY
// ═══════════════════════════════════════════════════════
function mathPatterns() {
  return [
    ...dayBanner(7, 'Math, Number Theory & Patterns', 'Sieve, GCD, Fast power, Combinatorics'),
    hd2('Sieve of Eratosthenes — Find All Primes Up to N'),
    ...code('Sieve — O(n log log n), used in cryptography, hash functions:', `
def sieve(n):
    is_prime = [True] * (n + 1)
    is_prime[0] = is_prime[1] = False
    
    p = 2
    while p * p <= n:
        if is_prime[p]:
            for multiple in range(p*p, n+1, p):
                is_prime[multiple] = False
        p += 1
    
    return [i for i in range(2, n+1) if is_prime[i]]

# Key insight: start marking from p*p (smaller multiples already marked)
# Edge: n=1 -> [], n=2 -> [2]
    `),
    ...code('GCD / LCM — Euclidean Algorithm:', `
import math

def gcd(a, b):
    while b:
        a, b = b, a % b
    return a

# Python 3.9+: math.gcd(a, b)
# LCM: a * b // gcd(a, b)
# Extended Euclidean (for modular inverse):
def extended_gcd(a, b):
    if b == 0:
        return a, 1, 0
    g, x, y = extended_gcd(b, a % b)
    return g, y, x - (a // b) * y
    `),
    ...code('Fast Power (Binary Exponentiation) — O(log n):', `
def fast_pow(base, exp, mod=None):
    result = 1
    while exp > 0:
        if exp % 2 == 1:
            result = result * base if mod is None else result * base % mod
        base = base * base if mod is None else base * base % mod
        exp //= 2
    return result

# Python built-in: pow(base, exp, mod) — already optimized
# Use for: LC 372, Fermat's little theorem, RSA crypto basics
    `),
    hd2('LeetCode Problems — Math'),
    lcTable([
      { n:204, t:'Count Primes', d:'Medium', i:'HIGH', w:'Sieve of Eratosthenes. O(n log log n).' },
      { n:50, t:'Pow(x, n)', d:'Medium', i:'CRITICAL', w:'Binary exponentiation. Handle negative n.' },
      { n:166, t:'Fraction to Recurring Decimal', d:'Medium', i:'HIGH', w:'Long division + HashMap for cycle detection.' },
      { n:172, t:'Factorial Trailing Zeros', d:'Medium', i:'HIGH', w:'Count factors of 5. Not 10.' },
      { n:279, t:'Perfect Squares', d:'Medium', i:'HIGH', w:'BFS or DP. Lagrange\'s four-square theorem.' },
      { n:149, t:'Max Points on a Line', d:'Hard', i:'MEDIUM', w:'Slope as fraction (GCD). Geometry + HashMap.' },
      { n:233, t:'Number of Digit One', d:'Hard', i:'MEDIUM', w:'Math pattern for digit counting.' },
    ]),
    pb()
  ];
}

// ═══════════════════════════════════════════════════════
// TOPIC 8: DESIGN DATA STRUCTURES
// ═══════════════════════════════════════════════════════
function designDS() {
  return [
    ...dayBanner(8, 'Design & Advanced Data Structures', 'Segment Tree, Fenwick Tree, Monotonic Queue'),
    hd2('Segment Tree — Range Queries + Point Updates'),
    box('Segment Tree answers: "What is the sum/min/max of elements from index l to r?" in O(log n). Real-world: Stock price range queries, time-series analytics, game leaderboards with range queries. Fenwick Tree (BIT) is simpler but only handles prefix queries.', C.purpleLight, C.purple),
    ...code('Segment Tree — Range Sum Query:', `
class SegmentTree:
    def __init__(self, nums):
        self.n = len(nums)
        self.tree = [0] * (4 * self.n)
        self._build(nums, 0, 0, self.n - 1)
    
    def _build(self, nums, node, start, end):
        if start == end:
            self.tree[node] = nums[start]
        else:
            mid = (start + end) // 2
            self._build(nums, 2*node+1, start, mid)
            self._build(nums, 2*node+2, mid+1, end)
            self.tree[node] = self.tree[2*node+1] + self.tree[2*node+2]
    
    def update(self, idx, val, node=0, start=0, end=None):
        if end is None: end = self.n - 1
        if start == end:
            self.tree[node] = val
        else:
            mid = (start + end) // 2
            if idx <= mid:
                self.update(idx, val, 2*node+1, start, mid)
            else:
                self.update(idx, val, 2*node+2, mid+1, end)
            self.tree[node] = self.tree[2*node+1] + self.tree[2*node+2]
    
    def query(self, l, r, node=0, start=0, end=None):
        if end is None: end = self.n - 1
        if r < start or end < l: return 0          # Out of range
        if l <= start and end <= r: return self.tree[node]  # Total overlap
        mid = (start + end) // 2
        return (self.query(l, r, 2*node+1, start, mid) +
                self.query(l, r, 2*node+2, mid+1, end))
    `),
    ...code('Fenwick Tree (Binary Indexed Tree) — Simpler for Prefix Sums:', `
class FenwickTree:
    def __init__(self, n):
        self.n = n
        self.tree = [0] * (n + 1)  # 1-indexed!
    
    def update(self, i, delta):  # Add delta to index i (1-indexed)
        while i <= self.n:
            self.tree[i] += delta
            i += i & (-i)  # Move to parent
    
    def prefix_sum(self, i):  # Sum from 1 to i
        total = 0
        while i > 0:
            total += self.tree[i]
            i -= i & (-i)  # Remove lowest set bit
        return total
    
    def range_sum(self, l, r):  # Sum from l to r
        return self.prefix_sum(r) - self.prefix_sum(l - 1)

# Use for: LC 307 (range sum query mutable), LC 315 (count smaller)
# Fenwick vs Segment Tree: Fenwick simpler code, only prefix queries
# Segment Tree: any range query, more flexible
    `),
    hd2('Monotonic Queue — Sliding Window Maximum O(n)'),
    ...code('LC 239 — Sliding Window Maximum:', `
from collections import deque

def max_sliding_window(nums, k):
    dq = deque()  # Stores INDICES. Front = max of current window.
    result = []
    
    for i, num in enumerate(nums):
        # Remove indices outside window
        while dq and dq[0] < i - k + 1:
            dq.popleft()
        
        # Remove smaller elements from back (they can never be max)
        while dq and nums[dq[-1]] < num:
            dq.pop()
        
        dq.append(i)
        
        if i >= k - 1:
            result.append(nums[dq[0]])  # Front is always the window max
    
    return result
# Time: O(n) — each element added/removed at most once
    `),
    hd2('LeetCode Problems — Design & Advanced DS'),
    lcTable([
      { n:307, t:'Range Sum Query Mutable', d:'Medium', i:'CRITICAL', w:'Fenwick/Segment Tree intro. Know both implementations.' },
      { n:315, t:'Count of Smaller Numbers After Self', d:'Hard', i:'HIGH', w:'Fenwick + coordinate compression. Google Hard.' },
      { n:239, t:'Sliding Window Maximum', d:'Hard', i:'CRITICAL', w:'Monotonic deque. O(n). Every hard interview.' },
      { n:295, t:'Find Median from Data Stream', d:'Hard', i:'CRITICAL', w:'Two heaps (max-heap + min-heap). FAANG design staple.' },
      { n:432, t:'All O(1) Data Structure', d:'Hard', i:'HIGH', w:'DoublyLinkedList + HashMap. True O(1) all ops.' },
      { n:460, t:'LFU Cache', d:'Hard', i:'MEDIUM', w:'Least Frequently Used. Advanced LRU variant.' },
    ]),
    pb()
  ];
}

// ═══════════════════════════════════════════════════════
// TOPIC 9: COMPLEXITY ANALYSIS MASTER SHEET
// ═══════════════════════════════════════════════════════
function complexitySheet() {
  return [
    ...dayBanner(9, 'Big-O Complexity Master Reference', 'Time & Space for every DS and Algorithm'),
    hd2('Data Structure Operations'),
    new Table({
      width: { size: 9360, type: WidthType.DXA }, columnWidths: [2000, 1400, 1400, 1400, 1400, 1760],
      rows: [
        new TableRow({ children: [
          cell('Data Structure', 2000, C.primary, true, C.white),
          cell('Access', 1400, C.primary, true, C.white),
          cell('Search', 1400, C.primary, true, C.white),
          cell('Insert', 1400, C.primary, true, C.white),
          cell('Delete', 1400, C.primary, true, C.white),
          cell('Space', 1760, C.primary, true, C.white),
        ]}),
        ...[
          ['Array', 'O(1)', 'O(n)', 'O(n)', 'O(n)', 'O(n)'],
          ['Dynamic Array', 'O(1)', 'O(n)', 'O(1)*', 'O(n)', 'O(n)'],
          ['Linked List', 'O(n)', 'O(n)', 'O(1)', 'O(1)', 'O(n)'],
          ['Stack', 'O(n)', 'O(n)', 'O(1)', 'O(1)', 'O(n)'],
          ['Queue', 'O(n)', 'O(n)', 'O(1)', 'O(1)', 'O(n)'],
          ['Hash Table', 'N/A', 'O(1)*', 'O(1)*', 'O(1)*', 'O(n)'],
          ['BST (balanced)', 'O(log n)', 'O(log n)', 'O(log n)', 'O(log n)', 'O(n)'],
          ['Heap (Min/Max)', 'O(1) top', 'O(n)', 'O(log n)', 'O(log n)', 'O(n)'],
          ['Trie', 'O(m)', 'O(m)', 'O(m)', 'O(m)', 'O(n*m)'],
          ['Segment Tree', 'O(log n)', 'O(log n)', 'O(log n)', 'O(log n)', 'O(n)'],
        ].map(([ds, a, s, i, d, sp], idx) => new TableRow({ children: [
          cell(ds, 2000, idx%2===0?C.grey:C.white, true, C.dark),
          cell(a, 1400, idx%2===0?C.grey:C.white, false, C.purple),
          cell(s, 1400, idx%2===0?C.grey:C.white, false, C.purple),
          cell(i, 1400, idx%2===0?C.grey:C.white, false, C.medium),
          cell(d, 1400, idx%2===0?C.grey:C.white, false, C.critical),
          cell(sp, 1760, idx%2===0?C.grey:C.white, false, C.greyDark),
        ]}))
      ]
    }),
    sp(120),
    hd2('Algorithm Complexities'),
    new Table({
      width: { size: 9360, type: WidthType.DXA }, columnWidths: [2600, 2000, 1600, 3160],
      rows: [
        new TableRow({ children: [cell('Algorithm', 2600, C.primary, true, C.white), cell('Time (Avg)', 2000, C.primary, true, C.white), cell('Space', 1600, C.primary, true, C.white), cell('Notes', 3160, C.primary, true, C.white)] }),
        ...[
          ['Binary Search', 'O(log n)', 'O(1)', 'Sorted array required'],
          ['BFS / DFS', 'O(V + E)', 'O(V)', 'V = vertices, E = edges'],
          ['Dijkstra', 'O((V+E) log V)', 'O(V)', 'Min-heap. No negative edges'],
          ['Bellman-Ford', 'O(V * E)', 'O(V)', 'Handles negative edges'],
          ['Topological Sort', 'O(V + E)', 'O(V)', 'Only for DAGs'],
          ['Union-Find (optimized)', 'O(α(n)) ≈ O(1)', 'O(n)', 'With path compression + rank'],
          ['Merge Sort', 'O(n log n)', 'O(n)', 'Stable, great for linked lists'],
          ['Quick Sort', 'O(n log n)*', 'O(log n)', '* O(n^2) worst case'],
          ['Heap Sort', 'O(n log n)', 'O(1)', 'Not stable, in-place'],
          ['Counting Sort', 'O(n + k)', 'O(k)', 'k = range of input values'],
          ['DP (1D)', 'O(n)', 'O(n) or O(1)', 'O(1) space possible with rolling'],
          ['DP (2D)', 'O(n * m)', 'O(n * m)', 'Or O(m) with row rolling'],
          ['Backtracking', 'O(k^n)', 'O(n)', 'k = choices, n = depth'],
          ['Trie ops', 'O(m)', 'O(m)', 'm = string length'],
          ['Segment Tree build', 'O(n)', 'O(n)', 'Query/update: O(log n)'],
        ].map(([alg, t, sp, notes], idx) => new TableRow({ children: [
          cell(alg, 2600, idx%2===0?C.grey:C.white, true, C.dark),
          cell(t, 2000, idx%2===0?C.grey:C.white, false, C.purple),
          cell(sp, 1600, idx%2===0?C.grey:C.white, false, C.teal),
          cell(notes, 3160, idx%2===0?C.grey:C.white, false, C.black),
        ]}))
      ]
    }),
    sp(120),
    hd2('Complexity Hierarchy — Memorize This'),
    box('O(1) < O(log n) < O(√n) < O(n) < O(n log n) < O(n²) < O(n³) < O(2ⁿ) < O(n!)\n\nFor n = 10^6:  O(1) → instant  |  O(log n) → ~20 ops  |  O(n) → 1M ops (fine)  |  O(n log n) → 20M ops (fine)  |  O(n²) → 10^12 ops (TLE)  |  O(2ⁿ) → impossible', C.light, C.dark),
    sp(120),
    hd2('Interview Follow-Up Questions — Be Ready'),
    new Table({
      width: { size: 9360, type: WidthType.DXA }, columnWidths: [3000, 6360],
      rows: [
        new TableRow({ children: [cell('They ask', 3000, C.primary, true, C.white), cell('Your answer strategy', 6360, C.primary, true, C.white)] }),
        ...[
          ['"Can you do better?"', 'Yes → optimize time at cost of space (or vice versa). Name the new complexity.'],
          ['"What if input is sorted?"', 'Binary search or two pointers. Drops from O(n²) to O(n log n) or O(n).'],
          ['"What if it doesn\'t fit in memory?"', 'External sort (merge sort on disk), streaming algorithm, reservoir sampling.'],
          ['"What if duplicates?"', 'Affects Set/Map behavior, sorted order, counting. Handle explicitly.'],
          ['"Scale to 10^9 elements?"', 'Discuss: distributed processing, MapReduce, approximate algorithms (HyperLogLog).'],
          ['"What is your space complexity?"', 'Count: input + auxiliary. Call stack for recursion counts as O(h) space.'],
        ].map(([q, a], idx) => new TableRow({ children: [
          cell(q, 3000, idx%2===0?C.grey:C.white, true, C.dark),
          cell(a, 6360, idx%2===0?C.grey:C.white, false, C.black),
        ]}))
      ]
    }),
    pb()
  ];
}

// ═══════════════════════════════════════════════════════
// TOPIC 10: SYSTEM DESIGN CONNECTION
// ═══════════════════════════════════════════════════════
function systemDesignBridge() {
  return [
    ...dayBanner(10, 'DSA → System Design Bridge', 'When your algorithm becomes production infrastructure'),
    hd2('This Section Is Your Differentiator'),
    box('At 50 LPA level, interviewers expect you to know not just "how to code the algorithm" but "why this algorithm exists in real systems." This is what separates a 30 LPA hire from a 50 LPA hire. Every DS you have learned maps directly to a production system.', C.tealLight, C.teal),
    sp(80),
    new Table({
      width: { size: 9360, type: WidthType.DXA }, columnWidths: [1800, 2200, 2200, 3160],
      rows: [
        new TableRow({ children: [
          cell('Algorithm/DS', 1800, C.primary, true, C.white),
          cell('Production System', 2200, C.primary, true, C.white),
          cell('Company Example', 2200, C.primary, true, C.white),
          cell('Interview Bridge Statement', 3160, C.primary, true, C.white),
        ]}),
        ...[
          ['HashMap/HashSet', 'Redis Cache, Session Storage', 'YouTube: video ID → metadata', '"I\'d use a hash map here; in production this becomes a distributed cache like Redis."'],
          ['Min-Heap', 'Priority Queue, Task Scheduler', 'AWS SQS: message priority', '"This heap pattern is what Kubernetes uses to schedule pods by CPU priority."'],
          ['Trie', 'Search Autocomplete, URL Routing', 'Google Search, Cloudflare', '"Google\'s autocomplete is essentially a compressed trie over billions of queries."'],
          ['Graph BFS', 'Social Graph, CDN routing', 'LinkedIn degrees, Akamai', '"LinkedIn\'s \"2nd degree connections\" is BFS level 2 on a graph of 900M nodes."'],
          ['Topological Sort', 'Build systems, Microservices', 'Webpack, Kubernetes pods', '"Webpack uses topo sort to determine module load order."'],
          ['Union-Find', 'Network partition detection', 'Facebook: connected users', '"During network splits, Facebook uses UF to detect which data centers can communicate."'],
          ['Dijkstra', 'GPS routing, Network routing', 'Google Maps, BGP protocol', '"Google Maps runs Dijkstra variants on a graph of 100M+ road segments."'],
          ['Segment Tree', 'Time-series DBs, game engines', 'InfluxDB, Unity', '"InfluxDB uses segment trees to answer range sum queries on metrics data."'],
          ['Sliding Window', 'Rate limiters, Stream analytics', 'Stripe rate limit, Flink', '"Stripe\'s rate limiter is a fixed sliding window counter — exactly LC 239."'],
          ['LRU Cache', 'CDN eviction, OS page cache', 'Nginx, Linux kernel', '"The Linux kernel\'s page replacement algorithm is an optimized LRU with linked list + HashMap."'],
          ['DP (Knapsack)', 'Resource allocation, Pricing', 'AWS Spot pricing, airlines', '"Airline dynamic pricing is a multi-dimensional knapsack DP at scale."'],
          ['Backtracking', 'Constraint satisfaction, SAT', 'Google OR-Tools, chess', '"Google\'s vehicle routing optimizer uses backtracking with aggressive pruning."'],
        ].map(([alg, sys, co, bridge], idx) => new TableRow({ children: [
          cell(alg, 1800, idx%2===0?C.grey:C.white, true, C.dark),
          cell(sys, 2200, idx%2===0?C.grey:C.white, false, C.teal),
          cell(co, 2200, idx%2===0?C.grey:C.white, false, C.purple),
          cell(bridge, 3160, idx%2===0?C.grey:C.white, false, C.black, 18),
        ]}))
      ]
    }),
    sp(120),
    hd2('How to Drop System Design Bridges in Interviews'),
    box('After solving the coding problem: "This pattern is essentially how [real system] works. At scale, you\'d want to consider [X]. Should I walk through that?" — This signals senior-level thinking and differentiates you from every other candidate who just solves the problem.', C.yellow, C.black),
    pb()
  ];
}

// ═══════════════════════════════════════════════════════
// TOPIC 11: QUICKSELECT + ADVANCED SORTING
// ═══════════════════════════════════════════════════════
function quickselectAndSorting() {
  return [
    ...dayBanner(11, 'Quickselect & Advanced Sorting', 'O(n) average Kth element, external sort, counting sort'),
    hd2('Quickselect — O(n) Average for Kth Element'),
    box('Quickselect is to arrays what binary search is to sorted arrays. Instead of fully sorting (O(n log n)), it partially partitions to find the Kth element in O(n) average time. Netflix uses this for percentile latency calculations on millions of requests.', C.tealLight, C.teal),
    ...code('Quickselect — LC 215 Kth Largest Element:', `
import random

def find_kth_largest(nums, k):
    k = len(nums) - k  # Convert to kth smallest index
    
    def quickselect(l, r):
        pivot = nums[r]
        p = l  # Partition pointer
        
        for i in range(l, r):
            if nums[i] <= pivot:
                nums[i], nums[p] = nums[p], nums[i]
                p += 1
        
        nums[p], nums[r] = nums[r], nums[p]  # Place pivot
        
        if p > k: return quickselect(l, p - 1)
        if p < k: return quickselect(p + 1, r)
        return nums[p]
    
    random.shuffle(nums)  # Avoid worst case O(n^2) on sorted input
    return quickselect(0, len(nums) - 1)

# Time: O(n) average, O(n^2) worst (rare with shuffle)
# vs Heap: O(n log k) — use heap when k << n, quickselect when k ≈ n/2
    `),
    hd2('Which Sorting Algorithm When'),
    new Table({
      width: { size: 9360, type: WidthType.DXA }, columnWidths: [1800, 1800, 1800, 3960],
      rows: [
        new TableRow({ children: [cell('Algorithm', 1800, C.primary, true, C.white), cell('Time', 1800, C.primary, true, C.white), cell('Space', 1800, C.primary, true, C.white), cell('Use When', 3960, C.primary, true, C.white)] }),
        ...[
          ['Counting Sort', 'O(n + k)', 'O(k)', 'Small integer range. LC 75 Sort Colors, LC 274 H-Index'],
          ['Radix Sort', 'O(d * (n+k))', 'O(n+k)', 'Fixed-width integers. Phone numbers, zip codes'],
          ['Bucket Sort', 'O(n)', 'O(n)', 'Uniform distribution. LC 347 Top K Frequent (bucket)'],
          ['Merge Sort', 'O(n log n)', 'O(n)', 'Stable sort needed. Linked lists (no random access)'],
          ['Quick Sort', 'O(n log n)*', 'O(log n)', 'General purpose in-place. Python timsort is hybrid'],
          ['Heap Sort', 'O(n log n)', 'O(1)', 'In-place + O(n log n) guaranteed. Rare in practice'],
          ['Tim Sort', 'O(n log n)', 'O(n)', 'Python\'s default. Best for real-world (nearly sorted data)'],
        ].map(([a,t,s,u],i) => new TableRow({ children: [
          cell(a, 1800, i%2===0?C.grey:C.white, true, C.dark),
          cell(t, 1800, i%2===0?C.grey:C.white, false, C.purple),
          cell(s, 1800, i%2===0?C.grey:C.white, false, C.teal),
          cell(u, 3960, i%2===0?C.grey:C.white, false, C.black),
        ]}))
      ]
    }),
    sp(80),
    hd2('LeetCode Problems — Sorting & Selection'),
    lcTable([
      { n:215, t:'Kth Largest Element in Array', d:'Medium', i:'CRITICAL', w:'Heap O(n log k) vs Quickselect O(n). Say both.' },
      { n:75, t:'Sort Colors', d:'Medium', i:'CRITICAL', w:'Dutch National Flag. 3-way partition. O(n) O(1).' },
      { n:56, t:'Merge Intervals', d:'Medium', i:'CRITICAL', w:'Sort by start then merge. Calendar/booking systems.' },
      { n:179, t:'Largest Number', d:'Medium', i:'HIGH', w:'Custom comparator sort. Non-obvious trick.' },
      { n:274, t:'H-Index', d:'Medium', i:'HIGH', w:'Counting sort variant. Research/academic metric.' },
      { n:347, t:'Top K Frequent Elements', d:'Medium', i:'CRITICAL', w:'Bucket sort O(n) vs Heap O(n log k). Know both.' },
    ]),
    pb()
  ];
}

// ═══════════════════════════════════════════════════════
// FINAL: FAANG PREP STRATEGY
// ═══════════════════════════════════════════════════════
function faangStrategy() {
  return [
    hd1('FAANG INTERVIEW STRATEGY — THE COMPLETE PICTURE'),
    hd2('What FAANG Actually Tests at 50 LPA Level'),
    new Table({
      width: { size: 9360, type: WidthType.DXA }, columnWidths: [1600, 2400, 2200, 3160],
      rows: [
        new TableRow({ children: [cell('Company', 1600, C.primary, true, C.white), cell('Round Structure', 2400, C.primary, true, C.white), cell('Favorite Topics', 2200, C.primary, true, C.white), cell('What They Really Test', 3160, C.primary, true, C.white)] }),
        ...[
          ['Google', '4 coding + 1 system design', 'Graphs, DP, Math, Bit Manip', 'Speed + correctness + O(n) optimizations'],
          ['Meta', '2 coding + 1 system design + behavioral', 'Arrays, Trees, Backtracking', 'Clean code, communication, real-world analogies'],
          ['Amazon', 'OA + 4 coding + 1 system design', 'DP, Graphs, Trees, Heap', 'Leadership principles woven into technical answers'],
          ['Microsoft', '4-5 coding rounds', 'Arrays, Trees, DP', 'Collaborative approach, ask clarifying questions'],
          ['Apple', '3-4 coding + design', 'Trees, Graphs, OOP design', 'Efficiency + code quality + error handling'],
          ['Flipkart/Meesho', 'OA + 3 coding', 'DP, Graphs, Arrays', 'Scale thinking — millions of users/products'],
          ['Swiggy/Zomato', '2-3 coding + design', 'Graphs, Greedy, DP', 'Real-world product mapping of algorithms'],
        ].map(([co,rs,ft,wt],i) => new TableRow({ children: [
          cell(co, 1600, i%2===0?C.grey:C.white, true, C.dark),
          cell(rs, 2400, i%2===0?C.grey:C.white, false, C.black),
          cell(ft, 2200, i%2===0?C.grey:C.white, false, C.accent),
          cell(wt, 3160, i%2===0?C.grey:C.white, false, C.black, 18),
        ]}))
      ]
    }),
    sp(120),
    hd2('Part 1 + Part 2 Combined — Full Topic Priority Matrix'),
    new Table({
      width: { size: 9360, type: WidthType.DXA }, columnWidths: [2400, 1600, 1600, 3760],
      rows: [
        new TableRow({ children: [cell('Topic', 2400, C.primary, true, C.white), cell('For FAANG', 1600, C.primary, true, C.white), cell('For India 50L', 1600, C.primary, true, C.white), cell('Key LeetCode', 3760, C.primary, true, C.white)] }),
        ...[
          ['Arrays + HashMaps', 'CRITICAL', 'CRITICAL', '1, 49, 238, 347'],
          ['Sliding Window', 'CRITICAL', 'CRITICAL', '3, 76, 424, 239'],
          ['Two Pointers', 'CRITICAL', 'CRITICAL', '15, 42, 11, 125'],
          ['Linked List + LRU', 'CRITICAL', 'HIGH', '206, 146, 141, 23'],
          ['Stack + Monotonic', 'CRITICAL', 'CRITICAL', '20, 739, 84, 155'],
          ['Heap / Priority Queue', 'CRITICAL', 'CRITICAL', '215, 295, 973, 23'],
          ['Binary Search', 'CRITICAL', 'CRITICAL', '704, 33, 875, 4'],
          ['Trees DFS/BFS', 'CRITICAL', 'CRITICAL', '102, 235, 124, 226'],
          ['Backtracking', 'CRITICAL', 'HIGH', '78, 46, 39, 79, 51'],
          ['Graphs (BFS/DFS/Topo)', 'CRITICAL', 'CRITICAL', '200, 207, 210, 417'],
          ['Union-Find', 'HIGH', 'HIGH', '684, 547, 1584'],
          ['Tries', 'HIGH', 'MEDIUM', '208, 211, 212'],
          ['1D Dynamic Programming', 'CRITICAL', 'CRITICAL', '70, 198, 322, 300'],
          ['2D DP / String DP', 'CRITICAL', 'HIGH', '1143, 72, 115, 10'],
          ['Interval DP', 'HIGH', 'MEDIUM', '312, 516, 1312'],
          ['Greedy + Intervals', 'CRITICAL', 'HIGH', '55, 45, 435, 56, 763'],
          ['Dijkstra / Shortest Path', 'HIGH', 'MEDIUM', '743, 787, 1631'],
          ['Bit Manipulation', 'HIGH', 'MEDIUM', '136, 268, 338, 371'],
          ['Segment / Fenwick Tree', 'MEDIUM', 'LOW', '307, 315, 295'],
          ['Math / Number Theory', 'MEDIUM', 'LOW', '204, 50, 172, 279'],
          ['Sorting & Quickselect', 'HIGH', 'HIGH', '75, 215, 179, 347'],
          ['System Design Bridge', 'CRITICAL (verbal)', 'CRITICAL (verbal)', 'No LC — mental model'],
        ].map(([t,f,i,lc],idx) => {
          const fc = f === 'CRITICAL' ? C.critical : f === 'HIGH' ? C.high : C.medium;
          const ic = i === 'CRITICAL' ? C.critical : i === 'HIGH' ? C.high : i === 'MEDIUM' ? C.medium : C.low;
          return new TableRow({ children: [
            cell(t, 2400, idx%2===0?C.grey:C.white, false, C.black),
            cell(f, 1600, idx%2===0?C.grey:C.white, true, fc),
            cell(i, 1600, idx%2===0?C.grey:C.white, true, ic),
            cell(lc, 3760, idx%2===0?C.grey:C.white, false, C.accent),
          ]});
        })
      ]
    }),
    sp(120),
    hd2('The 14-Day Extended Plan (Part 1 + Part 2 Combined)'),
    new Table({
      width: { size: 9360, type: WidthType.DXA }, columnWidths: [1000, 3160, 5200],
      rows: [
        new TableRow({ children: [cell('Day', 1000, C.primary, true, C.white), cell('Topic', 3160, C.primary, true, C.white), cell('Goal', 5200, C.primary, true, C.white)] }),
        ...[
          ['1-7', 'Part 1 (Arrays → DP)', 'Complete Part 1 guide. All CRITICAL problems solved from memory.'],
          ['8', 'Backtracking', 'Subsets, Permutations, Combination Sum, Word Search cold.'],
          ['9', 'Tries + Greedy', 'Build Trie from scratch. Solve LC 208, 211. Interval greedy LC 56, 435.'],
          ['10', 'Bit Manipulation + Advanced Graphs', 'XOR tricks. Dijkstra on LC 743, 787.'],
          ['11', 'Advanced DP', 'Edit Distance, LCS, Burst Balloons. 2D DP fluency.'],
          ['12', 'Math + Sorting + Quickselect', 'Sieve, fast power. Quickselect vs heap tradeoffs.'],
          ['13', 'Design DS + System Design Bridge', 'Segment tree, two-heap median. Practice bridge statements.'],
          ['14', 'Mock interviews + Weak areas', 'Timed 45-min mocks. Drill edge cases. Review complexity sheet.'],
        ].map(([d,t,g],i) => new TableRow({ children: [
          cell(d, 1000, i%2===0?C.grey:C.white, true, C.dark),
          cell(t, 3160, i%2===0?C.grey:C.white, true, C.accent),
          cell(g, 5200, i%2===0?C.grey:C.white, false, C.black),
        ]}))
      ]
    }),
    sp(120),
    box('FINAL TRUTH: The difference between a 30 LPA and a 50 LPA offer is not knowing more algorithms. It is explaining the ones you know with clarity, connecting them to real-world systems, and catching your own edge cases before the interviewer does. Depth beats breadth. Always.', C.primary, C.white),
  ];
}

// ═══════════════════════════════════════════════════════
// BUILD DOCUMENT
// ═══════════════════════════════════════════════════════
const numbering = {
  config: [
    { reference: 'b1', levels: [
      { level: 0, format: LevelFormat.BULLET, text: '\u2022', alignment: AlignmentType.LEFT,
        style: { paragraph: { indent: { left: 720, hanging: 360 } } } },
      { level: 1, format: LevelFormat.BULLET, text: '\u25E6', alignment: AlignmentType.LEFT,
        style: { paragraph: { indent: { left: 1080, hanging: 360 } } } }
    ]},
    { reference: 'n1', levels: [
      { level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT,
        style: { paragraph: { indent: { left: 720, hanging: 360 } } } }
    ]}
  ]
};

const doc = new Document({
  numbering,
  styles: {
    default: { document: { run: { font: 'Arial', size: 22, color: C.black } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { size: 38, bold: true, font: 'Arial', color: C.primary },
        paragraph: { spacing: { before: 400, after: 200 }, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { size: 28, bold: true, font: 'Arial', color: C.accent },
        paragraph: { spacing: { before: 280, after: 140 }, outlineLevel: 1 } },
      { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { size: 24, bold: true, font: 'Arial', color: C.dark },
        paragraph: { spacing: { before: 200, after: 100 }, outlineLevel: 2 } },
    ]
  },
  sections: [{
    properties: {
      page: {
        size: { width: 12240, height: 15840 },
        margin: { top: 1440, right: 1260, bottom: 1260, left: 1260 }
      }
    },
    footers: {
      default: new Footer({
        children: [new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({ text: 'DSA Part 2 — FAANG Complete Guide — Sagar  |  Page ', size: 18, font: 'Arial', color: '888888' }),
            new TextRun({ children: [PageNumber.CURRENT], size: 18, font: 'Arial', color: '888888' }),
            new TextRun({ text: ' of ', size: 18, font: 'Arial', color: '888888' }),
            new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 18, font: 'Arial', color: '888888' }),
          ]
        })]
      })
    },
    children: [
      // Title Page
      sp(1200),
      new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'DSA PART 2', size: 80, bold: true, font: 'Arial', color: C.primary })], spacing: { before: 0, after: 120 } }),
      new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'FAANG COMPLETE GUIDE', size: 44, bold: true, font: 'Arial', color: C.accent })], spacing: { before: 0, after: 200 } }),
      new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'Backtracking · Tries · Greedy · Bit Manipulation', size: 26, font: 'Arial', color: C.dark })], spacing: { before: 0, after: 60 } }),
      new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'Advanced Graphs · Advanced DP · Segment Trees', size: 26, font: 'Arial', color: C.dark })], spacing: { before: 0, after: 60 } }),
      new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'Math · Sorting · Complexity Reference · System Design Bridge', size: 26, font: 'Arial', color: C.dark })], spacing: { before: 0, after: 400 } }),
      box('Personalized for Sagar  ·  Part 2 of 2  ·  Use with Part 1 (7-Day War Plan)  ·  Target: 50 LPA FAANG', C.light, C.dark),
      pb(),

      // Content
      ...backtracking(),
      ...tries(),
      ...greedy(),
      ...bitManipulation(),
      ...advancedGraphs(),
      ...advancedDP(),
      ...mathPatterns(),
      ...designDS(),
      ...complexitySheet(),
      ...systemDesignBridge(),
      ...quickselectAndSorting(),
      ...faangStrategy(),
    ]
  }]
});

Packer.toBuffer(doc).then(buf => {
  fs.writeFileSync('\\wsl$\Ubuntu\home\sagar\DSA_Part2_FAANG_Complete_Sagar.docx', buf);
  console.log('Done');
}).catch(e => { console.error(e); process.exit(1); });
