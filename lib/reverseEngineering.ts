import crypto from 'crypto';
import path from 'path';
import { fileTypeFromBuffer } from 'file-type';

export interface ReverseEngineeringSection {
  name: string;
  entropy: number;
  virtual_size?: number; // legacy camelCase with underscore for backward compatibility
  raw_size?: number; // legacy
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
    seHandlerCount?: number | string;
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

type SandboxReport = any;

const DEFAULT_ATTACK_MAP = {
  persistence: { technique_id: 'T1547.001', technique_name: 'Registry Run Keys / Startup Folder' },
  http: { technique_id: 'T1071.001', technique_name: 'Web Protocols' },
  dns: { technique_id: 'T1071.004', technique_name: 'DNS' },
  credentialDumping: { technique_id: 'T1003', technique_name: 'OS Credential Dumping' },
  discovery: { technique_id: 'T1082', technique_name: 'System Information Discovery' },
};

let cachedPeNamespace: any | null = null;

async function loadPeNamespace(): Promise<any | null> {
  if (cachedPeNamespace) return cachedPeNamespace;
  try {
    const esm = await import('pe-library');
    if (esm?.NtExecutable?.from) {
      cachedPeNamespace = esm;
      return cachedPeNamespace;
    }
    if (esm?.default?.NtExecutable?.from) {
      cachedPeNamespace = esm.default;
      return cachedPeNamespace;
    }
  } catch {
    // ignore
  }

  const cjsCandidates = ['pe-library/cjs', 'pe-library/cjs.cjs'];
  for (const candidate of cjsCandidates) {
    try {
      const cjs = await import(candidate);
      if (typeof cjs.load === 'function') {
        const loaded = await cjs.load();
        cachedPeNamespace = loaded;
        return cachedPeNamespace;
      }
    } catch {
      continue;
    }
  }

  return null;
}

function sha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function entropy(buffer: Buffer): number {
  if (!buffer.length) return 0;
  const counts = new Array<number>(256).fill(0);
  for (const byte of buffer) counts[byte]++;
  let ent = 0;
  for (const count of counts) {
    if (!count) continue;
    const p = count / buffer.length;
    ent -= p * Math.log2(p);
  }
  return Math.round(ent * 1000) / 1000;
}

function isNoisyString(str: string): boolean {
  if (!str) return true;
  if (str.length < 6) return true;
  const alphaNumCount = (str.match(/[A-Za-z0-9]/g) || []).length;
  const punctuationCount = (str.match(/[^A-Za-z0-9\s]/g) || []).length;
  if (alphaNumCount <= 2) return true;
  if (punctuationCount > alphaNumCount) return true;
  return false;
}

function extractStrings(buffer: Buffer, minLen = 4, maxResults = 400): string[] {
  const matches: string[] = [];
  let current = '';
  for (const byte of buffer) {
    if (byte >= 0x20 && byte <= 0x7e) {
      current += String.fromCharCode(byte);
    } else {
      if (current.length >= minLen) matches.push(current);
      current = '';
    }
  }
  if (current.length >= minLen) matches.push(current);
  return matches.filter(str => !isNoisyString(str)).slice(0, maxResults);
}

function normalizeInteger(value: number | bigint | undefined | null): number | string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'bigint') {
    const abs = value < 0n ? -value : value;
    if (abs <= BigInt(Number.MAX_SAFE_INTEGER)) {
      return Number(value);
    }
    const hex = abs.toString(16);
    return value < 0n ? `-0x${hex}` : `0x${hex}`;
  }
  return value;
}

function normalizeIntegerArray(values: Array<number | bigint>): Array<number | string> {
  return values.map(value => (normalizeInteger(value) ?? 0));
}

interface ParsedExecutable {
  ntExecutable?: any;
  parsedImports?: any;
}

type ImageDirectoryEntryEnum = Record<string, number> & {
  Export: number;
  Import: number;
  Resource: number;
  Exception: number;
  Certificate: number;
  Security: number;
  BaseRelocation: number;
  Debug: number;
  Architecture: number;
  GlobalPointer: number;
  Tls: number;
  TLS: number;
  LoadConfig: number;
  BoundImport: number;
  Iat: number;
  IAT: number;
  DelayImport: number;
  ComDescriptor: number;
  COMDescriptor: number;
};

type PeDataDirectory = { virtualAddress: number; size: number };

async function parsePortableExecutable(buffer: Buffer): Promise<ParsedExecutable | null> {
  const PE = await loadPeNamespace();
  if (!PE) return null;

  const result: ParsedExecutable = {};

  if (typeof PE.NtExecutable?.from === 'function') {
    try {
      result.ntExecutable = PE.NtExecutable.from(buffer, { ignoreCert: true });
    } catch (error) {
      console.warn('[ReverseEngineering] NtExecutable.from failed:', error);
    }
  }

  const parseCandidate = PE.parse || PE.default?.parse;
  if (typeof parseCandidate === 'function') {
    try {
      result.parsedImports = parseCandidate(buffer);
    } catch (error) {
      console.warn('[ReverseEngineering] PE.parse failed:', error);
    }
  }

  if (!result.ntExecutable && !result.parsedImports) {
    return null;
  }

  return result;
}

function bufferFromSection(section: any): Buffer {
  const raw = section?.data ?? section?.rawData ?? null;
  if (!raw) return Buffer.alloc(0);
  return Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
}

function mapSections(parsed: ParsedExecutable): ReverseEngineeringSection[] {
  const sections: ReverseEngineeringSection[] = [];
  const exe = parsed.ntExecutable;
  if (!exe) return sections;
  const all = exe.getAllSections?.() ?? [];
  for (const section of all) {
    const info = section.info ?? section;
    const name = (info.name || section.name || '').toString().replace(/\0/g, '') || '<unknown>';
    const buffer = bufferFromSection(section);
    sections.push({
      name,
      entropy: entropy(buffer),
      virtual_size: info.virtualSize ?? info.virtual_size ?? info.sizeOfRawData ?? buffer.length,
      raw_size: info.sizeOfRawData ?? info.rawSize ?? buffer.length,
      virtualSize: info.virtualSize ?? info.virtual_size ?? info.sizeOfRawData ?? buffer.length,
      virtualAddress: info.virtualAddress ?? info.virtual_address ?? 0,
      sizeOfRawData: info.sizeOfRawData ?? info.rawSize ?? buffer.length,
      pointerToRawData: info.pointerToRawData ?? info.pointer_to_raw_data ?? 0,
      pointerToRelocations: info.pointerToRelocations ?? info.pointer_to_relocations ?? 0,
      pointerToLineNumbers: info.pointerToLineNumbers ?? info.pointer_to_line_numbers ?? 0,
      numberOfRelocations: info.numberOfRelocations ?? info.number_of_relocations ?? 0,
      numberOfLineNumbers: info.numberOfLineNumbers ?? info.number_of_line_numbers ?? 0,
      characteristics: info.characteristics ?? 0,
    });
  }
  return sections;
}

