import playwright, { Browser, Page, BrowserContext } from 'playwright';

const MAX_BROWSERS = 2;
const browserPool: Browser[] = [];
const browserQueue: ((browser: Browser) => void)[] = [];

async function createBrowser(): Promise<Browser> {
  console.log('[HeadlessBrowser] Launching new browser instance...');
  return await playwright['chromium'].launch({ headless: true });
}

async function acquireBrowser(): Promise<Browser> {
  if (browserPool.length > 0) {
    return browserPool.pop()!;
  }
  if (browserPool.length + browserQueue.length < MAX_BROWSERS) {
    return await createBrowser();
  }
  return new Promise<Browser>(resolve => {
    browserQueue.push(resolve);
  });
}

function releaseBrowser(browser: Browser): void {
  if (browserQueue.length > 0) {
    const resolve = browserQueue.shift()!;
    resolve(browser);
  } else {
    browserPool.push(browser);
  }
}

export async function closeAllBrowsers(): Promise<void> {
  console.log('[HeadlessBrowser] Closing all browser instances...');
  for (const browser of browserPool) {
    await browser.close();
  }
  browserPool.length = 0;
}

export async function scrapePageAndExtractText(
  url: string,
  selector?: string
): Promise<{ text: string; links: string[]; status?: number }> {
  let browser: Browser | undefined;
  let context: BrowserContext | undefined;
  let page: Page | undefined;

  try {
    browser = await acquireBrowser();
    context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
    });
    page = await context.newPage();

    const response = await page.goto(url, { waitUntil: "networkidle", timeout: 60000 });
    const status = response?.status();
    if (!response?.ok()) {
      console.warn(`[HeadlessBrowser] Non-OK response ${status} for ${url}`);
    }

    const targetSelector = selector && selector.trim().length > 0 ? selector : 'body';

    let text = '';
    try {
      await page.waitForSelector(targetSelector, { state: 'attached', timeout: 15000 });
      const textContent = await page.locator(targetSelector).textContent();
      text = (textContent || "").replace(/\s+/g, " ").trim();
    } catch (e) {
      console.warn(`[HeadlessBrowser] Selector "${targetSelector}" not found on ${url}. Falling back to body.`, e);
    }

    // Fallback to full body text if selector produced nothing
    if (!text || text.length === 0) {
      text = await page.evaluate(() => {
        const body = document.querySelector('body');
        return body ? (body.innerText || '').replace(/\s+/g, ' ').trim() : '';
      });
    }

    // Final fallback: strip HTML tags to text if still empty
    if (!text || text.length === 0) {
      const html = await page.content();
      text = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }

    const links = await page.evaluate(() =>
      Array.from(document.querySelectorAll("a[href]"))
        .map((a: any) => a.href)
        .filter((href: string) => {
            try {
                new URL(href);
                return href.startsWith("http");
            } catch {
                return false;
            }
        })
    );

    return { text, links, status };

  } catch (error: any) {
    console.error(`[HeadlessBrowser] Failed to process ${url}:`, error);
    throw new Error(`Failed to process ${url}: ${error.message}`);
  } finally {
    if (context) await context.close();
    if (browser) releaseBrowser(browser);
  }
}
