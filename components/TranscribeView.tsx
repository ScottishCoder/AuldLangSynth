import React, { useEffect, useMemo, useRef, useState } from 'react';
import { env, pipeline } from '@xenova/transformers';
import { useAppStore } from '../store/useAppStore';
import { ChunkingMode } from '../types';

type TaskOption = 'transcribe' | 'translate' | 'summarize';

export const TranscribeView: React.FC = () => {
    const config = useAppStore(state => state.config);
    const vectorDbEnabled = useAppStore(state => state.config.vectorDb.enabled);
    const ingestTranscription = useAppStore(state => state.ingestTranscription);

    const [youtubeUrl, setYoutubeUrl] = useState('');
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [task, setTask] = useState<TaskOption>('transcribe');
    const [status, setStatus] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [output, setOutput] = useState('');
    const [detectedLanguage, setDetectedLanguage] = useState<string | null>(null);
    const [isRunning, setIsRunning] = useState(false);
    const [isEmbedding, setIsEmbedding] = useState(false);
    const [embedStatus, setEmbedStatus] = useState<string | null>(null);
    const [embedError, setEmbedError] = useState<string | null>(null);
    const [embedToVectorDb, setEmbedToVectorDb] = useState(vectorDbEnabled);
    const [backendNote, setBackendNote] = useState<string | null>('Using remote Xenova/whisper-tiny.en (quantized) with the WASM backend.');
    const [yscCookie, setYscCookie] = useState('');
    const [fullCookie, setFullCookie] = useState('');
    const [progress, setProgress] = useState<number | null>(null);
    const [sourceLabel, setSourceLabel] = useState<string | null>(null);
    const [chunkSize, setChunkSize] = useState<number>(config.chunkSize);
    const [chunkOverlap, setChunkOverlap] = useState<number>(config.chunkOverlap);
    const [chunkingMode, setChunkingMode] = useState<ChunkingMode>(config.chunkingMode ?? 'standard');
    const [userTunedChunks, setUserTunedChunks] = useState(false);

    const asrPipelineRef = useRef<any>(null);
    const summarizerPipelineRef = useRef<any>(null);
    const abortRef = useRef(false);
    const streamingTextRef = useRef('');
    const tempYoutubeFileUrlRef = useRef<string | null>(null);
    const youtubeCacheRef = useRef<Map<string, { text: string; language: string | null; source: string }>>(new Map());

    const modelLabel = useMemo(() => 'Xenova/whisper-tiny.en', []);

    const interpretModelError = (err: unknown): string => (err instanceof Error ? err.message : String(err));

    const extractYoutubeId = (value: string): string | null => {
        try {
            const url = new URL(value);
            if (/youtu\.be$/i.test(url.hostname)) {
                return url.pathname.replace('/', '') || null;
            }
            if (/youtube\.com$/i.test(url.hostname)) {
                const id = url.searchParams.get('v');
                if (id) return id;
                const pathParts = url.pathname.split('/');
                const watchIndex = pathParts.findIndex(part => part === 'v');
                if (watchIndex >= 0 && pathParts[watchIndex + 1]) return pathParts[watchIndex + 1];
            }
        } catch {
            /* ignore */
        }
        return null;
    };

    // Minimal factory to reuse pipelines (single instance).
    env.allowLocalModels = false;
    env.allowRemoteModels = true;
    env.localModelPath = '/';
    class AutomaticSpeechRecognitionPipelineFactory {
        static task = 'automatic-speech-recognition';
        static model: string | null = null;
        static quantized: boolean | null = null;
        static instance: any = null;

        static async getInstance(progress_callback?: (data: any) => void) {
            if (this.instance === null) {
                this.instance = await pipeline(this.task as any, this.model as any, {
                    quantized: this.quantized ?? true,
                    revision: this.model?.includes('/whisper-medium') ? 'no_attentions' : 'main',
                    progress_callback,
                });
            }
            return this.instance;
        }
    }

    const loadAsrPipeline = async (): Promise<any> => {
        if (asrPipelineRef.current) return asrPipelineRef.current;
        setStatus('Loading Whisper model...');

        const device: 'wasm' = 'wasm';
        (env as any).allowLocalModels = false;
        (env as any).allowRemoteModels = true;
        (env as any).cacheDir = 'transformers-cache-v3';
        (env as any).useBrowserCache = false;

        if (AutomaticSpeechRecognitionPipelineFactory.model !== modelLabel || AutomaticSpeechRecognitionPipelineFactory.quantized !== true) {
            if (AutomaticSpeechRecognitionPipelineFactory.instance?.dispose) {
                await AutomaticSpeechRecognitionPipelineFactory.instance.dispose();
            }
            AutomaticSpeechRecognitionPipelineFactory.model = modelLabel;
            AutomaticSpeechRecognitionPipelineFactory.quantized = true;
            AutomaticSpeechRecognitionPipelineFactory.instance = null;
        }

        const instance = await AutomaticSpeechRecognitionPipelineFactory.getInstance((data) => {
            if (data?.status) setStatus(String(data.status));
        });

        instance._device = device;
        instance._config = { ...(instance._config ?? {}), chunk_length_s: 30, stride_length_s: 5 };
        asrPipelineRef.current = instance;
        setBackendNote('Using remote Xenova/whisper-tiny.en (quantized) with the WASM backend.');
        return instance;
    };

    const loadSummarizerPipeline = async (): Promise<any> => {
        if (summarizerPipelineRef.current) return summarizerPipelineRef.current;
        setStatus('Loading summarizer model...');
        try {
            (env as any).allowLocalModels = false;
            (env as any).allowRemoteModels = true;
            (env as any).backends.onnx = ['wasm'];
            const instance = await pipeline('summarization', 'Xenova/distilbart-cnn-12-6');
            summarizerPipelineRef.current = instance;
            return instance;
        } catch (err) {
            const friendly = interpretModelError(err);
            throw new Error(`Failed to load summarizer: ${friendly}`);
        }
    };

    const resolveAudioBlob = async (): Promise<{ blob: Blob; label: string }> => {
        if (selectedFile) {
            const buffer = await selectedFile.arrayBuffer();
            return {
                blob: new Blob([buffer], { type: selectedFile.type || 'audio/wav' }),
                label: selectedFile.name,
            };
        }
        if (youtubeUrl.trim()) {
            setStatus('Fetching audio via backend...');
            const proxied = await fetch('/api/audio/youtube', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    url: youtubeUrl.trim(),
                    ysc: yscCookie.trim() || undefined,
                    cookie: fullCookie.trim() || undefined,
                }),
            });
            if (!proxied.ok) {
                const detail = await proxied.text().catch(() => '');
                throw new Error(`Backend YouTube fetch failed (${proxied.status}): ${detail || 'check server logs'}`);
            }
            const contentType = proxied.headers.get('content-type') ?? 'audio/webm';
            const blob = await proxied.blob();
            // Store as a temporary File to mimic uploads, and keep an object URL we can revoke.
            const tempFile = new File([blob], `youtube-audio-${Date.now()}.wav`, { type: contentType });
            if (tempYoutubeFileUrlRef.current) {
                URL.revokeObjectURL(tempYoutubeFileUrlRef.current);
            }
            tempYoutubeFileUrlRef.current = URL.createObjectURL(tempFile);
            setSelectedFile(tempFile);
            return { blob: tempFile, label: youtubeUrl.trim() };
        }
        throw new Error('Provide a YouTube URL or upload an audio file to continue.');
    };

    const decodeBlobToFloat32 = async (blob: Blob): Promise<{ array: Float32Array; sampling_rate: number }> => {
        const audioCtx = new AudioContext();
        const arrayBuffer = await blob.arrayBuffer();
        const decoded = await audioCtx.decodeAudioData(arrayBuffer);
        const channels = decoded.numberOfChannels;
        const length = decoded.length;
        const data = new Float32Array(length);
        const channelData = [];
        for (let i = 0; i < channels; i++) {
            channelData.push(decoded.getChannelData(i));
        }
        if (channels === 1) {
            data.set(channelData[0]);
        } else {
            for (let i = 0; i < length; i++) {
                let sum = 0;
                for (let c = 0; c < channels; c++) {
                    sum += channelData[c][i] || 0;
                }
                data[i] = sum / channels;
            }
        }
        const targetRate = 16000;
        if (decoded.sampleRate === targetRate) {
            return { array: data, sampling_rate: targetRate };
        }
        // Linear resample to 16k
        const ratio = decoded.sampleRate / targetRate;
        const newLength = Math.max(1, Math.floor(data.length / ratio));
        const resampled = new Float32Array(newLength);
        for (let i = 0; i < newLength; i++) {
            const origIndex = i * ratio;
            const idx0 = Math.floor(origIndex);
            const idx1 = Math.min(idx0 + 1, data.length - 1);
            const frac = origIndex - idx0;
            resampled[i] = data[idx0] * (1 - frac) + data[idx1] * frac;
        }
        return { array: resampled, sampling_rate: targetRate };
    };

    const runTranscription = async () => {
        abortRef.current = false;
        streamingTextRef.current = '';
        const youtubeKey = youtubeUrl.trim() ? `yt:${extractYoutubeId(youtubeUrl.trim()) ?? youtubeUrl.trim()}` : null;
        if (youtubeKey) {
            const cached = youtubeCacheRef.current.get(youtubeKey);
            if (cached) {
                setStatus('Completed (cached)');
                setOutput(cached.text);
                setDetectedLanguage(cached.language);
                setSourceLabel(cached.source);
                return;
            }
        }
        setIsRunning(true);
        setStatus('Preparing audio...');
        setError(null);
        setEmbedStatus(null);
        setEmbedError(null);
        setDetectedLanguage(null);
        setProgress(null);

        try {
            const { blob, label } = await resolveAudioBlob();
            const asr = await loadAsrPipeline();
            const { array: audioArray } = await decodeBlobToFloat32(blob);

            // Streaming-style decoding similar to whisper-web
            const chunk_length_s = task === 'summarize' ? 30 : 30;
            const stride_length_s = task === 'summarize' ? 5 : 5;
            const featureCfg = (asr as any)?.processor?.feature_extractor?.config ?? {};
            const modelCfg = (asr as any)?.model?.config ?? {};
            const time_precision =
                Number(featureCfg.chunk_length ?? chunk_length_s) /
                Number(modelCfg.max_source_positions ?? 1500);

            type ChunkState = { tokens: number[]; finalised: boolean; timestamp?: [number, number | null]; offset?: number };
            const chunksToProcess: ChunkState[] = [{ tokens: [], finalised: false }];
            let chunkCount = 0;
            let startTime: number | undefined;
            let numTokens = 0;

            const chunk_callback = (chunk: any) => {
                const last = chunksToProcess[chunksToProcess.length - 1];
                Object.assign(last, chunk);
                last.finalised = true;
                if (!chunk.is_last) {
                    chunksToProcess.push({ tokens: [], finalised: false });
                }
            };

            const callback_function = (item: any) => {
                const last = chunksToProcess[chunksToProcess.length - 1];
                const outputIds = item?.[0]?.output_token_ids;
                if (Array.isArray(outputIds)) {
                    last.tokens = [...outputIds];
                }
                // Decode merged text for UI
                try {
                    const data = (asr as any)?.tokenizer?._decode_asr?.(chunksToProcess, {
                        time_precision,
                        return_timestamps: true,
                        force_full_sequences: false,
                    });
                    if (data?.text) {
                        const decoded = String(data.text);
                        streamingTextRef.current = decoded;
                        setOutput(decoded);
                    }
                } catch (err) {
                    console.warn('Streaming decode failed:', err);
                }

                startTime ??= performance.now();
                if (numTokens++ > 0) {
                    const tps = (numTokens / (performance.now() - startTime)) * 1000;
                    setStatus(`Streaming… ${tps.toFixed(1)} tok/s`);
                }
            };

            const result = await asr(audioArray as any, {
                chunk_length_s: 30,
                stride_length_s: 5,
                return_timestamps: true,
                task: task === 'translate' ? 'translate' : 'transcribe',
                language: task === 'translate' ? 'en' : undefined,
                callback_function,
                chunk_callback,
                progress_callback: (data: { status?: string; progress?: number }) => {
                    if (abortRef.current) return;
                    if (data?.progress != null) {
                        setProgress(Math.round(Math.max(0, Math.min(1, data.progress)) * 100));
                    }
                    if (data?.status) {
                        setStatus(data.status);
                    }
                },
            });

            if (abortRef.current) return;

            const transcript = (result as any)?.text;
            const chunkText = Array.isArray((result as any)?.chunks)
                ? (result as any).chunks.map((c: any) => (c?.text ?? '').trim()).join(' ').trim()
                : '';
            let text = typeof transcript === 'string' && transcript.trim().length > 0
                ? transcript.trim()
                : chunkText;
            if (!text) {
                try {
                    const merged = (asr as any)?.tokenizer?._decode_asr?.(chunksToProcess, {
                        time_precision,
                        return_timestamps: true,
                        force_full_sequences: false,
                    });
                    if (merged?.text) {
                        text = String(merged.text).trim();
                    }
                } catch (err) {
                    console.warn('Final decode fallback failed:', err);
                }
            }
            if (!text && streamingTextRef.current.trim()) {
                text = streamingTextRef.current.trim();
            }
            if (!text && !abortRef.current) {
                // Retry once without timestamps/streaming to recover a blank decode.
                setStatus('No text returned, retrying without timestamps…');
                const retryResult = await asr(audioArray as any, {
                    task: task === 'translate' ? 'translate' : 'transcribe',
                    language: task === 'translate' ? 'en' : undefined,
                    return_timestamps: false,
                });
                const retryText = typeof (retryResult as any)?.text === 'string' ? (retryResult as any).text.trim() : '';
                if (retryText) {
                    text = retryText;
                }
            }
            const lang = (result as any)?.language ?? null;
            if (!text) {
                console.warn('ASR returned no text. Raw result:', result);
            }

            if (task === 'summarize') {
                const summarizer = await loadSummarizerPipeline();
                const summary = await summarizer(text, {
                    max_new_tokens: 220,
                    min_length: 48,
                } as any);
                const candidate = Array.isArray(summary) ? summary[0] : summary;
                const summaryText = (candidate as any)?.summary_text ?? (candidate as any)?.summary ?? '';
                if (typeof summaryText === 'string' && summaryText.trim()) {
                    text = summaryText.trim();
                }
            }

            setOutput(text);
            setSourceLabel(label);
            setDetectedLanguage(lang ?? null);
            setStatus(text ? 'Completed' : 'Completed (no text returned)');
            if (youtubeKey && text) {
                youtubeCacheRef.current.set(youtubeKey, { text, language: lang ?? null, source: label });
            }
        } catch (err) {
            const friendly = interpretModelError(err);
            setError(friendly);
            setStatus(null);
        } finally {
            setIsRunning(false);
            setProgress(null);
            if (tempYoutubeFileUrlRef.current) {
                URL.revokeObjectURL(tempYoutubeFileUrlRef.current);
                tempYoutubeFileUrlRef.current = null;
                setSelectedFile(null);
            }
        }
    };

    const recommendedChunkSize = useMemo(() => {
        const len = output.length;
        if (len > 140_000) return 1600;
        if (len > 100_000) return 1400;
        if (len > 70_000) return 1200;
        if (len > 40_000) return 960;
        return config.chunkSize;
    }, [output.length, config.chunkSize]);

    useEffect(() => {
        if (!output.trim()) return;
        if (userTunedChunks) return;
        setChunkSize(recommendedChunkSize);
    }, [output, recommendedChunkSize, userTunedChunks]);

    useEffect(() => {
        setChunkingMode(config.chunkingMode ?? 'standard');
    }, [config.chunkingMode]);

    useEffect(() => {
        // Remote-only: disable local models.
        const e = env as any;
        e.allowRemoteModels = true;
        e.allowLocalModels = false;
        e.localModelPath = '/';
        e.useBrowserCache = false;
        e.cacheDir = 'transformers-cache-v2';
    }, []);

    const handleEmbed = async () => {
        if (!output.trim()) {
            setEmbedError('Run a task first to generate text.');
            return;
        }
        setIsEmbedding(true);
        setEmbedStatus('Embedding transcript...');
        setEmbedError(null);

        try {
            const { embeddings } = await ingestTranscription({
                text: output,
                source: sourceLabel ?? task,
                pushToVectorDb: embedToVectorDb && vectorDbEnabled,
                chunkSize,
                chunkOverlap,
                chunkingMode,
            });
            const synced = embedToVectorDb && vectorDbEnabled;
            setEmbedStatus(`Embedded ${embeddings.length} chunk(s)${synced ? ' and synced to your vector DB.' : '.'}`);
        } catch (err) {
            setEmbedError(err instanceof Error ? err.message : String(err));
            setEmbedStatus(null);
        } finally {
            setIsEmbedding(false);
        }
    };

    return (
        <div className="space-y-8">
            <header className="space-y-2">
                <p className="text-sm uppercase tracking-wide text-indigo-300 font-semibold">Audio intelligence</p>
                <h1 className="text-4xl font-bold">Transcribe &amp; Enrich</h1>
                <p className="text-gray-400 max-w-3xl">
                    Run Whisper remotely via transformers.js (Xenova/whisper-tiny.en, quantized).
                    Bring in YouTube audio or uploaded files, choose your task, and optionally push the cleaned output straight into your embedding store.
                </p>
            </header>

            <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="bg-gray-800 border border-gray-700 rounded-lg p-5 space-y-4 lg:col-span-2">
                    <div className="flex items-center justify-between gap-4">
                        <div>
                            <p className="text-sm font-semibold text-gray-200">Source</p>
                            <p className="text-xs text-gray-400">Paste a YouTube URL (audio-only fetch) or upload audio.</p>
                        </div>
                        {progress != null && (
                            <div className="flex items-center gap-2 text-xs text-indigo-300">
                                <div className="w-32 h-1.5 bg-gray-700 rounded-full overflow-hidden">
                                    <div
                                        className="h-full bg-gradient-to-r from-indigo-400 via-blue-500 to-emerald-400"
                                        style={{ width: `${progress}%` }}
                                    />
                                </div>
                                <span>{progress}%</span>
                            </div>
                        )}
                    </div>
                    <div className="space-y-3">
                        <label className="text-sm font-semibold text-gray-300">YouTube URL</label>
                        <input
                            value={youtubeUrl}
                            onChange={e => setYoutubeUrl(e.target.value)}
                            placeholder="https://www.youtube.com/watch?v=..."
                            className="w-full bg-gray-900 border border-gray-700 rounded-md px-3 py-2 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <p className="text-xs text-amber-300">
                            Direct fetch is used; CORS-protected videos may require a backend proxy.
                        </p>
                    </div>
                    <div className="space-y-3">
                        <label className="text-sm font-semibold text-gray-300">YSC cookie (optional)</label>
                        <input
                            value={yscCookie}
                            onChange={e => setYscCookie(e.target.value)}
                            placeholder="Paste your YSC cookie value to help with restricted videos"
                            className="w-full bg-gray-900 border border-gray-700 rounded-md px-3 py-2 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <p className="text-xs text-gray-500">Sent only to your backend to improve access to restricted YouTube videos.</p>
                    </div>
                    <div className="space-y-3">
                        <label className="text-sm font-semibold text-gray-300">Full YouTube cookie (optional)</label>
                        <input
                            value={fullCookie}
                            onChange={e => setFullCookie(e.target.value)}
                            placeholder='e.g., VISITOR_INFO1_LIVE=...; YSC=...; SID=...'
                            className="w-full bg-gray-900 border border-gray-700 rounded-md px-3 py-2 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <p className="text-xs text-gray-500">Use a full cookie string from a logged-in session if needed. It is posted to your backend (not in the URL).</p>
                    </div>
                    <div className="space-y-3">
                        <label className="text-sm font-semibold text-gray-300">Audio file</label>
                        <div className="flex items-center gap-3">
                            <input
                                type="file"
                                accept="audio/*"
                                onChange={e => setSelectedFile(e.target.files?.[0] ?? null)}
                                className="text-sm text-gray-200"
                            />
                            {selectedFile && (
                                <span className="text-xs text-gray-400 truncate">{selectedFile.name}</span>
                            )}
                        </div>
                    </div>
                    <div className="space-y-3">
                        <p className="text-sm font-semibold text-gray-300">Task</p>
                        <div className="flex flex-wrap gap-2">
                            {(['transcribe', 'translate', 'summarize'] as TaskOption[]).map(option => (
                                <button
                                    key={option}
                                    onClick={() => setTask(option)}
                                    className={`px-3 py-2 rounded-md text-sm font-semibold transition-colors ${
                                        task === option
                                            ? 'bg-indigo-600 text-white'
                                            : 'bg-gray-900 text-gray-300 border border-gray-700 hover:border-indigo-500/60'
                                    }`}
                                >
                                    {option === 'transcribe' && 'Transcribe'}
                                    {option === 'translate' && 'Translate to English'}
                                    {option === 'summarize' && 'Summarize transcript'}
                                </button>
                            ))}
                        </div>
                        <p className="text-xs text-gray-500">
                            Translate uses Whisper’s built-in translation; summarize runs a lightweight BART summarizer on the transcript.
                        </p>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                        <div className="text-sm text-gray-400">
                            <p className="font-semibold text-gray-200">Model</p>
                            <p>{modelLabel}</p>
                            {backendNote && <p className="text-xs text-amber-300">{backendNote}</p>}
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                onClick={() => {
                                    abortRef.current = true;
                                    setIsRunning(false);
                                    setStatus(null);
                                    setProgress(null);
                                }}
                                disabled={!isRunning}
                                className="px-3 py-2 text-sm font-semibold text-gray-300 bg-gray-900 border border-gray-700 rounded-md hover:border-red-500/60 disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={() => {
                                    abortRef.current = false;
                                    void runTranscription();
                                }}
                                disabled={isRunning}
                                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {isRunning ? 'Running…' : 'Run task'}
                            </button>
                        </div>
                    </div>
                    {(status || error) && (
                        <div className={`text-sm px-3 py-2 rounded-md border ${error ? 'border-red-500 text-red-300' : 'border-indigo-500 text-indigo-200'}`}>
                            {error ?? status}
                        </div>
                    )}
                </div>

                <div className="bg-gray-800 border border-gray-700 rounded-lg p-5 space-y-4">
                    <p className="text-sm font-semibold text-gray-200">Ready for embeddings</p>
                    <ul className="text-sm text-gray-400 space-y-2">
                        <li>
                            Chunk size: {chunkSize} (recommended {recommendedChunkSize})
                            {userTunedChunks && <span className="text-amber-300 ml-2">custom</span>}
                        </li>
                        <li>Overlap: {chunkOverlap}</li>
                        <li>Chunking: {chunkingMode === 'semantic' ? 'Semantic (boundary-aware)' : 'Standard (fast)'}</li>
                        <li>Embedding model: {config.embeddingModel.provider} / {config.embeddingModel.name}</li>
                        <li>Vector DB: {vectorDbEnabled ? 'Enabled' : 'Disabled'}</li>
                        {detectedLanguage && <li>Detected language: {detectedLanguage}</li>}
                        {sourceLabel && <li className="truncate" title={sourceLabel}>Source: {sourceLabel}</li>}
                    </ul>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="text-sm text-gray-300 space-y-1">
                            <span className="flex items-center justify-between">
                                <span className="font-semibold">Chunk size</span>
                                <button
                                    type="button"
                                    className="text-xs text-indigo-300 hover:text-indigo-200"
                                    onClick={() => {
                                        setChunkSize(recommendedChunkSize);
                                        setUserTunedChunks(false);
                                    }}
                                >
                                    Use recommended
                                </button>
                            </span>
                            <input
                                type="range"
                                min={256}
                                max={2000}
                                step={32}
                                value={chunkSize}
                                onChange={e => {
                                    setChunkSize(Number(e.target.value));
                                    setUserTunedChunks(true);
                                }}
                                className="w-full"
                            />
                            <span className="text-xs text-gray-500">Larger chunks = fewer, denser embeddings for long audio.</span>
                        </label>
                        <label className="text-sm text-gray-300 space-y-1">
                            <span className="font-semibold">Overlap</span>
                            <input
                                type="range"
                                min={0}
                                max={400}
                                step={16}
                                value={chunkOverlap}
                                onChange={e => {
                                    setChunkOverlap(Number(e.target.value));
                                    setUserTunedChunks(true);
                                }}
                                className="w-full"
                            />
                            <span className="text-xs text-gray-500">More overlap keeps context continuity between chunks.</span>
                        </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="text-sm text-gray-300 space-y-1">
                            <span className="font-semibold">Chunking mode</span>
                            <select
                                value={chunkingMode}
                                onChange={e => setChunkingMode(e.target.value as ChunkingMode)}
                                className="mt-1 block w-full bg-gray-900 border border-gray-700 rounded-md py-2 px-3 text-white focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 text-sm"
                            >
                                <option value="standard">Standard (faster)</option>
                                <option value="semantic">Semantic (keep paragraphs)</option>
                            </select>
                            <span className="text-xs text-gray-500">Semantic keeps sentences/paragraphs intact to reduce mid-idea cuts.</span>
                        </label>
                    </div>
                    <div className="flex items-center gap-2">
                        <input
                            type="checkbox"
                            id="embed-to-vector"
                            checked={embedToVectorDb}
                            onChange={e => setEmbedToVectorDb(e.target.checked)}
                            disabled={!vectorDbEnabled}
                            className="h-4 w-4 text-indigo-600 border-gray-600 rounded"
                        />
                        <label htmlFor="embed-to-vector" className={`text-sm ${vectorDbEnabled ? 'text-gray-200' : 'text-gray-500'}`}>
                            Sync to vector DB after embedding
                            {!vectorDbEnabled && ' (enable in settings)'}
                        </label>
                    </div>
                    <button
                        onClick={() => void handleEmbed()}
                        disabled={isEmbedding || !output.trim()}
                        className="w-full px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {isEmbedding ? 'Embedding…' : 'Embed transcript'}
                    </button>
                    {(embedStatus || embedError) && (
                        <div className={`text-sm px-3 py-2 rounded-md border ${embedError ? 'border-red-500 text-red-300' : 'border-emerald-500 text-emerald-200'}`}>
                            {embedError ?? embedStatus}
                        </div>
                    )}
                </div>
            </section>

            <section className="bg-gray-800 border border-gray-700 rounded-lg p-5 space-y-3">
                <div className="flex items-center justify-between">
                    <div>
                        <p className="text-sm font-semibold text-gray-200">Output</p>
                        <p className="text-xs text-gray-500">Inspect and tweak before embedding.</p>
                    </div>
                    <span className="text-xs px-2 py-1 rounded-full bg-gray-900 border border-gray-700 text-gray-300">
                        {task === 'translate' ? 'Translation' : task === 'summarize' ? 'Summary' : 'Transcript'}
                    </span>
                </div>
                <textarea
                    value={output}
                    onChange={e => setOutput(e.target.value)}
                    placeholder="Run a task to see results here…"
                    className="w-full min-h-[220px] bg-gray-900 border border-gray-700 rounded-md px-3 py-2 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
            </section>
        </div>
    );
};
