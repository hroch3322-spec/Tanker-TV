export function freePort(): Promise<number>;
export function startTestServer(options?: {
  cwd?: string;
  env?: Record<string, string | undefined>;
  waitMs?: number;
}): Promise<{ port: number; child: { kill: (signal?: string) => void; exitCode: number | null; once: (event: string, fn: (...args: unknown[]) => void) => void } }>;
