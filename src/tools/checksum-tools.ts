import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as path from "path";
import * as fs from "fs/promises";
import {
  calculateFileHash,
  calculateDataHash,
  calculateCombinedHash,
  verifyFileHash,
  trustFile,
  checkTrusted,
  untrustFile,
  getTrustedChecksums,
  clearTrustedChecksums,
  verifyPackageIntegrity,
  formatChecksumResult,
  shortHash,
  HashAlgorithm,
} from "../utils/checksum.js";
import { askPermission } from "../utils/helpers.js";

export function registerChecksumTools(server: McpServer): void {
  // Tool to calculate file hash
  server.tool(
    "calculate-checksum",
    "Calculate checksum/hash of a file",
    {
      filePath: z.string().describe("Path to the file to hash"),
      algorithm: z
        .enum(["sha256", "sha512", "md5", "sha1"])
        .optional()
        .default("sha256")
        .describe("Hash algorithm to use"),
    },
    async ({ filePath, algorithm = "sha256" }) => {
      try {
        const absPath = path.resolve(filePath);

        // Check if file exists
        try {
          await fs.access(absPath);
        } catch {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: `Error: File not found at ${absPath}`,
              },
            ],
          };
        }

        const result = await calculateFileHash(absPath, algorithm as HashAlgorithm);

        return {
          content: [
            {
              type: "text" as const,
              text: `Checksum calculated:\n\nFile: ${result.file}\nAlgorithm: ${result.algorithm}\nHash: ${result.hash}\nShort: ${shortHash(result.hash)}\nSize: ${result.size} bytes\nModified: ${result.timestamp.toISOString()}`,
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `Error calculating checksum: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
        };
      }
    }
  );

  // Tool to calculate hash of string/buffer
  server.tool(
    "calculate-data-checksum",
    "Calculate checksum of a string or data",
    {
      data: z.string().describe("Data to hash"),
      algorithm: z
        .enum(["sha256", "sha512", "md5", "sha1"])
        .optional()
        .default("sha256")
        .describe("Hash algorithm to use"),
    },
    async ({ data, algorithm = "sha256" }) => {
      try {
        const hash = calculateDataHash(data, algorithm as HashAlgorithm);

        return {
          content: [
            {
              type: "text" as const,
              text: `Data checksum:\n\nAlgorithm: ${algorithm}\nHash: ${hash}\nShort: ${shortHash(hash)}`,
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `Error calculating data checksum: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
        };
      }
    }
  );

  // Tool to verify file against expected hash
  server.tool(
    "verify-checksum",
    "Verify a file against an expected checksum",
    {
      filePath: z.string().describe("Path to the file to verify"),
      expectedHash: z.string().describe("Expected hash value"),
      algorithm: z
        .enum(["sha256", "sha512", "md5", "sha1"])
        .optional()
        .default("sha256")
        .describe("Hash algorithm used for the expected hash"),
    },
    async ({ filePath, expectedHash, algorithm = "sha256" }) => {
      try {
        const absPath = path.resolve(filePath);

        // Check if file exists
        try {
          await fs.access(absPath);
        } catch {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: `Error: File not found at ${absPath}`,
              },
            ],
          };
        }

        const result = await verifyFileHash(
          absPath,
          expectedHash,
          algorithm as HashAlgorithm
        );

        const status = result.valid ? "VALID" : "INVALID";

        return {
          content: [
            {
              type: "text" as const,
              text: `Checksum verification: ${status}\n\nFile: ${result.file}\nAlgorithm: ${result.algorithm}\nExpected: ${result.expected}\nActual: ${result.actual}\n\n${
                result.valid
                  ? "File integrity verified successfully."
                  : "WARNING: Hash mismatch! File may have been modified."
              }`,
            },
          ],
          isError: !result.valid,
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `Error verifying checksum: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
        };
      }
    }
  );

  // Tool to trust a file (add to trusted checksums)
  server.tool(
    "trust-file-checksum",
    "Add a file to the trusted checksums store",
    {
      filePath: z.string().describe("Path to the file to trust"),
      algorithm: z
        .enum(["sha256", "sha512", "md5", "sha1"])
        .optional()
        .default("sha256")
        .describe("Hash algorithm to use"),
    },
    async ({ filePath, algorithm = "sha256" }) => {
      try {
        const absPath = path.resolve(filePath);

        // Check if file exists
        try {
          await fs.access(absPath);
        } catch {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: `Error: File not found at ${absPath}`,
              },
            ],
          };
        }

        // Ask for permission
        const permitted = await askPermission(
          `Trust file checksum: ${absPath}`
        );

        if (!permitted) {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: "Permission denied by user",
              },
            ],
          };
        }

        const result = await trustFile(absPath, algorithm as HashAlgorithm);

        return {
          content: [
            {
              type: "text" as const,
              text: `File added to trusted checksums:\n\nFile: ${result.file}\nAlgorithm: ${result.algorithm}\nHash: ${result.hash}\nShort: ${shortHash(result.hash)}\nSize: ${result.size} bytes\n\nThis file will be verified against this hash before execution.`,
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `Error trusting file: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
        };
      }
    }
  );

  // Tool to check if file is trusted and matches
  server.tool(
    "check-trusted-file",
    "Check if a file matches its trusted checksum",
    {
      filePath: z.string().describe("Path to the file to check"),
    },
    async ({ filePath }) => {
      try {
        const absPath = path.resolve(filePath);

        // Check if file exists
        try {
          await fs.access(absPath);
        } catch {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: `Error: File not found at ${absPath}`,
              },
            ],
          };
        }

        const { trusted, result, stored } = await checkTrusted(absPath);

        if (!stored) {
          return {
            content: [
              {
                type: "text" as const,
                text: `File not in trusted store: ${absPath}\n\nUse the trust-file-checksum tool to add it.`,
              },
            ],
          };
        }

        return {
          content: [
            {
              type: "text" as const,
              text: `Trusted file check: ${trusted ? "MATCH" : "MISMATCH"}\n\nFile: ${absPath}\nAlgorithm: ${stored.algorithm}\nTrusted hash: ${stored.hash}\n${result ? `Current hash: ${result.actual}` : ""}\nTrusted since: ${new Date(stored.timestamp).toISOString()}\n\n${
                trusted
                  ? "File integrity verified - matches trusted checksum."
                  : "WARNING: File has been modified since it was trusted!"
              }`,
            },
          ],
          isError: !trusted,
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `Error checking trusted file: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
        };
      }
    }
  );

  // Tool to remove file from trusted store
  server.tool(
    "untrust-file-checksum",
    "Remove a file from the trusted checksums store",
    {
      filePath: z.string().describe("Path to the file to untrust"),
    },
    async ({ filePath }) => {
      try {
        const absPath = path.resolve(filePath);

        // Ask for permission
        const permitted = await askPermission(
          `Remove trusted checksum for: ${absPath}`
        );

        if (!permitted) {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: "Permission denied by user",
              },
            ],
          };
        }

        const removed = untrustFile(absPath);

        return {
          content: [
            {
              type: "text" as const,
              text: removed
                ? `File removed from trusted store: ${absPath}`
                : `File was not in trusted store: ${absPath}`,
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `Error untrusting file: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
        };
      }
    }
  );

  // Tool to list all trusted checksums
  server.tool(
    "list-trusted-checksums",
    "List all files in the trusted checksums store",
    {},
    async () => {
      try {
        const trusted = getTrustedChecksums();
        const entries = Object.entries(trusted);

        if (entries.length === 0) {
          return {
            content: [
              {
                type: "text" as const,
                text: "No trusted checksums stored.\n\nUse the trust-file-checksum tool to add files.",
              },
            ],
          };
        }

        let output = `Trusted checksums (${entries.length} files):\n\n`;

        for (const [filePath, data] of entries) {
          output += `File: ${filePath}\n`;
          output += `  Algorithm: ${data.algorithm}\n`;
          output += `  Hash: ${data.hash} (${shortHash(data.hash)})\n`;
          output += `  Size: ${data.size} bytes\n`;
          output += `  Trusted since: ${new Date(data.timestamp).toISOString()}\n\n`;
        }

        return {
          content: [
            {
              type: "text" as const,
              text: output,
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `Error listing trusted checksums: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
        };
      }
    }
  );

  // Tool to clear all trusted checksums
  server.tool(
    "clear-trusted-checksums",
    "Clear all files from the trusted checksums store",
    {},
    async () => {
      try {
        // Ask for permission
        const permitted = await askPermission(
          "Clear all trusted checksums from store"
        );

        if (!permitted) {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: "Permission denied by user",
              },
            ],
          };
        }

        clearTrustedChecksums();

        return {
          content: [
            {
              type: "text" as const,
              text: "All trusted checksums have been cleared.",
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `Error clearing trusted checksums: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
        };
      }
    }
  );

  // Tool to verify package integrity
  server.tool(
    "verify-package-integrity",
    "Verify package.json and lockfile integrity for a project",
    {
      packageDir: z.string().describe("Directory containing package.json"),
    },
    async ({ packageDir }) => {
      try {
        const absPath = path.resolve(packageDir);

        const result = await verifyPackageIntegrity(absPath);

        let output = `Package integrity check: ${result.valid ? "PASS" : "FAIL"}\n\n`;
        output += `Directory: ${absPath}\n\n`;

        if (result.packageJson) {
          output += `package.json:\n`;
          output += `  Hash: ${result.packageJson.hash} (${shortHash(result.packageJson.hash)})\n`;
          output += `  Size: ${result.packageJson.size} bytes\n`;
          output += `  Modified: ${result.packageJson.timestamp.toISOString()}\n\n`;
        }

        if (result.lockfile) {
          output += `Lockfile:\n`;
          output += `  Hash: ${result.lockfile.hash} (${shortHash(result.lockfile.hash)})\n`;
          output += `  Size: ${result.lockfile.size} bytes\n`;
          output += `  Modified: ${result.lockfile.timestamp.toISOString()}\n\n`;
        }

        if (result.errors.length > 0) {
          output += `Errors:\n`;
          for (const error of result.errors) {
            output += `  - ${error}\n`;
          }
        }

        return {
          content: [
            {
              type: "text" as const,
              text: output,
            },
          ],
          isError: !result.valid,
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `Error verifying package integrity: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
        };
      }
    }
  );

  // Tool to calculate combined hash of multiple files
  server.tool(
    "calculate-combined-checksum",
    "Calculate a combined checksum for multiple files",
    {
      filePaths: z.array(z.string()).describe("Array of file paths to hash"),
      algorithm: z
        .enum(["sha256", "sha512", "md5", "sha1"])
        .optional()
        .default("sha256")
        .describe("Hash algorithm to use"),
    },
    async ({ filePaths, algorithm = "sha256" }) => {
      try {
        // Verify all files exist
        for (const filePath of filePaths) {
          try {
            await fs.access(path.resolve(filePath));
          } catch {
            return {
              isError: true,
              content: [
                {
                  type: "text" as const,
                  text: `Error: File not found: ${path.resolve(filePath)}`,
                },
              ],
            };
          }
        }

        const combinedHash = await calculateCombinedHash(
          filePaths,
          algorithm as HashAlgorithm
        );

        // Also get individual hashes
        const individualHashes = await Promise.all(
          filePaths.map(async (filePath) => {
            const result = await calculateFileHash(filePath, algorithm as HashAlgorithm);
            return `  ${path.basename(filePath)}: ${shortHash(result.hash)}`;
          })
        );

        return {
          content: [
            {
              type: "text" as const,
              text: `Combined checksum:\n\nAlgorithm: ${algorithm}\nCombined hash: ${combinedHash}\nShort: ${shortHash(combinedHash)}\nFiles: ${filePaths.length}\n\nIndividual hashes:\n${individualHashes.join("\n")}`,
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `Error calculating combined checksum: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
        };
      }
    }
  );
}
