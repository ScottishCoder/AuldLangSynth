// Defining all necessary TypeScript types for the application state.

// existing content preserved from original file
export interface AppFile {
  id: string;
  name: string;
  size: number;
  file?: File | null;
  status: 'idle' | 'processing' | 'embedding' | 'syncing' | 'generating' | 'done' | 'error';
  progress: number;
  pages: number;
  error?: string;
  contentPreview?: string;
  chunkCount?: number;
  embeddingCount?: number;
  relativePath?: string;
  processedAt?: number;
  sourceReleased?: boolean;
  hash?: string;
  duplicateOf?: string;
}

export interface EmbeddingResult {
  id: string;
  fileId: string;
  textBytes: Uint8Array;
  embedding: number[];
  x: number; // for 2D visualization
  y: number; // for 2D visualization
  z: number; // for 3D visualization
  inVectorDb?: boolean;
  vectorDbId?: string;
}

export type QualityMetricKey = 'accuracy' | 'completeness' | 'clarity' | 'overall';

export interface DatasetEvaluationAxis {
  key: QualityMetricKey;
  label: string;
  description: string;
  guidanceTemplate: string;
}

export type BuiltInDatasetProfileId =
  | 'instruction_following'
  | 'chat_dialogue'
  | 'code_assistant'
  | 'safety_preference'
  | 'domain_cybersecurity'
  | 'redteam_ethical_hacker'
  | 'forensic_reporter'
  | 'threat_intel_brief'
  | 'purple_team_exercise'
  | 'policy_gap_analysis'
  | 'security_enablement_training'
  | 'reverse_engineering_assembly'
  | 'reverse_engineering'
  | 'tool_calling'
  | 'sql_query';

export type DatasetProfileId = BuiltInDatasetProfileId | string;

export interface DatasetProfile {
  id: DatasetProfileId;
  name: string;
  summary: string;
  description: string;
  audience: string;
  useCases: string[];
  recordType: 'alpaca' | 'conversation';
  topics?: string[];
  recordSchema: {
    instructionLabel: string;
    inputLabel?: string;
    outputLabel: string;
    metadataFields: Array<{ key: string; label: string; description?: string }>;
  };
  generationPrompt: string;
  groundTruthPrompt: string;
  judgeGuidance: string;
  evaluationAxes: DatasetEvaluationAxis[];
  persona?: string;
}

export type ConversationTurn = {
    role: 'user' | 'assistant';
    content: string;
};

export interface ConversationRecord {
    id: string;
    turns: ConversationTurn[];
    timestamp: number;
    context?: string;
    profileId?: DatasetProfileId;
    metadata?: Record<string, any>;
}

export type DatasetRecord = AlpacaRecord | ConversationRecord;

export interface AlpacaRecord {
  id: string;
  instruction: string;
  input: string;
  output: string;
  timestamp: number;
  context?: string;
  profileId?: DatasetProfileId;
  metadata?: Record<string, any>;
}

export interface SystemMetrics {
    rate: number;
    tasks: number;
}

export interface GenerationStatus {
    state: 'idle' | 'running' | 'paused' | 'stopping' | 'completed' | 'error';
    progress: number; // Overall progress %
    message: string;
    currentFile: string; // name of the file being processed
    samplesGenerated: number;
    totalSamplesToGenerate: number;
}

export interface EvaluationController {
    runId: string | null;
    state: 'idle' | 'running' | 'paused' | 'completed' | 'error';
    total: number;
    processed: number;
    source: 'dataset' | 'judging';
    lastError?: string;
}

export interface AutoRefineController {
    state: 'idle' | 'running' | 'paused' | 'completed' | 'error';
    total: number;
    processed: number;
    successCount: number;
    failureCount: number;
    lastError?: string;
}

export interface CloseTheLoopStatus {
    state: 'idle' | 'generating_started' | 'generating_finished' | 'judging_started' | 'judging_finished' | 'refining_started' | 'refining_finished' | 'stopping';
    currentSample: AlpacaRecord | null;
    lastEvaluation: EvaluationResult | null;
    loopCount: number;
}

export type ModelProvider = 'vllm' | 'ollama' | 'openai' | 'google' | 'openrouter' | 'custom' | 'koboldcpp';

export interface ProviderRateLimit {
    requestsPerMinute: number;
}

export interface JudgeAdapterConfig {
    id: string;
    name: string;
    description?: string;
}

export interface ModelConfig {
    provider: ModelProvider;
    name: string;
}

export interface VectorDBConfig {
    host: string;
    apiKey: string;
    collectionName: string;
    vectorSize: number;
    useTls?: boolean;
    enabled?: boolean;
}

