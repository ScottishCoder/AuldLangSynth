import React, { useCallback, useState, useRef, useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';
import { AppFile } from '../types';
import { PDFIcon, TrashIcon, UploadIcon } from './Icons';
import { motion, AnimatePresence } from 'framer-motion';
import { PDFViewerModal } from './PDFViewerModal';
import anime from 'animejs';

const SUPPORTED_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md', '.html', '.htm', '.json'];
const SUPPORTED_MIME_TYPES = new Set([
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
    'text/markdown',
    'text/html',
    'application/json'
]);


const isSupportedFile = (file: File) => {
    const name = file.name.toLowerCase();
    return SUPPORTED_EXTENSIONS.some(ext => name.endsWith(ext)) || SUPPORTED_MIME_TYPES.has(file.type);
};

const ProcessingStatus: React.FC<{ status: AppFile['status']; progress: number }> = ({ status, progress }) => {
    const barRef = useRef<HTMLDivElement | null>(null);
    const wrapperRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const el = wrapperRef.current;
        if (!el) return;
        anime.remove(el);
        anime({
            targets: el,
            opacity: [0, 1],
            translateY: [-8, 0],
            easing: 'easeOutExpo',
            duration: 360,
        });
    }, [status]);

    useEffect(() => {
        const bar = barRef.current;
        if (!bar) return;
        const clamped = Math.max(0, Math.min(progress, 100));
        anime({
            targets: bar,
            width: `${clamped}%`,
            easing: 'easeInOutCubic',
            duration: 400,
        });
    }, [progress]);

    return (
        <div ref={wrapperRef} className="w-full space-y-1">
            <div className="flex justify-between text-xs">
                <span className="text-indigo-300 capitalize">{status}...</span>
                <span className="text-indigo-300">{Math.round(progress)}%</span>
            </div>
            <div className="w-full h-1.5 bg-gray-700/70 rounded-full overflow-hidden">
                <div
                    ref={barRef}
                    className="h-full bg-gradient-to-r from-indigo-500 via-violet-500 to-purple-500 rounded-full shadow-inner"
                    style={{ width: `${Math.max(0, Math.min(progress, 100))}%` }}
                />
            </div>
        </div>
    );
};

const FileStatus: React.FC<{ file: AppFile }> = ({ file }) => {
    switch (file.status) {
        case 'idle':
            return <span className="text-xs text-gray-400">Ready to process</span>;
        case 'processing':
        case 'embedding':
        case 'syncing':
        case 'generating':
            return <ProcessingStatus status={file.status} progress={file.progress} />;
        case 'done':
            return <span className="text-xs text-green-400">Completed</span>;
        case 'error':
            return <span className="text-xs text-red-400" title={file.error}>Error</span>;
        default:
            return null;
    }
};

