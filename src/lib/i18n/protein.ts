export const proteinText = {
  zh: {
    type: "序列类型", nucleotide: "核酸 DNA / RNA", protein: "蛋白质",
    sample: "载入蛋白质示例", sampleLoaded: "已载入 4 条合成蛋白质序列",
    sampleDescription: "每条含 21–23 个氨基酸。与第一条相比，另外三条分别有一处替换、缺失和插入。",
    version: "此处使用 MUSCLE5 的加速版本，该版本尚未经过同行评审。", project: "查看项目源码",
    mode: "MUSCLE5 比对模式", auto: "自动选择", align: "align · 小规模", super5: "super5 · 大规模",
    rule: "默认使用 align。超过 500 条序列时切换为 super5。101–500 条时，只有条数乘以总残基数超过 5,000 万才切换。100 条及以下始终使用 align。",
    alignHelp: "使用 align 进行全体序列的比对，适合较小的数据集。", superHelp: "使用 super5 先聚类再比对，适合序列较多的数据集。",
    alphabet: "每条蛋白质用一个 FASTA 标题，至少含一个氨基酸。接受大小写字母 A–Z，包括 B、J、O、U、X、Z。已有缺口（- 或 .）会在新比对中重新排列。请先去掉终止符（*）。",
    checking: "正在检查氨基酸字符…", valid: "氨基酸字符检查通过。", serverCheck: "服务器将在解压后检查完整的蛋白质 FASTA。",
    colors: "氨基酸按残基类别着色", acidic: "酸性", basic: "碱性", polar: "极性", hydrophobic: "疏水", special: "G / P", other: "其他"
  },
  en: {
    type: "Sequence type", nucleotide: "Nucleotide DNA / RNA", protein: "Protein",
    sample: "Load protein example", sampleLoaded: "Loaded 4 synthetic protein sequences",
    sampleDescription: "Each sequence is 21–23 amino acids long. Compared with the first sequence, the others have one substitution, deletion, or insertion, respectively.",
    version: "Protein alignment uses an accelerated version of MUSCLE5. This version has not been peer reviewed.", project: "View source on GitHub",
    mode: "MUSCLE5 alignment mode", auto: "Automatic", align: "align · small datasets", super5: "super5 · large datasets",
    rule: "Starts with align. Above 500 sequences it uses super5. For 101–500 sequences it switches only when the sequence count times the total residue count exceeds 50 million. Up to 100 sequences it always uses align.",
    alignHelp: "Use align for all-pairs alignment on smaller datasets.", superHelp: "Use super5 to cluster sequences before alignment on larger datasets.",
    alphabet: "Each FASTA record needs a header and at least one amino acid. Upper- and lowercase letters A–Z are accepted, including B, J, O, U, X and Z. Existing gaps (- or .) are realigned. Remove stop markers (*) before submission.",
    checking: "Checking amino acid letters…", valid: "Amino acid check passed.", serverCheck: "The server checks the complete protein FASTA after extraction.",
    colors: "Amino acids colored by residue class", acidic: "Acidic", basic: "Basic", polar: "Polar", hydrophobic: "Hydrophobic", special: "G / P", other: "Other"
  }
} as const;

export const muscleProject = "https://github.com/pinglu-zhang/MUSCLE5";
