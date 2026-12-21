import '@testing-library/jest-dom/vitest';
import { createHash } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import { Link, MemoryRouter } from 'react-router-dom';
import { LanguageProvider } from '../../lib/i18n/LanguageProvider';
import { readInputText } from '../../lib/submit/readInputText';
import { clearDraft, useDraftState } from '../../lib/workspace';
const mocks = vi.hoisted(() => ({ submit: vi.fn(), load: vi.fn(), scroll: vi.fn() }));
vi.mock('../../lib/api/jobs', () => ({ createJob: mocks.submit }));
vi.mock('../../lib/examples', () => ({ loadExampleInput: mocks.load }));
vi.mock('../../lib/query/useServiceHealth', () => ({ useServiceHealth: () => ({
  isPending: false, isError: false, data: { coreReady: true, acceptingJobs: true, maxThreadPerJob: 3,
    algorithms: { muscle5: true }, realignment: { enabled: true, available: true, maxSequences: 2000, maxColumns: 30000, maxCells: 1000000 } }
}) }));
import { SubmitJobForm } from './SubmitJobForm';
const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
beforeEach(() => {
  clearDraft('submit'); vi.clearAllMocks(); localStorage.setItem('easymsa.locale', 'en');
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: mocks.scroll });
  mocks.submit.mockRejectedValue(new Error('Submission unavailable'));
  mocks.load.mockReset();
  mocks.load.mockResolvedValue({ file: new File(['>a\nACGT\n>b\nACGA\n'], 'example.fa') });
});
afterEach(() => {
  cleanup(); vi.unstubAllGlobals();
  if (originalScrollIntoView) Object.defineProperty(Element.prototype, 'scrollIntoView', originalScrollIntoView);
  else Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});