const FileListItem: React.FC<{
    file: AppFile;
    onRemove: (id: string) => void;
    onView: (file: AppFile) => void;
    onProcess: (id: string) => Promise<void>;
}> = ({ file, onRemove, onView, onProcess }) => {
    const formatBytes = (bytes: number, decimals = 2) => {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const dm = decimals < 0 ? 0 : decimals;
        const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
    };

    const isProcessing = file.status === 'processing' || file.status === 'embedding' || file.status === 'syncing' || file.status === 'generating';
    const canPreview = Boolean(file.file);
    const relativePath = file.relativePath && file.relativePath !== file.name ? file.relativePath : null;

    return (
        <motion.div
            layout
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, x: -50 }}
            className="flex items-center justify-between bg-gray-800 p-4 rounded-lg gap-4"
        >
            <div className="flex items-center space-x-4 min-w-0 flex-1">
                <PDFIcon className="w-8 h-8 text-red-400 flex-shrink-0" />
                <div className="min-w-0 flex-1">
                    <p
                        className={`font-semibold text-white truncate ${canPreview ? 'cursor-pointer hover:underline' : 'cursor-default'}`}
                        onClick={() => {
                            if (canPreview) onView(file);
                        }}
                    >
                        {file.name}
                    </p>
                    {relativePath && (
                        <p className="text-xs text-gray-500 truncate">{relativePath}</p>
                    )}
                    <p className="text-sm text-gray-400">
                        {formatBytes(file.size)}
                        {file.pages > 0 && ` · ${file.pages} pages`}
                        {typeof file.chunkCount === 'number' && file.chunkCount > 0 && ` · ${file.chunkCount} chunks`}
                        {typeof file.embeddingCount === 'number' && file.embeddingCount > 0 && ` · ${file.embeddingCount} embeddings`}
                    </p>
                    {file.sourceReleased && (
                        <p className="text-xs text-amber-400 mt-1">Source released after auto-processing.</p>
                    )}
                </div>
            </div>
            <div className="w-48">
                <FileStatus file={file} />
            </div>
            <div className="flex items-center space-x-2">
                <button
                    onClick={() => {
                        void onProcess(file.id);
                    }}
                    disabled={isProcessing || file.status === 'done'}
                    className="px-3 py-1.5 text-sm font-semibold text-white bg-indigo-600 rounded-md hover:bg-indigo-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    {file.status === 'done' ? 'Done' : 'Process'}
                </button>
                <button
                    onClick={() => onRemove(file.id)}
                    className="p-2 rounded-full text-gray-500 hover:bg-gray-700 hover:text-red-500 transition-colors"
                    aria-label={`Remove ${file.name}`}
                    disabled={isProcessing}
                >
                    <TrashIcon className="w-5 h-5" />
                </button>
            </div>
        </motion.div>
    );
};


