// Minimal Node shims for the Playwright-free unit tests in this folder.
// (The project tsconfig intentionally omits @types/node for app code.)
declare module 'node:fs' {
  export function readFileSync(path: string | URL, encoding: 'utf8'): string;
  export function existsSync(path: string | URL): boolean;
  export interface Dirent {
    name: string;
    isDirectory(): boolean;
  }
  export function readdirSync(path: string | URL, options: { withFileTypes: true }): Dirent[];
  export function readdirSync(path: string | URL): string[];
}
declare module 'node:path' {
  const path: {
    join(...parts: string[]): string;
    resolve(...parts: string[]): string;
    dirname(...parts: string[]): string;
    relative(from: string, to: string): string;
  };
  export default path;
}
declare module 'node:url' {
  export function fileURLToPath(url: string | URL): string;
}
declare const process: { cwd(): string };