export interface AppConfig {
    // LLM Hosts for local models
    vllmHost: string;
    ollamaHost: string;
    koboldcppHost: string;

    // API Keys for external services
    apiKeyOpenAI: string;
    apiKeyGoogle: string;
    apiKeyOpenRouter: string;
    
    // Custom Endpoint for any OpenAI-compatible API
    customOpenAIEndpoint: string;

    // Model configurations
    embeddingModel: ModelConfig;
    teacherModel: ModelConfig;
    judgeModel: ModelConfig;
    teacherProviderOverride?: ModelProvider;
  vectorDb: VectorDBConfig;
  rateLimits?: Partial<Record<ModelProvider, ProviderRateLimit>>;
  judgeAdapterId?: string;
    
  // Generation parameters
  maxConcurrent: number;
  teacherConcurrency?: number;
  judgeConcurrency?: number;
  contextChunks: number;
  topK?: number;
  topP?: number;
  temperature?: number;
  modelTopK?: number;
  repetitionPenalty?: number;
  maxTokens?: number;
  activeGrammar?: string;
  useGrammar?: boolean;
  numSamplesPerFile: number;
  autoScaleSamplesPerFile: boolean;
  embeddingBatchSize: number; // New setting to control embedding batch size
  chunkSize: number; // Size of text chunks for embedding
  chunkOverlap: number; // Overlap between text chunks for embedding
  chunkingMode: ChunkingMode; // Strategy for splitting text into chunks
  judgeThreshold: number;

  // Judge prompts
  groundTruthPrompt: string;

  // Stratified planner (auto prompt steering)
  autoInjectStrataPrompt?: boolean;
  stratifiedNextAsk?: string;
  datasetProfileId?: DatasetProfileId;
}

export type ThemeId =
  | 'midnight'
  | 'sunset'
  | 'emerald'
  | 'ocean'
  | 'rose'
  | 'slate'
  | 'amber'
  | 'violet'
  | 'teal'
  | 'mono'
  | 'cyber'
  | 'terminal'
  | 'aurora'
  | 'custom';

export type ChunkingMode = 'standard' | 'semantic';

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  description: string;
  accent: string;
}

export interface ThemeVariables {
  accent500: string;
  accent600: string;
  accent400: string;
  accent300: string;
  accent200: string;
  bg900: string;
  bg800: string;
  bg700: string;
  border700: string;
}

export interface CustomTheme extends ThemeDefinition {
  variables: ThemeVariables;
}

export interface ReverseEngineeringSection {
  name: string;
  entropy: number;
  virtual_size?: number;
  raw_size?: number;
  virtualSize?: number;
  virtualAddress?: number;
  sizeOfRawData?: number;
  pointerToRawData?: number;
  pointerToRelocations?: number;
  pointerToLineNumbers?: number;
  numberOfRelocations?: number;
  numberOfLineNumbers?: number;
  characteristics?: number;
}

export interface ReverseEngineeringStaticFeatures {
  imported_functions: string[];
  strings: string[];
  sections: ReverseEngineeringSection[];
  notes?: string[];
  error?: string;
  pe_headers?: {
    file: {
      machine: number;
      numberOfSections: number;
      timeDateStamp: number;
      characteristics: number;
    };
    optional: {
      magic: number;
      addressOfEntryPoint: number;
      imageBase: number | string;
      dllCharacteristics: number;
      subsystem: number;
      sizeOfImage: number;
      sizeOfHeaders: number;
      timeDateStamp?: number;
      majorLinkerVersion?: number;
      minorLinkerVersion?: number;
    majorOperatingSystemVersion?: number;
    minorOperatingSystemVersion?: number;
    };
  };
  data_directories?: Array<{
    name: string;
    virtualAddress: number;
    size: number;
  }>;
  export_directory?: {
    name?: string;
    ordinalBase: number;
    timeDateStamp: number;
    characteristics: number;
    numberOfFunctions: number;
    numberOfNames: number;
    addressOfFunctions: number;
    addressOfNames: number;
    addressOfNameOrdinals: number;
    symbols: Array<{
      name?: string;
      ordinal: number;
      rva: number;
      forwardedName?: string;
    }>;
  } | null;
  import_directory?: Array<{
    dll: string;
    originalFirstThunk: number;
    firstThunk: number;
    timeDateStamp: number;
    forwarderChain: number;
    functions: Array<{
      name?: string;
      ordinal?: number;
      hint?: number;
      thunkRva: number;
      iatRva: number;
      importByOrdinal: boolean;
      forwardedName?: string;
    }>;
  }>;
  delay_imports?: Array<{
    dll: string;
    attributes: number;
    importNameTableRva: number;
    importAddressTableRva: number;
    boundImportAddressTableRva: number;
    unloadInformationTableRva: number;
    moduleHandleRva: number;
    timeDateStamp: number;
    functions: Array<{
      name?: string;
      ordinal?: number;
      hint?: number;
      thunkRva: number;
      iatRva: number;
      importByOrdinal: boolean;
      forwardedName?: string;
    }>;
  }>;
  bound_imports?: Array<{
    dll: string;
    timeDateStamp: number;
    forwarderRefCount: number;
  }>;
  tls?: {
    startAddressOfRawData: number | string;
    endAddressOfRawData: number | string;
    addressOfIndex: number | string;
    addressOfCallbacks: number | string;
    sizeOfZeroFill: number;
    characteristics: number;
    callbacks: Array<number | string>;
  } | null;
  load_config?: {
    size: number;
    timeDateStamp: number;
    securityCookie?: number | string;
    seHandlerTable?: number | string;
    seHandlerCount?: number;
    guardFlags?: number;
    guardCfCheckFunctionPointer?: number | string;
    guardCfDispatchFunctionPointer?: number | string;
  } | null;
  base_relocations?: Array<{
    virtualAddress: number;
    sizeOfBlock: number;
    entries: Array<{ type: number; offset: number }>;
  }>;
  overlay?: { offset: number; size: number } | null;
  anti_analysis?: string[];
}

