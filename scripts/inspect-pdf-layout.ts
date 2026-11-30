import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

async function main() {
  const filePath = process.argv[2];
  if (!filePath) throw new Error("用法：tsx scripts/inspect-pdf-layout.ts <pdf-path> [page-number]");
  const pageNumber = Number(process.argv[3] ?? "1");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(
    path.join(process.cwd(), "node_modules", "pdfjs-dist", "legacy", "build", "pdf.worker.mjs"),
  ).toString();
  const document = await pdfjs.getDocument({ data: new Uint8Array(await readFile(filePath)), useSystemFonts: true }).promise;
  const page = await document.getPage(pageNumber);
  const operators = await page.getOperatorList();
  const ops = (pdfjs as unknown as { OPS: Record<string, number> }).OPS;
  const constructPath = ops.constructPath;
  const names = new Map(Object.entries(ops).map(([name, value]) => [value, name]));
  const paths = operators.fnArray
    .map((fn: number, index: number) => ({ fn, operation: names.get(fn), args: operators.argsArray[index] }))
    .filter((item: { fn: number }) => item.fn === constructPath);
  console.log(JSON.stringify({
    pageNumber,
    operationCount: operators.fnArray.length,
    constructPathCount: paths.length,
    nonEmptyPathArgumentCount: paths.filter((item: { args: unknown[] }) => item.args.some((arg) => Array.isArray(arg) && arg.length > 0)).length,
    firstPaths: paths.slice(0, 5).map((item: { args: unknown[]; operation: string | undefined }) => ({
      operation: item.operation,
      argShapes: item.args.map((argument) => ({
        type: argument?.constructor?.name,
        values: Array.from(argument as ArrayLike<number>).slice(0, 16),
      })),
    })),
    pathBounds: paths.slice(0, 120).map((item: { args: unknown[] }) => Array.from(item.args[2] as ArrayLike<number>)),
    operationsBeforeFirstPath: operators.fnArray.slice(0, operators.fnArray.findIndex((fn: number) => fn === constructPath) + 1).map((fn: number, index: number) => ({
      operation: names.get(fn),
      args: operators.argsArray[index],
    })),
  }, null, 2));
  await (document as { destroy?: () => Promise<void> }).destroy?.();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
