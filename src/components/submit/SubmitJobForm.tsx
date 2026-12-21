import { HELP_LINKS } from "../../lib/docs/links";
import { ExampleInputLoader } from "./ExampleInputLoader";
import { TaskMetadataFields } from "./TaskMetadataFields";
import { workspaceText } from "../../lib/i18n/workspace";
import { clearDraft, forgetWork, readDraft, useDraftMetadata, useDraftState, useRememberWork } from "../../lib/workspace";
import { RealignmentOptions } from "./RealignmentOptions";
import { realignText } from "../../lib/i18n/realignment";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, ChevronDown, FileText, Loader2, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { defaultJobName, taskMetadataSchema } from "../../lib/submit/taskMetadata";
import { readInputText } from "../../lib/submit/readInputText";
import { myoglobinSourceUrl } from "../../lib/submit/myoglobinExample";
import { apiErrorMessage } from "../../lib/i18n/apiErrors";
import { createJob } from "../../lib/api/jobs";
import { jobRoute } from "../../lib/api/tokens";
import { useLanguage } from "../../lib/i18n/useLanguage";
import { useServiceHealth } from "../../lib/query/useServiceHealth";
import {
  DEFAULT_ALGORITHM_PARAMETER_DRAFT,
  type AlgorithmParameterDraft,
  type AlgorithmParameterError,
  validateAlgorithmParameters
} from "../../lib/submit/algorithmParameters";
import type {
  AlignmentAlgorithm,
  InputMethod,
  PreprocessMode
} from "../../lib/types/job";
import { MAX_FASTA_CHARACTERS } from "../../lib/utils/fasta";
import { validateSubmission, canCheckInputFile, submissionIssueMessage } from "../../lib/submit/nucleotideInput";
import { muscleProject, proteinText } from "../../lib/i18n/protein";
import type { ProteinMode } from "../../lib/types/job";
import { EasyMsaApiError } from "../../lib/api/client";
import { isPackagedInput, validateInputFile } from "../../lib/utils/fileValidation";
import { UploadCompressionCancelled, useGzipUpload } from "../../lib/submit/useGzipUpload";
import { GzipUploadOption } from "./GzipUploadOption";
import { Button } from "../common/Button";
import { AlgorithmParameterFields } from "./AlgorithmParameterFields";
import { AlgorithmPicker } from "./AlgorithmPicker";
import { FileUploadCard } from "./FileUploadCard";
import { InputMethodTabs } from "./InputMethodTabs";
import { PasteSequenceInput } from "./PasteSequenceInput";

type FormValues = {
  jobName: string;
  email: string;
};

type ExampleSnapshot = {
  inputMethod: InputMethod;
  pastedSequence: string;
  file: File | null;
  algorithm: AlignmentAlgorithm;
  preprocessMode: PreprocessMode;
  realignEnabled: boolean;
  realignPattern: 1 | 2;
  parameters: AlgorithmParameterDraft;
  jobName: string;
  exampleLoaded: boolean;
};

