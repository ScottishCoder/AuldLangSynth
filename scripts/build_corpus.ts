#!/usr/bin/env ts-node

import * as fs from 'fs-extra';
import * as path from 'path';
import fg from 'fast-glob';
import { Command } from 'commander';
import { analyzeBinarySample } from '../lib/reverseEngineering';

async function processSample(binaryPath: string, reportPath: string | null): Promise<string> {
  const buffer = await fs.readFile(binaryPath);
  let sandboxReport: any | undefined;
  if (reportPath) {
    try {
      const raw = await fs.readFile(reportPath, 'utf8');
      sandboxReport = JSON.parse(raw);
    } catch (error) {
      console.warn(`Failed to parse sandbox report for ${binaryPath}:`, error);
    }
  }

  const record = await analyzeBinarySample(buffer, path.basename(binaryPath), {
    sandboxReport,
  });
  return JSON.stringify(record);
}

function findSandboxReport(binaryPath: string, reportDir?: string): string | null {
  if (!reportDir) return null;
  const stem = path.parse(binaryPath).name;
  const matches = fg.sync([path.join(reportDir, `${stem}*.json`)], { onlyFiles: true });
  return matches.length ? matches[0] : null;
}

async function main() {
  const program = new Command();
  program
    .requiredOption('--peDir <dir>', 'Directory containing PE or ELF samples')
    .option('--reportDir <dir>', 'Directory containing sandbox JSON reports (optional)')
    .requiredOption('--out <file>', 'Output JSONL file path')
    .option('--limit <n>', 'Limit number of samples processed (0 = all)', '0');

  program.parse(process.argv);
  const opts = program.opts();

  const sampleDir = path.resolve(opts.peDir);
  const reportDir = opts.reportDir ? path.resolve(opts.reportDir) : undefined;
  const outputPath = path.resolve(opts.out);
  const limit = Number(opts.limit) || 0;

  const patterns = [
    `${sampleDir.replace(/\\/g, '/')}/**/*.exe`,
    `${sampleDir.replace(/\\/g, '/')}/**/*.dll`,
    `${sampleDir.replace(/\\/g, '/')}/**/*.sys`,
    `${sampleDir.replace(/\\/g, '/')}/**/*.bin`,
    `${sampleDir.replace(/\\/g, '/')}/**/*.so`,
    `${sampleDir.replace(/\\/g, '/')}/**/*.elf`,
  ];

  let samples = fg.sync(patterns, { onlyFiles: true });
  if (limit > 0) samples = samples.slice(0, limit);

  await fs.ensureFile(outputPath);
  const stream = fs.createWriteStream(outputPath, { flags: 'w', encoding: 'utf8' });

  for (const samplePath of samples) {
    try {
      const reportPath = findSandboxReport(samplePath, reportDir ?? undefined);
      const record = await processSample(samplePath, reportPath);
      stream.write(record + '\n');
    } catch (error) {
      stream.write(
        JSON.stringify({ sample_id: path.parse(samplePath).name, error: String((error as any)?.message || error) }) + '\n',
      );
    }
  }

  stream.end();
  console.log(`Wrote ${samples.length} record(s) to ${outputPath}`);
}

if (require.main === module) {
  main().catch(error => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
}
