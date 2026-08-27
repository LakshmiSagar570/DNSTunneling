const pptxgen = require("pptxgenjs");

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE"; // 13.33 x 7.5

const BLACK = "000000";
const WHITE = "FFFFFF";
const GRAY = "444444";
const RULE = "999999";

const FONT = "Times New Roman";
const W = 13.33;
const H = 7.5;

function slide() {
  const s = pres.addSlide();
  s.background = { color: WHITE };
  return s;
}

function pageNum(s, n) {
  s.addText(String(n), {
    x: W - 0.7, y: H - 0.45, w: 0.5, h: 0.3,
    fontFace: FONT, fontSize: 11, color: GRAY, align: "right",
  });
}

function title(s, text) {
  s.addText(text, {
    x: 0.6, y: 0.4, w: 12.1, h: 0.9,
    fontFace: FONT, fontSize: 28, bold: true, color: BLACK,
  });
  s.addShape("line", { x: 0.6, y: 1.25, w: 12.1, h: 0, line: { color: RULE, width: 1 } });
}

function bullets(s, items, opts) {
  const o = Object.assign({ x: 0.8, y: 1.55, w: 11.7, h: 5.3, fontSize: 18 }, opts || {});
  s.addText(items, { x: o.x, y: o.y, w: o.w, h: o.h, fontFace: FONT, fontSize: o.fontSize, color: BLACK, lineSpacingMultiple: 1.3, valign: "top" });
}

function imagePlaceholder(s, x, y, w, h, label) {
  s.addShape("rect", { x, y, w, h, fill: { color: "FFFFFF" }, line: { color: RULE, width: 1, dashType: "dash" } });
  s.addText(label || "[ Image / Figure ]", {
    x, y, w, h, fontFace: FONT, fontSize: 13, italic: true, color: GRAY, align: "center", valign: "middle",
  });
}

// ================================================================
// SLIDE 1 — TITLE
// ================================================================
{
  const s = slide();
  s.addText("IEEE TENCON 2026", {
    x: 0.8, y: 0.7, w: 11.7, h: 0.5, fontFace: FONT, fontSize: 16, color: GRAY, align: "center",
  });
  s.addText("Hybrid Clustering-Based Internship Recommendation\nSystem for Engineering Education", {
    x: 0.8, y: 2.4, w: 11.7, h: 2.0, fontFace: FONT, fontSize: 32, bold: true, color: BLACK, align: "center", lineSpacing: 40,
  });
  s.addShape("line", { x: 4.665, y: 4.55, w: 4.0, h: 0, line: { color: BLACK, width: 1 } });

  s.addText([
    { text: "Praveen Kumar Rayani", options: { bold: true, breakLine: true } },
    { text: "Dept. of CSE (AI and ML), MITS Deemed to be University, Madanapalle, India", options: { fontSize: 14, breakLine: true } },
    { text: " ", options: { breakLine: true } },
    { text: "Lakshmi Sagar S", options: { bold: true, breakLine: true } },
    { text: "Dept. of CSE (AI and ML), MITS, Madanapalle, India", options: { fontSize: 14 } },
  ], {
    x: 0.8, y: 4.9, w: 11.7, h: 2.0, fontFace: FONT, fontSize: 16, color: BLACK, align: "center", lineSpacingMultiple: 1.2,
  });
  pageNum(s, 1);
}

// ================================================================
// SLIDE 2 — INTRODUCTION / PROBLEM
// ================================================================
{
  const s = slide();
  title(s, "Introduction");
  bullets(s, [
    { text: "Engineering graduates often possess strong theoretical knowledge but limited practical, industry-ready exposure.", options: { bullet: true, breakLine: true, paraSpaceAfter: 14 } },
    { text: "Internship allocation in many institutions still relies on manual, faculty-based recommendation.", options: { bullet: true, breakLine: true, paraSpaceAfter: 14 } },
    { text: "Manual selection can be influenced by subjective judgement, limited interaction, or incomplete knowledge of student competencies.", options: { bullet: true, breakLine: true, paraSpaceAfter: 14 } },
    { text: "As student cohorts grow, manual matching of competencies to internship opportunities becomes increasingly difficult.", options: { bullet: true } },
  ]);
  pageNum(s, 2);
}