export function SubmitJobForm() {
  const { dictionary: d, locale } = useLanguage();
  const navigate = useNavigate();
  const t = workspaceText[locale];
  const p = proteinText[locale];
  const [protein, setProtein] = useDraftState("submit:protein", false);
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedExample = searchParams.get("example");
  useEffect(() => {
    if (requestedExample === "protein-small") setProtein(true);
    if (requestedExample === "alignment-small") setProtein(false);
  }, [requestedExample, setProtein]);
  const [proteinMode, setProteinMode] = useDraftState<ProteinMode>("submit:proteinMode", "auto");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [preprocessMode, setPreprocessMode] = useDraftState<PreprocessMode>("submit:advanced:preprocess", "audit");
  const settingsRef = useRef<HTMLDivElement>(null);
  const [exampleLoaded, setExampleLoaded] = useDraftState("submit:example", false);
  const [exampleSnapshot, setExampleSnapshot] = useDraftState<ExampleSnapshot | null>("submit:exampleSnapshot", null);
  const [previousProteinInput, setPreviousProteinInput] =
    useDraftState<{ paste?: string; upload?: File | null }>("submit:proteinExamplePrevious", {});
  const [exampleUndone, setExampleUndone] = useState(false);
  const [examplePending, setExamplePending] = useState(false);
  const nucleotideMethod = useDraftState<InputMethod>("submit:inputMethod", "paste");
  const proteinMethod = useDraftState<InputMethod>("submit:proteinMethod", "paste");
  const [inputMethod, setInputMethod] = protein ? proteinMethod : nucleotideMethod;
  const [realignEnabled, setRealignEnabled] = useDraftState("submit:realignEnabled", false);
  const [realignPattern, setRealignPattern] = useDraftState<1 | 2>("submit:realignPattern", 1);
  const [algorithm, setAlgorithm] = useDraftState<AlignmentAlgorithm>("submit:algorithm", "auto");
  const nucleotideParameters =
    useDraftState<AlgorithmParameterDraft>("submit:params", { ...DEFAULT_ALGORITHM_PARAMETER_DRAFT });
  const proteinParameters =
    useDraftState<AlgorithmParameterDraft>("submit:proteinParams", { ...DEFAULT_ALGORITHM_PARAMETER_DRAFT });
  const [algorithmParameterDraft, setAlgorithmParameterDraft] = protein ? proteinParameters : nucleotideParameters;
  const [algorithmParameterError, setAlgorithmParameterError] = useState<{
    field: "thread" | "mafftMaxiterate";
    error: AlgorithmParameterError;
  } | null>(null);
  const nucleotidePaste = useDraftState("submit:paste", "");
  const proteinPaste = useDraftState("submit:proteinPaste", "");
  const [pastedSequence, setPastedSequence] = protein ? proteinPaste : nucleotidePaste;
  const nucleotideFile = useDraftState<File | null>("submit:file", null);
  const proteinFile = useDraftState<File | null>("submit:proteinFile", null);
  const [file, setFile] = protein ? proteinFile : nucleotideFile;
  const nucleotideGzip = useDraftState("submit:gzip", false);
  const proteinGzip = useDraftState("submit:proteinGzip", false);
  const [gzipEnabled, setGzipEnabled] = protein ? proteinGzip : nucleotideGzip;
  const skipGzip = inputMethod === "upload" && isPackagedInput(file);
  const gzip = useGzipUpload();
  const [fileCheck, setFileCheck] = useState<{file:File; protein:boolean; pending:boolean; message:string|null}|null>(null);
  useEffect(() => {
    let disposed = false;
    if (!file || !canCheckInputFile(file)) { setFileCheck(null); return; }
    setFileCheck({file,protein,pending:true,message:null});
    readInputText(file).then(text => {
      if (disposed) return;
      const checked = validateSubmission(text, protein, Infinity);
      setFileCheck({file,protein,pending:false,message:checked.invalid ? submissionIssueMessage(checked.invalid,locale,protein) : checked.valid ? null : d.submit.pasteInvalid});
    }).catch(() => { if (!disposed) setFileCheck({file,protein,pending:false,message:locale === "zh" ? "无法读取文件，请重新选择。" : "Could not read the file. Select it again."}); });
    return () => { disposed = true; };
  }, [file,protein,locale,d.submit.pasteInvalid]);
  useRememberWork("submit", Boolean(nucleotidePaste[0].trim() || proteinPaste[0].trim() || nucleotideFile[0] || proteinFile[0]), { clearWhenDisabled: true });
  const [formError, setFormError] = useState<"pasteTooLong" | "paste" | "upload" | "algorithmParams" | null>(null);
  const [requestError, setRequestError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  const submissionInFlight = useRef(false);
  const serviceHealth = useServiceHealth();

  const schema = useMemo(() => taskMetadataSchema(d.submit.errors), [d]);

  const {
    register,
    handleSubmit,
    setValue,
    getValues,
    clearErrors,
    watch,
    formState: { errors }
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    shouldFocusError: false,
    defaultValues: readDraft("submit:metadata", { jobName: "", email: "" })
  });

  useDraftMetadata("submit:metadata", watch);

  function revealSetting(id: string) {
    const panel = settingsRef.current;
    const target = panel?.querySelector<HTMLElement>(`#${id}`);
    if (!panel || !target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "center", behavior: "instant" });
  }

  useEffect(() => {
    if (!algorithmParameterError) return;
    if (!advancedOpen) { setAdvancedOpen(true); return; }
    const frame = requestAnimationFrame(() => revealSetting(algorithmParameterError.field === "thread" ? "algorithmThread" : "mafftMaxiterate"));
    return () => cancelAnimationFrame(frame);
  }, [algorithmParameterError, advancedOpen]);

  useEffect(() => {
    if ((!formError && !requestError) || algorithmParameterError) return;
    const frame = requestAnimationFrame(() => revealSetting("submission-error"));
    return () => cancelAnimationFrame(frame);
  }, [formError, requestError, algorithmParameterError]);

  const namePrefix = locale === "zh" ? "比对任务" : "Alignment";

  function suggestName(input: HTMLInputElement) {
    if (getValues("jobName").trim()) return false;
    setValue("jobName", defaultJobName(namePrefix), { shouldDirty: true, shouldValidate: true });
    requestAnimationFrame(() => { if (document.activeElement === input) input.select(); });
    return true;
  }

  async function loadExample(exampleFile: File) {
    const text = inputMethod === "paste" ? await readInputText(exampleFile) : null;
    if (protein) {
      if (previousProteinInput[inputMethod] === undefined) {
        const original = inputMethod === "paste" ? { paste: pastedSequence } : { upload: file };
        setPreviousProteinInput(previous => ({ ...previous, ...original }));
      }
      if (text === null) setFile(exampleFile);
      else setPastedSequence(text);
      setFormError(null);
      setRequestError(null);
      return;
    }
    setExampleSnapshot({ inputMethod, pastedSequence, file, algorithm, preprocessMode,
      realignEnabled, realignPattern, parameters: { ...algorithmParameterDraft }, jobName: getValues("jobName"), exampleLoaded });
    setExampleUndone(false);
    setExampleLoaded(true);
    if (inputMethod === "paste") setPastedSequence(text!); else setFile(exampleFile);
    setAlgorithm("minipoa");
    setPreprocessMode("audit");
    setRealignEnabled(false);setRealignPattern(1);setAlgorithmParameterDraft({...DEFAULT_ALGORITHM_PARAMETER_DRAFT});
    setAlgorithmParameterError(null);setFormError(null);setRequestError(null);setValue("jobName", "Synthetic DNA example", { shouldValidate: true });
  }

  function undoExample() {
    if (protein) {
      if (inputMethod === "paste" && previousProteinInput.paste !== undefined) setPastedSequence(previousProteinInput.paste);
      if (inputMethod === "upload" && previousProteinInput.upload !== undefined) setFile(previousProteinInput.upload);
      inputEdited();
      return;
    }
    if (!exampleSnapshot) return;
    setInputMethod(exampleSnapshot.inputMethod); setPastedSequence(exampleSnapshot.pastedSequence); setFile(exampleSnapshot.file);
    setAlgorithm(exampleSnapshot.algorithm); setPreprocessMode(exampleSnapshot.preprocessMode);
    setRealignEnabled(exampleSnapshot.realignEnabled); setRealignPattern(exampleSnapshot.realignPattern);
    setAlgorithmParameterDraft(exampleSnapshot.parameters); setValue("jobName", exampleSnapshot.jobName);
    clearErrors("jobName");
    setExampleLoaded(exampleSnapshot.exampleLoaded); setExampleSnapshot(null); setExampleUndone(true);
    setAlgorithmParameterError(null); setFormError(null);setRequestError(null);
  }

  function algorithmUnavailable(value: AlignmentAlgorithm) {
    const availability = serviceHealth.data?.algorithms[value];
    return availability === false;
  }

  const selectedAlgorithmBlocked = protein ? serviceHealth.data?.algorithms.muscle5 !== true : algorithmUnavailable(algorithm);
  const submissionBlocked =
    serviceHealth.isPending ||
    serviceHealth.isError ||
    serviceHealth.data?.coreReady === false ||
    (!protein && serviceHealth.data?.acceptingJobs === false) ||
    selectedAlgorithmBlocked || (!protein && realignEnabled && serviceHealth.data?.realignment?.enabled === true && !serviceHealth.data.realignment.available);
  const maxThreadPerJob = Math.min(8, serviceHealth.data?.maxThreadPerJob ?? 8);

  function handleAlgorithmParameterChange(value: AlgorithmParameterDraft) {
    setAlgorithmParameterDraft(value);
    setAlgorithmParameterError(null);
    setFormError(null);setRequestError(null);
  }

  function dismissRequestedExample() {
    if (!requestedExample) return;
    const next = new URLSearchParams(searchParams);
    next.delete("example");
    setSearchParams(next, { replace: true, preventScrollReset: true });
  }

  function handleMethodChange(method: InputMethod) {
    if (protein && method !== inputMethod) dismissRequestedExample();
    setInputMethod(method);
    if (!protein) setExampleLoaded(false);
    setFormError(null);setRequestError(null);
  }

  function inputEdited() {
    if (protein) {
      if (previousProteinInput[inputMethod] !== undefined) {
        setPreviousProteinInput(previous => ({ ...previous, [inputMethod]: undefined }));
      }
    } else {
      setExampleLoaded(false);
      setExampleSnapshot(null);
      setExampleUndone(false);
    }
    setFormError(null);
    setRequestError(null);
  }

  async function onSubmit(values: FormValues) {
    if (submissionInFlight.current || submissionBlocked || examplePending) return;
    setFormError(null);setRequestError(null);

    const fastaValidation = pasteValidation;
    const fileValidation = file ? validateInputFile(file, "alignment", locale) : null;

    if (inputMethod === "paste" && !fastaValidation.valid) {
      setFormError(fastaValidation.characterCount > MAX_FASTA_CHARACTERS ? "pasteTooLong" : "paste");
      return;
    }

    if (inputMethod === "upload" && (!file || !fileValidation?.valid)) {
      setFormError("upload");
      return;
    }
    if (inputMethod === "upload" && file && canCheckInputFile(file) && (!checkedFile || checkedFile.pending || checkedFile.message)) {
      if (checkedFile?.message) setRequestError(new EasyMsaApiError({code:"INPUT_VALIDATION",message:checkedFile.message}));
      return;
    }

    const parameterValidation = validateAlgorithmParameters(
      protein ? "muscle5" : algorithm,
      algorithmParameterDraft,
      maxThreadPerJob
    );
    if (!parameterValidation.valid) {
      setAlgorithmParameterError(parameterValidation);
      setFormError("algorithmParams");
      return;
    }

    submissionInFlight.current = true;
    try {
      setSubmitting(true);
      let gzippedPaste: File | undefined;
      let uploadFile = file;
      if (gzipEnabled && !skipGzip) {
        if (inputMethod === "paste") {
          gzippedPaste = await gzip.compress(new File([pastedSequence], protein ? "pasted.faa" : "pasted.fasta"));
        } else if (file) {
          uploadFile = await gzip.compress(file);
        }
      }
      const response = await createJob({
        jobName: values.jobName.trim(),
        realignEnabled: !protein && realignEnabled && serviceHealth.data?.realignment?.enabled,
        realignPattern,
        inputMethod,
        pastedSequence: inputMethod === "paste" && !gzippedPaste ? pastedSequence : undefined,
        gzippedPaste,
        file: inputMethod === "upload" ? uploadFile ?? undefined : undefined,
        fileName: inputMethod === "upload" ? uploadFile?.name : undefined,
        email: values.email.trim() || undefined,
        language: locale,
        algorithm: protein ? "muscle5" : algorithm,
        algorithmParams: protein ? { ...parameterValidation.params, mode: proteinMode } : parameterValidation.params,
        preprocessMode: protein ? "audit" : preprocessMode
      });

      clearDraft("submit");
      forgetWork("submit");
      navigate(
        response.token
          ? jobRoute(response.jobId, response.token)
          : `/job/${encodeURIComponent(response.jobId)}`
      );
    } catch (submitError) {
      if (!(submitError instanceof UploadCompressionCancelled)) setRequestError(submitError);
    } finally {
      submissionInFlight.current = false;
      setSubmitting(false);
    }
  }

  const pasteValidation = useMemo(() => validateSubmission(pastedSequence, protein), [pastedSequence, protein]);
  const checkedFile = fileCheck?.file === file && fileCheck?.protein === protein ? fileCheck : null;
  const sequenceCount = pasteValidation.sequenceCount;
  const validInput = inputMethod === "paste" ? pasteValidation.valid : Boolean(file && validateInputFile(file, "alignment", locale).valid && (!canCheckInputFile(file) || checkedFile && !checkedFile.pending && !checkedFile.message));
  const name = watch("jobName");
  const email = watch("email");
  const hasDraft = Boolean(file || pastedSequence.trim() || name.trim() || email.trim() || algorithm !== "auto" || realignEnabled || preprocessMode !== "audit" || Object.keys(algorithmParameterDraft).some(key => algorithmParameterDraft[key as keyof AlgorithmParameterDraft] !== DEFAULT_ALGORITHM_PARAMETER_DRAFT[key as keyof AlgorithmParameterDraft]));
  const confirmExample = protein ? (inputMethod === "paste" ? pastedSequence.length > 0 : !!file) : hasDraft;
  const showLoadedExample = protein ? previousProteinInput[inputMethod] !== undefined
    : exampleLoaded && (inputMethod === "paste" ? pasteValidation.valid : !!file);
  const formErrorMessage = formError === "pasteTooLong" ? d.submit.pasteTooLong : formError ? d.submit.errors[formError] : null;
  const summaryInput = inputMethod === "upload" ? file?.name || t.inputPending
    : pastedSequence.trim() ? `${sequenceCount} ${t.pasteReady}` : t.inputPending;
  const customParameters = Boolean(algorithmParameterDraft.thread.trim()) || (!protein && algorithm === "mafft" && (
    algorithmParameterDraft.mafftMode !== "auto" || Boolean(algorithmParameterDraft.mafftMaxiterate.trim()) || algorithmParameterDraft.mafftReorder));
  const parameterSummary = customParameters ? t.customParameters : t.defaultParameters;
  const preprocessSummary = preprocessMode === "audit" ? t.retainSequences : t.filterSequences;
  const refinementActive = realignEnabled && serviceHealth.data?.realignment?.enabled === true;

  return (
    <form className="submission-form submission-form--alignment" onSubmit={event => {
      // An unnamed job gets the same name focusing the field would have suggested.
      if (!getValues("jobName").trim()) setValue("jobName", defaultJobName(namePrefix));
      return handleSubmit(onSubmit, invalid => revealSetting(invalid.jobName ? "jobName" : "email"))(event);
    }} noValidate aria-busy={submitting || examplePending}>
      <div role="tablist" aria-label={p.type} className="flex gap-1 border-b border-slate-200">
        {([false, true] as const).map(isProtein => {
          const id = isProtein ? "protein" : "nucleotide";
          const selected = protein === isProtein;
          return <button key={id} id={`sequence-tab-${id}`} type="button" role="tab" aria-selected={selected}
            aria-controls="sequence-form" tabIndex={selected ? 0 : -1} disabled={submitting || examplePending}
            className={`border-b-2 px-4 py-2 text-sm font-semibold ${selected ? "border-teal-700 text-teal-800" : "border-transparent text-slate-600"}`}
            onClick={() => {
              if (isProtein !== protein) dismissRequestedExample();
              setProtein(isProtein); setFormError(null); setRequestError(null); setAlgorithmParameterError(null);
            }}
            onKeyDown={event => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === "Home" ? false : event.key === "End" ? true : !isProtein;
              const target = document.getElementById(`sequence-tab-${next ? "protein" : "nucleotide"}`);
              target?.click(); target?.focus();
            }}>{isProtein ? p.protein : p.nucleotide}</button>;
        })}
      </div>
      <fieldset id="sequence-form" role="tabpanel" aria-labelledby={`sequence-tab-${protein ? "protein" : "nucleotide"}`} disabled={submitting || examplePending} className="work-grid">
        <legend className="sr-only">{d.submit.title}</legend>
        <div className="work-input">
          <div className="work-input-heading">
            <h2>{t.input}</h2>
            <ExampleInputLoader key={protein ? "protein" : "alignment"} kind={protein ? "protein" : "alignment"} inputMethod={protein ? inputMethod : undefined}
              disabled={submitting || examplePending} hasInput={confirmExample} label={protein ? p.sample : t.sampleWithSettings}
              confirmationMessage={confirmExample ? (protein ? t.exampleReplace : t.exampleSettingsNotice) : undefined}
              confirmLabel={protein ? t.replace : t.applyExample} onLoad={loadExample} onPendingChange={setExamplePending} />
          </div>
          {protein && <div className="mb-4 border-l-2 border-red-600 bg-red-50 px-3 py-2 text-sm leading-6 text-red-800">
            <p>{p.version} <a className="font-medium underline underline-offset-2" href={muscleProject} target="_blank" rel="noreferrer">{p.project}</a></p>
          </div>}
          <InputMethodTabs value={inputMethod} onChange={handleMethodChange} />
          <div aria-labelledby="input-tab-paste" hidden={inputMethod !== "paste"} id="input-panel-paste" role="tabpanel">
            <div className="work-paste">
              <PasteSequenceInput protein={protein} value={pastedSequence} onChange={value => { setPastedSequence(value); inputEdited(); }} />
            </div>
          </div>
          <div aria-labelledby="input-tab-upload" hidden={inputMethod !== "upload"} id="input-panel-upload" role="tabpanel">
            <FileUploadCard compact file={file} disabled={submitting || examplePending}
              onChange={value => { setFile(value); inputEdited(); }} />
            {protein && <p className="work-hint">{p.alphabet}</p>}
            {file && canCheckInputFile(file) && <p className={checkedFile?.message ? "work-error" : "work-hint"} role="status">{!checkedFile || checkedFile.pending ? (protein ? p.checking : locale === "zh" ? "正在检查核酸字符…" : "Checking nucleotides…") : checkedFile.message ?? (protein ? p.valid : locale === "zh" ? "核酸字符检查通过；服务器仍会验证完整输入。" : "Nucleotide check passed; the server will validate the complete input.")}</p>}
            {file && !canCheckInputFile(file) && <p className="work-hint">{protein ? p.serverCheck : locale === "zh" ? "压缩文件和较大文件会在服务器受限解压后检查核酸字符；非法输入不会进入比对队列。" : "Compressed and larger files are validated on the server after bounded extraction; invalid input will not enter the alignment queue."}</p>}
          </div>
          {showLoadedExample && <div className="work-feedback submission-example-feedback" role="status">
            <CheckCircle2 size={16} aria-hidden="true" />
            <div><strong>{protein ? p.sampleLoaded : t.exampleLoaded}</strong><p>{protein ? p.sampleDescription : t.exampleSettingsApplied}</p>
              <div className="submission-example-actions">
                {protein ? <>
                  <a href={myoglobinSourceUrl} target="_blank" rel="noreferrer">{p.sampleSource}</a>
                  <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>
                </> : <Link to="/examples/alignment-small">{t.exampleResult}</Link>}
                {(protein || exampleSnapshot) && <button type="button" className="work-link" title={protein ? undefined : t.exampleUndoHint} onClick={undoExample}>{t.undoExample}</button>}
              </div>
            </div>
          </div>}
          {!protein && exampleUndone && <p className="work-hint" role="status">{t.exampleUndone}</p>}
          <div className="submission-input-notes">
            <div className="submission-input-help">
              <Link className="work-link" to={HELP_LINKS.input}>{t.help}</Link>
            </div>
            {!protein && preprocessMode === "filter" && <p className="submission-audit-note"><ShieldCheck size={14} aria-hidden="true" />{t.automaticFilter}</p>}
          </div>
        </div>
        <div className="work-settings" aria-label={t.settings} ref={settingsRef}>
          <h2 className="submission-settings-heading">{t.settings}</h2>
          {protein ? <div className="work-field">
            <label className="work-label" htmlFor="protein-mode">{p.mode}</label>
            <select className="work-control" id="protein-mode" aria-describedby="protein-mode-help" value={proteinMode}
              onChange={event => setProteinMode(event.target.value as ProteinMode)}>
              {(["auto", "align", "super5"] as const).map(mode => <option key={mode} value={mode}>{p[mode]}</option>)}
            </select>
            <p className="work-hint" id="protein-mode-help">{proteinMode === "auto" ? p.rule : proteinMode === "align" ? p.alignHelp : p.superHelp}</p>
          </div> : <div className="work-field">
            <p id="alignmentAlgorithmLabel" className="work-label">{d.submit.algorithm}</p>
            <AlgorithmPicker compact value={algorithm} labelledBy="alignmentAlgorithmLabel" isDisabled={algorithmUnavailable}
              onChange={value => { setAlgorithm(value); setAlgorithmParameterError(null); setFormError(null);setRequestError(null); }} />
          </div>}
          <div className="submission-metadata">
            <TaskMetadataFields register={register} errors={errors} disabled={submitting || examplePending} onSuggestName={suggestName}
              namePlaceholder={protein ? (locale === "zh" ? "例如：蛋白质家族比对" : "e.g. Protein family alignment") : undefined} />
          </div>
          <GzipUploadOption enabled={gzipEnabled} skip={skipGzip} onChange={setGzipEnabled} />
          <details className="work-parameters" open={advancedOpen} onToggle={event => setAdvancedOpen(event.currentTarget.open)}>
            <summary><span className="submission-advanced-label"><span><SlidersHorizontal size={15} aria-hidden="true" />{t.advanced}</span>
              <small>{!protein && `${preprocessSummary} · `}{parameterSummary}</small></span><ChevronDown size={16} aria-hidden="true" /></summary>
            {!protein && <div className="submission-preprocess work-field">
              <label className="work-label" htmlFor="preprocessMode">{d.submit.preprocessMode}</label>
              <select className="work-control" id="preprocessMode" value={preprocessMode} onChange={event => setPreprocessMode(event.target.value as PreprocessMode)}>
                <option value="audit">{d.submit.preprocessModes.audit}</option>
                <option value="filter">{d.submit.preprocessModes.filter}</option>
              </select>
              <p className="work-hint">{preprocessMode === "audit" ? t.auditHint : t.filterHint}</p>
            </div>}
            <AlgorithmParameterFields algorithm={protein ? "muscle5" : algorithm} error={algorithmParameterError}
              maxThreadPerJob={maxThreadPerJob} value={algorithmParameterDraft} onChange={handleAlgorithmParameterChange}
              onReset={() => { if (!protein) setPreprocessMode("audit"); setAlgorithmParameterDraft({ ...DEFAULT_ALGORITHM_PARAMETER_DRAFT }); setAlgorithmParameterError(null); setFormError(null);setRequestError(null); }} />
          </details>
          {!protein && serviceHealth.data?.realignment?.enabled && <RealignmentOptions limits={serviceHealth.data.realignment}
            enabled={realignEnabled} onEnabled={setRealignEnabled} pattern={realignPattern} onPattern={setRealignPattern}
            disabled={submitting || examplePending} unavailable={!serviceHealth.data.realignment.available} />}
          {!protein && serviceHealth.data?.realignment?.enabled && <p className="pt-2 text-sm text-slate-600">{realignText[locale].fromSubmitHint}{" "}
            <Link className="whitespace-nowrap font-medium text-teal-800 underline underline-offset-2" to="/realign">{realignText[locale].fromSubmitLink}</Link></p>}
          {Boolean(formError || requestError) && <p id="submission-error" tabIndex={-1} className="work-error py-2" role="alert">{requestError ? apiErrorMessage(requestError, locale, d.submit.errors.submitFailed) : formErrorMessage}</p>}
          {selectedAlgorithmBlocked && <p className="text-sm text-amber-900 py-2" role="alert">{d.submit.selectedAlgorithmUnavailable}</p>}
        </div>
      </fieldset>
      <div className="work-actionbar">
        <div className="work-summary" aria-label={t.summary}>
          <strong><FileText size={16} />{t.summary}</strong>
          <span className="max-w-64 truncate" data-ready={summaryInput !== t.inputPending} title={summaryInput}>{summaryInput}</span>
          <dl className="submission-summary-settings">
            <div><dt>{t.summaryMethod}</dt><dd>{protein ? `SuperMUSCLE · ${p[proteinMode]}` : d.submit.algorithms[algorithm]}</dd></div>
            {!protein && <div><dt>{t.summaryPreprocess}</dt><dd>{preprocessSummary}</dd></div>}
            {!protein && <div><dt>{t.summaryRefinement}</dt><dd>{refinementActive ? t.enabled : t.disabled}</dd></div>}
            <div><dt className="sr-only">{t.summaryParameters}</dt><dd>{parameterSummary}</dd></div>
          </dl>
        </div>
        <span className="work-hint">{protein ? p.protein : locale === "zh" ? "仅支持 DNA / RNA" : "DNA / RNA only"}</span>
        {gzip.progress !== null && <button type="button" className="work-link" onClick={gzip.cancel}>{t.cancelCompression}</button>}
        <Button disabled={submitting || submissionBlocked || !validInput || examplePending} type="submit">
          {(submitting || examplePending) && <Loader2 className="h-4 w-4 animate-spin" />}
          {gzip.progress !== null ? `${t.compressing} ${gzip.progress}%` : examplePending ? t.exampleLoading : submitting ? d.submit.submitting : d.common.submit}
        </Button>
      </div>
    </form>
  );
}
