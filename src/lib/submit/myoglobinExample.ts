import fasta from "./vertebrate-myoglobins.faa?raw";

// Each FASTA header starts with Common_name|UniProt_accession.
const accessions = Array.from(fasta.matchAll(/^>[^|\s]+\|(\w+) /gm), match => `accession:${match[1]}`);
export const myoglobinSourceUrl = `https://www.uniprot.org/uniprotkb?query=${encodeURIComponent(accessions.join(" OR "))}`;

export function myoglobinExampleFile() {
  return new File([fasta], "vertebrate-myoglobins.faa", { type: "text/plain" });
}