export interface ReverseEngineeringDynamicBehavior {
  processes_spawned?: string[];
  registry_modifications?: string[];
  network_activity?: Array<Record<string, any>>;
  notes?: string[];
  [key: string]: any;
}

export interface ReverseEngineeringRecord {
  sample_id: string;
  file_metadata: {
    sha256: string;
    filename: string;
    filesize_bytes: number;
    file_type: string;
  };
  static_features: ReverseEngineeringStaticFeatures;
  dynamic_behavior: ReverseEngineeringDynamicBehavior;
  ioc_list: string[];
  attack_mapping: Array<{ technique_id: string; technique_name: string }>;
  summary: string;
  mitigation_recommendations: string;
}

export interface EvaluationResult {
    accuracy: number;
    completeness: number;
    clarity: number;
    overall: number;
    feedback: string;
    isFlagged: boolean;
}

export interface EvaluatedAlpacaRecord extends AlpacaRecord {
    groundTruth?: string;
    evaluation: EvaluationResult;
}

export interface JudgeRun {
    id: string;
    timestamp: number;
    judgeModel: string;
    teacherModel: string;
    totalSamples: number;
    avgScore: number;
    status: 'running' | 'stopping' | 'cancelled' | 'completed' | 'failed';
}

export interface TestResult {
    success: boolean;
    message: string;
    title: string;
}

export interface DatasetSnapshot {
    id: string;
    tag: string;
    createdAt: number;
    records: AlpacaRecord[];
    notes?: string;
}

export interface EvaluationRunTag {
    runId: string;
    tags: string[];
}

export type TelemetryTarget = 'teacher' | 'judge' | 'embedding';

export interface TelemetryEvent {
    id: string;
    timestamp: number;
    provider: string;
    target: TelemetryTarget;
    latencyMs: number;
    status: 'success' | 'error';
    statusCode?: number;
    errorMessage?: string;
    concurrency?: number;
}

export interface TelemetrySummary {
    providerStats: Record<string, {
        count: number;
        errors: number;
        avgLatency: number;
    }>;
}

export interface DatasetDiff {
    baseSnapshotId: string;
    compareSnapshotId: string;
    added: number;
    removed: number;
    changed: number;
    sampleIds: {
        added: string[];
        removed: string[];
        changed: string[];
    };
}

export interface EvaluationFilterState {
    searchTerm: string;
    minScore: number;
    metadataKey?: string;
    metadataQuery?: string;
    useRegex: boolean;
    showFlaggedOnly: boolean;
}

// Augmentation support for data generation
export type AugmentationStrategy = 'paraphrase' | 'synonym_replacement' | 'back_translation';

export interface AugmentationConfig {
  strategy: AugmentationStrategy;
  variations?: number; // number of variations to generate per input
  fieldsToAugment?: string[]; // optional list of field names to augment
  language?: string; // target language for translation-based augmentations
}

export interface AugmentationTask {
  id: string;
  text: string;
  profileId?: DatasetProfileId;
  config: AugmentationConfig;
  status: 'idle' | 'queued' | 'in_progress' | 'completed' | 'failed';
  createdAt?: number;
  progress?: number;
  results?: string[];
  error?: string;
}

export interface AugmentationResult {
  originalText: string;
  augmentedTexts: string[];
  strategy: AugmentationStrategy;
}