const show = () => render(<MemoryRouter><LanguageProvider><SubmitJobForm /></LanguageProvider></MemoryRouter>);
const submitButton = () => screen.getByRole('button', { name: 'Submit Job' });
const advancedToggle = () => screen.getByText('Advanced settings', { selector: 'span' });
const method = () => screen.getByRole('combobox', { name: 'Alignment method' });
const exampleButton = () => screen.getByRole('button', { name: 'Load example & settings' });
const gzipOption = () => screen.getByRole('checkbox', { name: 'Compress to gzip (.gz) before upload' });
const proteinExampleButton = () => screen.getByRole('button', { name: 'Load myoglobin example' });
const myoglobinLoaded = 'Loaded myoglobin from 8 species';
async function validInput() {
  const user = userEvent.setup();
  await user.click(screen.getByLabelText('Job name'));
  await user.type(screen.getByLabelText('FASTA sequences'), '>a\nACGT\n>b\nACGA\n');
  return user;
}
it('starts with gzip off and can cancel compression and retry with the original paste', async () => {
  const terminate = vi.fn();
  const postMessage = vi.fn();
  vi.stubGlobal('Worker', class { terminate = terminate; postMessage = postMessage; });
  show();
  const user = await validInput();
  expect(gzipOption().closest(".work-settings")).not.toBeNull();
  expect(gzipOption()).not.toBeChecked();
  await user.click(gzipOption());
  await user.click(submitButton());
  expect(postMessage).toHaveBeenCalledTimes(1);
  expect(mocks.submit).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: /Compressing 0%/ })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Cancel compression' }));
  expect(terminate).toHaveBeenCalledTimes(1);
  expect(mocks.submit).not.toHaveBeenCalled();
  await user.click(gzipOption());
  await user.click(submitButton());
  await waitFor(() => expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({
    inputMethod: 'paste', pastedSequence: '>a\nACGT\n>b\nACGA\n'
  })));
});
it('keeps the draft when local compression fails and does not upload it', async () => {
  vi.stubGlobal('Worker', class { constructor() { throw new Error('Worker unavailable'); } });
  show();
  const user = await validInput();
  await user.click(gzipOption());
  await user.click(submitButton());
  expect(await screen.findByText(/browser could not compress the input/)).toBeVisible();
  expect(screen.getByLabelText('FASTA sequences')).toHaveValue('>a\nACGT\n>b\nACGA\n');
  expect(submitButton()).toBeEnabled();
  expect(mocks.submit).not.toHaveBeenCalled();
});
it('stops the worker when leaving the form before compression finishes', async () => {
  const terminate = vi.fn();
  vi.stubGlobal('Worker', class { terminate = terminate; postMessage = vi.fn(); });
  const form = show();
  const user = await validInput();
  await user.click(gzipOption());
  await user.click(submitButton());
  await screen.findByRole('button', { name: 'Cancel compression' });
  form.unmount();
  await waitFor(() => expect(terminate).toHaveBeenCalledTimes(1));
  expect(mocks.submit).not.toHaveBeenCalled();
});
it('passes an already compressed upload through even when compression was selected', async () => {
  show();
  const user = userEvent.setup();
  await user.click(gzipOption());
  await user.click(screen.getByRole('tab', { name: 'Upload File' }));
  const file = new File(['compressed input'], 'sample.FA.GZ');
  await user.upload(document.querySelector<HTMLInputElement>('#inputFile')!, file);
  expect(gzipOption()).toBeDisabled();
  expect(gzipOption()).not.toBeChecked();
  await user.click(submitButton());
  await waitFor(() => expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({ file, fileName: 'sample.FA.GZ' })));
});
it("keeps nucleotide and protein inputs separate and sends only protein options", async () => {
  show();
  const user = await validInput();
  const nucleotide = screen.getByRole("tab", { name: "Nucleotide DNA / RNA" });
  const protein = screen.getByRole("tab", { name: "Protein" });
  expect(nucleotide).toHaveAttribute("aria-selected", "true");
  await user.click(protein);
  expect(screen.getByText(/SuperMUSCLE.*has not been peer reviewed/)).toBeVisible();
  expect(screen.queryByText(/MUSCLE5/)).toBeNull();
  expect(screen.getByRole("link", {name: "View source on GitHub"})).toHaveAttribute("href", "https://github.com/pinglu-zhang/SuperMUSCLE");
  const modes = screen.getByLabelText("SuperMUSCLE alignment mode");
  expect(modes).toHaveValue("auto");
  expect(screen.queryByRole("checkbox", { name: "Realign after alignment" })).toBeNull();
  const paste = screen.getByLabelText("FASTA sequences");
  expect(paste).toHaveValue("");
  fireEvent.change(paste, { target: { value: ">x\nmPE\n>y\nQ*" } });
  expect(screen.getByText(/Protein sequence 2.*position 2/)).toBeVisible();
  expect(submitButton()).toBeDisabled();
  const raw = ">x\nmPEBJOUXZ\n>y\nQ-P.E";
  fireEvent.change(paste, { target: { value: raw } });
  await user.selectOptions(modes, "super5");
  await user.click(nucleotide);
  expect(paste).toHaveValue(">a\nACGT\n>b\nACGA\n");
  await user.click(protein);
  expect(paste).toHaveValue(raw);
  await user.click(submitButton());
  await waitFor(() => expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({
    algorithm: "muscle5", algorithmParams: {mode: "super5"}, pastedSequence: raw, realignEnabled: false
  })));
});
it('loads the eight UniProt myoglobins with their sources and submits the original residues with Auto', async () => {
  render(<MemoryRouter initialEntries={['/submit?example=protein-small']}><LanguageProvider><SubmitJobForm /></LanguageProvider></MemoryRouter>);
  await screen.findByText(myoglobinLoaded);
  expect(screen.getByRole('tab', { name: 'Protein' })).toHaveAttribute('aria-selected', 'true');
  const fasta = (screen.getByLabelText('FASTA sequences') as HTMLTextAreaElement).value;
  const records = fasta.trim().split(/^>/m).slice(1).map(record => record.trim().split(/\r?\n/));
  // Sequence versions, lengths and MD5 checksums from UniProtKB/Swiss-Prot release 2026_04.
  expect(records.map(([header, ...lines]) => {
    const residues = lines.join('');
    const fields = header.split(' ');
    return [fields[0], fields[fields.length - 1], residues.length, createHash('md5').update(residues).digest('hex')];
  })).toEqual([
    ['Human|P02144', 'SV=2', 154, 'b840eb6446f9f188023424af40675a36'],
    ['Horse|P68082', 'SV=2', 154, '73d6f90f7d86599c9777f11e7e8d0d75'],
    ['Sperm_whale|P02185', 'SV=2', 154, '5c8d987a67857ceb0d32ddcde087b2e4'],
    ['Chicken|P02197', 'SV=4', 154, '088a6f85d1f44bd857b618bfa499335c'],
    ['Emperor_penguin|P02199', 'SV=2', 153, '6f0affae0ae91070e1383223a58ba5fd'],
    ['Green_sea_turtle|P02202', 'SV=2', 154, '8a743f686616367674f1bd4266071630'],
    ['Zebrafish|Q6VN46', 'SV=3', 147, '83f51e50e3db59deb3d9caf8ab39a2d1'],
    ['Yellowfin_tuna|P02205', 'SV=2', 147, 'a6298744750786d6896863be7e5573c5']
  ]);
  const source = screen.getByRole<HTMLAnchorElement>('link', { name: 'View all 8 sequences in UniProtKB/Swiss-Prot' });
  const sourceUrl = new URL(source.href);
  expect(sourceUrl.origin + sourceUrl.pathname).toBe('https://www.uniprot.org/uniprotkb');
  expect(sourceUrl.searchParams.get('query')).toBe('accession:P02144 OR accession:P68082 OR accession:P02185 OR accession:P02197 OR accession:P02199 OR accession:P02202 OR accession:Q6VN46 OR accession:P02205');
  expect(mocks.submit).not.toHaveBeenCalled();
  await userEvent.setup().click(submitButton());
  await waitFor(() => expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({
    inputMethod: 'paste', pastedSequence: fasta, algorithm: 'muscle5', algorithmParams: { mode: 'auto' }
  })));
});
it('asks before replacing a protein draft, preserves settings and restores the original input on undo', async () => {
  show(); const user = await validInput();
  const paste = screen.getByLabelText('FASTA sequences');
  const dna = (paste as HTMLTextAreaElement).value;
  const original = '>a\nMKEL\n>b\nMKDL';
  await user.click(screen.getByRole('tab', { name: 'Protein' }));
  await user.type(paste, original);
  await user.selectOptions(screen.getByLabelText('SuperMUSCLE alignment mode'), 'super5');
  const name = screen.getByLabelText('Job name');
  await user.clear(name); await user.type(name, 'My proteins');
  await user.click(advancedToggle());
  const threads = screen.getByRole('spinbutton', { name: /Thread/ });
  await user.type(threads, '2');
  await user.click(proteinExampleButton());
  expect(screen.getByText('The example will replace your current input.')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(paste).toHaveValue(original);
  await user.click(proteinExampleButton());
  await user.click(screen.getByRole('button', { name: 'Replace input' }));
  await screen.findByText(myoglobinLoaded);
  expect(name).toHaveValue('My proteins');
  expect(threads).toHaveValue(2);
  expect(screen.getByLabelText('SuperMUSCLE alignment mode')).toHaveValue('super5');
  await user.click(screen.getByRole('tab', { name: 'Nucleotide DNA / RNA' }));
  expect(paste).toHaveValue(dna);
  await user.click(screen.getByRole('tab', { name: 'Protein' }));
  await user.click(screen.getByRole('button', { name: 'Undo example load' }));
  expect(paste).toHaveValue(original);
  expect(mocks.submit).not.toHaveBeenCalled();
});
it('uses the same protein example as an upload and keeps paste and file undo independent', async () => {
  show(); const user = userEvent.setup();
  await user.click(screen.getByRole('tab', { name: 'Protein' }));
  await user.click(proteinExampleButton());
  await screen.findByText(myoglobinLoaded);
  const paste = screen.getByLabelText('FASTA sequences');
  const sample = (paste as HTMLTextAreaElement).value;
  await user.click(screen.getByRole('tab', { name: 'Upload File' }));
  const original = new File(['>a\nMKEF\n>b\nMKF'], 'my-proteins.faa', { type: 'text/plain' });
  await user.upload(document.querySelector<HTMLInputElement>('#inputFile')!, original);
  await user.click(proteinExampleButton());
  await user.click(screen.getByRole('button', { name: 'Replace input' }));
  await screen.findByText('Amino acid check passed.');
  await user.click(submitButton());
  await waitFor(() => expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({
    inputMethod: 'upload', fileName: 'vertebrate-myoglobins.faa', algorithm: 'muscle5', algorithmParams: {mode: 'auto'}
  })));
  expect(await readInputText(mocks.submit.mock.lastCall![0].file)).toBe(sample);
  await user.click(screen.getByRole('button', { name: 'Undo example load' }));
  await screen.findByText('Amino acid check passed.');
  await user.click(submitButton());
  await waitFor(() => expect(mocks.submit.mock.lastCall![0].file).toBe(original));
  await user.click(screen.getByRole('tab', { name: 'Paste FASTA' }));
  expect(paste).toHaveValue(sample);
  await user.click(screen.getByRole('button', { name: 'Undo example load' }));
  expect(paste).toHaveValue('');
});
it('honors repeated example links and a change of input tab while replacement is pending', async () => {
  render(<MemoryRouter initialEntries={['/submit?example=protein-small']}><LanguageProvider>
    <Link to="/submit?example=protein-small">Open protein example</Link><SubmitJobForm />
  </LanguageProvider></MemoryRouter>);
  const user = userEvent.setup();
  await screen.findByText(myoglobinLoaded);
  const paste = screen.getByLabelText('FASTA sequences');
  const draft = '>my_protein\nMKEF';
  fireEvent.change(paste, { target: { value: draft } });
  await user.click(screen.getByRole('link', { name: 'Open protein example' }));
  expect(screen.getByRole('button', { name: 'Replace input' })).toBeVisible();
  await user.click(screen.getByRole('tab', { name: 'Upload File' }));
  expect(screen.queryByRole('button', { name: 'Replace input' })).not.toBeInTheDocument();
  expect(screen.queryByText(myoglobinLoaded)).not.toBeInTheDocument();
  expect(submitButton()).toBeDisabled();
  await user.click(screen.getByRole('tab', { name: 'Paste FASTA' }));
  expect(paste).toHaveValue(draft);
});
it('suggests a name on focus and preserves edited names', async () => {
  show(); const user = userEvent.setup(); const name = screen.getByLabelText('Job name');
  fireEvent.focus(name);
  expect((name as HTMLInputElement).value).toMatch(/^Alignment-\d{8}-\d{6}$/);
  await user.clear(name); await user.type(name, 'my-analysis');
  await user.click(screen.getByLabelText(/Notification email/)); await user.click(name);
  expect(name).toHaveValue('my-analysis');
});
it('names a job the user never named', async () => {
  show(); const user = userEvent.setup();
  await user.type(screen.getByLabelText('FASTA sequences'), '>a\nACGT\n>b\nACGA\n');
  expect(screen.getByLabelText('Job name')).toHaveAccessibleDescription('Left blank, the job is named by its submission time.');
  await user.click(submitButton());
  await waitFor(() => expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({ jobName: expect.stringMatching(/^Alignment-\d{8}-\d{6}$/) })));
});
it('defaults to audit, ignores the old filter draft, and removes the size sentence', async () => {
  function LegacyDraft() { const [, set] = useDraftState('submit:preprocess', 'audit'); useEffect(() => set('filter'), [set]); return null; }
  const legacy = render(<LegacyDraft />); legacy.unmount(); show(); const user = await validInput();
  expect(document.querySelector('.work-parameters')).not.toHaveAttribute('open');
  expect(screen.queryByText('FASTA and compressed files, up to 100 MiB.')).not.toBeInTheDocument();
  await user.click(submitButton());
  await waitFor(() => expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({ preprocessMode: 'audit', algorithm: 'auto', realignEnabled: false })));
});
it('submits thread and preprocessing selections and updates the input hint', async () => {
  show(); const user = await validInput(); await user.click(advancedToggle());
  await user.selectOptions(screen.getByLabelText('Preprocess mode'), 'filter');
  await user.type(screen.getByRole('spinbutton', { name: /Thread/ }), '2');
  expect(screen.getByText('Sequences that fail the filters will be removed.')).toBeVisible();
  await user.click(submitButton());
  await waitFor(() => expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({ preprocessMode: 'filter', algorithmParams: { thread: 2 } })));
});
it('opens advanced settings and focuses an out-of-range thread value', async () => {
  show(); const user = await validInput(); await user.click(advancedToggle());
  const thread = screen.getByRole('spinbutton', { name: /Thread/ }); await user.type(thread, '4');
  await user.click(advancedToggle()); await user.click(submitButton());
  await waitFor(() => expect(thread).toHaveFocus());
  expect(document.querySelector('.work-parameters')).toHaveAttribute('open');
  expect(mocks.scroll).toHaveBeenCalledWith({ block: 'center', behavior: 'instant' });
  expect(mocks.scroll.mock.contexts).toContain(thread);
  expect(mocks.submit).not.toHaveBeenCalled();
});
it('restores defaults and retains new preprocessing selections across remounts', async () => {
  const first = show(); const user = userEvent.setup(); await user.click(advancedToggle());
  await user.selectOptions(screen.getByLabelText('Preprocess mode'), 'filter'); first.unmount(); show();
  expect(document.querySelector('.work-parameters')).not.toHaveAttribute('open');
  await user.click(advancedToggle());
  expect(screen.getByLabelText('Preprocess mode')).toHaveValue('filter');
  await user.type(screen.getByRole('spinbutton', { name: /Thread/ }), '2');
  await user.click(screen.getByRole('button', { name: /Restore|Reset/ }));
  expect(screen.getByLabelText('Preprocess mode')).toHaveValue('audit');
  expect(screen.getByRole('spinbutton', { name: /Thread/ })).toHaveValue(null);
});
it('loads immediately on an untouched empty form, preserves the example name on focus and keeps refinement opt-in', async () => {
  show(); const user = userEvent.setup(); await user.click(exampleButton());
  const name = screen.getByLabelText('Job name'); await waitFor(() => expect(name).toHaveValue('Synthetic DNA example'));
  expect(mocks.load).toHaveBeenCalledTimes(1);
  await user.click(name); expect(name).toHaveValue('Synthetic DNA example');
  expect(screen.getByRole('checkbox', { name: 'Realign after alignment' })).not.toBeChecked();
  expect(screen.getByRole('tab', { name: 'Paste FASTA' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByLabelText('FASTA sequences')).toHaveValue('>a\nACGT\n>b\nACGA\n');
});
it('disables empty input and protects a restored draft from an example URL', async () => {
  const initial = show(); expect(submitButton()).toBeDisabled();
  const user = await validInput();
  const oldName = (screen.getByLabelText('Job name') as HTMLInputElement).value;
  initial.unmount();
  render(<MemoryRouter initialEntries={['/submit?example=alignment-small']}><LanguageProvider><SubmitJobForm /></LanguageProvider></MemoryRouter>);
  expect(screen.getByRole('button', { name: 'Confirm load' })).toBeVisible();
  expect(mocks.load).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Job name')).toHaveValue(oldName);
  expect(screen.getByLabelText('FASTA sequences')).toHaveValue('>a\nACGT\n>b\nACGA\n');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByLabelText('Job name')).toHaveValue(oldName);
});

async function configureCustomSettings(user: ReturnType<typeof userEvent.setup>) {
  const name = screen.getByLabelText('Job name');
  await user.clear(name); await user.type(name, 'Original analysis');
  await user.type(screen.getByLabelText(/Notification email/), 'researcher@example.com');
  await user.selectOptions(method(), 'mafft');
  await user.click(advancedToggle());
  await user.selectOptions(screen.getByLabelText('Preprocess mode'), 'filter');
  await user.type(screen.getByRole('spinbutton', { name: /Thread/ }), '2');
  await user.selectOptions(screen.getByLabelText('MAFFT mode'), 'globalpair');
  await user.type(screen.getByRole('spinbutton', { name: 'Maximum iterations' }), '42');
  await user.click(screen.getByRole('checkbox', { name: /Reorder aligned sequences/ }));
  await user.click(screen.getByRole('checkbox', { name: 'Realign after alignment' }));
  await user.click(screen.getByText('Realignment settings and limits'));
  await user.selectOptions(screen.getByLabelText('Execution order'), '2');
}

function expectCustomSettings() {
  expect(screen.getByLabelText('Job name')).toHaveValue('Original analysis');
  expect(screen.getByLabelText(/Notification email/)).toHaveValue('researcher@example.com');
  expect(method()).toHaveValue('mafft');
  expect(screen.getByLabelText('Preprocess mode')).toHaveValue('filter');
  expect(screen.getByRole('spinbutton', { name: /Thread/ })).toHaveValue(2);
  expect(screen.getByLabelText('MAFFT mode')).toHaveValue('globalpair');
  expect(screen.getByRole('spinbutton', { name: 'Maximum iterations' })).toHaveValue(42);
  expect(screen.getByRole('checkbox', { name: /Reorder aligned sequences/ })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Realign after alignment' })).toBeChecked();
  expect(screen.getByLabelText('Execution order')).toHaveValue('2');
}

it('keeps the original input and settings until example loading is confirmed and preserves email', async () => {
  show(); const user = await validInput(); await configureCustomSettings(user);
  const originalInput = (screen.getByLabelText('FASTA sequences') as HTMLTextAreaElement).value;
  await user.click(exampleButton());
  expect(screen.getByText(/Your email stays unchanged/)).toBeVisible();
  expect(mocks.load).not.toHaveBeenCalled();
  expect(screen.getByLabelText('FASTA sequences')).toHaveValue(originalInput);
  expectCustomSettings();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(mocks.load).not.toHaveBeenCalled();
  expectCustomSettings();

  await user.click(exampleButton());
  await user.click(screen.getByRole('button', { name: 'Confirm load' }));
  await waitFor(() => expect(screen.getByLabelText('Job name')).toHaveValue('Synthetic DNA example'));
  expect(method()).toHaveValue('minipoa');
  expect(screen.getByLabelText('Preprocess mode')).toHaveValue('audit');
  expect(screen.getByRole('spinbutton', { name: /Thread/ })).toHaveValue(null);
  expect(screen.getByRole('checkbox', { name: 'Realign after alignment' })).not.toBeChecked();
  expect(screen.getByLabelText(/Notification email/)).toHaveValue('researcher@example.com');
  expect(screen.getByText(/Applied on load: MiniPOA/)).toBeVisible();
  expect(screen.getByRole('tab', { name: 'Paste FASTA' })).toHaveAttribute('aria-selected', 'true');
  await user.click(submitButton());
  await waitFor(() => expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({
    algorithm: 'minipoa', preprocessMode: 'audit', algorithmParams: undefined,
    realignEnabled: false, realignPattern: 1, email: 'researcher@example.com', inputMethod: 'paste', pastedSequence: '>a\nACGT\n>b\nACGA\n'
  })));
  await waitFor(() => expect(submitButton()).not.toBeDisabled());
  await user.selectOptions(method(), 'mafft');
  expect(screen.getByLabelText('MAFFT mode')).toHaveValue('auto');
  expect(screen.getByRole('spinbutton', { name: 'Maximum iterations' })).toHaveValue(null);
  expect(screen.getByRole('checkbox', { name: /Reorder aligned sequences/ })).not.toBeChecked();
});

it.each(['paste', 'upload'] as const)('undo restores the previous %s input and all task settings', async inputMethod => {
  show(); const user = await validInput(); await configureCustomSettings(user);
  const originalInput = (screen.getByLabelText('FASTA sequences') as HTMLTextAreaElement).value;
  const originalFile = new File(['>one\nACGT\n>two\nACGA\n'], 'original.fa', { type: 'text/plain' });
  if (inputMethod === 'upload') {
    await user.click(screen.getByRole('tab', { name: 'Upload File' }));
    await user.upload(document.querySelector<HTMLInputElement>('#inputFile')!, originalFile);
  }
  await user.click(exampleButton());
  await user.click(screen.getByRole('button', { name: 'Confirm load' }));
  await user.click(await screen.findByRole('button', { name: 'Undo example load' }));
  expectCustomSettings();
  expect(screen.getByLabelText('FASTA sequences')).toHaveValue(originalInput);
  expect(screen.getByRole('tab', { name: inputMethod === 'paste' ? 'Paste FASTA' : 'Upload File' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('Previous input and settings restored.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Undo example load' })).not.toBeInTheDocument();
  await user.click(submitButton());
  await waitFor(() => expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({
    jobName: 'Original analysis', email: 'researcher@example.com', algorithm: 'mafft',
    preprocessMode: 'filter', algorithmParams: { thread: 2, mode: 'globalpair', maxiterate: 42, reorder: true },
    realignEnabled: true, realignPattern: 2, inputMethod,
    ...(inputMethod === 'paste' ? { pastedSequence: originalInput } : { file: originalFile, fileName: 'original.fa' })
  })));
});

it('keeps the active preprocessing and parameter summary visible when advanced settings is closed', async () => {
  show(); const user = await validInput(); await configureCustomSettings(user);
  await user.click(advancedToggle());
  const panel = document.querySelector<HTMLDetailsElement>('.work-parameters')!;
  expect(panel).not.toHaveAttribute('open');
  expect(within(panel.querySelector('summary')!).getByText('Filter flagged sequences · Custom algorithm parameters')).toBeVisible();
  const summary = screen.getByLabelText('Job summary');
  expect(within(summary).getByText('MAFFT')).toBeVisible();
  expect(within(summary).getByText('Filter flagged sequences')).toBeVisible();
  expect(within(summary).getByText('On')).toBeVisible();
  expect(within(summary).getByText('Custom algorithm parameters')).toBeVisible();
});

it('blocks editing and submission until a delayed example has finished loading', async () => {
  let finishLoading!: (value: { file: File }) => void;
  mocks.load.mockReturnValueOnce(new Promise<{ file: File }>(resolve => { finishLoading = resolve; }));
  show(); const user = await validInput(); await configureCustomSettings(user);
  const form = document.querySelector('form')!;
  const submit = submitButton();
  const input = screen.getByLabelText('FASTA sequences');
  const originalInput = (input as HTMLTextAreaElement).value;

  await user.click(exampleButton());
  await user.click(screen.getByRole('button', { name: 'Confirm load' }));
  expect(mocks.load).toHaveBeenCalledTimes(1);
  expect(form).toHaveAttribute('aria-busy', 'true');
  expect(form.querySelector('fieldset')).toBeDisabled();
  expect(input).toBeDisabled();
  expect(screen.getByLabelText('Job name')).toBeDisabled();
  expect(method()).toBeDisabled();
  expect(submit).toBeDisabled();
  expect(input).toHaveValue(originalInput);
  expectCustomSettings();
  await user.click(submit);
  await act(async () => { fireEvent.submit(form); });
  expect(mocks.submit).not.toHaveBeenCalled();

  await act(async () => {
    finishLoading({ file: new File(['>a\nACGT\n>b\nACGA\n'], 'delayed-example.fa') });
  });
  await waitFor(() => expect(submit).not.toBeDisabled());
  expect(form).toHaveAttribute('aria-busy', 'false');
  expect(form.querySelector('fieldset')).not.toBeDisabled();
  expect(input).not.toBeDisabled();
  expect(method()).toHaveValue('minipoa');
  expect(screen.getByLabelText('Job name')).toHaveValue('Synthetic DNA example');
  expect(screen.getByLabelText('Preprocess mode')).toHaveValue('audit');
  expect(screen.getByRole('spinbutton', { name: /Thread/ })).toHaveValue(null);
  expect(screen.getByRole('checkbox', { name: 'Realign after alignment' })).not.toBeChecked();
  expect(screen.getByLabelText(/Notification email/)).toHaveValue('researcher@example.com');
  expect(screen.getByRole('tab', { name: 'Paste FASTA' })).toHaveAttribute('aria-selected', 'true');
  await user.click(submit);
  await waitFor(() => expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({
    algorithm: 'minipoa', preprocessMode: 'audit', algorithmParams: undefined,
    realignEnabled: false, inputMethod: 'paste', pastedSequence: '>a\nACGT\n>b\nACGA\n'
  })));
});

