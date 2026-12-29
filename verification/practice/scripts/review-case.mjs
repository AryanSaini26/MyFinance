// Print one portable case or a suite. Pass a local case file to check an
// adapter's sanitized, fictional test history against its closing snapshot.
import { readFileSync, statSync } from "node:fs";
import { groups, fixture } from "../public/myfinance/review-cases.mjs";
import { importPurchases, orderReview, portfolioReview } from "../public/myfinance/review-engine.mjs";

const cases = Object.values(groups).flat();
const emit = value => console.log(JSON.stringify(value, null, 2));
const [id,path] = process.argv.slice(2);
if (id === "--check") {
  try {
    if (statSync(path).size > 100000) throw Error();
    const item = JSON.parse(readFileSync(path, "utf8"));
    if (item?.schema !== "myfinance.review.v1" || item.fictional !== true) throw Error();
    const check = new Map([["bank",importPurchases],["fills",orderReview],["portfolio",portfolioReview]]).get(item.kind);
    if (!check || !item.expected || item.events.length > 100) throw Error();
    const { status, actual, log } = check(item);
    if (!["checked","review","mismatch"].includes(item.expectedReview)) throw Error();
    const asExpected = status === item.expectedReview;
    emit({ status, asExpected, actual, actions:log.map(x=>x.action) });
    if (!asExpected) process.exitCode=1;
  } catch {
    console.error("Choose a fictional myfinance.review.v1 JSON case with at most 100 events and 100 KB.");
    process.exitCode=2;
  }
} else if (id === "--all") {
  emit(cases.map(fixture));
} else if (cases.some(c=>c.id===id)) {
  emit(fixture(cases.find(c=>c.id===id)));
} else {
  console.error("Choose --all, --check <case.json> or one case from "+cases.map(c=>c.id).join(", "));
  process.exitCode=2;
}
