import type { Operation } from "../salesforce/ingest";

export const OPERATIONS: Record<Operation, { label: string; done: string; noun: string }> = {
  insert: { label: "Insert", done: "inserted", noun: "row" },
  update: { label: "Update", done: "updated", noun: "row" },
  upsert: { label: "Upsert", done: "upserted", noun: "row" },
  delete: { label: "Delete", done: "deleted", noun: "record" },
  hardDelete: { label: "Hard delete", done: "deleted", noun: "record" },
};

export const isDeletion = (operation: Operation) =>
  operation === "delete" || operation === "hardDelete";

export const plural = (count: number, noun: string) =>
  `${count.toLocaleString()} ${noun}${count === 1 ? "" : "s"}`;
