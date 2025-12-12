import { scrapePageAndExtractText } from '../lib/headlessBrowser';

const wildcardToRegex = (pattern: string): RegExp => {
    const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    const regexStr = escaped.replace(/\*/g, ".*");
    return new RegExp(`^${regexStr}$`, "i");
};

export async function handleScrapeRequest(options: {
    url: string;
    pattern?: string;
    includeSelector?: string;
    excludeSelector?: string; // This is not used in the new implementation but kept for API compatibility
    allowExternal?: boolean;
    crawlDepth?: number;
    maxPages?: number;
}) {
    const {
        url,
        pattern = "/*",
        includeSelector = "body",
        allowExternal = false,
        crawlDepth = 0,
        maxPages = 1,
    } = options;

    const root = new URL(url);
    const patternRegex = wildcardToRegex(pattern);
    const visited = new Set<string>();
    const queue: Array<{ url: string; depth: number }> = [{ url: root.href, depth: 0 }];
    let allText = "";
    let processedPages = 0;

    while (queue.length > 0 && processedPages < maxPages) {
        const { url: currentUrl, depth } = queue.shift()!;
        if (visited.has(currentUrl)) {
            continue;
        }
        visited.add(currentUrl);
        processedPages++;

        console.log(`[Scraper] Processing ${currentUrl} (Depth: ${depth})`);

        try {
        const { text, links, status } = await scrapePageAndExtractText(currentUrl, includeSelector);
        if (!text || text.trim().length === 0) {
            throw new Error(`No text extracted from ${currentUrl} (status ${status ?? 'unknown'}). Adjust selectors or check site access.`);
        }
        allText += text + "\n\n";

            if (depth < crawlDepth) {
                for (const link of links) {
                    try {
                        const u = new URL(link);
                        if (!allowExternal && u.hostname !== root.hostname) {
                            continue;
                        }
                        if (patternRegex.test(u.pathname) && !visited.has(link)) {
                            queue.push({ url: link, depth: depth + 1 });
                        }
                    } catch {
                        // Ignore invalid URLs
                    }
                }
            }
        } catch (error) {
            console.error(`[Scraper] Failed to scrape ${currentUrl}:`, error);
        }
    }

    return { text: allText.trim(), links: Array.from(visited) };
}
