import { parentPort, workerData } from "node:worker_threads";
import { open, writeFile } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import { join } from "node:path";
import { parsePluginOperationRecord } from "@deepseek-ai/dsh-plugin-manager/diagnostic";
async function readOperationHistory(directory, limits, signal) {
  if (![limits.bytes, limits.recordBytes, limits.records].every((value) => Number.isSafeInteger(value) && value > 0)) {
    throw new RangeError("Operation history budgets must be positive safe integers");
  }
  await setImmediate();
  const cancelled = () => signal.aborted;
  const records = [];
  let bytesRead = 0;
  const seenFiles = /* @__PURE__ */ new Set();
  let truncated = false;
  let invalidRecords = 0;
  let unavailableFiles = 0;
  for (const name of ["operations.jsonl", "operations.previous.jsonl"]) {
    if (cancelled()) break;
    let handle;
    try {
      handle = await open(join(directory, name), "r");
      if (cancelled()) break;
      const fileStat = await handle.stat();
      if (cancelled()) break;
      if (!fileStat.isFile()) {
        unavailableFiles += 1;
        continue;
      }
      const identity = `${String(fileStat.dev)}:${String(fileStat.ino)}`;
      if (seenFiles.has(identity)) {
        truncated = true;
        continue;
      }
      if (fileStat.size > 0 && (bytesRead >= limits.bytes || records.length >= limits.records)) {
        truncated = true;
        break;
      }
      const readLength = Math.min(fileStat.size, limits.bytes - bytesRead);
      const readStart = fileStat.size - readLength;
      const buffer = Buffer.alloc(readLength);
      let readOffset = 0;
      while (readOffset < readLength && !cancelled()) {
        const read = await handle.read(buffer, readOffset, Math.min(16 * 1024, readLength - readOffset), readStart + readOffset);
        bytesRead += read.bytesRead;
        if (read.bytesRead === 0) break;
        readOffset += read.bytesRead;
      }
      if (readOffset > 0) seenFiles.add(identity);
      if (cancelled()) break;
      truncated ||= readStart > 0 || readOffset < readLength;
      if (readOffset === 0) continue;
      let lineEnd = buffer.lastIndexOf(10, readOffset - 1);
      if (lineEnd !== readOffset - 1) truncated = true;
      while (lineEnd >= 0 && records.length < limits.records && !cancelled()) {
        await setImmediate();
        if (cancelled()) break;
        const previousLineEnd = lineEnd === 0 ? -1 : buffer.lastIndexOf(10, lineEnd - 1);
        if (previousLineEnd < 0 && readStart > 0) {
          truncated = true;
          break;
        }
        const recordBytes = lineEnd - previousLineEnd - 1;
        if (recordBytes > limits.recordBytes) {
          invalidRecords += 1;
        } else if (recordBytes > 0) {
          try {
            const value = JSON.parse(buffer.subarray(previousLineEnd + 1, lineEnd).toString("utf8"));
            const record = parsePluginOperationRecord(value);
            if (record === void 0) invalidRecords += 1;
            else records.push(record);
          } catch {
            invalidRecords += 1;
          }
        }
        lineEnd = previousLineEnd;
      }
      if (lineEnd >= 0) truncated = true;
    } catch (error) {
      if (errorCode(error) !== "ENOENT") unavailableFiles += 1;
    } finally {
      await handle?.close();
    }
  }
  return { records, bytesRead, filesRead: seenFiles.size, truncated, invalidRecords, unavailableFiles, cancelled: cancelled() };
}
function errorCode(error) {
  if (typeof error !== "object" || error === null || !("code" in error)) return void 0;
  return typeof error.code === "string" ? error.code : void 0;
}
async function appendOperationReport(reportPath, directory, limits, signal, journal) {
  try {
    if (!Number.isSafeInteger(limits.outputBytes) || limits.outputBytes < 1) return false;
    const cancelled = () => signal.aborted;
    const history = await readOperationHistory(directory, limits, signal);
    if (cancelled()) return false;
    const { records, ...facts } = history;
    const renderHeader = (omitted) => "\n--- recent plugin operations (context, not proof of cause) ---\n" + JSON.stringify({ journal, ...facts, outputRecordsOmitted: omitted }).slice(0, -1) + ',"records":[';
    const completionFooter = "]}\n--- operation history collection complete; consult omission counters above ---\n";
    let outputBytes = Buffer.byteLength(renderHeader(records.length) + completionFooter);
    if (outputBytes > limits.outputBytes) return false;
    const encodedRecords = [];
    for (const record of records) {
      await setImmediate();
      if (cancelled()) return false;
      const encodedRecord = JSON.stringify(record);
      const additionalBytes = Buffer.byteLength(encodedRecord) + (encodedRecords.length === 0 ? 0 : 1);
      if (outputBytes + additionalBytes > limits.outputBytes) break;
      encodedRecords.push(encodedRecord);
      outputBytes += additionalBytes;
    }
    const reportSection = renderHeader(records.length - encodedRecords.length) + encodedRecords.join(",") + completionFooter;
    await setImmediate();
    if (cancelled()) return false;
    await writeFile(reportPath, reportSection, { flag: "a", signal });
    return true;
  } catch {
    return false;
  }
}
const cancellation = new AbortController();
const cancel = (message) => {
  if (message === "cancel") cancellation.abort();
};
async function collect() {
  parentPort?.on("message", cancel);
  try {
    const input = readJobInput(workerData);
    const appended = input !== void 0 && await appendOperationReport(input.reportPath, input.directory, input.limits, cancellation.signal, input.journal);
    parentPort?.postMessage(appended);
  } finally {
    parentPort?.off("message", cancel);
    parentPort?.close();
  }
}
void collect();
function readJobInput(value) {
  if (!isRecord(value)) return void 0;
  const reportPath = value.reportPath;
  const directory = value.directory;
  const limits = value.limits;
  const journal = value.journal;
  if (typeof reportPath !== "string" || typeof directory !== "string" || !isLimits(limits) || !isJournal(journal)) return void 0;
  return { reportPath, directory, limits, journal };
}
function isLimits(value) {
  if (!isRecord(value)) return false;
  return positive(value.bytes) && positive(value.recordBytes) && positive(value.records) && positive(value.outputBytes);
}
function isJournal(value) {
  if (value === null) return true;
  if (!isRecord(value)) return false;
  return nonnegative(value.dropped) && nonnegative(value.failed) && nonnegative(value.repairedSegments) && nonnegative(value.queuedBytes) && typeof value.disabled === "boolean";
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function positive(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= Number.MAX_SAFE_INTEGER;
}
function nonnegative(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