function resolveImageDirectoryEntry(peNamespace: any): ImageDirectoryEntryEnum | null {
  if (!peNamespace) return null;
  const candidate = peNamespace.Format?.ImageDirectoryEntry ?? peNamespace.default?.Format?.ImageDirectoryEntry;
  if (candidate) return candidate as ImageDirectoryEntryEnum;
  return null;
}

function collectDataDirectories(exe: any, entryEnum: ImageDirectoryEntryEnum | null): Record<string, PeDataDirectory> {
  if (!exe?.newHeader?.optionalHeaderDataDirectory || !entryEnum) return {};
  const directory = exe.newHeader.optionalHeaderDataDirectory;
  const mapping: Array<[string, keyof ImageDirectoryEntryEnum]> = [
    ['export', 'Export'],
    ['import', 'Import'],
    ['resource', 'Resource'],
    ['exception', 'Exception'],
    ['certificate', 'Security'],
    ['baseRelocation', 'BaseRelocation'],
    ['debug', 'Debug'],
    ['architecture', 'Architecture'],
    ['globalPointer', 'GlobalPointer'],
    ['tls', 'Tls'],
    ['loadConfig', 'LoadConfig'],
    ['boundImport', 'BoundImport'],
    ['iat', 'Iat'],
    ['delayImport', 'DelayImport'],
    ['comDescriptor', 'ComDescriptor'],
  ];

  const result: Record<string, PeDataDirectory> = {};
  for (const [name, key] of mapping) {
    if (typeof entryEnum[key] !== 'number') continue;
    try {
      const info = directory.get(entryEnum[key]);
      result[name] = {
        virtualAddress: info?.virtualAddress ?? 0,
        size: info?.size ?? 0,
      };
    } catch {
      result[name] = { virtualAddress: 0, size: 0 };
    }
  }
  return result;
}

function isPrintableAscii(str: string): boolean {
  if (!str) return false;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code < 0x20 || code > 0x7e) return false;
  }
  return true;
}

function readImportByName(exe: any, rva: number): { name?: string; hint?: number } | null {
  if (!rva) return null;
  const resolved = rvaToBuffer(exe, rva);
  if (!resolved) return null;
  const { buffer, offset } = resolved;
  if (offset + 2 > buffer.length) return null;
  const hint = buffer.readUInt16LE(offset);
  let end = offset + 2;
  while (end < buffer.length && buffer[end] !== 0) end++;
  const name = buffer.toString('ascii', offset + 2, end);
  return { name: name || undefined, hint };
}

function parseExportDirectory(exe: any, directory: PeDataDirectory | undefined): ReverseEngineeringStaticFeatures['export_directory'] {
  if (!exe || !directory || !directory.virtualAddress || !directory.size) return null;
  const resolved = rvaToBuffer(exe, directory.virtualAddress);
  if (!resolved) return null;
  const { buffer, offset } = resolved;
  if (offset + 40 > buffer.length) return null;

  const characteristics = buffer.readUInt32LE(offset);
  const timeDateStamp = buffer.readUInt32LE(offset + 4);
  const majorVersion = buffer.readUInt16LE(offset + 8);
  const minorVersion = buffer.readUInt16LE(offset + 10);
  void majorVersion;
  void minorVersion;
  const nameRva = buffer.readUInt32LE(offset + 12);
  const ordinalBase = buffer.readUInt32LE(offset + 16);
  const numberOfFunctions = buffer.readUInt32LE(offset + 20);
  const numberOfNames = buffer.readUInt32LE(offset + 24);
  const addressOfFunctions = buffer.readUInt32LE(offset + 28);
  const addressOfNames = buffer.readUInt32LE(offset + 32);
  const addressOfNameOrdinals = buffer.readUInt32LE(offset + 36);

  const moduleName = readNullTerminatedString(exe, nameRva) || undefined;
  const symbols: Array<{ name?: string; ordinal: number; rva: number; forwardedName?: string }> = [];

  const nameByOrdinal = new Map<number, string>();
  if (numberOfNames && addressOfNames && addressOfNameOrdinals) {
    const namesResolved = rvaToBuffer(exe, addressOfNames);
    const ordResolved = rvaToBuffer(exe, addressOfNameOrdinals);
    if (namesResolved && ordResolved) {
      const { buffer: nameBuffer, offset: nameOffset } = namesResolved;
      const { buffer: ordBuffer, offset: ordOffset } = ordResolved;
      for (let i = 0; i < numberOfNames; i++) {
        const entryOffset = nameOffset + i * 4;
        if (entryOffset + 4 > nameBuffer.length) break;
        const nameRvaEntry = nameBuffer.readUInt32LE(entryOffset);
        const nameInfo = readImportByName(exe, nameRvaEntry);
        const ordEntryOffset = ordOffset + i * 2;
        if (!nameInfo || ordEntryOffset + 2 > ordBuffer.length) continue;
        const ordinal = ordBuffer.readUInt16LE(ordEntryOffset) + ordinalBase;
        if (nameInfo.name) nameByOrdinal.set(ordinal, nameInfo.name);
      }
    }
  }

  if (numberOfFunctions && addressOfFunctions) {
    const funcResolved = rvaToBuffer(exe, addressOfFunctions);
    if (funcResolved) {
      const { buffer: funcBuffer, offset: funcOffset } = funcResolved;
      for (let i = 0; i < numberOfFunctions; i++) {
        const entryOffset = funcOffset + i * 4;
        if (entryOffset + 4 > funcBuffer.length) break;
        const funcRva = funcBuffer.readUInt32LE(entryOffset);
        const ordinal = ordinalBase + i;
        let forwardedName: string | undefined;
        if (funcRva && directory) {
          const forwarded = readNullTerminatedString(exe, funcRva);
          if (forwarded && isPrintableAscii(forwarded) && forwarded.includes('.')) {
            forwardedName = forwarded;
          }
        }
        symbols.push({
          name: nameByOrdinal.get(ordinal),
          ordinal,
          rva: funcRva,
          forwardedName,
        });
      }
    }
  }

  return {
    name: moduleName,
    ordinalBase,
    timeDateStamp,
    characteristics,
    numberOfFunctions,
    numberOfNames,
    addressOfFunctions,
    addressOfNames,
    addressOfNameOrdinals,
    symbols,
  };
}