it('restores an empty form without adding a job-name error when example loading is undone', async () => {
  show(); const user = userEvent.setup();
  expect(screen.getByLabelText('Job name')).toHaveValue('');
  await user.click(exampleButton());
  await user.click(await screen.findByRole('button', { name: 'Undo example load' }));
  expect(screen.getByLabelText('Job name')).toHaveValue('');
  expect(screen.getByLabelText('Job name')).toHaveAttribute('aria-invalid', 'false');
  expect(document.querySelector('#jobName-error')).not.toBeInTheDocument();
  expect(screen.getByLabelText('FASTA sequences')).toHaveValue('');
  expect(method()).toHaveValue('auto');
  expect(mocks.submit).not.toHaveBeenCalled();
});

it('preserves the original uploaded file and settings for undo after returning to the form', async () => {
  const first = show(); const user = await validInput(); await configureCustomSettings(user);
  const originalInput = (screen.getByLabelText('FASTA sequences') as HTMLTextAreaElement).value;
  const originalFile = new File(['>one\nACGT\n>two\nACGA\n'], 'original.fa', { type: 'text/plain' });
  await user.click(screen.getByRole('tab', { name: 'Upload File' }));
  await user.upload(document.querySelector<HTMLInputElement>('#inputFile')!, originalFile);
  await user.click(exampleButton());
  await user.click(screen.getByRole('button', { name: 'Confirm load' }));
  await screen.findByRole('button', { name: 'Undo example load' });
  first.unmount(); show();

  expect(screen.getByLabelText('Job name')).toHaveValue('Synthetic DNA example');
  await user.click(screen.getByRole('button', { name: 'Undo example load' }));
  await user.click(advancedToggle());
  await user.click(screen.getByText('Realignment settings and limits'));
  expectCustomSettings();
  expect(screen.getByLabelText('FASTA sequences')).toHaveValue(originalInput);
  expect(screen.getByRole('tab', { name: 'Upload File' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.queryByRole('button', { name: 'Undo example load' })).not.toBeInTheDocument();
  await user.click(submitButton());
  await waitFor(() => expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({
    jobName: 'Original analysis', email: 'researcher@example.com', algorithm: 'mafft',
    preprocessMode: 'filter', algorithmParams: { thread: 2, mode: 'globalpair', maxiterate: 42, reorder: true },
    realignEnabled: true, realignPattern: 2, inputMethod: 'upload', file: originalFile, fileName: 'original.fa'
  })));
});
