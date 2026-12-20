"use client";
import { useState } from "react";
import { creditScenario } from "@/lib/planning";
import { Field, Metrics, fmt } from "./instruments";
export function Credits({ gross }: { gross: number }) {
  const [fees, set] = useState(0),
    [lift, apply] = useState(false),
    [family, edit] = useState(0),
    [paid, withhold] = useState(0),
    [confirm, verify] = useState(false),
    [payroll, enter] = useState(false);
  const x = creditScenario(gross, fees, lift, family, paid);
  return (
    <details className="mx-panel">
      <summary>Ontario credits &amp; tax withheld · Offer A</summary>
      <p>
        2026 illustration · {fmt(gross)} in full-year Ontario employment income.
        This model assumes one job, basic credits and no other income or
        deductions. Excludes bonuses, tuition transfers, the Canada training
        credit, credit top-ups and other individual adjustments. Leave
        unsupported amounts out of the plan.
      </p>
      <label>
        <input
          type="checkbox"
          checked={confirm}
          onChange={(e) => verify(e.target.checked)}
        />{" "}
        This employment profile matches my scenario
      </label>
      {confirm && (
        <>
          <div className="mx-fields">
            <Field
              label="Eligible federal tuition amount · Schedule 11"
              value={fees}
              set={set}
              max={500000}
            />
          </div>
          <p>
            Enter eligible tuition dollars available to claim, including
            confirmed carryforwards. The estimate uses 14% up to federal tax
            otherwise payable.
          </p>
          <label>
            <input
              type="checkbox"
              checked={lift}
              onChange={(e) => apply(e.target.checked)}
            />{" "}
            I meet Ontario LIFT eligibility requirements
          </label>
          {lift && (
            <>
              <div className="mx-fields">
                <Field
                  label="Other adjusted family net income"
                  value={family}
                  set={edit}
                  max={10000000}
                />
              </div>
              <p>
                Individual adjusted income estimated at {fmt(x.individual)}.
                Enter family income excluding this employee. LIFT cannot offset
                the health premium.
              </p>
            </>
          )}
          <Metrics
            rows={[
              ["Federal tuition reduction", fmt(x.tuitionSaving)],
              ["Ontario LIFT reduction", fmt(x.lowIncome)],
              ["Income tax for year", fmt(x.incomeTax)],
              ["Net after CPP and EI", fmt(x.net)],
            ]}
          />
          <label>
            <input
              type="checkbox"
              checked={payroll}
              onChange={(e) => enter(e.target.checked)}
            />{" "}
            Compare with full-year payroll withholding
          </label>
          {payroll && (
            <>
              <div className="mx-fields">
                <Field
                  label="Annual income tax withheld · exclude CPP and EI"
                  value={paid}
                  set={withhold}
                  max={10000000}
                />
              </div>
              <p>
                {x.balance >= 0
                  ? "Withholding above estimated income tax"
                  : "Estimated income tax still owing"}{" "}
                · <strong>{fmt(Math.abs(x.balance))}</strong>. Use a full year
                of actual or projected deductions for the same earnings.
              </p>
            </>
          )}
          <p>
            Planning estimate only. This leaves recurring take-home pay
            unchanged. Confirm actual credits and withholding separately.
          </p>
        </>
      )}
      <p>
        <a
          href="https://www.ontario.ca/page/low-income-workers-tax-credit"
          target="_blank"
          rel="noreferrer"
        >
          Ontario eligibility
        </a>{" "}
        ·{" "}
        <a
          href="https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/about-your-tax-return/tax-return/completing-a-tax-return/deductions-credits-expenses/line-32300-your-tuition-education-textbook-amounts/completing-schedule-11.html"
          target="_blank"
          rel="noreferrer"
        >
          CRA Schedule 11
        </a>
      </p>
    </details>
  );
}