function parseImportThunks(
  exe: any,
  thunkRva: number,
  is32Bit: boolean,
  firstThunk: number,
): Array<{
  name?: string;
  ordinal?: number;
  hint?: number;
  thunkRva: number;
  iatRva: number;
  importByOrdinal: boolean;
}> {
  if (!thunkRva) return [];
  const resolved = rvaToBuffer(exe, thunkRva);
  if (!resolved) return [];
  const { buffer, offset } = resolved;
  const entrySize = is32Bit ? 4 : 8;
  const entries: Array<{
    name?: string;
    ordinal?: number;
    hint?: number;
    thunkRva: number;
    iatRva: number;
    importByOrdinal: boolean;
  }> = [];

  for (let idx = 0; idx + entrySize <= buffer.length; idx += entrySize) {
    let rawValueNumber = 0;
    let rawValueBig: bigint | null = null;
    if (is32Bit) {
      rawValueNumber = buffer.readUInt32LE(offset + idx);
      if (rawValueNumber === 0) break;
    } else {
      rawValueBig = buffer.readBigUInt64LE(offset + idx);
      if (rawValueBig === BigInt(0)) break;
    }

    const importEntry: {
      name?: string;
      ordinal?: number;
      hint?: number;
      thunkRva: number;
      iatRva: number;
      importByOrdinal: boolean;
    } = {
      thunkRva: thunkRva + idx,
      iatRva: firstThunk ? firstThunk + idx : thunkRva + idx,
      importByOrdinal: false,
    };

    if (is32Bit) {
      const isOrdinal = (rawValueNumber & 0x80000000) !== 0;
      if (isOrdinal) {
        importEntry.importByOrdinal = true;
        importEntry.ordinal = rawValueNumber & 0xffff;
      } else {
        const hintNameRva = rawValueNumber;
        const info = readImportByName(exe, hintNameRva);
        if (info?.name) importEntry.name = info.name;
        if (typeof info?.hint === 'number') importEntry.hint = info.hint;
      }
    } else if (rawValueBig !== null) {
      const ordinalMask = BigInt(1) << BigInt(63);
      const isOrdinal = (rawValueBig & ordinalMask) !== BigInt(0);
      if (isOrdinal) {
        importEntry.importByOrdinal = true;
        importEntry.ordinal = Number(rawValueBig & BigInt(0xffff));
      } else {
        const hintNameRva = Number(rawValueBig & BigInt(0xffffffff));
        const info = readImportByName(exe, hintNameRva);
        if (info?.name) importEntry.name = info.name;
        if (typeof info?.hint === 'number') importEntry.hint = info.hint;
      }
    }

    entries.push(importEntry);
  }

  return entries;
}

function parseImportDirectory(
  exe: any,
  directory: PeDataDirectory | undefined,
  is32Bit: boolean,
): { descriptors: NonNullable<ReverseEngineeringStaticFeatures['import_directory']>; importedFunctions: string[] } {
  const descriptors: NonNullable<ReverseEngineeringStaticFeatures['import_directory']> = [];
  const importedFunctions: string[] = [];
  if (!exe || !directory || !directory.virtualAddress || !directory.size) {
    return { descriptors, importedFunctions };
  }

  const resolved = rvaToBuffer(exe, directory.virtualAddress);
  if (!resolved) return { descriptors, importedFunctions };
  const { buffer, offset } = resolved;
  const descriptorSize = 20;
  const end = Math.min(buffer.length, offset + (directory.size || buffer.length - offset));

  for (let cursor = offset; cursor + descriptorSize <= end; cursor += descriptorSize) {
    const originalFirstThunk = buffer.readUInt32LE(cursor);
    const timeDateStamp = buffer.readUInt32LE(cursor + 4);
    const forwarderChain = buffer.readUInt32LE(cursor + 8);
    const nameRva = buffer.readUInt32LE(cursor + 12);
    const firstThunk = buffer.readUInt32LE(cursor + 16);

    if (!originalFirstThunk && !timeDateStamp && !forwarderChain && !nameRva && !firstThunk) {
      break;
    }

    const dll = readNullTerminatedString(exe, nameRva) || 'unknown.dll';
    const thunkRva = originalFirstThunk || firstThunk;
    const functions = parseImportThunks(exe, thunkRva, is32Bit, firstThunk);
    for (const fn of functions) {
      if (fn.name) importedFunctions.push(`${dll}:${fn.name}`);
      else if (typeof fn.ordinal === 'number') importedFunctions.push(`${dll}:ord_${fn.ordinal}`);
    }
    descriptors.push({
      dll,
      originalFirstThunk,
      firstThunk,
      timeDateStamp,
      forwarderChain,
      functions,
    });
  }

  return { descriptors, importedFunctions };
}

function parseBoundImports(exe: any, directory: PeDataDirectory | undefined): ReverseEngineeringStaticFeatures['bound_imports'] {
  if (!exe || !directory || !directory.virtualAddress || !directory.size) return [];
  const resolved = rvaToBuffer(exe, directory.virtualAddress);
  if (!resolved) return [];
  const { buffer, offset } = resolved;
  const result: NonNullable<ReverseEngineeringStaticFeatures['bound_imports']> = [];
  let cursor = offset;
  const end = Math.min(buffer.length, offset + directory.size);

  while (cursor + 8 <= end) {
    const timeDateStamp = buffer.readUInt32LE(cursor);
    const offsetModuleName = buffer.readUInt16LE(cursor + 4);
    const numberOfModuleForwarderRefs = buffer.readUInt16LE(cursor + 6);
    if (!timeDateStamp && !offsetModuleName && !numberOfModuleForwarderRefs) break;
    const name = readNullTerminatedString(exe, directory.virtualAddress + offsetModuleName) || 'unknown.dll';
    result.push({ dll: name, timeDateStamp, forwarderRefCount: numberOfModuleForwarderRefs });
    cursor += 8 + numberOfModuleForwarderRefs * 8;
  }

  return result;
}

