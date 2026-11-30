import { HELP_LINKS } from "../lib/docs/links";
import { FilePlus2, FileText, Loader2, Upload, UploadCloud } from "lucide-react";
import { type ChangeEvent, type DragEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "../components/common/Button";
import { PageContainer } from "../components/layout/PageContainer";
import { focusMainContent } from "../components/layout/RouteNavigation";
import { InputMethodTabs } from "../components/submit/InputMethodTabs";
import type { InputMethod } from "../lib/types/job";
import { MSAViewer } from "../components/results/MSAViewer";
import { useLanguage } from "../lib/i18n/useLanguage";
import type { MSAResult } from "../lib/types/msa";
import {
  declaredAlphabetForFileName,
  MsaInputError
} from "../features/msa-viewer/inputWorkerProtocol";
import { useAlignmentInput } from "../features/msa-viewer/useAlignmentInput";
import { Link } from "react-router-dom";
import { loadExamples, loadExampleResult } from "../lib/examples";
import { workspaceText } from "../lib/i18n/workspace";
import { useDraftState, useRememberWork } from "../lib/workspace";
import { createLocalViewerContext, type MsaViewerContext } from "../features/msa-viewer/viewerContext";
import {
  estimateFastaSequenceCount,
} from "../lib/utils/fasta";

export function ViewerPage() {
  const { dictionary: d, locale } = useLanguage();
  const t = workspaceText[locale];
  const [examplePending, setExamplePending] = useState(false);
  const [exampleContext, setExampleContext] = useDraftState<MsaViewerContext | null>("viewer:context", null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const loadGenerationRef = useRef(0);
  const { cancel: cancelInput, processInput, progress } = useAlignmentInput();
  const [pastedFasta, setPastedFasta] = useDraftState("viewer:paste", "");
  const [inputMethod, setInputMethod] = useDraftState<InputMethod>("viewer:input-method", "paste");
  const [protein, setProtein] = useDraftState("viewer:protein", false);
  const [sourceName, setSourceName] = useDraftState("viewer:name", d.viewerPage.uploadedSource);
  const [alignment, setAlignment] = useDraftState<MSAResult | null>("viewer:alignment", null);
  const hasAlignment = alignment !== null;
  useRememberWork("viewer", hasAlignment || Boolean(pastedFasta.trim()), { clearWhenDisabled: true });
  useLayoutEffect(() => {
    // Loading replaces a tall input form. Keep the source bar below the sticky
    // site header instead of retaining the input button's document scroll.
    if (hasAlignment) focusMainContent();
  }, [hasAlignment]);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  useEffect(() => () => { loadGenerationRef.current += 1; }, []);
  const pastedCharacterCount = pastedFasta.length;
  const pastedSequenceCount = useMemo(
    () => estimateFastaSequenceCount(pastedFasta),
    [pastedFasta]
  );

  const pasteStatsText = d.viewerPage.pasteStats
    .replace("{chars}", pastedCharacterCount.toLocaleString())
    .replace("{count}", pastedSequenceCount.toLocaleString());

  const sequenceLengths = useMemo(
    () => alignment?.sequences.map((sequence) => sequence.sequence.length) ?? [],
    [alignment]
  );
  const isLengthConsistent =
    sequenceLengths.length > 0 &&
    new Set(sequenceLengths).size === 1;

  async function loadFasta(
    generation: number,
    name: string,
    request: Parameters<typeof processInput>[0]
  ) {
    setExamplePending(false);
    try {
      const nextAlignment = await processInput(request);
      if (generation === loadGenerationRef.current) {
        setExampleContext(null);
        setSourceName(name);
        setAlignment(nextAlignment);
        setError(null);
      }
    } catch (inputError) {
      if (
        generation !== loadGenerationRef.current ||
        (inputError instanceof MsaInputError && inputError.code === "INPUT_CANCELLED")
      ) {
        return;
      }
      const code = inputError instanceof MsaInputError ? inputError.code : null;
      const message = code === "INPUT_DECODE_FAILED"
          ? d.viewerPage.inputErrors.decode
          : code === "INPUT_EMPTY"
            ? d.viewerPage.inputErrors.empty
            : code === "INPUT_INVALID_FASTA"
              ? d.viewerPage.inputErrors.invalid
              : code === "PROTOCOL_VERSION_MISMATCH"
                ? d.viewerPage.inputErrors.protocol
                : code === "INPUT_WORKER_FAILED"
                  ? d.viewerPage.inputErrors.worker
                  : d.viewerPage.readError;
      setError(message);
      setAlignment(null);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void loadFile(file);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void loadFile(file);
  }

  async function loadFile(file: File) {
    const generation = loadGenerationRef.current + 1;
    loadGenerationRef.current = generation;
    setExamplePending(false);
    cancelInput();

    try {

      if (generation !== loadGenerationRef.current) {
        return;
      }
      await loadFasta(
        generation,
        file.name,
        {
          sourceKind: "local-file",
          sourceName: file.name,
          declaredAlphabet: protein ? "protein" : declaredAlphabetForFileName(file.name),
          payload: { kind: "file", file }
        }
      );
    } catch {
      if (generation === loadGenerationRef.current) {
        setError(d.viewerPage.readError);
        setAlignment(null);
      }
    }
  }

  function handlePasteLoad() {
    const generation = loadGenerationRef.current + 1;
    loadGenerationRef.current = generation;
    void loadFasta(generation, d.viewerPage.pastedSource, {
      sourceKind: "pasted",
      declaredAlphabet: protein ? "protein" : undefined,
      sourceName: d.viewerPage.pastedSource,
      payload: { kind: "text", text: pastedFasta }
    });
  }

  function resetViewer() {
    setExamplePending(false);
    loadGenerationRef.current += 1;
    cancelInput();
    setAlignment(null);
    setExampleContext(null);
    setError(null);
  }

  async function loadSample() {
    const generation = ++loadGenerationRef.current;
    cancelInput(); setExamplePending(true); setError(null);
    try {
      const example = (await loadExamples()).find(item => item.id === "alignment-small");
      if (!example) throw new Error("EXAMPLE_UNAVAILABLE");
      const result = await loadExampleResult(example, "final");
      if (generation !== loadGenerationRef.current) return;
      setAlignment(result.alignment); setExampleContext(result.context);
      setSourceName("alignment-small.fasta");
    } catch {
      if (generation === loadGenerationRef.current) setError(t.exampleFailed);
    } finally {
      if (generation === loadGenerationRef.current) setExamplePending(false);
    }
  }

  const inputPanel = (
    <section className="work-viewer-input">
      <div className="work-input-heading">
        <h2>{d.viewerPage.input}</h2>
        <button type="button" className="work-link" disabled={examplePending} onClick={() => void loadSample()}>
          {examplePending ? <Loader2 size={15} className="animate-spin" /> : <FilePlus2 size={15} />}
          {examplePending ? t.exampleLoading : t.sample}
        </button>
      </div>
      {progress && <p role="status" className="work-hint" data-msa-input-progress={progress.stage}>{locale === "zh" ? ({reading:"正在读取文件…",parsing:"正在解析序列…",preparing:"正在准备显示…"}[progress.stage]) : ({reading:"Reading alignment…",parsing:"Parsing sequences…",preparing:"Preparing viewer…"}[progress.stage])}{progress.bytes > 0 && ' ' + (progress.bytes / 1048576).toFixed(1) + ' MB'} <button type="button" className="work-link" onClick={cancelInput}>{locale === "zh" ? "取消" : "Cancel"}</button></p>}
      <label className="mb-3 flex items-center gap-2 text-sm text-slate-700">
        {locale === "zh" ? "序列类型" : "Sequence type"}
        <select className="rounded border border-slate-300 bg-white px-2 py-1" value={protein ? "protein" : "auto"}
          disabled={Boolean(progress) || examplePending} onChange={event => setProtein(event.target.value === "protein")}>
          <option value="auto">{locale === "zh" ? "自动识别" : "Detect automatically"}</option>
          <option value="protein">{locale === "zh" ? "蛋白质" : "Protein"}</option>
        </select>
      </label>
      <InputMethodTabs value={inputMethod} onChange={setInputMethod} />
      <div className="mt-4 space-y-4">
        <div id="input-panel-upload" role="tabpanel" aria-labelledby="input-tab-upload" hidden={inputMethod !== "upload"}>
          <input
            accept=".fa,.fasta,.fna,.faa,.txt,text/plain"
            aria-label={d.viewerPage.uploadFasta}
            className="hidden"
            onChange={handleFileChange}
            ref={fileInputRef}
            type="file"
          />
          <div className={`work-file${dragging ? " is-dragging" : ""}`}
            onDragOver={event => { event.preventDefault(); setDragging(true); }}
            onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
            onDrop={handleDrop}>
            <UploadCloud size={26} className="text-teal-700" aria-hidden="true" />
            <p className="font-semibold text-slate-900">{d.viewerPage.dropFasta}</p>
            <p className="work-hint">{d.viewerPage.inputHint}</p>
            <Button onClick={() => fileInputRef.current?.click()} size="sm" type="button" variant="outline">
              <Upload className="h-4 w-4" />
              {d.viewerPage.uploadFasta}
            </Button>
          </div>
        </div>
        <div className="space-y-2" id="input-panel-paste" role="tabpanel" aria-labelledby="input-tab-paste" hidden={inputMethod !== "paste"}>
          <label className="text-sm font-medium text-slate-800" htmlFor="viewerFasta">
            {d.viewerPage.pasteFasta}
          </label>
          <textarea
            className="min-h-52 w-full rounded-md border border-slate-300 bg-white/80 px-3 py-2 font-mono text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            id="viewerFasta"
            onChange={(event) => setPastedFasta(event.target.value)}
            placeholder={d.viewerPage.pastePlaceholder}
            value={pastedFasta}
          />
          <div className="text-xs leading-5 text-slate-600">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{pasteStatsText}</span>

            </div>
            <p className="mt-1">{d.viewerPage.inputHint}</p>
          </div>
          <Button
            className="w-full"
            disabled={!pastedFasta.trim()}
            onClick={handlePasteLoad}
            type="button"
          >
            <FileText className="h-4 w-4" />
            {d.viewerPage.viewPasted}
          </Button>
        </div>
      </div>
    </section>
  );

  if (alignment) {
    return (
      <PageContainer className="msa-viewer-loaded">
        <MSAViewer
          alignment={alignment}
          sourceName={sourceName}
          example={Boolean(exampleContext)}
          onReplaceInput={resetViewer}
          context={exampleContext ?? createLocalViewerContext(
            alignment.descriptor?.sourceKind === "pasted" ? "pasted" : "local-file",
            sourceName
          )}
        />
      </PageContainer>
    );
  }

  return (
    <PageContainer className="workflow-page viewer-input-page">
      <div className="work-heading">
        <div><h1>{d.viewerPage.title}</h1><p>{d.viewerPage.subtitle}</p></div>
        <Link className="work-link" to={HELP_LINKS.viewer}>{t.help}</Link>
      </div>

      {inputPanel}

      {error ? (
        <div className="mx-auto max-w-3xl rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
          {error}
        </div>
      ) : null}

    </PageContainer>
  );
}
