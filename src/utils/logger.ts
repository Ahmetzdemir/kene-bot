/** Zaman damgalı, seviyeli basit logger. */
type Level = 'INFO' | 'WARN' | 'ERROR' | 'DEBUG';

function stamp(level: Level, scope: string, message: string): string {
  return `[${new Date().toISOString()}] [${level}] [${scope}] ${message}`;
}

export function createLogger(scope: string) {
  return {
    info: (msg: string) => console.log(stamp('INFO', scope, msg)),
    warn: (msg: string, err?: unknown) => console.warn(stamp('WARN', scope, msg), err ?? ''),
    error: (msg: string, err?: unknown) => console.error(stamp('ERROR', scope, msg), err ?? ''),
    debug: (msg: string) => {
      if (process.env.DEBUG === 'true') console.debug(stamp('DEBUG', scope, msg));
    },
  };
}

export type Logger = ReturnType<typeof createLogger>;