function parseDelayImportDirectory(
  exe: any,
  directory: PeDataDirectory | undefined,
  is32Bit: boolean,
): ReverseEngineeringStaticFeatures['delay_imports'] {
  if (!exe || !directory || !directory.virtualAddress || !directory.size) return [];
  const resolved = rvaToBuffer(exe, directory.virtualAddress);
  if (!resolved) return [];
  const { buffer, offset } = resolved;
  const descriptors: NonNullable<ReverseEngineeringStaticFeatures['delay_imports']> = [];
  const entrySize = 32;
  const end = Math.min(buffer.length, offset + directory.size);

  for (let cursor = offset; cursor + entrySize <= end; cursor += entrySize) {
    const attributes = buffer.readUInt32LE(cursor);
    const dllNameRva = buffer.readUInt32LE(cursor + 4);
    const moduleHandleRva = buffer.readUInt32LE(cursor + 8);
    const importAddressTableRva = buffer.readUInt32LE(cursor + 12);
    const importNameTableRva = buffer.readUInt32LE(cursor + 16);
    const boundImportAddressTableRva = buffer.readUInt32LE(cursor + 20);
    const unloadInformationTableRva = buffer.readUInt32LE(cursor + 24);
    const timeDateStamp = buffer.readUInt32LE(cursor + 28);

    if (
      !attributes &&
      !dllNameRva &&
      !moduleHandleRva &&
      !importAddressTableRva &&
      !importNameTableRva &&
      !boundImportAddressTableRva &&
      !unloadInformationTableRva &&
      !timeDateStamp
    ) {
      break;
    }

    const dll = readNullTerminatedString(exe, dllNameRva) || 'unknown.dll';
    const functions = parseImportThunks(exe, importNameTableRva, is32Bit, importAddressTableRva);
    descriptors.push({
      dll,
      attributes,
      importNameTableRva,
      importAddressTableRva,
      boundImportAddressTableRva,
      unloadInformationTableRva,
      moduleHandleRva,
      timeDateStamp,
      functions,
    });
  }

  return descriptors;
}

function vaToRva(value: number | bigint, imageBase: number | bigint): number {
  const bigValue = typeof value === 'bigint' ? value : BigInt(value ?? 0);
  const bigBase = typeof imageBase === 'bigint' ? imageBase : BigInt(imageBase ?? 0);
  const diff = bigValue - bigBase;
  if (diff < BigInt(0)) return 0;
  return Number(diff);
}

function parseTlsDirectory(
  exe: any,
  directory: PeDataDirectory | undefined,
  is32Bit: boolean,
  imageBase: number | bigint,
): ReverseEngineeringStaticFeatures['tls'] {
  if (!exe || !directory || !directory.virtualAddress || !directory.size) return null;
  const resolved = rvaToBuffer(exe, directory.virtualAddress);
  if (!resolved) return null;
  const { buffer, offset } = resolved;
  const sizeNeeded = is32Bit ? 24 : 40;
  if (offset + sizeNeeded > buffer.length) return null;

  let startAddressOfRawDataRaw: number | bigint;
  let endAddressOfRawDataRaw: number | bigint;
  let addressOfIndexRaw: number | bigint;
  let addressOfCallbacksVARaw: number | bigint;
  let sizeOfZeroFill: number;
  let characteristics: number;

  if (is32Bit) {
    startAddressOfRawDataRaw = buffer.readUInt32LE(offset);
    endAddressOfRawDataRaw = buffer.readUInt32LE(offset + 4);
    addressOfIndexRaw = buffer.readUInt32LE(offset + 8);
    addressOfCallbacksVARaw = buffer.readUInt32LE(offset + 12);
    sizeOfZeroFill = buffer.readUInt32LE(offset + 16);
    characteristics = buffer.readUInt32LE(offset + 20);
  } else {
    startAddressOfRawDataRaw = buffer.readBigUInt64LE(offset);
    endAddressOfRawDataRaw = buffer.readBigUInt64LE(offset + 8);
    addressOfIndexRaw = buffer.readBigUInt64LE(offset + 16);
    addressOfCallbacksVARaw = buffer.readBigUInt64LE(offset + 24);
    sizeOfZeroFill = buffer.readUInt32LE(offset + 32);
    characteristics = buffer.readUInt32LE(offset + 36);
  }

  const callbacksRaw: Array<number | bigint> = [];
  const callbacksRva = vaToRva(addressOfCallbacksVARaw, imageBase);
  if (callbacksRva) {
    const cbResolved = rvaToBuffer(exe, callbacksRva);
    if (cbResolved) {
      const entrySize = is32Bit ? 4 : 8;
      const { buffer: cbBuffer, offset: cbOffset } = cbResolved;
      for (let cursor = cbOffset; cursor + entrySize <= cbBuffer.length; cursor += entrySize) {
        const value = is32Bit ? cbBuffer.readUInt32LE(cursor) : cbBuffer.readBigUInt64LE(cursor);
        if ((is32Bit && value === 0) || (!is32Bit && value === BigInt(0))) break;
        callbacksRaw.push(value);
      }
    }
  }

  return {
    startAddressOfRawData: normalizeInteger(startAddressOfRawDataRaw) ?? 0,
    endAddressOfRawData: normalizeInteger(endAddressOfRawDataRaw) ?? 0,
    addressOfIndex: normalizeInteger(addressOfIndexRaw) ?? 0,
    addressOfCallbacks: normalizeInteger(addressOfCallbacksVARaw) ?? 0,
    sizeOfZeroFill,
    characteristics,
    callbacks: normalizeIntegerArray(callbacksRaw),
  };
}

function parseLoadConfigDirectory(
  exe: any,
  directory: PeDataDirectory | undefined,
  is32Bit: boolean,
): ReverseEngineeringStaticFeatures['load_config'] {
  if (!exe || !directory || !directory.virtualAddress || !directory.size) return null;
  const resolved = rvaToBuffer(exe, directory.virtualAddress);
  if (!resolved) return null;
  const { buffer, offset } = resolved;
  if (offset + 8 > buffer.length) return null;

  const size = buffer.readUInt32LE(offset);
  const timeDateStamp = buffer.readUInt32LE(offset + 4);

  const result: NonNullable<ReverseEngineeringStaticFeatures['load_config']> = {
    size,
    timeDateStamp,
  };

  if (is32Bit) {
    if (offset + 0x5c <= buffer.length) {
      result.securityCookie = buffer.readUInt32LE(offset + 0x3c);
      result.seHandlerTable = buffer.readUInt32LE(offset + 0x40);
      result.seHandlerCount = buffer.readUInt32LE(offset + 0x44);
      result.guardCfCheckFunctionPointer = buffer.readUInt32LE(offset + 0x48);
      result.guardCfDispatchFunctionPointer = buffer.readUInt32LE(offset + 0x4c);
      result.guardFlags = buffer.readUInt32LE(offset + 0x58);
    }
  } else {
    if (offset + 0x90 <= buffer.length) {
      result.securityCookie = normalizeInteger(buffer.readBigUInt64LE(offset + 0x48));
      result.seHandlerTable = normalizeInteger(buffer.readBigUInt64LE(offset + 0x50));
      result.seHandlerCount = normalizeInteger(buffer.readBigUInt64LE(offset + 0x58));
      result.guardCfCheckFunctionPointer = normalizeInteger(buffer.readBigUInt64LE(offset + 0x60));
      result.guardCfDispatchFunctionPointer = normalizeInteger(buffer.readBigUInt64LE(offset + 0x68));
      result.guardFlags = buffer.readUInt32LE(offset + 0x8c);
    }
  }

  return result;
}

