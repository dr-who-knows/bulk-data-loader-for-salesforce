import { describe, expect, it, vi } from "vitest";
import type { Upload } from "../src/load/chunks";
import { runLoad, unsentNotice } from "../src/load/run";
import type { Job } from "../src/salesforce/ingest";

const job = (state: Job["state"], id = "750"): Job => ({ id, state });

/** `states` are what successive getJob calls report. */
function fakeApi(...states: Job["state"][]) {
  let created = 0;
  return {
    listJobs: vi.fn(async () => []),
    createJob: vi.fn(async () => job("Open", `750-${++created}`)),
    uploadData: vi.fn(async (_id: string, _csv: Blob) => {}),
    completeUpload: vi.fn(async (id: string) => job("UploadComplete", id)),
    abortJob: vi.fn(async (id: string) => job("Aborted", id)),
    getJob: vi.fn(async (id: string) => job(states.shift() ?? "JobComplete", id)),
    getResults: vi.fn(async () => new Response()),
  };
}

async function* uploads(count: number): AsyncGenerator<Upload> {
  for (let i = 0; i < count; i++) {
    yield { csv: new Blob([`Name\n${i}\n`]), firstRow: i * 10 + 1, lastRow: i * 10 + 10 };
  }
}

const spec = { object: "Account", operation: "insert" } as const;
const run = (api: ReturnType<typeof fakeApi>, count = 3) =>
  runLoad(api, spec, uploads(count), { pollMs: 0 });

describe("runLoad", () => {
  it("runs one job per upload, polling until each is finished", async () => {
    const api = fakeApi("UploadComplete", "InProgress", "JobComplete");
    const result = await run(api);
    expect(result.error).toBeUndefined();
    expect(result.jobs.map((j) => [j.job.id, j.job.state, j.submitted])).toEqual([
      ["750-1", "JobComplete", true],
      ["750-2", "JobComplete", true],
      ["750-3", "JobComplete", true],
    ]);
    expect(unsentNotice(result, 30)).toEqual([]);
  });

  it("stops at a failed job", async () => {
    const api = fakeApi("JobComplete", "Failed");
    const result = await run(api);
    expect(result.error).toContain("750-2 ended as Failed");
    expect(api.createJob).toHaveBeenCalledTimes(2);
    expect(unsentNotice(result, 30)).toEqual(["Rows 21-30 were not sent."]);
  });

  it("aborts a job whose upload failed, without uploading again", async () => {
    const api = fakeApi("Open");
    api.uploadData.mockRejectedValue(new Error("network"));
    const result = await run(api);
    expect(result.error).toBe("network");
    expect(api.uploadData).toHaveBeenCalledTimes(1);
    expect(api.abortJob).toHaveBeenCalledWith("750-1");
    expect(unsentNotice(result, 30)).toEqual(["Rows 1-30 were not sent."]);
  });

  it("leaves a job alone if Salesforce already accepted it", async () => {
    const api = fakeApi("InProgress");
    api.completeUpload.mockRejectedValue(new Error("network"));
    const result = await run(api);
    expect(api.abortJob).not.toHaveBeenCalled();
    expect(unsentNotice(result, 30)).toEqual([
      expect.stringContaining("still running"),
      "Rows 11-30 were not sent.",
    ]);
  });

  it("says so when it cannot tell whether a job was submitted", async () => {
    const api = fakeApi();
    api.uploadData.mockRejectedValue(new Error("network"));
    api.getJob.mockRejectedValue(new Error("network"));
    expect(unsentNotice(await run(api), 30)).toEqual([
      expect.stringContaining("Rows 1-10: could not confirm"),
      "Rows 11-30 were not sent.",
    ]);
  });

  it("reports a file that cannot be read before any job exists", async () => {
    const broken = (async function* (): AsyncGenerator<Upload> {
      throw new Error("file changed");
    })();
    const result = await runLoad(fakeApi(), spec, broken, { pollMs: 0 });
    expect(result).toEqual({ jobs: [], error: "file changed" });
  });
});