export const UploadsView: React.FC = () => {
    const { files,config, addFile, removeFile, startFileProcessing, scrapeAndProcessUrl } = useAppStore();
    const [isUploading, setIsUploading] = useState(false);
    const [isDirectoryImporting, setIsDirectoryImporting] = useState(false);
    const [folderProgress, setFolderProgress] = useState<{ processed: number; total: number } | null>(null);
    const [isDragActive, setIsDragActive] = useState(false);
    const [viewingFile, setViewingFile] = useState<AppFile | null>(null);
    const [scrapeUrl, setScrapeUrl] = useState('');
    const [scrapePattern, setScrapePattern] = useState('/*');
    const [crawlDepth, setCrawlDepth] = useState(1);
    const [maxPages, setMaxPages] = useState(10);
    const [includeKeywords, setIncludeKeywords] = useState('');
    const [excludeKeywords, setExcludeKeywords] = useState('');
    const [includeSelector, setIncludeSelector] = useState('');
    const [excludeSelector, setExcludeSelector] = useState('');
    const [allowExternal, setAllowExternal] = useState(false);
    const [autoProcessScraped, setAutoProcessScraped] = useState(true);
    const [isScraping, setIsScraping] = useState(false);
    const [scrapeLog, setScrapeLog] = useState<string[]>([]);
    const cancelScrapeRef = useRef(false);
    const folderInputRef = useRef<HTMLInputElement | null>(null);
    const scrapeCheckboxIds = {
        allowExternal: 'scrape-allow-external',
        autoProcess: 'scrape-auto-process',
    } as const;

    useEffect(() => {
        if (folderInputRef.current) {
            folderInputRef.current.setAttribute('webkitdirectory', '');
            folderInputRef.current.setAttribute('directory', '');
            folderInputRef.current.setAttribute('multiple', '');
        }
    }, []);

    const yieldToBrowser = useCallback((): Promise<void> => {
        return new Promise(resolve => {
            if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
                (window as any).requestIdleCallback(() => resolve(), { timeout: 120 });
            } else {
                setTimeout(resolve, 16);
            }
        });
    }, []);

    const ingestFiles = useCallback(async (acceptedFiles: File[], options?: { autoProcess?: boolean; onProgress?: (processed: number, total: number) => void }) => {
        const autoProcess = options?.autoProcess ?? false;
        const onProgress = options?.onProgress;

        const supportedFiles = acceptedFiles.filter(isSupportedFile);
        const total = supportedFiles.length;
        onProgress?.(0, total);
        if (total === 0) {
            return;
        }

        let processed = 0;
        for (const file of supportedFiles) {
            try {
                const { fileId, reused, duplicateOf } = await addFile(file);
                if (reused) {
                    console.info(`[dedupe] ${file.name} already uploaded as file ${duplicateOf ?? fileId}; skipping processing.`);
                } else if (autoProcess) {
                    await startFileProcessing(fileId, { releaseAfterProcessing: true });
                }
            } catch (error) {
                console.error(`Failed to ingest ${file.name}:`, error);
            } finally {
                processed += 1;
                onProgress?.(processed, total);

                const shouldYield = autoProcess ? processed % 3 === 0 : processed % 10 === 0;
                if (shouldYield) {
                    await yieldToBrowser();
                }
            }
        }
    }, [addFile, startFileProcessing, yieldToBrowser]);

    const onDrop = useCallback(async (acceptedFiles: File[]) => {
        setIsUploading(true);
        setIsDragActive(false);
        try {
            await ingestFiles(acceptedFiles, { autoProcess: false });
        } finally {
            setIsUploading(false);
        }
    }, [ingestFiles]);

    const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragActive(true);
    };

    const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragActive(false);
    };
    
    const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        const files = Array.from(e.dataTransfer.files);
        if (files && files.length > 0) {
            onDrop(files);
        }
    };

    const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files ? Array.from(e.target.files) : [];
         if (files && files.length > 0) {
            onDrop(files);
        }
    };

    const handleFolderInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files ? Array.from(e.target.files) : [];
        if (!files.length) return;
        setIsDirectoryImporting(true);
        setIsUploading(true);
        setFolderProgress(null);
        try {
            await ingestFiles(files, {
                autoProcess: true,
                onProgress: (processed, total) => {
                    setFolderProgress(total > 0 ? { processed, total } : null);
                },
            });
        } catch (error) {
            console.error('Failed to import folder:', error);
        } finally {
            setIsUploading(false);
            setIsDirectoryImporting(false);
            setFolderProgress(null);
            e.target.value = '';
        }
    };

    const appendScrapeLog = useCallback((message: string) => {
        setScrapeLog(prev => {
            const next = [...prev, `${new Date().toLocaleTimeString()} — ${message}`];
            return next.slice(-200);
        });
    }, []);

    const clearScrapeLog = useCallback(() => {
        setScrapeLog([]);
    }, []);

    const patternToRegex = (pattern: string): RegExp => {
        const escaped = pattern.replace(/[.+^${}()|[\\]\\]/g, '\\$&').replace(/\*/g, '.*');
        return new RegExp(`^${escaped}$`, 'i');
    };

    const keywordList = (input: string): string[] =>
        input
            .split(/[,;\n]/)
            .map(entry => entry.trim().toLowerCase())
            .filter(Boolean);

    const extractText = (doc: Document, includeSel: string, excludeSel: string): string => {
        const workingDoc = doc.cloneNode(true) as Document;
        const removeElements = (selector: string) => {
            selector
                .split(',')
                .map(s => s.trim())
                .filter(Boolean)
                .forEach(sel => {
                    workingDoc.querySelectorAll(sel).forEach(node => node.remove());
                });
        };

        removeElements('script,style,noscript');
        if (excludeSel) removeElements(excludeSel);

        const getTextFromNodes = (nodes: NodeListOf<Element>) =>
            Array.from(nodes)
                .map(node => (node as HTMLElement).innerText ?? '')
                .join('\n');

        if (includeSel.trim().length > 0) {
            const selectors = includeSel.split(',').map(sel => sel.trim()).filter(Boolean);
            const collected = selectors
                .map(sel => workingDoc.querySelectorAll(sel))
                .map(getTextFromNodes)
                .join('\n');
            return collected.trim();
        }

        return workingDoc.body ? workingDoc.body.innerText.trim() : '';
    };

    const sanitizeFileName = (url: string): string => {
        const parsed = new URL(url);
        const safe = `${parsed.hostname}${parsed.pathname}`.replace(/[^a-z0-9]+/gi, '_');
        return `${safe.replace(/_{2,}/g, '_').replace(/^_|_$/g, '') || 'page'}.txt`;
    };

    const scrapeWebsite = useCallback(async () => {
        if (!scrapeUrl) {
            appendScrapeLog('❌ Enter a starting URL before scraping.');
            return;
        }
        if (isScraping) {
            appendScrapeLog('ℹ️ A crawl is already running.');
            return;
        }

        setIsScraping(true);
        appendScrapeLog(`🚀 Starting crawl from ${scrapeUrl}...`);

        try {
            await scrapeAndProcessUrl(
                scrapeUrl,
                config,
                (progress) => appendScrapeLog(`Scraping progress: ${Math.round(progress)}%`),
                {
                    pattern: scrapePattern,
                    includeKeywords: keywordList(includeKeywords),
                    excludeKeywords: keywordList(excludeKeywords),
                    includeSelector,
                    excludeSelector,
                    allowExternal,
                    crawlDepth,
                    maxPages,
                }
            );
            appendScrapeLog('✅ Crawl and processing complete.');
        } catch (error) {
            appendScrapeLog(`🔥 Crawl failed: ${error instanceof Error ? error.message : String(error)}`);
        } finally {
            setIsScraping(false);
        }
    }, [
        scrapeUrl,
        scrapePattern,
        includeKeywords,
        excludeKeywords,
        includeSelector,
        excludeSelector,
        allowExternal,
        crawlDepth,
        maxPages,
        isScraping,
        config,
        scrapeAndProcessUrl,
        appendScrapeLog,
    ]);
    const handleScrapeSubmit = useCallback(
        (event: React.FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            void scrapeWebsite();
        },
        [scrapeWebsite],
    );

    const handleCancelScrape = useCallback(() => {
        if (!isScraping) return;
        cancelScrapeRef.current = true;
        appendScrapeLog('⏹️ Cancellation requested. Finishing current page...');
    }, [appendScrapeLog, isScraping]);

    return (
        <div>
            <h1 className="text-4xl font-bold mb-6">Upload & Process Files</h1>

            <div
                onDragEnter={handleDragEnter}
                onDragLeave={handleDragLeave}
                onDragOver={handleDragOver}
                onDrop={handleDrop}
                className={`border-2 border-dashed rounded-lg p-12 text-center transition-colors ${isDragActive ? 'border-indigo-500 bg-gray-800' : 'border-gray-600 hover:border-gray-500'}`}
            >
                <input
                    type="file"
                    id="file-upload"
                    className="hidden"
                    accept=".pdf,.docx,.txt,.md,.html,.htm,.json,application/json"
                    multiple
                    onChange={handleFileInput}
                />
                <label htmlFor="file-upload" className="cursor-pointer">
                    <div className="flex flex-col items-center">
                        <UploadIcon className="w-12 h-12 text-gray-500 mb-4" />
                        <p className="text-lg font-semibold text-gray-300">Drag & drop files here</p>
                        <p className="text-gray-500">or click to select .pdf, .docx, .txt, .md, .html, .json</p>
                        {isUploading && <p className="text-indigo-400 mt-2">Adding to list...</p>}
                    </div>
                </label>
            </div>

            <input
                type="file"
                ref={folderInputRef}
                className="hidden"
                onChange={handleFolderInput}
            />
            <div className="mt-4 flex flex-col items-center space-y-2">
                <button
                    onClick={() => folderInputRef.current?.click()}
                    className="px-4 py-2 bg-indigo-700 hover:bg-indigo-800 text-white font-semibold rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={isDirectoryImporting || isUploading}
                >
                    Select Folder &amp; Auto-Process
                </button>
                {(isDirectoryImporting || isUploading) && (
                    <p className="text-sm text-gray-400">
                        {isDirectoryImporting
                            ? folderProgress
                                ? `Processing folder (${folderProgress.processed}/${folderProgress.total})...`
                                : 'Processing folder and generating embeddings...'
                            : 'Processing uploads...'}
                    </p>
                )}
            </div>

            <div className="mt-12 grid gap-6 lg:grid-cols-[2fr,1fr]">
                <section className="bg-gray-900 border border-gray-700 rounded-lg p-6">
                    <div className="flex items-center justify-between mb-6">
                        <h2 className="text-2xl font-semibold text-white">Scrape &amp; Embed from URLs</h2>
                        <span className={`px-3 py-1 rounded-full text-xs font-semibold ${isScraping ? 'bg-indigo-500/20 text-indigo-300' : 'bg-gray-700 text-gray-300'}`}>
                            {isScraping ? 'Crawl in progress' : 'Idle'}
                        </span>
                    </div>
                    <form className="space-y-6" onSubmit={handleScrapeSubmit}>
                        <div>
                            <label htmlFor="scrape-url" className="block text-sm font-medium text-gray-300 mb-2">Starting URL</label>
                            <input
                                id="scrape-url"
                                type="url"
                                value={scrapeUrl}
                                onChange={e => setScrapeUrl(e.target.value)}
                                placeholder="https://example.com/docs"
                                className="w-full px-3 py-2 bg-gray-800 text-white border border-gray-700 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                required
                            />
                            <p className="mt-1 text-xs text-gray-500">We will follow links that match your filters and convert pages to plain text before embedding.</p>
                        </div>

                        <div className="grid gap-4 md:grid-cols-2">
                            <div>
                                <label htmlFor="scrape-pattern" className="block text-sm font-medium text-gray-300 mb-2">Path Wildcard</label>
                                <input
                                    id="scrape-pattern"
                                    type="text"
                                    value={scrapePattern}
                                    onChange={e => setScrapePattern(e.target.value)}
                                    placeholder="/* or /guides/*"
                                    className="w-full px-3 py-2 bg-gray-800 text-white border border-gray-700 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                                <p className="mt-1 text-xs text-gray-500">Use * as a wildcard. Only URLs matching this path are crawled.</p>
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label htmlFor="scrape-depth" className="block text-sm font-medium text-gray-300 mb-2">Depth</label>
                                    <input
                                        id="scrape-depth"
                                        type="number"
                                        min={0}
                                        max={5}
                                        value={crawlDepth}
                                        onChange={e => setCrawlDepth(Number(e.target.value))}
                                        className="w-full px-3 py-2 bg-gray-800 text-white border border-gray-700 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="scrape-max-pages" className="block text-sm font-medium text-gray-300 mb-2">Max Pages</label>
                                    <input
                                        id="scrape-max-pages"
                                        type="number"
                                        min={1}
                                        max={200}
                                        value={maxPages}
                                        onChange={e => setMaxPages(Number(e.target.value))}
                                        className="w-full px-3 py-2 bg-gray-800 text-white border border-gray-700 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="grid gap-4 md:grid-cols-2">
                            <div>
                                <label htmlFor="include-keywords" className="block text-sm font-medium text-gray-300 mb-2">Include Keywords</label>
                                <textarea
                                    id="include-keywords"
                                    value={includeKeywords}
                                    onChange={e => setIncludeKeywords(e.target.value)}
                                    placeholder="security, audit, configuration"
                                    className="w-full px-3 py-2 bg-gray-800 text-white border border-gray-700 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500 h-20 resize-y"
                                />
                                <p className="mt-1 text-xs text-gray-500">Only keep pages containing any of these keywords.</p>
                            </div>
                            <div>
                                <label htmlFor="exclude-keywords" className="block text-sm font-medium text-gray-300 mb-2">Exclude Keywords</label>
                                <textarea
                                    id="exclude-keywords"
                                    value={excludeKeywords}
                                    onChange={e => setExcludeKeywords(e.target.value)}
                                    placeholder="marketing, careers"
                                    className="w-full px-3 py-2 bg-gray-800 text-white border border-gray-700 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500 h-20 resize-y"
                                />
                                <p className="mt-1 text-xs text-gray-500">Skip pages that contain any of these keywords.</p>
                            </div>
                        </div>

                        <div className="grid gap-4 md:grid-cols-2">
                            <div>
                                <label htmlFor="include-selector" className="block text-sm font-medium text-gray-300 mb-2">Include CSS Selector</label>
                                <input
                                    id="include-selector"
                                    type="text"
                                    value={includeSelector}
                                    onChange={e => setIncludeSelector(e.target.value)}
                                    placeholder=".article-content, main"
                                    className="w-full px-3 py-2 bg-gray-800 text-white border border-gray-700 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                                <p className="mt-1 text-xs text-gray-500">Only extract text from these sections when provided.</p>
                            </div>
                            <div>
                                <label htmlFor="exclude-selector" className="block text-sm font-medium text-gray-300 mb-2">Exclude CSS Selector</label>
                                <input
                                    id="exclude-selector"
                                    type="text"
                                    value={excludeSelector}
                                    onChange={e => setExcludeSelector(e.target.value)}
                                    placeholder="header, footer, nav"
                                    className="w-full px-3 py-2 bg-gray-800 text-white border border-gray-700 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                                <p className="mt-1 text-xs text-gray-500">Remove matching elements before extracting text.</p>
                            </div>
                        </div>

                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                            <div className="space-y-2">
                                <div className="flex items-center space-x-2 text-sm text-gray-300">
                                    <input
                                        id={scrapeCheckboxIds.allowExternal}
                                        name="allowExternal"
                                        type="checkbox"
                                        checked={allowExternal}
                                        onChange={e => setAllowExternal(e.target.checked)}
                                        className="rounded border-gray-600 text-indigo-500 focus:ring-indigo-500"
                                    />
                                    <label htmlFor={scrapeCheckboxIds.allowExternal}>Allow external domains</label>
                                </div>
                                <div className="flex items-center space-x-2 text-sm text-gray-300">
                                    <input
                                        id={scrapeCheckboxIds.autoProcess}
                                        name="autoProcessScraped"
                                        type="checkbox"
                                        checked={autoProcessScraped}
                                        onChange={e => setAutoProcessScraped(e.target.checked)}
                                        className="rounded border-gray-600 text-indigo-500 focus:ring-indigo-500"
                                    />
                                    <label htmlFor={scrapeCheckboxIds.autoProcess}>Auto-process and embed scraped files</label>
                                </div>
                            </div>
                            <div className="flex items-center gap-3">
                                <button
                                    type="button"
                                    onClick={handleCancelScrape}
                                    disabled={!isScraping}
                                    className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-white font-semibold rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    Stop
                                </button>
                                <button
                                    type="submit"
                                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                    disabled={isScraping}
                                >
                                    {isScraping ? 'Running...' : 'Start Crawl'}
                                </button>
                            </div>
                        </div>
                    </form>
                </section>

                <section className="bg-gray-900 border border-gray-700 rounded-lg p-6 flex flex-col">
                    <div className="flex items-center justify-between mb-4">
                        <h3 className="text-xl font-semibold text-white">Scrape Log</h3>
                        <button
                            type="button"
                            onClick={clearScrapeLog}
                            className="text-sm text-indigo-300 hover:text-indigo-200 transition-colors"
                        >
                            Clear
                        </button>
                    </div>
                    <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                        {scrapeLog.length === 0 ? (
                            <p className="text-sm text-gray-500">Run a crawl to see progress, filters, and any warnings here.</p>
                        ) : (
                            scrapeLog.slice().reverse().map((entry, index) => (
                                <div key={index} className="text-xs text-gray-300 font-mono bg-gray-800/80 border border-gray-700/80 rounded px-2 py-1">
                                    {entry}
                                </div>
                            ))
                        )}
                    </div>
                </section>
            </div>
            
            <div className="mt-8">
                <h2 className="text-2xl font-semibold mb-4">Uploaded Documents</h2>
                {files.length > 0 ? (
                    <div className="space-y-4">
                        <AnimatePresence>
                        {files.map(file => (
                            <FileListItem key={file.id} file={file} onRemove={removeFile} onView={setViewingFile} onProcess={startFileProcessing} />
                        ))}
                        </AnimatePresence>
                    </div>
                ) : (
                    <div className="text-center py-10 bg-gray-800 rounded-lg">
                        <p className="text-gray-400">No documents uploaded yet.</p>
                        <p className="text-gray-500">Embeddings will be generated automatically upon upload.</p>
                    </div>
                )}
            </div>

            <PDFViewerModal file={viewingFile} onClose={() => setViewingFile(null)} />
        </div>
    );
};
