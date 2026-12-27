import { otherSideName } from "./callScripts";
import { isSample } from "./samples";

interface CompanyTask {
  vendorName: string | null;
  originalInputText: string;
}

/** The whole name counts, because "Dr. Kulkarni" and "Dr. Mehta" are two people. Capitals and full stops don't. */
export function companyKey(vendorName: string | null): string {
  return (otherSideName(vendorName) ?? "").normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)?.join(" ") ?? "";
}

export function sameCompany(a: string | null, b: string | null): boolean {
  const company = companyKey(a);
  return company !== "" && company === companyKey(b);
}

/** Every task with this task's company, itself included. A sample never counts as one of the person's own. */
export function tasksWithSameCompany<T extends CompanyTask>(task: CompanyTask, all: readonly T[]): T[] {
  return all.filter((other) => sameCompany(task.vendorName, other.vendorName) && isSample(task) === isSample(other));
}