function parseBaseRelocations(exe: any, directory: PeDataDirectory | undefined): ReverseEngineeringStaticFeatures['base_relocations'] {
  if (!exe || !directory || !directory.virtualAddress || !directory.size) return [];
  const resolved = rvaToBuffer(exe, directory.virtualAddress);
  if (!resolved) return [];
  const { buffer, offset } = resolved;
  const relocations: NonNullable<ReverseEngineeringStaticFeatures['base_relocations']> = [];
  let cursor = offset;
  const end = Math.min(buffer.length, offset + directory.size);

  while (cursor + 8 <= end) {
    const virtualAddress = buffer.readUInt32LE(cursor);
    const sizeOfBlock = buffer.readUInt32LE(cursor + 4);
    if (!virtualAddress && !sizeOfBlock) break;
    if (sizeOfBlock < 8 || cursor + sizeOfBlock > end) break;
    const entries: Array<{ type: number; offset: number }> = [];
    const entriesCount = Math.floor((sizeOfBlock - 8) / 2);
    let entryCursor = cursor + 8;
    for (let i = 0; i < entriesCount && entryCursor + 2 <= end; i++, entryCursor += 2) {
      const raw = buffer.readUInt16LE(entryCursor);
      const type = raw >> 12;
      const relocOffset = raw & 0x0fff;
      entries.push({ type, offset: relocOffset });
    }
    relocations.push({ virtualAddress, sizeOfBlock, entries });
    cursor += sizeOfBlock;
  }

  return relocations;
}

function detectOverlay(buffer: Buffer, exe: any): ReverseEngineeringStaticFeatures['overlay'] {
  if (!buffer || !exe) return null;
  const sections = exe.getAllSections?.() ?? [];
  let maxEnd = exe.getTotalHeaderSize?.() ?? 0;
  for (const section of sections) {
    const info = section.info ?? section;
    const end = (info.pointerToRawData ?? 0) + (info.sizeOfRawData ?? 0);
    if (end > maxEnd) maxEnd = end;
  }
  if (buffer.length > maxEnd) {
    return { offset: maxEnd, size: buffer.length - maxEnd };
  }
  return null;
}

function buildAntiAnalysisIndicators(features: ReverseEngineeringStaticFeatures): string[] {
  const indicators = new Set<string>();
  const { tls, delay_imports, bound_imports, base_relocations, overlay, sections, pe_headers } = features;

  if (tls && tls.callbacks && tls.callbacks.length > 0) {
    indicators.add('TLS callbacks present (possible early execution)');
  }
  if (delay_imports && delay_imports.length > 0) {
    indicators.add('Delay-loaded imports detected');
  }
  if (bound_imports && bound_imports.length > 0) {
    indicators.add('Bound import table present');
  }
  if ((!base_relocations || base_relocations.length === 0) && ((pe_headers?.optional?.dllCharacteristics ?? 0) & 0x40) !== 0) {
    indicators.add('Relocations stripped (may hinder ASLR / analysis)');
  }
  if (overlay && overlay.size > 0) {
    indicators.add('Overlay data present (possible packed payload)');
  }

  const highEntropySections = (sections || [])
    .filter(section => section.entropy >= 7.2)
    .map(section => section.name);
  if (highEntropySections.length > 0) {
    indicators.add(`High entropy sections: ${highEntropySections.join(', ')}`);
  }

  const timestamp = pe_headers?.file?.timeDateStamp ?? 0;
  if (!timestamp || timestamp === 0xffffffff) {
    indicators.add('Suspicious PE timestamp (zero or max value)');
  }

  return Array.from(indicators);
}

function convertBigIntsForJson(value: any): any {
  if (typeof value === 'bigint') {
    return normalizeInteger(value) ?? 0;
  }
  if (Array.isArray(value)) {
    return value.map(item => convertBigIntsForJson(item));
  }
  if (value && typeof value === 'object') {
    if (Buffer.isBuffer(value) || value instanceof DataView) {
      return value;
    }
    const result: Record<string, any> = {};
    for (const [key, val] of Object.entries(value)) {
      result[key] = convertBigIntsForJson(val);
    }
    return result;
  }
  return value;
}

function sanitizeForJson<T>(value: T): T {
  return convertBigIntsForJson(value) as T;
}

function rvaToBuffer(exe: any, rva: number): { buffer: Buffer; offset: number } | null {
  if (!exe) return null;
  const sections = exe.getAllSections?.() ?? [];
  for (const section of sections) {
    const info = section.info;
    const start = info.virtualAddress;
    const size = Math.max(info.virtualSize, info.sizeOfRawData);
    const end = start + size;
    if (rva >= start && rva < end) {
      const buffer = bufferFromSection(section);
      const offset = rva - start;
      if (offset < 0 || offset >= buffer.length) return null;
      return { buffer, offset };
    }
  }
  return null;
}

function readNullTerminatedString(exe: any, rva: number): string {
  const resolved = rvaToBuffer(exe, rva);
  if (!resolved) return '';
  const { buffer, offset } = resolved;
  let end = offset;
  while (end < buffer.length && buffer[end] !== 0) end++;
  return buffer.toString('ascii', offset, end);
}

function readThunkRva(exe: any, rva: number, is32Bit: boolean, dll: string): string[] {
  const resolved = rvaToBuffer(exe, rva);
  if (!resolved) return [];
  const { buffer, offset } = resolved;
  const imports: string[] = [];
  const view = buffer.slice(offset);
  const size = is32Bit ? 4 : 8;
  for (let idx = 0; idx + size <= view.length; idx += size) {
    const entry = is32Bit ? view.readUInt32LE(idx) : Number(view.readBigUInt64LE(idx));
    if (entry === 0) break;
    if (is32Bit ? (entry & 0x80000000) !== 0 : (entry & 0x8000000000000000) !== 0) {
      const ordinal = is32Bit ? entry & 0xffff : entry & 0xffff;
      imports.push(`${dll}:ord_${ordinal}`);
    } else {
      const hintNameRva = entry;
      const resolvedName = rvaToBuffer(exe, hintNameRva);
      if (!resolvedName) continue;
      const { buffer: nameBuffer, offset: nameOffset } = resolvedName;
      const start = nameOffset + 2; // skip hint
      let end = start;
      while (end < nameBuffer.length && nameBuffer[end] !== 0) end++;
      const funcName = nameBuffer.toString('ascii', start, end);
      if (funcName) imports.push(`${dll}:${funcName}`);
    }
  }
  return imports;
}

