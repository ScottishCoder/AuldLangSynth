export const normalizePlainText = (text: string): string =>
    text.replace(/[\t\f\v]+/g, ' ')
        .replace(/\u00a0/g, ' ')
        .replace(/\r/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/\s{2,}/g, ' ')
        .trim();

export const fastStripMarkdown = (markdown: string): string => {
    let text = markdown;
    text = text.replace(/```[\s\S]*?```/g, ' ');
    text = text.replace(/`[^`]*`/g, ' ');
    text = text.replace(/!\[[^\]]*?\]\([^)]*?\)/g, ' ');
    text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    text = text.replace(/<[^>]+>/g, ' ');
    text = text.replace(/^\s{0,3}>\s?/gm, '');
    text = text.replace(/^\s*[-*+]\s+/gm, '');
    text = text.replace(/^\s*\d+\.\s+/gm, '');
    text = text.replace(/[*_~#]+/g, ' ');
    text = text.replace(/\r/g, '\n');
    return normalizePlainText(text);
};

export const convertPlainText = (text: string): string => normalizePlainText(text);