// ================================================================
// SLIDE 3 — CONTRIBUTIONS
// ================================================================
{
  const s = slide();
  title(s, "Contributions");
  bullets(s, [
    { text: "Development of a hybrid clustering-based framework for internship recommendation in engineering education.", options: { bullet: true, breakLine: true, paraSpaceAfter: 14 } },
    { text: "A multi-dimensional profiling scheme covering conceptual understanding, logical ability, coding skill, consistency, and improvement trend.", options: { bullet: true, breakLine: true, paraSpaceAfter: 14 } },
    { text: "A hybrid clustering scheme combining K-Means clustering and Gaussian Mixture Models.", options: { bullet: true, breakLine: true, paraSpaceAfter: 14 } },
    { text: "Introduction of an Internship Suitability Score (ISS) for ranking students and mapping them to internship categories.", options: { bullet: true, breakLine: true, paraSpaceAfter: 14 } },
    { text: "Experimental validation of the proposed framework through multiple clustering measures.", options: { bullet: true } },
  ]);
  pageNum(s, 3);
}

// ================================================================
// SLIDE 4 — RELATED WORK
// ================================================================
{
  const s = slide();
  title(s, "Related Work");
  bullets(s, [
    { text: "Singh et al. [8] — K-Means clustering on holistic student performance, including co-curricular activities and internships.", options: { bullet: true, breakLine: true, paraSpaceAfter: 12 } },
    { text: "Ktona et al. [11] — Decision trees combined with K-Means to align students with postgraduate programs.", options: { bullet: true, breakLine: true, paraSpaceAfter: 12 } },
    { text: "Almasri et al. [13] — Explainable AI using K-Means and tree-based classifiers to predict student performance.", options: { bullet: true, breakLine: true, paraSpaceAfter: 12 } },
    { text: "Anand et al. [14] — Recursive clustering combined with linear regression for programming course assessment.", options: { bullet: true, breakLine: true, paraSpaceAfter: 12 } },
    { text: "Gap: existing systems largely cluster or predict performance in isolation — few connect a hybrid clustering approach directly to a scored internship recommendation.", options: { italic: true } },
  ]);
  pageNum(s, 4);
}

// ================================================================
// SLIDE 5 — SYSTEM ARCHITECTURE
// ================================================================
{
  const s = slide();
  title(s, "System Architecture");
  imagePlaceholder(s, 0.8, 1.7, 11.7, 3.1, "[ Fig. 1 — Data flow diagram: Students \u2192 Data Acquisition \u2192 Data Preprocessing \u2192 Hybrid Clustering \u2192 Internship Suitability Scoring \u2192 Performance Evaluation ]");
  bullets(s, [
    { text: "Student performance data collected via the NEOPAT platform (MCQ, pseudocode, coding, test-case scores).", options: { bullet: true, breakLine: true, paraSpaceAfter: 10 } },
    { text: "Data normalized (StandardScaler) and reduced in dimensionality (PCA) prior to clustering.", options: { bullet: true, breakLine: true, paraSpaceAfter: 10 } },
    { text: "Hybrid clustering (K-Means + GMM) groups students by competency; Internship Suitability Score ranks and recommends.", options: { bullet: true } },
  ], { y: 5.0, h: 2.1, fontSize: 15 });
  pageNum(s, 5);
}

// ================================================================
// SLIDE 6 — DATA & FEATURE ENGINEERING
// ================================================================
{
  const s = slide();
  title(s, "Data and Feature Engineering");
  s.addText("Nine competency features were derived from the assessment scores:", {
    x: 0.8, y: 1.5, w: 11.7, h: 0.5, fontFace: FONT, fontSize: 17, color: BLACK,
  });

  const feats = [
    "Overall Average", "MCQ Average", "Pseudocode Average", "Coding Average", "Consistency",
    "Improvement Trend", "Peak Score", "Weak Count", "Coding Ratio",
  ];
  const colW = 3.85, startX = 0.8, startY = 2.2, rowH = 0.55;
  feats.forEach((f, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    s.addText("\u2022  " + f, {
      x: startX + col * colW, y: startY + row * rowH, w: colW - 0.1, h: rowH,
      fontFace: FONT, fontSize: 15, color: BLACK, valign: "middle",
    });
  });

  s.addText("Standardization:  z = (x \u2212 \u03bc) / \u03c3          PCA Projection:  Y = X W", {
    x: 0.8, y: 4.3, w: 11.7, h: 0.5, fontFace: FONT, fontSize: 16, italic: true, color: BLACK,
  });
  s.addText("Principal components retained approximately 76.09% of the total variance.", {
    x: 0.8, y: 4.9, w: 11.7, h: 0.5, fontFace: FONT, fontSize: 15, color: GRAY,
  });
  pageNum(s, 6);
}

