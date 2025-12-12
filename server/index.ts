import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { spawn } from 'child_process';
import { analyzeBinarySample } from '../lib/reverseEngineering.ts';
import { handleScrapeRequest } from './scrapeApi';
import puppeteer from 'puppeteer';

const upload = multer({ storage: multer.memoryStorage() });

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const isYouTubeUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return /(^|\.)youtube\.com$/i.test(url.hostname) || /(^|\.)youtu\.be$/i.test(url.hostname);
  } catch {
    return false;
  }
};

const runYtDlpToWav = (videoUrl: string, cookieHeader?: string): Promise<string> => {
  return new Promise((resolve, reject) => {
    const wavPath = path.join(os.tmpdir(), `yt_audio_${Date.now()}_${Math.random().toString(36).slice(2)}.wav`);
    const args = [
      '-f',
      'ba[ext=m4a]/ba/best',
      '-x',
      '--audio-format',
      'wav',
      '--audio-quality',
      '0',
      '-o',
      wavPath,
      '--no-playlist',
      '--no-progress',
      '--ignore-errors',
      '--no-warnings',
      '--no-call-home',
      '--user-agent',
      USER_AGENT,
      '--add-header',
      'Accept-Language: en-US,en;q=0.9',
    ];
    if (cookieHeader) {
      args.push('--add-header', `Cookie: ${cookieHeader}`);
    }
    args.push(videoUrl);

    const proc = spawn('yt-dlp', args, { stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 });
    let stderr = '';
    proc.stderr?.on('data', chunk => {
      stderr += chunk.toString();
    });

    proc.on('error', err => {
      reject(err);
    });

    proc.on('close', code => {
      if (code === 0 && fs.existsSync(wavPath)) {
        resolve(wavPath);
      } else {
        reject(new Error(stderr || `yt-dlp exited with code ${code}`));
      }
    });
  });
};

const pickBestAudio = (
  formats: Array<{ url: string; mimeType?: string; bitrate?: number; contentLength?: string }>
): { url: string; mimeType?: string } | null => {
  if (!Array.isArray(formats) || formats.length === 0) return null;
  const audio = formats
    .filter(f => typeof f.url === 'string' && /audio/i.test(f.mimeType || ''))
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
  return audio[0] ? { url: audio[0].url, mimeType: audio[0].mimeType } : null;
};

const extractAudioWithPuppeteer = async (
  videoUrl: string,
  cookieHeader?: string
): Promise<{ audioUrl: string; mimeType?: string }> => {
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const page = await browser.newPage();
    await page.setExtraHTTPHeaders({
      'User-Agent': USER_AGENT,
      'Accept-Language': 'en-US,en;q=0.9',
      ...(cookieHeader ? { cookie: cookieHeader } : {}),
    });
    await page.goto(videoUrl, { waitUntil: 'networkidle2', timeout: 30_000 });
    const formats = await page.evaluate(() => {
      const resp: any = (window as any).ytInitialPlayerResponse;
      const fmts = resp?.streamingData?.adaptiveFormats || [];
      return fmts.map((f: any) => ({
        url: f?.url,
        mimeType: f?.mimeType,
        bitrate: f?.bitrate,
        contentLength: f?.contentLength,
      }));
    });
    const best = pickBestAudio(formats);
    if (!best?.url) {
      throw new Error('No audio formats found via puppeteer.');
    }
    return { audioUrl: best.url, mimeType: best.mimeType };
  } finally {
    await browser.close();
  }
};

const streamAudioUrl = async (
  audioUrl: string,
  res: express.Response,
  cookieHeader?: string,
  mimeType?: string
): Promise<void> => {
  const audioResp = await fetch(audioUrl, {
    headers: {
      'User-Agent': USER_AGENT,
      ...(cookieHeader ? { cookie: cookieHeader } : {}),
      Referer: 'https://www.youtube.com/',
      Origin: 'https://www.youtube.com',
    },
  });
  if (!audioResp.ok || !audioResp.body) {
    throw new Error(`Failed to fetch audio stream (${audioResp.status}).`);
  }
  res.setHeader('Content-Type', mimeType || 'audio/webm');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', 'inline; filename="youtube-audio.webm"');
  // @ts-ignore
  audioResp.body.pipe(res);
};