function extractImports(parsed: ParsedExecutable, collector: string[]) {
  const PE = cachedPeNamespace;
  if (!PE) return;
  const ImageDirectoryEntry = PE.Format?.ImageDirectoryEntry ?? PE.default?.Format?.ImageDirectoryEntry;
  if (!ImageDirectoryEntry) return;

  const exe = parsed.ntExecutable;
  if (!exe) return;

  const section = exe.getSectionByEntry?.(ImageDirectoryEntry.Import);
  if (!section) return;
  const sectionBuffer = bufferFromSection(section);
  if (!sectionBuffer.length) return;

  const is32Bit = typeof exe.is32bit === 'function' ? exe.is32bit() : true;
  const descriptorSize = 20;

  for (let offset = 0; offset + descriptorSize <= sectionBuffer.length; offset += descriptorSize) {
    const originalFirstThunk = sectionBuffer.readUInt32LE(offset);
    const nameRva = sectionBuffer.readUInt32LE(offset + 12);
    const firstThunk = sectionBuffer.readUInt32LE(offset + 16);
    if (!originalFirstThunk && !nameRva && !firstThunk) break;

    const dllName = readNullTerminatedString(exe, nameRva) || 'unknown.dll';
    const thunkRva = originalFirstThunk || firstThunk;
    const thunkEntries = readThunkRva(exe, thunkRva, is32Bit, dllName);
    collector.push(...thunkEntries);
  }
}

function mapSectionsAndImports(buffer: Buffer, features: ReverseEngineeringStaticFeatures) {
  features.sections = [];
  features.imported_functions = [];
}

async function extractPeStatic(buffer: Buffer): Promise<ReverseEngineeringStaticFeatures> {
  const features: ReverseEngineeringStaticFeatures = {
    imported_functions: [],
    strings: extractStrings(buffer),
    sections: [],
    notes: [],
  };

  const parsed = await parsePortableExecutable(buffer);
  if (!parsed) {
    features.notes?.push('pe-library not available; static analysis limited to string heuristics.');
    return features;
  }

  const exe = parsed.ntExecutable;
  const imageDirectoryEntry = resolveImageDirectoryEntry(cachedPeNamespace);
  const dataDirectories = exe ? collectDataDirectories(exe, imageDirectoryEntry) : {};
  const is32Bit = exe && typeof exe.is32bit === 'function' ? exe.is32bit() : true;
  const optionalHeader = exe?.newHeader?.optionalHeader;
  const imageBaseRaw =
    (optionalHeader && ((optionalHeader as any).imageBaseBigInt ?? optionalHeader.imageBase)) ??
    exe?.getImageBase?.() ??
    0;
  const imageBase = imageBaseRaw;

  if (exe?.newHeader) {
    try {
      const fileHeader = exe.newHeader.fileHeader;
      const optionalHeaderLocal = exe.newHeader.optionalHeader;
      const imageBaseValue = normalizeInteger(imageBaseRaw) ?? 0;
      features.pe_headers = {
        file: {
          machine: fileHeader.machine,
          numberOfSections: fileHeader.numberOfSections,
          timeDateStamp: fileHeader.timeDateStamp,
          characteristics: fileHeader.characteristics,
        },
        optional: {
          magic: optionalHeaderLocal.magic,
          addressOfEntryPoint: optionalHeaderLocal.addressOfEntryPoint,
          imageBase: imageBaseValue,
          dllCharacteristics: optionalHeaderLocal.dllCharacteristics,
          subsystem: optionalHeaderLocal.subsystem,
          sizeOfImage: optionalHeaderLocal.sizeOfImage,
          sizeOfHeaders: optionalHeaderLocal.sizeOfHeaders,
          timeDateStamp: exe.newHeader.fileHeader.timeDateStamp,
          majorLinkerVersion: optionalHeaderLocal.majorLinkerVersion,
          minorLinkerVersion: optionalHeaderLocal.minorLinkerVersion,
          majorOperatingSystemVersion: optionalHeaderLocal.majorOperatingSystemVersion,
          minorOperatingSystemVersion: optionalHeaderLocal.minorOperatingSystemVersion,
        },
      };
    } catch (error) {
      features.notes?.push(`header_parse_error: ${String((error as any)?.message || error)}`);
    }
  }

  if (Object.keys(dataDirectories).length > 0) {
    features.data_directories = Object.entries(dataDirectories).map(([name, entry]) => ({
      name,
      virtualAddress: entry.virtualAddress,
      size: entry.size,
    }));
  }

  try {
    features.sections = mapSections(parsed);
  } catch (error) {
    features.notes?.push(`section_parse_error: ${String((error as any)?.message || error)}`);
  }

  const detailedImportFunctions: string[] = [];

  if (exe) {
    try {
      features.export_directory = parseExportDirectory(exe, dataDirectories.export);
    } catch (error) {
      features.notes?.push(`export_parse_error: ${String((error as any)?.message || error)}`);
    }

    try {
      const { descriptors, importedFunctions } = parseImportDirectory(exe, dataDirectories.import, is32Bit);
      if (descriptors.length) features.import_directory = descriptors;
      detailedImportFunctions.push(...importedFunctions);
    } catch (error) {
      features.notes?.push(`import_directory_error: ${String((error as any)?.message || error)}`);
    }

    try {
      const delayImports = parseDelayImportDirectory(exe, dataDirectories.delayImport, is32Bit);
      if (delayImports.length) features.delay_imports = delayImports;
    } catch (error) {
      features.notes?.push(`delay_import_error: ${String((error as any)?.message || error)}`);
    }

    try {
      const boundImports = parseBoundImports(exe, dataDirectories.boundImport);
      if (boundImports.length) features.bound_imports = boundImports;
    } catch (error) {
      features.notes?.push(`bound_import_error: ${String((error as any)?.message || error)}`);
    }

    try {
      const tls = parseTlsDirectory(exe, dataDirectories.tls, is32Bit, imageBase);
      if (tls) features.tls = tls;
    } catch (error) {
      features.notes?.push(`tls_parse_error: ${String((error as any)?.message || error)}`);
    }

    try {
      const loadConfig = parseLoadConfigDirectory(exe, dataDirectories.loadConfig, is32Bit);
      if (loadConfig) features.load_config = loadConfig;
    } catch (error) {
      features.notes?.push(`load_config_error: ${String((error as any)?.message || error)}`);
    }

    try {
      const relocations = parseBaseRelocations(exe, dataDirectories.baseRelocation);
      if (relocations.length) features.base_relocations = relocations;
    } catch (error) {
      features.notes?.push(`relocation_parse_error: ${String((error as any)?.message || error)}`);
    }

    try {
      features.overlay = detectOverlay(buffer, exe);
    } catch (error) {
      features.notes?.push(`overlay_detection_error: ${String((error as any)?.message || error)}`);
    }
  }

  if (detailedImportFunctions.length) {
    features.imported_functions = Array.from(new Set(detailedImportFunctions));
  } else {
    try {
      collectImportsFromDescriptors(parsed, features.imported_functions);
      if (features.imported_functions.length === 0) {
        extractImports(parsed, features.imported_functions);
      }
    } catch (error) {
      features.notes?.push(`import_parse_error: ${String((error as any)?.message || error)}`);
    }
  }

  try {
    features.anti_analysis = buildAntiAnalysisIndicators(features);
  } catch (error) {
    features.notes?.push(`anti_analysis_error: ${String((error as any)?.message || error)}`);
  }

  return features;
}