// ================================================================
// SLIDE 7 — HYBRID CLUSTERING METHOD
// ================================================================
{
  const s = slide();
  title(s, "Hybrid Clustering: K-Means and GMM");
  bullets(s, [
    { text: "Stage 1 \u2014 K-Means performs preliminary hard clustering, minimizing intra-cluster variation:", options: { bullet: true, breakLine: true, paraSpaceAfter: 6 } },
  ], { y: 1.55, h: 0.7, fontSize: 17 });
  s.addText("J = \u03a3\u1d62\u208c\u2081\u1d4f \u03a3\u2c7c\u2208\u1d04\u1d62 \u2016x\u2c7c \u2212 \u03bc\u1d62\u2016\u00b2", {
    x: 1.3, y: 2.2, w: 10, h: 0.55, fontFace: FONT, fontSize: 20, italic: true, color: BLACK,
  });

  bullets(s, [
    { text: "Stage 2 \u2014 Gaussian Mixture Model refines the clusters with soft, probabilistic membership:", options: { bullet: true, breakLine: true, paraSpaceAfter: 6 } },
  ], { y: 3.05, h: 0.7, fontSize: 17 });
  s.addText("p(x) = \u03a3\u2096\u208c\u2081\u1d4f \u03c0\u2096 \ud835\udca9(x | \u03bc\u2096, \u03a3\u2096)", {
    x: 1.3, y: 3.7, w: 10, h: 0.55, fontFace: FONT, fontSize: 20, italic: true, color: BLACK,
  });

  bullets(s, [
    { text: "K = 3 was selected, corresponding to Merit, Average, and Weak performance tiers.", options: { bullet: true, breakLine: true, paraSpaceAfter: 10 } },
    { text: "GMM uses covariance_type = 'diag', with means initialized from the K-Means centroids.", options: { bullet: true } },
  ], { y: 4.55, h: 1.5, fontSize: 16 });
  pageNum(s, 7);
}

// ================================================================
// SLIDE 8 — INTERNSHIP SUITABILITY SCORE
// ================================================================
{
  const s = slide();
  title(s, "Internship Suitability Score (ISS)");
  s.addText("The ISS ranks candidates within each cluster using weighted competency features:", {
    x: 0.8, y: 1.6, w: 11.7, h: 0.6, fontFace: FONT, fontSize: 17, color: BLACK,
  });
  s.addText("ISS\u1d62 = w\u2081C\u1d62 + w\u2082L\u1d62 + w\u2083P\u1d62 + w\u2084T\u1d62 + w\u2085I\u1d62", {
    x: 1.3, y: 2.35, w: 10, h: 0.6, fontFace: FONT, fontSize: 22, italic: true, color: BLACK,
  });
  bullets(s, [
    { text: "C, L, P, T, I  =  coding skills, reasoning ability, concept learning, test-case consistency, improvement trend.", options: { bullet: true, breakLine: true, paraSpaceAfter: 12 } },
    { text: "Weights: w\u2081 = 0.30, w\u2082 = 0.25, w\u2083 = 0.20, w\u2084 = 0.15, w\u2085 = 0.10 \u2014 applied uniformly to all students.", options: { bullet: true, breakLine: true, paraSpaceAfter: 12 } },
    { text: "Students are recommended for internship types such as research, multinational company, startup, or institutional projects based on the computed score.", options: { bullet: true } },
  ], { y: 3.3, h: 2.5, fontSize: 16 });
  pageNum(s, 8);
}

// ================================================================
// SLIDE 9 — EXPERIMENTAL SETUP
// ================================================================
{
  const s = slide();
  title(s, "Experimental Setup");
  bullets(s, [
    { text: "Data collected from 71 engineering students via the NEOPAT platform.", options: { bullet: true, breakLine: true, paraSpaceAfter: 14 } },
    { text: "Two students were removed during preprocessing (incomplete assessment attempts) \u2014 69 students remained for analysis.", options: { bullet: true, breakLine: true, paraSpaceAfter: 14 } },
    { text: "16 assessment scores across MCQ, pseudocode, coding, and test-case categories, over 4 assessment cycles.", options: { bullet: true, breakLine: true, paraSpaceAfter: 14 } },
    { text: "Nine features engineered; PCA retained approximately 76.09% of the total variance.", options: { bullet: true } },
  ]);
  pageNum(s, 9);
}

