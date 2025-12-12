import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import stripMarkdown from 'strip-markdown';
import { fastStripMarkdown, normalizePlainText, convertPlainText } from './textPlain';
import { encode, decode } from 'gpt-tokenizer';

export { convertPlainText };

type MarkdownProcessor = ReturnType<typeof unified> | null;
let markdownProcessor: MarkdownProcessor = null;

const getMarkdownProcessor = () => {
    if (!markdownProcessor) {
        markdownProcessor = unified()
            .use(remarkParse as any)
            .use(stripMarkdown as any)
            .use(remarkStringify as any) as ReturnType<typeof unified>;
    }
    return markdownProcessor;
};

 /**
  * Split text into coherent chunks under a token count limit.
  * @param text The text to split into chunks.
  * @param maxTokens Maximum tokens allowed per chunk.
  * @returns Array of text chunks fitting the token limit.
  */
export function chunkText(text: string, maxTokens: number): string[] {
    const normalized = (text ?? '').toString();
    if (!normalized.trim()) return [];

    const safeCharBudget = Math.max(200, maxTokens * 6);
    const fallbackChunks = (input: string): string[] => {
        const pieces: string[] = [];
        for (let i = 0; i < input.length; i += safeCharBudget) {
            const slice = input.slice(i, i + safeCharBudget).trim();
            if (slice) pieces.push(slice);
        }
        return pieces;
    };

    const sentences = normalized.match(/[^\.\!\?]+[\.\!\?]+/g) || [normalized];
    const chunks: string[] = [];
    let current = '';

    try {
        for (const sentence of sentences) {
            const candidate = current + sentence;
            const tokenCount = encode(candidate).length;
            if (tokenCount > maxTokens) {
                if (current) {
                    chunks.push(current.trim());
                    current = sentence;
                } else {
                    const tokens = encode(sentence).slice(0, maxTokens);
                    chunks.push(decode(tokens));
                    current = '';
                }
            } else {
                current = candidate;
            }
        }
        if (current) {
            chunks.push(current.trim());
        }
    } catch (error) {
        console.warn('chunkText fell back to char slicing due to tokenization error:', error);
        return fallbackChunks(normalized);
    }

    return chunks.length ? chunks : fallbackChunks(normalized);
}

const FAST_MARKDOWN_THRESHOLD = 260_000;

export const convertMarkdownToPlainText = async (markdown: string): Promise<string> => {
    const trimmed = markdown.trim();
    if (!trimmed) return '';
    if (trimmed.length >= FAST_MARKDOWN_THRESHOLD) {
        return fastStripMarkdown(trimmed);
    }
    const processor = getMarkdownProcessor();
    try {
        const processed = await processor.process(trimmed);
        return normalizePlainText(String(processed));
    } catch (error) {
        console.warn('Markdown processor failed, using fast fallback.', error);
        return fastStripMarkdown(trimmed);
    }
};


