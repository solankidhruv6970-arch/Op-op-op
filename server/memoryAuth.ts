import fs from "fs";
import path from "path";
import crypto from "crypto";
import type { Request, Response, NextFunction } from "express";
import type { MemoryAuthStatus } from "../src/services/memoryTypes";

interface ClaimedAuthRecord {
  username: string;
  salt: string;
  passwordHash: string;
  claimedAt: number;
}

const DEFAULT_AUTH_FILE = path.resolve(process.cwd(), ".memory-auth.json");

function timingSafeTextEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a, "utf-8").digest();
  const hashB = crypto.createHash("sha256").update(b, "utf-8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function hashPassword(password: string, saltHex: string): string {
  return crypto.scryptSync(password, saltHex, 64).toString("hex");
}

function parseBasicHeader(authHeader?: string): { username: string; password: string } | null {
  if (!authHeader || typeof authHeader !== "string") return null;
  const match = authHeader.match(/^Basic\s+(.+)$/i);
  if (!match) return null;
  try {
    const decoded = Buffer.from(match[1].trim(), "base64").toString("utf-8");
    const colonIdx = decoded.indexOf(":");
    if (colonIdx === -1) return null;
    return {
      username: decoded.slice(0, colonIdx),
      password: decoded.slice(colonIdx + 1),
    };
  } catch {
    return null;
  }
}

export class MemoryAuthManager {
  private authFilePath: string;

  constructor(authFilePath: string = DEFAULT_AUTH_FILE) {
    this.authFilePath = authFilePath;
  }

  private getEnvCredentials(): { username: string; password: string } | null {
    const username = (process.env.MEMORY_BASIC_AUTH_USER || "").trim();
    const password = (process.env.MEMORY_BASIC_AUTH_PASS || "").trim();
    if (username && password) {
      return { username, password };
    }
    return null;
  }

  private readClaimedRecord(): ClaimedAuthRecord | null {
    if (!fs.existsSync(this.authFilePath)) return null;
    try {
      const raw = fs.readFileSync(this.authFilePath, "utf-8");
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed.username === "string" &&
        typeof parsed.salt === "string" &&
        typeof parsed.passwordHash === "string"
      ) {
        return parsed as ClaimedAuthRecord;
      }
      return null;
    } catch {
      return null;
    }
  }

  public getStatus(): MemoryAuthStatus {
    if (this.getEnvCredentials()) {
      return { configured: true, mode: "env" };
    }
    if (this.readClaimedRecord()) {
      return { configured: true, mode: "claimed" };
    }
    return { configured: false, mode: "unclaimed" };
  }

  public claimCredentials(usernameRaw: string, passwordRaw: string): { ok: boolean; error?: string } {
    const status = this.getStatus();
    if (status.mode !== "unclaimed") {
      return { ok: false, error: "Memory Basic Auth credentials are already configured." };
    }

    const username = (usernameRaw || "").trim();
    const password = (passwordRaw || "").trim();

    if (!username || username.length > 64) {
      return { ok: false, error: "Username must be between 1 and 64 characters." };
    }
    if (!password || password.length < 4 || password.length > 128) {
      return { ok: false, error: "Password must be between 4 and 128 characters." };
    }

    const salt = crypto.randomBytes(16).toString("hex");
    const passwordHash = hashPassword(password, salt);
    const record: ClaimedAuthRecord = {
      username,
      salt,
      passwordHash,
      claimedAt: Date.now(),
    };

    const tmpPath = `${this.authFilePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2), "utf-8");
    fs.renameSync(tmpPath, this.authFilePath);
    return { ok: true };
  }

  public verifyBasicHeader(authHeader?: string): { valid: boolean; username?: string; status: MemoryAuthStatus } {
    const status = this.getStatus();
    const creds = parseBasicHeader(authHeader);
    if (!creds) {
      return { valid: false, status };
    }

    const envCreds = this.getEnvCredentials();
    if (envCreds) {
      const userMatch = timingSafeTextEqual(creds.username, envCreds.username);
      const passMatch = timingSafeTextEqual(creds.password, envCreds.password);
      return { valid: userMatch && passMatch, username: creds.username, status };
    }

    const claimed = this.readClaimedRecord();
    if (claimed) {
      const userMatch = timingSafeTextEqual(creds.username, claimed.username);
      const candidateHash = hashPassword(creds.password, claimed.salt);
      const passMatch = timingSafeTextEqual(candidateHash, claimed.passwordHash);
      return { valid: userMatch && passMatch, username: creds.username, status };
    }

    return { valid: false, status };
  }

  public createMiddleware() {
    return (req: Request, res: Response, next: NextFunction) => {
      if (req.method === "OPTIONS") {
        next();
        return;
      }

      const result = this.verifyBasicHeader(req.headers.authorization);
      if (!result.valid) {
        // Avoid triggering a native browser modal popup when requested from SPA fetch
        if (req.headers["x-requested-with"] !== "ZoyaApp" && req.headers["x-requested-with"] !== "SuhaniApp") {
          res.setHeader("WWW-Authenticate", 'Basic realm="Suhani Memory API"');
        }
        res.status(401).json({
          error:
            result.status.mode === "unclaimed"
              ? "Memory authentication is not set up yet. Open Settings > Memory to create credentials."
              : "Invalid or missing Basic Auth credentials.",
          authMode: result.status.mode,
        });
        return;
      }

      next();
    };
  }
}

export const defaultMemoryAuth = new MemoryAuthManager();