// ================================================================
// SLIDE 10 — CLUSTER OPTIMIZATION (K selection)
// ================================================================
{
  const s = slide();
  title(s, "Cluster Optimization");
  imagePlaceholder(s, 0.8, 1.6, 6.9, 4.3, "[ Fig. 2 \u2014 Elbow Method and Silhouette Score ]");

  bullets(s, [
    { text: "Elbow method indicated an inflection point at K = 4.", options: { bullet: true, breakLine: true, paraSpaceAfter: 12 } },
    { text: "Highest silhouette score (0.4193) was obtained at K = 2; K = 3 gave 0.3598.", options: { bullet: true, breakLine: true, paraSpaceAfter: 12 } },
    { text: "The difference between K = 3 and K = 4 silhouette scores was only 0.0106.", options: { bullet: true, breakLine: true, paraSpaceAfter: 12 } },
    { text: "K = 3 was selected as it provides a more meaningful and interpretable classification (Merit / Average / Weak), better suited to internship recommendation.", options: { bullet: true } },
  ], { x: 8.0, y: 1.6, w: 4.5, h: 4.5, fontSize: 14 });
  pageNum(s, 10);
}

// ================================================================
// SLIDE 11 — CLUSTERING RESULTS
// ================================================================
{
  const s = slide();
  title(s, "Hybrid Clustering Results");
  imagePlaceholder(s, 0.8, 1.6, 6.9, 4.6, "[ Fig. 3 \u2014 Experimental results of Hybrid Cluster framework (PCA scatter plot) ]");

  bullets(s, [
    { text: "Cluster distribution: Merit = 26, Average = 22, Weak = 21 students.", options: { bullet: true, breakLine: true, paraSpaceAfter: 14 } },
    { text: "Silhouette Score: 0.3598", options: { bullet: true, breakLine: true, paraSpaceAfter: 8 } },
    { text: "Davies-Bouldin Index: 0.9242", options: { bullet: true, breakLine: true, paraSpaceAfter: 8 } },
    { text: "Calinski-Harabasz Index: 64.34", options: { bullet: true, breakLine: true, paraSpaceAfter: 14 } },
    { text: "Students were visually well separated according to their competency profiles.", options: { bullet: true } },
  ], { x: 8.0, y: 1.6, w: 4.5, h: 4.6, fontSize: 15 });
  pageNum(s, 11);
}

// ================================================================
// SLIDE 12 — TABLE I
// ================================================================
{
  const s = slide();
  title(s, "Internship Suitability \u2014 Table I");

  const header = ["SID", "Cluster", "Perf.", "SS", "Conf. (%)", "Recommendation"];
  const rows = [
    ["5", "0", "Merit", "89.64", "100.00", "Tier-1 MNC / Research Internship"],
    ["3", "0", "Merit", "89.25", "100.00", "Tier-1 MNC / Research Internship"],
    ["4", "0", "Merit", "83.40", "99.99", "Tier-1 MNC / Research Internship"],
    ["2", "0", "Merit", "82.67", "100.00", "Tier-1 MNC / Research Internship"],
    ["6", "0", "Merit", "80.58", "100.00", "Tier-1 MNC / Research Internship"],
  ];

  const tableRows = [];
  tableRows.push(header.map((h) => ({
    text: h, options: { bold: true, color: BLACK, fill: { color: WHITE }, fontFace: FONT, fontSize: 14, align: "center", valign: "middle" },
  })));
  rows.forEach((r) => {
    tableRows.push(r.map((cell, ci) => ({
      text: cell,
      options: { color: BLACK, fill: { color: WHITE }, fontFace: FONT, fontSize: 13, align: ci === 5 ? "left" : "center", valign: "middle" },
    })));
  });

  s.addTable(tableRows, {
    x: 0.8, y: 1.7, w: 11.7,
    colW: [0.9, 1.1, 1.2, 1.1, 1.3, 6.1],
    rowH: 0.55,
    border: { type: "solid", color: BLACK, pt: 0.75 },
    autoPage: false,
  });

  s.addText("Note: SID = Student ID, Perf. = Performance Tier, SS = Suitability Score.", {
    x: 0.8, y: 5.15, w: 11.7, h: 0.4, fontFace: FONT, fontSize: 13, italic: true, color: GRAY,
  });
  s.addText("The system assigned 26 students to Tier-1, 22 to Tier-2, and 21 to Tier-3 internships.", {
    x: 0.8, y: 5.7, w: 11.7, h: 0.4, fontFace: FONT, fontSize: 15, color: BLACK,
  });
  pageNum(s, 12);
}