export const createServer = () => {
  const app = express();
  app.use(cors());
  app.use(express.json()); // Enable JSON body parsing
  app.use('/onnx_hf', express.static(path.join(process.cwd(), 'onnx_hf')));

  app.get('/api/reverse-engineer/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.all('/api/audio/youtube', async (req, res) => {
    try {
      const isPost = req.method === 'POST';
      const body = isPost && req.body && typeof req.body === 'object' ? req.body as any : {};
      const url = typeof (isPost ? body.url : req.query.url) === 'string' ? (isPost ? body.url : req.query.url) as string : '';
      if (!url || !isYouTubeUrl(url)) {
        return res.status(400).json({ message: 'Invalid or missing YouTube URL.' });
      }

      const cookie = process.env.YOUTUBE_COOKIE || process.env.YT_COOKIE;
      const userCookie = typeof (isPost ? body.cookie : req.query.cookie) === 'string' ? (isPost ? body.cookie : req.query.cookie) as string : '';
      const ysc = typeof (isPost ? body.ysc : req.query.ysc) === 'string' ? (isPost ? body.ysc : req.query.ysc) as string : '';
      const cookies: string[] = [];
      if (cookie) cookies.push(cookie);
      if (userCookie) cookies.push(userCookie);
      if (ysc && !/YSC=/.test(cookies.join('; '))) cookies.push(`YSC=${ysc}`);
      const cookieHeader = cookies.length ? cookies.join('; ') : undefined;
      // First attempt: yt-dlp CLI to WAV to look like a real client.
      try {
        const wavPath = await runYtDlpToWav(url, cookieHeader);
        res.setHeader('Content-Type', 'audio/wav');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Disposition', 'inline; filename="youtube-audio.wav"');
        const stream = fs.createReadStream(wavPath);
        stream.on('close', () => {
          fs.unlink(wavPath, () => {});
        });
        stream.pipe(res);
        return;
      } catch (err) {
        console.error('yt-dlp fetch failed:', err);
        // fall through to ytdl/puppeteer
      }

      // Fallback: puppeteer to look like a real visitor and grab the adaptive audio URL.
      try {
        const { audioUrl, mimeType } = await extractAudioWithPuppeteer(url, cookieHeader);
        await streamAudioUrl(audioUrl, res, cookieHeader, mimeType);
      } catch (err) {
        console.error('Puppeteer audio fetch failed:', err);
        res.status(403).json({
          message: 'Fallback fetch failed; video may be restricted.',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    } catch (error) {
      console.error('YouTube audio fetch failed:', error);
      res.status(500).json({ message: 'Unable to fetch YouTube audio.', error: String((error as any)?.message || error) });
    }
  });


app.post("/api/scrape", async (req, res) => {
  try {
    const {
      url,
      pattern,
      includeSelector,
      allowExternal,
      crawlDepth,
      maxPages
    } = req.body;

    if (!url) {
      return res.status(400).json({ message: "URL is required." });
    }

    const result = await handleScrapeRequest({
      url,
      pattern,
      includeSelector,
      allowExternal,
      crawlDepth,
      maxPages,
    });

    res.json(result);
  } catch (error) {
    console.error("[Server] Scrape request failed:", error);
    res.status(500).json({
      message: "Scraping failed.",
      error: String((error as any)?.message || error)
    });
  }
});
  
  app.post('/api/reverse-engineer/analyse', upload.any(), async (req, res) => {
    try {
      const files = Array.isArray(req.files) ? (req.files as Express.Multer.File[]) : [];
      const binaries = files.filter(file => file.fieldname === 'binary');
      const sandboxFiles = files.filter(file => file.fieldname === 'sandbox');

      if (!binaries.length) {
        return res.status(400).json({ message: 'No binary file provided.' });
      }

      const parseSandboxReport = (file?: Express.Multer.File) => {
        if (!file) return undefined;
        try {
          return JSON.parse(file.buffer.toString('utf8'));
        } catch (error) {
          throw new Error(`Sandbox report is not valid JSON. ${String(error)}`);
        }
      };

      if (binaries.length === 1) {
        const binary = binaries[0];
        const sandboxReport = parseSandboxReport(sandboxFiles[0]);
        const record = await analyzeBinarySample(binary.buffer, binary.originalname || 'sample.bin', {
          sandboxReport,
        });
        return res.json(record);
      }

      const records = [];
      for (let index = 0; index < binaries.length; index++) {
        const binary = binaries[index];
        const sandboxReport = parseSandboxReport(sandboxFiles[index]);
        const record = await analyzeBinarySample(binary.buffer, binary.originalname || `sample_${index}.bin`, {
          sandboxReport,
        });
        records.push(record);
      }

      const jsonl = records.map(record => JSON.stringify(record)).join('\n');
      res.setHeader('Content-Type', 'application/jsonl');
      res.setHeader('Content-Disposition', `attachment; filename="reverse_engineering_corpus_${Date.now()}.jsonl"`);
      res.send(jsonl);
    } catch (error) {
      res
        .status(500)
        .json({ message: 'Reverse engineering analysis failed.', error: String((error as any)?.message || error) });
    }
  });

  return app;
};