function collectImportsFromDescriptors(parsed: ParsedExecutable, collector: string[]) {
  const importDescriptors =
    (Array.isArray(parsed.parsedImports?.imports) && parsed.parsedImports.imports) ||
    (Array.isArray(parsed.ntExecutable?.imports) && parsed.ntExecutable.imports) ||
    (typeof parsed.ntExecutable?.getImports === 'function' ? parsed.ntExecutable.getImports() : null);
  if (!Array.isArray(importDescriptors)) return;
  for (const descriptor of importDescriptors) {
    const dll = descriptor?.name || descriptor?.dllName || 'unknown.dll';
    const entries: any[] = descriptor?.entries || descriptor?.functions || [];
    for (const entry of entries) {
      if (entry?.name) collector.push(`${dll}:${entry.name}`);
      else if (typeof entry?.ordinal === 'number') collector.push(`${dll}:ord_${entry.ordinal}`);
    }
  }
}

function deriveDynamicFromHeuristics(strings: string[]): ReverseEngineeringDynamicBehavior {
  const processes = strings.filter(str => /(cmd\.exe|powershell|wmic|schtasks|tasklist|ipconfig|whoami|net\.exe)/i.test(str)).slice(0, 25);
  const registry = strings.filter(str => /HK(CU|LM)\\|CurrentVersion\\Run|RunOnce|Services|\\Software\\Microsoft/i.test(str)).slice(0, 50);
  const network = strings
    .filter(str => /(GET |POST |PUT |CONNECT |User-Agent:|Host:|https?:\/\/)/i.test(str))
    .slice(0, 100)
    .map(str => {
      const ipMatch = str.match(/(?:\d{1,3}\.){3}\d{1,3}/);
      return {
        destination_ip: ipMatch ? ipMatch[0] : undefined,
        destination_port: /:443|https/i.test(str) ? 443 : /:80|http/i.test(str) ? 80 : undefined,
        protocol: /https/i.test(str) ? 'HTTPS' : /http/i.test(str) ? 'HTTP' : undefined,
        behavior: str.trim(),
      };
    });

  return {
    processes_spawned: processes,
    registry_modifications: registry,
    network_activity: network,
    notes: ['Behavior inferred from static string analysis.'],
  };
}

function extractFromSandbox(report: SandboxReport): ReverseEngineeringDynamicBehavior {
  const behavior: ReverseEngineeringDynamicBehavior = {
    processes_spawned: [],
    registry_modifications: [],
    network_activity: [],
    notes: [],
  };

  if (!report || typeof report !== 'object') {
    behavior.notes?.push('Invalid sandbox report supplied.');
    return behavior;
  }

  const processes: string[] = [];
  const tree = report?.behavior?.processtree;
  if (Array.isArray(tree)) {
    for (const proc of tree) {
      const name = proc.process || proc.name || '';
      const cmd = proc.cmdline || proc.arguments || '';
      if (name || cmd) processes.push(`${name} ${cmd}`.trim());
    }
  }
  const flat = report?.behavior?.processes;
  if (Array.isArray(flat)) {
    for (const proc of flat) {
      const name = proc.process_name || proc.name || '';
      const cmd = proc.command_line || proc.cmd || '';
      if (name || cmd) processes.push(`${name} ${cmd}`.trim());
    }
  }
  behavior.processes_spawned = processes.slice(0, 50);

  const registry = new Set<string>();
  if (Array.isArray(report?.behavior?.registry)) {
    for (const entry of report.behavior.registry) {
      const key = entry.key || entry.name || entry.path || '';
      const val = entry.value ?? entry.data ?? '';
      if (key) registry.add(val ? `${key} = ${val}` : key);
    }
  }
  if (Array.isArray(report?.signatures)) {
    for (const sig of report.signatures) {
      if ((sig.name || '').toString().toLowerCase().includes('registry')) {
        const details = sig.details ?? sig.description ?? sig.summary ?? sig.info ?? [];
        if (Array.isArray(details)) {
          details.forEach(detail => registry.add(String(detail)));
        } else if (details) {
          registry.add(String(details));
        }
      }
    }
  }
  behavior.registry_modifications = Array.from(registry).slice(0, 100);

  const network: Array<Record<string, any>> = [];
  if (Array.isArray(report?.network?.http)) {
    for (const req of report.network.http) {
      network.push({
        destination_host: req.host || req.url || req.domain || null,
        destination_port: req.port ?? 80,
        protocol: 'HTTP',
        behavior: `${req.method || ''} ${req.uri || req.path || ''}`.trim(),
      });
    }
  }
  if (Array.isArray(report?.network?.connections)) {
    for (const conn of report.network.connections) {
      network.push({
        destination_ip: conn.ip || conn.dst || conn.destination || null,
        destination_port: conn.port || conn.dst_port || null,
        protocol: conn.proto || conn.protocol || null,
        behavior: conn.status || null,
      });
    }
  }
  for (const key of ['dns', 'tcp', 'udp']) {
    if (Array.isArray(report?.network?.[key])) {
      for (const entry of report.network[key]) {
        network.push({ proto: key, record: entry });
      }
    }
  }
  if (Array.isArray(report?.signatures)) {
    for (const sig of report.signatures) {
      if ((sig.name || '').toString().toLowerCase().includes('beacon')) {
        network.push({ behavior: 'beaconing', details: sig.description || sig.summary || sig.info || sig.name });
      }
    }
  }
  behavior.network_activity = network.slice(0, 200);

  return behavior;
}