// ================================================================
// SLIDE 13 — EXPLAINABILITY
// ================================================================
{
  const s = slide();
  title(s, "Explainability Analysis");
  s.addText("A Random Forest classifier was used to examine feature influence on the recommendation outcome.", {
    x: 0.8, y: 1.55, w: 11.7, h: 0.5, fontFace: FONT, fontSize: 17, color: BLACK,
  });
  imagePlaceholder(s, 0.8, 2.2, 6.9, 3.9, "[ Feature importance chart \u2014 Random Forest ]");

  bullets(s, [
    { text: "Overall average, MCQ average, and coding average were the most influential features.", options: { bullet: true, breakLine: true, paraSpaceAfter: 14 } },
    { text: "These represent overall performance, conceptual understanding, and coding proficiency respectively.", options: { bullet: true } },
  ], { x: 8.0, y: 2.2, w: 4.5, h: 2.5, fontSize: 15 });
  pageNum(s, 13);
}

// ================================================================
// SLIDE 14 — PRACTICAL VALIDATION
// ================================================================
{
  const s = slide();
  title(s, "Practical Validation");
  bullets(s, [
    { text: "Faculty labels were derived from a percentile-based rule on the overall average score (top/bottom 33%).", options: { bullet: true, breakLine: true, paraSpaceAfter: 16 } },
    { text: "These labels were compared against the model's cluster assignments (Merit / Average / Weak).", options: { bullet: true, breakLine: true, paraSpaceAfter: 16 } },
  ], { y: 1.6, h: 2.0, fontSize: 18 });

  s.addText("Faculty Agreement Rate:   76.81%", {
    x: 0.8, y: 3.5, w: 11.7, h: 0.6, fontFace: FONT, fontSize: 24, bold: true, color: BLACK,
  });

  bullets(s, [
    { text: "This indicates a substantial level of consistency between the AI-based recommendations and faculty evaluations, supporting the feasibility of the proposed system.", options: {} },
  ], { y: 4.4, h: 1.4, fontSize: 17 });
  pageNum(s, 14);
}

// ================================================================
// SLIDE 15 — CONCLUSION
// ================================================================
{
  const s = slide();
  title(s, "Conclusion");
  bullets(s, [
    { text: "A hybrid clustering-based internship recommendation system was proposed, combining K-Means and Gaussian Mixture Models.", options: { bullet: true, breakLine: true, paraSpaceAfter: 12 } },
    { text: "The system classified students into three performance groups and computed an Internship Suitability Score for recommendation.", options: { bullet: true, breakLine: true, paraSpaceAfter: 12 } },
    { text: "The proposed system achieved a faculty agreement rate of 76.81%, demonstrating a fair and systematic distribution of internships.", options: { bullet: true, breakLine: true, paraSpaceAfter: 12 } },
    { text: "The approach reduces the subjectivity typically associated with conventional faculty-based recommendations.", options: { bullet: true } },
  ]);
  pageNum(s, 15);
}

// ================================================================
// SLIDE 16 — FUTURE WORK
// ================================================================
{
  const s = slide();
  title(s, "Future Work");
  bullets(s, [
    { text: "Use of multi-institutional, large-scale datasets.", options: { bullet: true, breakLine: true, paraSpaceAfter: 14 } },
    { text: "Analysis of competencies within specific subjects.", options: { bullet: true, breakLine: true, paraSpaceAfter: 14 } },
    { text: "Implementation of explainable artificial intelligence techniques for greater transparency in recommendations.", options: { bullet: true } },
  ]);
  pageNum(s, 16);
}

// ================================================================
// SLIDE 17 — THANK YOU
// ================================================================
{
  const s = slide();
  s.addText("Thank You", {
    x: 0.8, y: 2.8, w: 11.7, h: 1.0, fontFace: FONT, fontSize: 36, bold: true, color: BLACK, align: "center",
  });
  s.addText("Questions & Discussion", {
    x: 0.8, y: 3.7, w: 11.7, h: 0.5, fontFace: FONT, fontSize: 18, color: GRAY, align: "center",
  });
  s.addText([
    { text: "Praveen Kumar Rayani   \u2014   rayanipraveenkumar@gmail.com", options: { breakLine: true } },
    { text: "Lakshmi Sagar S   \u2014   lakshmisagar918@gmail.com", options: {} },
  ], {
    x: 0.8, y: 4.6, w: 11.7, h: 1.0, fontFace: FONT, fontSize: 14, color: BLACK, align: "center", lineSpacingMultiple: 1.4,
  });
  pageNum(s, 17);
}

pres.writeFile({ fileName: "TENCON_2026_Presentation_Formal.pptx" }).then(() => {
  console.log("Deck written.");
});
