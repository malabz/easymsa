export const proteinText = {
  zh: {
    type: "序列类型", nucleotide: "核酸 DNA / RNA", protein: "蛋白质",
    sample: "载入肌红蛋白示例", sampleLoaded: "已载入 8 个物种的肌红蛋白",
    sampleDescription: "肌红蛋白帮助肌肉储存氧气。这 8 条序列各含 147–154 个氨基酸。人肌红蛋白第 94 位的组氨酸（H）与血红素中的铁结合。比对后，看看它和斑马鱼序列的第 89 位是否在同一列。",
    sampleSource: "在 UniProtKB/Swiss-Prot 查看这 8 条序列",
    version: "此处使用 MUSCLE5 的加速版本，该版本尚未经过同行评审。", project: "查看项目源码",
    mode: "MUSCLE5 比对模式", auto: "自动选择", align: "align · 小规模", super5: "super5 · 大规模",
    rule: "默认使用 align。超过 500 条序列时切换为 super5。101–500 条时，只有条数乘以总残基数超过 5,000 万才切换。100 条及以下始终使用 align。",
    alignHelp: "使用 align 进行全体序列的比对，适合较小的数据集。", superHelp: "使用 super5 先聚类再比对，适合序列较多的数据集。",
    alphabet: "每条蛋白质用一个 FASTA 标题，至少含一个氨基酸。接受大小写字母 A–Z，包括 B、J、O、U、X、Z。已有缺口（- 或 .）会在新比对中重新排列。请先去掉终止符（*）。",
    checking: "正在检查氨基酸字符…", valid: "氨基酸字符检查通过。", serverCheck: "服务器将在解压后检查完整的蛋白质 FASTA。",
    composition: "氨基酸组成", residue: "氨基酸", dominantResidue: "主要氨基酸", ambiguousConsensus: "简并氨基酸共识",
    touchHint: "轻点氨基酸查看详情；开启范围选择后可拖动选区。",
    ambiguity: "简并氨基酸", ambiguityFraction: "简并氨基酸比例", ambiguityFilter: "简并氨基酸不超过（%）", ambiguityRule: "标记简并氨基酸超过（%）", consensusTie: "多种氨基酸并列最多",
    motif: "氨基酸片段", motifHint: "例如 HG 或 LFT", motifError: "片段中有不支持的氨基酸字符：{characters}",
    referenceHint: "选择一条对照序列，查看其他序列在哪些位置发生了氨基酸替换、插入或缺失。", highlight: "突出与对照不同的氨基酸",
    noSelection: "点击氨基酸查看该列组成。按住 Shift 点击可选择区间，方向键可移动选区。",
    informativeCoverage: "可确定的氨基酸比例", entropy: "氨基酸多样性（0–1）", averageEntropy: "平均氨基酸多样性（0–1）",
    entropyFilter: "氨基酸多样性不超过（0–1）", variant: "差异氨基酸",
    colors: "氨基酸按残基类别着色", acidic: "酸性", basic: "碱性", polar: "极性", hydrophobic: "疏水", special: "G / P", other: "其他"
  },
  en: {
    type: "Sequence type", nucleotide: "Nucleotide DNA / RNA", protein: "Protein",
    sample: "Load myoglobin example", sampleLoaded: "Loaded myoglobin from 8 species",
    sampleDescription: "Myoglobin helps muscles store oxygen. These sequences range from 147 to 154 amino acids. In human myoglobin, histidine (H) at position 94 binds the iron in heme. After alignment, see whether it lines up with residue 89 in zebrafish.",
    sampleSource: "View all 8 sequences in UniProtKB/Swiss-Prot",
    version: "Protein alignment uses an accelerated version of MUSCLE5. This version has not been peer reviewed.", project: "View source on GitHub",
    mode: "MUSCLE5 alignment mode", auto: "Automatic", align: "align · small datasets", super5: "super5 · large datasets",
    rule: "Starts with align. Above 500 sequences it uses super5. For 101–500 sequences it switches only when the sequence count times the total residue count exceeds 50 million. Up to 100 sequences it always uses align.",
    alignHelp: "Use align for all-pairs alignment on smaller datasets.", superHelp: "Use super5 to cluster sequences before alignment on larger datasets.",
    alphabet: "Each FASTA record needs a header and at least one amino acid. Upper- and lowercase letters A–Z are accepted, including B, J, O, U, X and Z. Existing gaps (- or .) are realigned. Remove stop markers (*) before submission.",
    checking: "Checking amino acid letters…", valid: "Amino acid check passed.", serverCheck: "The server checks the complete protein FASTA after extraction.",
    composition: "Amino acid composition", residue: "Amino acid", dominantResidue: "Dominant residue", ambiguousConsensus: "Ambiguity-code consensus",
    touchHint: "Tap a residue for details. Turn on region selection to drag a selection.",
    ambiguity: "Ambiguous residues", ambiguityFraction: "Ambiguous residue fraction", ambiguityFilter: "Ambiguous residues at most (%)", ambiguityRule: "Flag ambiguous residues above (%)", consensusTie: "Several residues share the highest count",
    motif: "Peptide motif", motifHint: "e.g. HG or LFT", motifError: "Unsupported amino acid characters: {characters}",
    referenceHint: "Choose a reference to see amino acid substitutions, insertions and deletions in the other sequences.", highlight: "Highlight different amino acids",
    noSelection: "Click a residue to inspect the column. Shift-click to select a range and use the arrow keys to move the selection.",
    informativeCoverage: "Unambiguous amino acid fraction", entropy: "Amino acid diversity (0–1)", averageEntropy: "Mean amino acid diversity (0–1)",
    entropyFilter: "Amino acid diversity at most (0–1)", variant: "Variant residue",
    colors: "Amino acids colored by residue class", acidic: "Acidic", basic: "Basic", polar: "Polar", hydrophobic: "Hydrophobic", special: "G / P", other: "Other"
  }
} as const;

export const muscleProject = "https://github.com/pinglu-zhang/SuperMUSCLE";
