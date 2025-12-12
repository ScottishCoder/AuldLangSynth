// Implementing utility functions for ID generation and text chunking.
import { AlpacaRecord, DatasetEvaluationAxis, EmbeddingResult, EvaluatedAlpacaRecord, QualityMetricKey } from './types';

export const generateId = (): string => {
  return `id_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
};

const sharedTextEncoder = new TextEncoder();
const sharedTextDecoder = new TextDecoder();

export const encodeChunkText = (text: string): Uint8Array => sharedTextEncoder.encode(text);
export const decodeChunkText = (bytes: Uint8Array): string => sharedTextDecoder.decode(bytes);

interface SegmentOptions {
    sentences: string[];
    targetTokens: number;
    maxTokens: number;
    overlapTokens: number;
}

const estimateTokens = (text: string): number => {
    return Math.max(1, Math.ceil(text.trim().split(/\s+/).length * 0.75));
};

export const splitIntoSentences = (text: string): string[] => {
    if (!text) return [];
    const segments = text
        .replace(/([?!\.])(\s+)/g, '$1|$2')
        .split('|')
        .map(segment => segment.trim())
        .filter(Boolean);
    if (segments.length === 0) return [text.trim()];
    return segments;
};

const buildDynamicSegments = ({ sentences, targetTokens, maxTokens, overlapTokens }: SegmentOptions): string[] => {
    const segments: string[] = [];
    let current: string[] = [];
    let currentTokens = 0;
    let sentenceIndex = 0;

    while (sentenceIndex < sentences.length) {
        const sentence = sentences[sentenceIndex];
        const sentenceTokens = estimateTokens(sentence);

        if (sentenceTokens > maxTokens) {
            const approxWords = Math.max(1, Math.floor(sentence.split(/\s+/).length / Math.ceil(sentenceTokens / targetTokens)));
            const words = sentence.split(/\s+/);
            for (let i = 0; i < words.length; i += approxWords) {
                const slice = words.slice(i, i + approxWords).join(' ').trim();
                if (slice.length > 0) {
                    segments.push(slice);
                }
            }
            sentenceIndex += 1;
            continue;
        }

        if (currentTokens + sentenceTokens > targetTokens && current.length > 0) {
            segments.push(current.join(' '));
            if (overlapTokens > 0) {
                let overlapTokensAccum = 0;
                const overlapSentences: string[] = [];
                for (let i = current.length - 1; i >= 0 && overlapTokensAccum < overlapTokens; i--) {
                    const candidate = current[i];
                    const tokens = estimateTokens(candidate);
                    if (overlapTokensAccum + tokens > overlapTokens && overlapSentences.length > 0) break;
                    overlapSentences.unshift(candidate);
                    overlapTokensAccum += tokens;
                }
                current = [...overlapSentences];
                currentTokens = overlapSentences.reduce((sum, sentence) => sum + estimateTokens(sentence), 0);
            } else {
                current = [];
                currentTokens = 0;
            }
        }

        current.push(sentence);
        currentTokens += sentenceTokens;

        if (currentTokens >= targetTokens || currentTokens >= maxTokens) {
            segments.push(current.join(' '));
            if (overlapTokens > 0) {
                let overlapTokensAccum = 0;
                const overlapSentences: string[] = [];
                for (let i = current.length - 1; i >= 0 && overlapTokensAccum < overlapTokens; i--) {
                    const candidate = current[i];
                    const tokens = estimateTokens(candidate);
                    if (overlapTokensAccum + tokens > overlapTokens && overlapSentences.length > 0) break;
                    overlapSentences.unshift(candidate);
                    overlapTokensAccum += tokens;
                }
                current = [...overlapSentences];
                currentTokens = overlapSentences.reduce((sum, sentence) => sum + estimateTokens(sentence), 0);
            } else {
                current = [];
                currentTokens = 0;
            }
        }

        sentenceIndex += 1;
    }

    if (current.length > 0) {
        segments.push(current.join(' '));
    }

    return segments.filter(segment => segment.trim().length > 0);
};

export const splitTextIntoChunks = (text: string, targetLength: number, overlapLength: number): string[] => {
    if (!text || !text.trim()) return [];

    const sentences = splitIntoSentences(text);
    const targetTokens = Math.max(50, Math.floor(targetLength / 4));
    const maxTokens = Math.max(targetTokens * 1.5, targetTokens + 50);
    const overlapTokens = Math.max(0, Math.floor(overlapLength / 4));

    const dynamicSegments = buildDynamicSegments({
        sentences,
        targetTokens,
        maxTokens,
        overlapTokens,
    });

    if (dynamicSegments.length <= 1) {
        return dynamicSegments;
    }

    return dynamicSegments.map(segment => segment.trim()).filter(Boolean);
};

const collectOverlapSentences = (parts: string[], overlapTokens: number): { text: string | null; tokens: number } => {
    if (!overlapTokens || overlapTokens <= 0) return { text: null, tokens: 0 };
    const overlapSentences: string[] = [];
    let accumulated = 0;

    for (let i = parts.length - 1; i >= 0 && accumulated < overlapTokens; i--) {
        const sentences = splitIntoSentences(parts[i]).reverse();
        for (const sentence of sentences) {
            const tokens = estimateTokens(sentence);
            if (accumulated + tokens > overlapTokens && overlapSentences.length > 0) break;
            overlapSentences.unshift(sentence);
            accumulated += tokens;
            if (accumulated >= overlapTokens) break;
        }
    }

    if (!overlapSentences.length) return { text: null, tokens: 0 };
    return { text: overlapSentences.join(' ').trim(), tokens: accumulated };
};

const splitLongParagraph = (
    paragraph: string,
    targetTokens: number,
    maxTokens: number,
    overlapTokens: number
): string[] => {
    const sentences = splitIntoSentences(paragraph);
    if (sentences.length === 0) return [];

    const segments: string[] = [];
    let current: string[] = [];
    let currentTokens = 0;

    const flush = () => {
        if (!current.length) return;
        segments.push(current.join(' ').trim());
        if (overlapTokens > 0) {
            const { text, tokens } = collectOverlapSentences([current.join(' ')], overlapTokens);
            current = text ? [text] : [];
            currentTokens = tokens;
        } else {
            current = [];
            currentTokens = 0;
        }
    };

    for (const sentence of sentences) {
        const tokens = estimateTokens(sentence);

        if (tokens > maxTokens) {
            // Hard split extremely long sentences by words.
            const words = sentence.split(/\s+/);
            const targetWords = Math.max(10, Math.floor(targetTokens / 0.9));
            for (let i = 0; i < words.length; i += targetWords) {
                const slice = words.slice(i, i + targetWords).join(' ').trim();
                if (slice.length) {
                    segments.push(slice);
                }
            }
            continue;
        }

        if (currentTokens + tokens > maxTokens && current.length) {
            flush();
        }

        current.push(sentence);
        currentTokens += tokens;

        if (currentTokens >= targetTokens) {
            flush();
        }
    }

    if (current.length) {
        segments.push(current.join(' ').trim());
    }

    return segments.filter(Boolean);
};

export const splitTextIntoSemanticChunks = (text: string, targetLength: number, overlapLength: number): string[] => {
    if (!text || !text.trim()) return [];

    const targetTokens = Math.max(50, Math.floor(targetLength / 4));
    const maxTokens = Math.max(targetTokens * 1.5, targetTokens + 50);
    const overlapTokens = Math.max(0, Math.floor(overlapLength / 4));

    const paragraphs = text
        .split(/\n{2,}/)
        .map(p => p.trim())
        .filter(Boolean);

    const chunks: string[] = [];
    let currentParts: string[] = [];
    let currentTokens = 0;

    const flush = (force = false) => {
        if (!currentParts.length) return;
        chunks.push(currentParts.join('\n\n').trim());
        if (!force && overlapTokens > 0) {
            const { text, tokens } = collectOverlapSentences(currentParts, overlapTokens);
            currentParts = text ? [text] : [];
            currentTokens = tokens;
        } else {
            currentParts = [];
            currentTokens = 0;
        }
    };

    for (const paragraph of paragraphs) {
        const tokens = estimateTokens(paragraph);

        if (tokens > maxTokens) {
            if (currentTokens > 0) {
                flush();
            }
            const paragraphSegments = splitLongParagraph(paragraph, targetTokens, maxTokens, overlapTokens);
            for (const segment of paragraphSegments) {
                const segmentTokens = estimateTokens(segment);
                if (currentTokens + segmentTokens > targetTokens && currentParts.length) {
                    flush();
                }
                currentParts.push(segment);
                currentTokens += segmentTokens;
                if (currentTokens >= targetTokens) {
                    flush();
                }
            }
            continue;
        }

        if (currentTokens + tokens > targetTokens && currentParts.length) {
            flush();
        }

        currentParts.push(paragraph);
        currentTokens += tokens;
    }

    if (currentParts.length) {
        flush(true);
    }

    return chunks.filter(Boolean);
};

export const cosineSimilarity = (vecA: number[], vecB: number[]): number => {
    if (!vecA || !vecB || vecA.length !== vecB.length) return 0;
    let dotProduct = 0.0;
    let normA = 0.0;
    let normB = 0.0;
    for (let i = 0; i < vecA.length; i++) {
        dotProduct += vecA[i] * vecB[i];
        normA += vecA[i] * vecA[i];
        normB += vecB[i] * vecB[i];
    }
    if (normA === 0 || normB === 0) return 0;
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
};

export type ExportFormat = 'openai' | 'huggingface' | 'sharegpt' | 'dolly';

type ExportableRecord = Pick<AlpacaRecord, 'instruction' | 'input' | 'output' | 'metadata' | 'profileId'> & {
    evaluation?: EvaluatedAlpacaRecord['evaluation'];
};

export const exportDataset = (
    records: ExportableRecord[],
    format: ExportFormat,
    metadata: Record<string, any>,
    options?: { removeFields?: string[] }
) => {
    const removeFields = new Set(options?.removeFields ?? []);
    let fileContent = '';
    const fileName = `${metadata.dataset_name || 'finetune_dataset'}.jsonl`;

    records.forEach(record => {
        // Use improved answer if it exists and has content, otherwise use original output
        // This logic is currently missing from the type, so we'll assume a placeholder.
        const bestAnswer = record.output; // Placeholder for future improvement logic
        const question = record.instruction;
        const includeInput = !removeFields.has('input');
        const inputText = includeInput && record.input && record.input.trim().length > 0 ? record.input : '';
        const userContent = inputText
            ? `${question}\n\nAdditional Context:\n${inputText}`
            : question;
        const baseMetadata = {
            dataset_profile: record.profileId ?? 'instruction_following',
            ...record.metadata,
        };
        const profileMetadata = removeFields.has('metadata') ? undefined : baseMetadata;

        let line: string;

        if (format === 'openai') {
            const item = {
                messages: [
                    { role: 'user', content: userContent },
                    { role: 'assistant', content: bestAnswer },
                ],
                ...(profileMetadata ? { metadata: profileMetadata } : {}),
            };
            line = JSON.stringify(item);
        } else if (format === 'sharegpt') {
            const item = {
                conversations: [
                    { from: 'human', value: userContent },
                    { from: 'gpt', value: bestAnswer },
                ],
                ...(profileMetadata ? { meta: profileMetadata } : {}),
            };
            line = JSON.stringify(item);
        } else if (format === 'dolly') {
            const item = {
                instruction: question,
                context: inputText || "",
                response: bestAnswer,
                // Dolly/MPT often include optional metadata/category; keep ours under metadata.
                ...(profileMetadata ? { metadata: profileMetadata } : {}),
            };
            line = JSON.stringify(item);
        } else { // huggingface / unsloth / alpaca
            const item = {
                instruction: question,
                input: inputText || "",
                output: bestAnswer,
                ...(profileMetadata ? { metadata: profileMetadata } : {}),
            };
            line = JSON.stringify(item);
        }
        fileContent += line + '\n';
    });
    
    // Create blob and trigger download
    const blob = new Blob([fileContent], { type: 'application/jsonl' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    // Also prepare metadata for copying or separate download
    const metaBlob = new Blob([JSON.stringify(metadata, null, 2)], { type: 'application/json' });
    const metaUrl = URL.createObjectURL(metaBlob);
    // For now, we just log it. A UI could use this to offer a second download.
    console.log("Metadata:", metadata);
};

export interface MetricSuggestion {
    key: QualityMetricKey;
    label: string;
    score: number;
    message: string;
}

const DEFAULT_AXES: Record<QualityMetricKey, DatasetEvaluationAxis> = {
    accuracy: {
        key: 'accuracy',
        label: 'Accuracy',
        description: 'Does the response remain faithful to the source material?',
        guidanceTemplate: 'Increase accuracy (score {score}). Ground every claim in the provided context.',
    },
    completeness: {
        key: 'completeness',
        label: 'Completeness',
        description: 'Does the response cover all relevant points?',
        guidanceTemplate: 'Improve completeness (score {score}). Address each requirement from the instruction.',
    },
    clarity: {
        key: 'clarity',
        label: 'Clarity',
        description: 'Is the response easy to follow?',
        guidanceTemplate: 'Enhance clarity (score {score}). Tighten wording and organize the answer for quick scanning.',
    },
    overall: {
        key: 'overall',
        label: 'Overall',
        description: 'Aggregate measure of quality.',
        guidanceTemplate: 'Lift overall quality (score {score}). Balance correctness, coverage, and presentation.',
    },
};

const resolveAxis = (axes: DatasetEvaluationAxis[] | undefined, key: QualityMetricKey): DatasetEvaluationAxis => {
    return axes?.find(axis => axis.key === key) ?? DEFAULT_AXES[key];
};

const buildGuidanceMessage = (template: string, score: number): string => {
    if (!template) {
        return `Improve this dimension (score ${score.toFixed(1)}).`;
    }
    const formattedScore = score.toFixed(1);
    return template.replace(/{score}/g, formattedScore);
};

export const buildMetricSuggestions = (
    record: EvaluatedAlpacaRecord,
    threshold = 7,
    axes?: DatasetEvaluationAxis[]
): MetricSuggestion[] => {
    const entries: Array<{ key: MetricSuggestion['key']; score: number }> = [
        { key: 'accuracy', score: record.evaluation.accuracy },
        { key: 'completeness', score: record.evaluation.completeness },
        { key: 'clarity', score: record.evaluation.clarity },
        { key: 'overall', score: record.evaluation.overall },
    ];

    return entries
        .filter(entry => entry.score < threshold)
        .map(entry => {
            const axis = resolveAxis(axes, entry.key);
            return {
                key: entry.key,
                label: axis.label,
                score: entry.score,
                message: buildGuidanceMessage(axis.guidanceTemplate, entry.score),
            };
        });
};

export const composeGuidanceForRecord = (
    record: EvaluatedAlpacaRecord,
    threshold = 7,
    axes?: DatasetEvaluationAxis[]
): string => {
    const suggestions = buildMetricSuggestions(record, threshold, axes).map(s => s.message);
    const feedback = record.evaluation.feedback?.trim();
    const parts = [feedback, ...suggestions].filter(part => part && part.length > 0) as string[];
    return parts.join('\n\n');
};

export const buildSimilarityCache = async (
    embeddings: EmbeddingResult[],
    topK = 5,
    maxEntries = 500
): Promise<Record<string, string[]>> => {
    const cache: Record<string, string[]> = {};
    const workingSet = embeddings.length > maxEntries ? embeddings.slice(0, maxEntries) : embeddings;
    for (const anchor of workingSet) {
        const scores: Array<{ id: string; score: number }> = [];
        for (const target of workingSet) {
            if (target.id === anchor.id) continue;
            const score = cosineSimilarity(anchor.embedding, target.embedding);
            scores.push({ id: target.id, score });
        }
        scores.sort((a, b) => b.score - a.score);
        cache[anchor.id] = scores.slice(0, topK).map(entry => entry.id);
        await new Promise(resolve => setTimeout(resolve, 0)); // Yield to event loop
    }
    return cache;
};

export const getCachedSimilarities = (
    cache: Record<string, string[]> | undefined,
    id: string
): string[] => {
    if (!cache) return [];
    return cache[id] ?? [];
};

export const convertSchemaToJSONSchema = (schema: any) => {
    const jsonSchema: any = {
        "$schema": "http://json-schema.org/draft-07/schema#",
        "type": "object",
        "properties": {
            "instruction": { "type": "string", "description": schema.instructionLabel },
            "input": { "type": "string", "description": schema.inputLabel },
            "output": { "type": "string", "description": schema.outputLabel },
        },
        "required": ["instruction", "input", "output"]
    };

    if (schema.metadataFields && schema.metadataFields.length > 0) {
        // Require metadata when metadata fields exist.
        if (!jsonSchema.required.includes("metadata")) {
            jsonSchema.required.push("metadata");
        }

        jsonSchema.properties.metadata = {
            "type": "object",
            "properties": {},
            "required": []
        };
        schema.metadataFields.forEach((field: any) => {
            const key = field.key;
            const baseDescription = field.description;

            let property: any = { type: "string", description: baseDescription };

            if (key === 'tool_arguments') {
                property = {
                    type: "object",
                    description: baseDescription ?? 'JSON arguments for the tool call.',
                    additionalProperties: true,
                };
            } else if (key === 'multi_step_plan') {
                property = {
                    type: "array",
                    items: { type: "string" },
                    minItems: 2,
                    description: baseDescription ?? 'Chain of tool steps to execute.',
                };
            } else if (key === 'metadata') {
                property = { type: "object", description: baseDescription };
            }

            jsonSchema.properties.metadata.properties[key] = property;

            // Default to requiring metadata fields unless explicitly marked optional
            if (field.required !== false) {
                jsonSchema.properties.metadata.required.push(key);
            }
        });

        if (jsonSchema.properties.metadata.required.length === 0) {
            // If nothing was marked required, require all metadata fields by default
            jsonSchema.properties.metadata.required = Object.keys(jsonSchema.properties.metadata.properties);
        }
    }

    return jsonSchema;
};
