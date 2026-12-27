package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"time"
)

// The private web client uses JSON numbers. Never round a balance to fit.
const maxStatementCents int64 = 1<<53 - 1

var (
	errCurrency       = errors.New("currency mismatch")
	errStatementRange = errors.New("amount outside supported range")
)

type statementRequest struct {
	User            string `json:"user_id"`
	Account         string `json:"account_id"`
	From            string `json:"from"`
	To              string `json:"to"`
	Currency        string `json:"currency"`
	Opening         *int64 `json:"opening"`
	Closing         *int64 `json:"closing"`
	ComparePostings bool   `json:"compare_postings,omitempty"`
}

func safeCents(n int64) bool { return n >= -maxStatementCents && n <= maxStatementCents }

func (s statementRequest) valid() bool {
	start, firstErr := time.Parse(time.DateOnly, s.From)
	end, lastErr := time.Parse(time.DateOnly, s.To)
	return firstErr == nil && lastErr == nil && start.Year() > 0 &&
		!end.Before(start) && !end.After(start.AddDate(0, 0, 365)) &&
		uuid.MatchString(s.User) && uuid.MatchString(s.Account) &&
		(s.Currency == "CAD" || s.Currency == "USD") &&
		s.Opening != nil && safeCents(*s.Opening) && s.Closing != nil && safeCents(*s.Closing)
}

type statementDay struct {
	Date    string `json:"date"`
	Count   int64  `json:"count"`
	Credits int64  `json:"credits"`
	Debits  int64  `json:"debits"`
	Net     int64  `json:"net"`
	Balance int64  `json:"balance"`
}

type statementReport struct {
	Currency        string            `json:"currency"`
	From            string            `json:"from"`
	To              string            `json:"to"`
	Opening         int64             `json:"opening"`
	Closing         int64             `json:"closing"`
	Count           int64             `json:"count"`
	Credits         int64             `json:"credits"`
	Debits          int64             `json:"debits"`
	Net             int64             `json:"net"`
	Computed        int64             `json:"computed"`
	Difference      int64             `json:"difference"`
	Matched         bool              `json:"matched"`
	Daily           []statementDay    `json:"daily"`
	Scope           string            `json:"scope"`
	PostingVersions map[string]string `json:"postingVersions,omitempty"`
}

// A single SELECT sees one PostgreSQL snapshot, including ownership and currency.
// The left join distinguishes an empty period from an unknown account. Sum exact
// numeric cents before conversion so oversized totals cannot wrap in bigint.
const statementColumns = `
SELECT a.currency = $5 AND coalesce(bool_and(t.currency = a.currency), true),
       coalesce(to_char(t.date, 'YYYY-MM-DD'), ''), count(t.id),
       trunc(coalesce(sum(t.amount) FILTER (WHERE t.amount > 0), 0) * 100)::text,
       trunc(coalesce(sum(-t.amount) FILTER (WHERE t.amount < 0), 0) * 100)::text`

const statementRows = `
FROM accounts a
LEFT JOIN transactions t ON t.user_id = a.user_id AND t.account_id = a.id
  AND t.date BETWEEN $3::date AND $4::date AND NOT t.pending AND t.removed_at IS NULL
WHERE a.user_id = $1 AND a.id = $2 AND a.active
GROUP BY a.currency, t.date
ORDER BY t.date`

// Optional per-day evidence uses the same SELECT as ownership, currency and
// totals. Aggregate-only callers pay no sorting cost and keep the old payload.
const statementSQL = statementColumns + statementRows
const statementEvidenceSQL = statementColumns + `,
 coalesce(statement_posting_version($2::uuid, a.currency, t.date,
 array_agg(t.amount)), '')` + statementRows

type statementReader interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

func (r *statementReport) addDay(date string, count, credits, debits int64) error {
	// Check the nonnegative subtotals before adding them, even if they cancel.
	if credits > maxStatementCents-r.Credits || debits > maxStatementCents-r.Debits {
		return errStatementRange
	}
	r.Count += count
	r.Credits += credits
	r.Debits += debits
	r.Net = r.Credits - r.Debits
	r.Computed = r.Opening + r.Net
	if !safeCents(r.Computed) {
		return errStatementRange
	}
	r.Daily = append(r.Daily, statementDay{
		Date: date, Count: count, Credits: credits, Debits: debits,
		Net: credits - debits, Balance: r.Computed,
	})
	return nil
}

func (s statementRequest) report(ctx context.Context, db statementReader) (statementReport, error) {
	query := statementSQL
	if s.ComparePostings {
		query = statementEvidenceSQL
	}
	rows, err := db.QueryContext(ctx, query, s.User, s.Account, s.From, s.To, s.Currency)
	if err != nil {
		return statementReport{}, err
	}
	defer rows.Close()
	r := statementReport{
		Currency: s.Currency, From: s.From, To: s.To, Opening: *s.Opening, Closing: *s.Closing,
		Computed: *s.Opening, Daily: []statementDay{},
		Scope: "One account in cents, inclusive dates. Posted entries include transfers and refunds. Pending and removed entries are excluded. " +
			"Daily balances cover activity dates only. Difference is computed balance minus statement close. A matching close can hide offsetting errors.",
	}
	if s.ComparePostings {
		r.PostingVersions = make(map[string]string)
	}
	found := false
	for rows.Next() {
		found = true
		var sameCurrency bool
		var date, creditText, debitText string
		var count int64
		var version string
		targets := []any{&sameCurrency, &date, &count, &creditText, &debitText}
		if s.ComparePostings {
			targets = append(targets, &version)
		}
		if err := rows.Scan(targets...); err != nil {
			return statementReport{}, err
		}
		if !sameCurrency {
			return statementReport{}, errCurrency
		}
		if count == 0 {
			continue
		}
		if s.ComparePostings {
			r.PostingVersions[date] = version
		}
		credits, creditErr := strconv.ParseInt(creditText, 10, 64)
		debits, debitErr := strconv.ParseInt(debitText, 10, 64)
		if creditErr != nil || debitErr != nil {
			return statementReport{}, errStatementRange
		}
		if err := r.addDay(date, count, credits, debits); err != nil {
			return statementReport{}, err
		}
	}
	if err := rows.Err(); err != nil {
		return statementReport{}, err
	}
	if !found {
		return statementReport{}, sql.ErrNoRows
	}
	r.Difference = r.Computed - r.Closing
	if !safeCents(r.Difference) {
		return statementReport{}, errStatementRange
	}
	r.Matched = r.Difference == 0
	return r, nil
}

func reconcile(db statementReader) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var input statementRequest
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048))
		dec.DisallowUnknownFields()
		if dec.Decode(&input) != nil || dec.Decode(new(any)) != io.EOF || !input.valid() {
			http.Error(w, "invalid statement", http.StatusBadRequest)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
		defer cancel()
		report, err := input.report(ctx, db)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			http.Error(w, "account not found", http.StatusNotFound)
		case errors.Is(err, errCurrency):
			http.Error(w, errCurrency.Error(), http.StatusConflict)
		case errors.Is(err, errStatementRange):
			http.Error(w, errStatementRange.Error(), http.StatusUnprocessableEntity)
		case err != nil:
			http.Error(w, "statement unavailable", http.StatusServiceUnavailable)
		default:
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(report)
		}
	}
}