function buildIocs(staticFeatures: ReverseEngineeringStaticFeatures, dynamicBehavior: ReverseEngineeringDynamicBehavior): string[] {
  const iocs = new Set<string>();

  for (const activity of dynamicBehavior.network_activity || []) {
    if (!activity) continue;
    if (activity.destination_ip) iocs.add(String(activity.destination_ip));
    if (activity.destination_host) iocs.add(String(activity.destination_host));
    if (activity.behavior && typeof activity.behavior === 'string') {
      const matches = activity.behavior.match(/(?:\d{1,3}\.){3}\d{1,3}/g);
      if (matches) matches.forEach(match => iocs.add(match));
    }
  }

  for (const str of staticFeatures.strings || []) {
    if (/\.(exe|dll)\b/i.test(str)) iocs.add(str.trim());
    if (/HK(CU|LM)\\|CurrentVersion\\Run/i.test(str)) iocs.add(str.trim());
  }

  for (const entry of dynamicBehavior.registry_modifications || []) {
    iocs.add(String(entry));
  }

  return Array.from(iocs).slice(0, 500);
}

function guessAttackMapping(staticFeatures: ReverseEngineeringStaticFeatures, dynamicBehavior: ReverseEngineeringDynamicBehavior) {
  const tags: Array<{ technique_id: string; technique_name: string }> = [];
  const registryCombined = (dynamicBehavior.registry_modifications || []).join(' ');
  if (registryCombined.match(/CurrentVersion\\Run|\\Run\\|\\run\\/i) || (staticFeatures.strings || []).some(str => /CurrentVersion\\Run/i.test(str))) {
    tags.push(DEFAULT_ATTACK_MAP.persistence);
  }
  if ((dynamicBehavior.network_activity || []).some(activity => (activity.protocol && /HTTP/i.test(activity.protocol)) || (activity.behavior && /POST|GET/i.test(String(activity.behavior))))) {
    tags.push(DEFAULT_ATTACK_MAP.http);
  }
  if ((dynamicBehavior.network_activity || []).some(activity => (activity.protocol && /DNS/i.test(String(activity.protocol))))) {
    tags.push(DEFAULT_ATTACK_MAP.dns);
  }
  if ((staticFeatures.imported_functions || []).some(fn => /lsa|mimikatz|cred/i.test(fn))) {
    tags.push(DEFAULT_ATTACK_MAP.credentialDumping);
  }
  if ((dynamicBehavior.processes_spawned || []).some(proc => /ipconfig|whoami|systeminfo/i.test(proc))) {
    tags.push(DEFAULT_ATTACK_MAP.discovery);
  }
  return tags;
}

function summariseRecord(record: ReverseEngineeringRecord): string {
  const sentences: string[] = [];
  const { dynamic_behavior, static_features, attack_mapping, ioc_list } = record;

  if (attack_mapping.some(tag => tag.technique_id === DEFAULT_ATTACK_MAP.persistence.technique_id) || (dynamic_behavior.registry_modifications || []).length) {
    sentences.push('Sample persists by modifying registry run keys.');
  }
  if ((dynamic_behavior.processes_spawned || []).length) {
    sentences.push('Spawns helper processes consistent with post-compromise activity.');
  }
  if (attack_mapping.some(tag => tag.technique_id === DEFAULT_ATTACK_MAP.http.technique_id) || (dynamic_behavior.network_activity || []).length) {
    sentences.push('Beaconing or command polling observed over web protocols.');
  }
  if ((static_features.imported_functions || []).some(fn => /Internet|Http|WinInet|WSA/i.test(fn))) {
    sentences.push('Imports networking APIs suggesting outbound communications.');
  }
  if (!sentences.length) {
    sentences.push('Static heuristics indicate suspicious capabilities requiring deeper analysis.');
  }
  if (ioc_list.length) {
    sentences.push('Extracted indicators of compromise suitable for defensive hunting.');
  }
  return sentences.join(' ');
}

function mitigationRecommendations(record: ReverseEngineeringRecord): string {
  const advice: string[] = [];
  const { dynamic_behavior, ioc_list } = record;

  if ((dynamic_behavior.registry_modifications || []).length) {
    advice.push('Remove malicious registry entries and audit persistence mechanisms.');
  }
  if ((dynamic_behavior.network_activity || []).length) {
    advice.push('Block outbound connections to identified infrastructure and monitor for recurring beacons.');
  }
  if (ioc_list.length) {
    advice.push('Distribute IOC list to detection teams and perform enterprise-wide sweeps.');
  }
  if (!advice.length) {
    advice.push('Perform sandbox detonation and manual reverse engineering to enrich detections.');
  }
  return advice.join(' ');
}

async function detectFileType(buffer: Buffer, filename: string): Promise<string> {
  try {
    const detected = await fileTypeFromBuffer(buffer);
    if (detected?.mime) return detected.mime;
  } catch {
    // ignore
  }
  const ext = path.extname(filename).toLowerCase();
  if (['.exe', '.dll', '.sys'].includes(ext)) return 'application/x-dosexec';
  if (ext === '.so' || ext === '.elf') return 'application/x-elf';
  if (ext === '.dylib' || ext === '.macho') return 'application/x-mach-binary';
  return 'application/octet-stream';
}

export async function analyzeBinarySample(
  buffer: Buffer,
  filename: string,
  options: { sandboxReport?: SandboxReport } = {},
): Promise<ReverseEngineeringRecord> {
  const sha = sha256(buffer);
  const staticFeatures = await extractPeStatic(buffer);
  const sandboxBehavior = options.sandboxReport ? extractFromSandbox(options.sandboxReport) : undefined;
  const dynamicBehavior = sandboxBehavior ?? deriveDynamicFromHeuristics(staticFeatures.strings || []);
  const iocList = buildIocs(staticFeatures, dynamicBehavior);
  const attackMapping = guessAttackMapping(staticFeatures, dynamicBehavior);

  const record: ReverseEngineeringRecord = {
    sample_id: `${filename.replace(/\s+/g, '_')}_${sha.slice(0, 8)}`,
    file_metadata: {
      sha256: sha,
      filename,
      filesize_bytes: buffer.length,
      file_type: await detectFileType(buffer, filename),
    },
    static_features: staticFeatures,
    dynamic_behavior: dynamicBehavior,
    ioc_list: iocList,
    attack_mapping: attackMapping,
    summary: '',
    mitigation_recommendations: '',
  };

  record.summary = summariseRecord(record);
  record.mitigation_recommendations = mitigationRecommendations(record);

  return sanitizeForJson(record);
}
