import { describe, expect, it, vi } from "vitest";
import { runJob } from "../src/load/run";
import type { IngestApi, Job } from "../src/salesforce/ingest";

const job = (state: Job["state"]): Job => ({ id: "750", state });

const fakeApi = (...states: Job["state"][]) => ({
  createJob: vi.fn(async () => job("Open")),
  uploadData: vi.fn(async () => {}),
  completeUpload: vi.fn(async () => job("UploadComplete")),
  abortJob: vi.fn(async () => job("Aborted")),
  getJob: vi.fn(async () => job(states.shift()!)),
  getResults: vi.fn(async () => ""),
});

const run = (api: IngestApi) => runJob(api, "Account", "insert", "Name\nA\n", { pollMs: 0 });

describe("runJob", () => {
  it("polls until the job is finished", async () => {
    const api = fakeApi("UploadComplete", "InProgress", "JobComplete");
    await expect(run(api)).resolves.toMatchObject({ state: "JobComplete" });
    expect(api.getJob).toHaveBeenCalledTimes(3);
  });

  it("aborts a job whose upload failed, without uploading again", async () => {
    const api = fakeApi("Open");
    api.uploadData.mockRejectedValue(new Error("network"));
    await expect(run(api)).rejects.toThrow("network");
    expect(api.uploadData).toHaveBeenCalledTimes(1);
    expect(api.abortJob).toHaveBeenCalledWith("750");
  });

  it("leaves a job alone if Salesforce already accepted it", async () => {
    const api = fakeApi("InProgress");
    api.completeUpload.mockRejectedValue(new Error("network"));
    await expect(run(api)).rejects.toThrow("network");
    expect(api.abortJob).not.toHaveBeenCalled();
  });
});
