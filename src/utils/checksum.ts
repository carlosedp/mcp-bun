import { createHash } from "crypto";
import * as fs from "fs/promises";
import * as path from "path";

/**
 * Supported hash algorithms
 */
export type HashAlgorithm = "sha256" | "sha512" | "md5" | "sha1";

/**
 * Checksum result with algorithm and hash
 */
export interface ChecksumResult {
  algorithm: HashAlgorithm;
  hash: string;
  file: string;
  size: number;
  timestamp: Date;
}

/**
 * Verification result
 */
export interface VerificationResult {
  valid: boolean;
  expected: string;
  actual: string;
  algorithm: HashAlgorithm;
  file: string;
}

/**
 * Stored checksums for trusted files
 */
export interface ChecksumStore {
  [filePath: string]: {
    hash: string;
    algorithm: HashAlgorithm;
    timestamp: number;
    size: number;
  };
}

// In-memory store for trusted checksums (persists during session)
const trustedChecksums: ChecksumStore = {};

// Path to persistent checksum store
const CHECKSUM_STORE_PATH = path.join(
  process.env.HOME || "/tmp",
  ".mcp-bun-checksums.json"
);

/**
 * Calculate hash of a file
 */
export async function calculateFileHash(
  filePath: string,
  algorithm: HashAlgorithm = "sha256"
): Promise<ChecksumResult> {
  try {
    const absPath = path.resolve(filePath);
    const content = await fs.readFile(absPath);
    const stats = await fs.stat(absPath);

    const hash = createHash(algorithm).update(content).digest("hex");

    return {
      algorithm,
      hash,
      file: absPath,
      size: stats.size,
      timestamp: stats.mtime,
    };
  } catch (error) {
    throw new Error(
      `Failed to calculate hash for ${filePath}: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
}

/**
 * Calculate hash of a string/buffer
 */
export function calculateDataHash(
  data: string | Buffer,
  algorithm: HashAlgorithm = "sha256"
): string {
  return createHash(algorithm).update(data).digest("hex");
}

/**
 * Calculate hash of multiple files (combined)
 */
export async function calculateCombinedHash(
  filePaths: string[],
  algorithm: HashAlgorithm = "sha256"
): Promise<string> {
  const hashes: string[] = [];

  for (const filePath of filePaths) {
    const result = await calculateFileHash(filePath, algorithm);
    hashes.push(result.hash);
  }

  // Sort for consistent ordering
  hashes.sort();

  // Hash the combined hashes
  return calculateDataHash(hashes.join("|"), algorithm);
}

/**
 * Verify file against expected hash
 */
export async function verifyFileHash(
  filePath: string,
  expectedHash: string,
  algorithm: HashAlgorithm = "sha256"
): Promise<VerificationResult> {
  const result = await calculateFileHash(filePath, algorithm);

  return {
    valid: result.hash === expectedHash,
    expected: expectedHash,
    actual: result.hash,
    algorithm,
    file: filePath,
  };
}

/**
 * Add file to trusted checksums store
 */
export async function trustFile(
  filePath: string,
  algorithm: HashAlgorithm = "sha256"
): Promise<ChecksumResult> {
  const result = await calculateFileHash(filePath, algorithm);

  trustedChecksums[result.file] = {
    hash: result.hash,
    algorithm,
    timestamp: Date.now(),
    size: result.size,
  };

  // Persist to disk
  await saveChecksumStore();

  return result;
}

/**
 * Check if file matches trusted checksum
 */
export async function checkTrusted(
  filePath: string
): Promise<{ trusted: boolean; result?: VerificationResult; stored?: ChecksumStore[string] }> {
  const absPath = path.resolve(filePath);

  if (!trustedChecksums[absPath]) {
    return { trusted: false };
  }

  const stored = trustedChecksums[absPath];
  const result = await verifyFileHash(absPath, stored.hash, stored.algorithm);

  return {
    trusted: result.valid,
    result,
    stored,
  };
}

/**
 * Remove file from trusted store
 */
export function untrustFile(filePath: string): boolean {
  const absPath = path.resolve(filePath);

  if (trustedChecksums[absPath]) {
    delete trustedChecksums[absPath];
    return true;
  }

  return false;
}

/**
 * Get all trusted checksums
 */
export function getTrustedChecksums(): ChecksumStore {
  return { ...trustedChecksums };
}

/**
 * Clear all trusted checksums
 */
export function clearTrustedChecksums(): void {
  Object.keys(trustedChecksums).forEach((key) => {
    delete trustedChecksums[key];
  });
}

/**
 * Save checksum store to disk
 */
export async function saveChecksumStore(): Promise<void> {
  try {
    await fs.writeFile(
      CHECKSUM_STORE_PATH,
      JSON.stringify(trustedChecksums, null, 2),
      "utf-8"
    );
  } catch (error) {
    console.error("Failed to save checksum store:", error);
  }
}

/**
 * Load checksum store from disk
 */
export async function loadChecksumStore(): Promise<ChecksumStore> {
  try {
    const content = await fs.readFile(CHECKSUM_STORE_PATH, "utf-8");
    const store = JSON.parse(content) as ChecksumStore;

    // Merge into memory
    Object.assign(trustedChecksums, store);

    return trustedChecksums;
  } catch (error) {
    // File doesn't exist or is invalid, return empty store
    return {};
  }
}

/**
 * Verify package.json integrity by checking dependencies
 */
export async function verifyPackageIntegrity(
  packageDir: string
): Promise<{
  valid: boolean;
  packageJson: ChecksumResult | null;
  lockfile: ChecksumResult | null;
  errors: string[];
}> {
  const errors: string[] = [];
  let packageJsonResult: ChecksumResult | null = null;
  let lockfileResult: ChecksumResult | null = null;

  try {
    // Check package.json
    const packageJsonPath = path.join(packageDir, "package.json");
    packageJsonResult = await calculateFileHash(packageJsonPath);

    // Check lockfile (bun.lock or package-lock.json)
    const bunLockPath = path.join(packageDir, "bun.lock");
    const npmLockPath = path.join(packageDir, "package-lock.json");

    try {
      lockfileResult = await calculateFileHash(bunLockPath);
    } catch {
      try {
        lockfileResult = await calculateFileHash(npmLockPath);
      } catch {
        errors.push("No lockfile found (bun.lock or package-lock.json)");
      }
    }
  } catch (error) {
    errors.push(
      `Failed to verify package integrity: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }

  return {
    valid: errors.length === 0,
    packageJson: packageJsonResult,
    lockfile: lockfileResult,
    errors,
  };
}

/**
 * Compare two checksums for equality
 */
export function compareHashes(
  hash1: string,
  hash2: string,
  ignoreCase = true
): boolean {
  if (ignoreCase) {
    return hash1.toLowerCase() === hash2.toLowerCase();
  }
  return hash1 === hash2;
}

/**
 * Generate short hash for display (first 8 chars)
 */
export function shortHash(hash: string): string {
  return hash.substring(0, 8);
}

/**
 * Format checksum result for display
 */
export function formatChecksumResult(result: ChecksumResult): string {
  return `${result.algorithm}:${result.hash} (${result.size} bytes, modified: ${result.timestamp.toISOString()})`;
}

// Load checksum store on module init
loadChecksumStore().catch(() => {
  // Ignore errors on init
});
